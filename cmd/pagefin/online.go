package main

import (
	"context"
	"encoding/json"
	"io"
	"log"
	"net/http"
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

var legacyWorkID = regexp.MustCompile(`^OL[0-9]+W$`)

type onlineBook struct {
	Key             string             `json:"key"`
	Slug            string             `json:"slug,omitempty"`
	Title           string             `json:"title"`
	Authors         []string           `json:"author_name,omitempty"`
	Aliases         []string           `json:"alternative_titles,omitempty"`
	Year            int                `json:"first_publish_year,omitempty"`
	CoverURL        string             `json:"cover_url,omitempty"`
	Pages           int                `json:"pages,omitempty"`
	HardcoverRating *onlineRating      `json:"hardcover_rating,omitempty"`
	Description     string             `json:"description,omitempty"`
	Series          []onlineSeriesLink `json:"series,omitempty"`
	Similar         []onlineBook       `json:"similar,omitempty"`
}

type onlineSeriesLink struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Position string `json:"position,omitempty"`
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
	detailsDir     string
	hardcoverToken string
	client         *http.Client
	mu             sync.Mutex
	cache          map[string]onlineCacheEntry
}

func newOnlineCatalog() *onlineCatalog {
	return &onlineCatalog{
		client: &http.Client{Timeout: 12 * time.Second},
		cache:  make(map[string]onlineCacheEntry),
	}
}

func (catalog *onlineCatalog) search(w http.ResponseWriter, r *http.Request) {
	term := strings.TrimSpace(r.URL.Query().Get("q"))
	if count := utf8.RuneCountInString(term); count < 2 || count > 160 {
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
	if catalog.hardcoverToken == "" {
		problem(w, 503, "Hardcover is not configured on this Pagefin server.")
		return
	}
	result, ok := catalog.searchHardcover(r.Context(), term, page)
	if !ok {
		problem(w, 502, "Could not search Hardcover. Try again in a moment.")
		return
	}
	jsonResponse(w, 200, result)
}

func (catalog *onlineCatalog) searchHardcover(ctx context.Context, term string, page int) (onlineResults, bool) {
	key := strconv.Itoa(page) + ":" + term
	catalog.mu.Lock()
	cached, ok := catalog.cache[key]
	catalog.mu.Unlock()
	if ok && time.Now().Before(cached.expires) {
		return cached.result, true
	}

	var payload struct {
		Search struct {
			Error   string `json:"error"`
			Results *struct {
				Found int `json:"found"`
				Hits  []struct {
					Document struct {
						ID      json.Number    `json:"id"`
						Slug    string         `json:"slug"`
						Title   string         `json:"title"`
						Authors []string       `json:"author_names"`
						Aliases []string       `json:"alternative_titles"`
						Year    int            `json:"release_year"`
						Image   hardcoverImage `json:"image"`
					} `json:"document"`
				} `json:"hits"`
			} `json:"results"`
		} `json:"search"`
	}
	if !catalog.readHardcover(ctx, hardcoverSearchQuery, map[string]any{"query": term, "page": page}, &payload) ||
		payload.Search.Error != "" || payload.Search.Results == nil {
		return onlineResults{}, false
	}
	found := payload.Search.Results
	result := onlineResults{Books: make([]onlineBook, 0, len(found.Hits)), Total: found.Found}
	seen := make(map[string]bool)
	for _, hit := range found.Hits {
		doc := hit.Document
		id, err := strconv.Atoi(doc.ID.String())
		if err != nil || id < 1 || doc.Title == "" || seen[doc.ID.String()] {
			continue
		}
		seen[doc.ID.String()] = true
		result.Books = append(result.Books, onlineBook{Key: strconv.Itoa(id), Slug: doc.Slug, Title: doc.Title,
			Authors: doc.Authors, Aliases: doc.Aliases, Year: doc.Year, CoverURL: hardcoverCover(doc.Image.URL)})
	}
	catalog.mu.Lock()
	if len(catalog.cache) >= 128 {
		clear(catalog.cache)
	}
	catalog.cache[key] = onlineCacheEntry{result: result, expires: time.Now().Add(5 * time.Minute)}
	catalog.mu.Unlock()
	return result, true
}

func (catalog *onlineCatalog) savedDetails(id string) savedOnlineBook {
	var saved savedOnlineBook
	if catalog.detailsDir == "" {
		return saved
	}
	file, err := os.Open(filepath.Join(catalog.detailsDir, id+".json"))
	if err != nil {
		return saved
	}
	defer file.Close()
	if json.NewDecoder(io.LimitReader(file, 4<<20)).Decode(&saved) != nil || saved.Book.Key != id || saved.Book.Title == "" {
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
