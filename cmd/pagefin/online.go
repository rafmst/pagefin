package main

import (
	"context"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

const onlinePageSize = 20
const onlineDetailsTTL = 7 * 24 * time.Hour
const onlineSearchFields = "key,title,author_name,first_publish_year,cover_i"

type onlineBook struct {
	Key         string             `json:"key"`
	Title       string             `json:"title"`
	Authors     []string           `json:"author_name,omitempty"`
	Year        int                `json:"first_publish_year,omitempty"`
	Cover       int                `json:"cover_i,omitempty"`
	Pages       int                `json:"number_of_pages_median,omitempty"`
	Rating      *onlineRating      `json:"rating,omitempty"`
	Description string             `json:"description,omitempty"`
	Series      []onlineSeriesLink `json:"series,omitempty"`
	Similar     []onlineBook       `json:"similar,omitempty"`
}
type onlineRating struct {
	Average float64 `json:"average"`
	Count   int     `json:"count"`
}

type onlineResults struct {
	Books []onlineBook `json:"books"`
	Total int          `json:"total"`
}
type onlineCacheEntry struct {
	result  onlineResults
	expires time.Time
}
type savedOnlineBook struct {
	Book    onlineBook `json:"book"`
	Expires time.Time  `json:"expires"`
}

type onlineCatalog struct {
	detailsDir string
	client     *http.Client
	mu         sync.Mutex
	cache      map[string]onlineCacheEntry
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
		"fields": {onlineSearchFields},
	}
	catalog.lookup(w, r, params, "")
}

func (catalog *onlineCatalog) details(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !openLibraryWork.MatchString(id) {
		problem(w, 404, "Book not found in Open Library.")
		return
	}
	params := url.Values{
		"q":      {`key:"/works/` + id + `"`},
		"limit":  {"1"},
		"fields": {onlineSearchFields + ",number_of_pages_median"},
	}
	catalog.lookup(w, r, params, id)
}

func writeOnlineResult(w http.ResponseWriter, result onlineResults, workID string) {
	if workID == "" {
		jsonResponse(w, 200, result)
	} else if len(result.Books) == 0 {
		problem(w, 404, "Book not found in Open Library.")
	} else {
		jsonResponse(w, 200, result.Books[0])
	}
}

func (catalog *onlineCatalog) request(ctx context.Context, path string) (*http.Response, error) {
	upstream, err := http.NewRequestWithContext(ctx, http.MethodGet, path, nil)
	if err != nil {
		return nil, err
	}
	upstream.Header.Set("Accept", "application/json")
	upstream.Header.Set("User-Agent", "Pagefin/0.1.0")
	return catalog.client.Do(upstream)
}

func (catalog *onlineCatalog) rating(ctx context.Context, workID string) *onlineRating {
	response, err := catalog.request(ctx, "https://openlibrary.org/works/"+workID+"/ratings.json")
	if err != nil {
		return nil
	}
	defer response.Body.Close()
	var payload struct {
		Summary *onlineRating `json:"summary"`
	}
	if response.StatusCode != http.StatusOK ||
		json.NewDecoder(io.LimitReader(response.Body, 1<<20)).Decode(&payload) != nil {
		return nil
	}
	return payload.Summary
}

func (catalog *onlineCatalog) savedDetails(workID string) savedOnlineBook {
	var saved savedOnlineBook
	if catalog.detailsDir == "" {
		return saved
	}
	file, err := os.Open(filepath.Join(catalog.detailsDir, workID+".json"))
	if err != nil {
		return saved
	}
	defer file.Close()
	if json.NewDecoder(io.LimitReader(file, 4<<20)).Decode(&saved) != nil ||
		saved.Book.Key != workID || saved.Book.Title == "" {
		return savedOnlineBook{}
	}
	return saved
}

func (catalog *onlineCatalog) saveDetails(book onlineBook) {
	if catalog.detailsDir == "" {
		return
	}
	data, err := json.Marshal(savedOnlineBook{Book: book, Expires: time.Now().Add(onlineDetailsTTL)})
	if err == nil {
		err = writePagefinFile(filepath.Join(catalog.detailsDir, book.Key+".json"), data)
	}
	if err != nil {
		log.Printf("Could not save online book details for %s: %v", book.Key, err)
	}
}

func (catalog *onlineCatalog) lookup(w http.ResponseWriter, r *http.Request, params url.Values, workID string) {
	key := params.Encode()
	catalog.mu.Lock()
	cached, ok := catalog.cache[key]
	catalog.mu.Unlock()
	if ok && time.Now().Before(cached.expires) {
		writeOnlineResult(w, cached.result, workID)
		return
	}

	var saved savedOnlineBook
	if workID != "" {
		saved = catalog.savedDetails(workID)
		if time.Now().Before(saved.Expires) {
			jsonResponse(w, 200, saved.Book)
			return
		}
	}
	upstreamError := func(status int, message string) {
		if saved.Book.Key != "" {
			jsonResponse(w, 200, saved.Book)
			return
		}
		problem(w, status, message)
	}

	response, err := catalog.request(r.Context(), "https://openlibrary.org/search.json?"+key)
	if err != nil {
		upstreamError(502, "Could not reach Open Library. Try again in a moment.")
		return
	}
	defer response.Body.Close()
	if response.StatusCode == http.StatusTooManyRequests {
		upstreamError(429, "Open Library is receiving too many searches. Try again in a moment.")
		return
	}
	if response.StatusCode != http.StatusOK {
		upstreamError(502, "Open Library search is temporarily unavailable.")
		return
	}

	var payload struct {
		Total       int          `json:"numFound"`
		LegacyTotal int          `json:"num_found"`
		Docs        []onlineBook `json:"docs"`
	}
	if err := json.NewDecoder(io.LimitReader(response.Body, 1<<20)).Decode(&payload); err != nil || payload.Docs == nil {
		upstreamError(502, "Open Library returned an unreadable search result.")
		return
	}
	result := onlineResults{Books: make([]onlineBook, 0, len(payload.Docs)), Total: max(payload.Total, payload.LegacyTotal)}
	seen := make(map[string]bool)
	for _, item := range payload.Docs {
		item.Key = strings.TrimPrefix(item.Key, "/works/")
		if !openLibraryWork.MatchString(item.Key) || item.Title == "" || seen[item.Key] || (workID != "" && item.Key != workID) {
			continue
		}
		seen[item.Key] = true
		result.Books = append(result.Books, item)
	}

	if workID != "" && len(result.Books) > 0 {
		book := &result.Books[0]
		if catalog.enrich(r.Context(), book) {
			catalog.saveDetails(*book)
		} else if saved.Book.Key != "" {
			result.Books[0] = saved.Book
		}
	}

	catalog.mu.Lock()
	if len(catalog.cache) >= 128 {
		clear(catalog.cache)
	}
	catalog.cache[key] = onlineCacheEntry{result: result, expires: time.Now().Add(5 * time.Minute)}
	catalog.mu.Unlock()
	writeOnlineResult(w, result, workID)
}
