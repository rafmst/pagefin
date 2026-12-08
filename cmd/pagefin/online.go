package main

import (
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

const onlinePageSize = 20

type onlineBook struct {
	Key     string   `json:"key"`
	Title   string   `json:"title"`
	Authors []string `json:"author_name,omitempty"`
	Year    int      `json:"first_publish_year,omitempty"`
	Cover   int      `json:"cover_i,omitempty"`
}
type onlineResults struct {
	Books []onlineBook `json:"books"`
	Total int          `json:"total"`
}
type onlineCacheEntry struct {
	result  onlineResults
	expires time.Time
}
type onlineCatalog struct {
	client *http.Client
	mu     sync.Mutex
	cache  map[string]onlineCacheEntry
}

func newOnlineCatalog() *onlineCatalog {
	return &onlineCatalog{
		client: &http.Client{Timeout: 12 * time.Second},
		cache:  make(map[string]onlineCacheEntry),
	}
}

var openLibraryWork = regexp.MustCompile(`^OL[0-9]+W$`)

func (catalog *onlineCatalog) search(w http.ResponseWriter, r *http.Request) {
	term := strings.TrimSpace(r.URL.Query().Get("q"))
	if utf8.RuneCountInString(term) < 2 || utf8.RuneCountInString(term) > 160 {
		problem(w, 400, "Enter between 2 and 160 characters to search.")
		return
	}
	page := 1
	if raw := r.URL.Query().Get("page"); raw != "" {
		var err error
		page, err = strconv.Atoi(raw)
		if err != nil || page < 1 || page > 100 {
			problem(w, 400, "Choose a search page between 1 and 100.")
			return
		}
	}
	params := url.Values{
		"q":      {term},
		"page":   {strconv.Itoa(page)},
		"limit":  {strconv.Itoa(onlinePageSize)},
		"fields": {"key,title,author_name,first_publish_year,cover_i"},
	}
	key := params.Encode()
	catalog.mu.Lock()
	cached, ok := catalog.cache[key]
	catalog.mu.Unlock()
	if ok && time.Now().Before(cached.expires) {
		jsonResponse(w, 200, cached.result)
		return
	}

	upstream, err := http.NewRequestWithContext(r.Context(), http.MethodGet, "https://openlibrary.org/search.json?"+key, nil)
	if err != nil {
		problem(w, 502, "Could not create the Open Library search request.")
		return
	}
	upstream.Header.Set("Accept", "application/json")
	upstream.Header.Set("User-Agent", "Pagefin/0.1.0")
	response, err := catalog.client.Do(upstream)
	if err != nil {
		problem(w, 502, "Could not reach Open Library. Try again in a moment.")
		return
	}
	defer response.Body.Close()
	if response.StatusCode == http.StatusTooManyRequests {
		problem(w, 429, "Open Library is receiving too many searches. Try again in a moment.")
		return
	}
	if response.StatusCode != http.StatusOK {
		problem(w, 502, "Open Library search is temporarily unavailable.")
		return
	}

	var payload struct {
		Total       int          `json:"numFound"`
		LegacyTotal int          `json:"num_found"`
		Docs        []onlineBook `json:"docs"`
	}
	if err := json.NewDecoder(io.LimitReader(response.Body, 1<<20)).Decode(&payload); err != nil || payload.Docs == nil {
		problem(w, 502, "Open Library returned an unreadable search result.")
		return
	}
	result := onlineResults{Books: make([]onlineBook, 0, len(payload.Docs)), Total: max(payload.Total, payload.LegacyTotal)}
	seen := make(map[string]bool)
	for _, item := range payload.Docs {
		item.Key = strings.TrimPrefix(item.Key, "/works/")
		if !openLibraryWork.MatchString(item.Key) || item.Title == "" || seen[item.Key] {
			continue
		}
		seen[item.Key] = true
		result.Books = append(result.Books, item)
	}

	catalog.mu.Lock()
	if len(catalog.cache) >= 128 {
		clear(catalog.cache)
	}
	catalog.cache[key] = onlineCacheEntry{result: result, expires: time.Now().Add(5 * time.Minute)}
	catalog.mu.Unlock()
	jsonResponse(w, 200, result)
}
