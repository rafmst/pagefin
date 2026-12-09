package main

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"
)

const openLibraryURL = "https://openlibrary.org"

var openLibrarySeries = regexp.MustCompile(`^OL[0-9]+L$`)
var seriesCover = regexp.MustCompile(`^//covers\.openlibrary\.org/[bw]/id/([0-9]+)-[SML]\.jpg$`)

type onlineSeriesLink struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Position string `json:"position,omitempty"`
}

func (catalog *onlineCatalog) readJSON(ctx context.Context, endpoint string, result any) bool {
	response, err := catalog.request(ctx, endpoint)
	if err != nil {
		return false
	}
	defer response.Body.Close()
	return response.StatusCode == http.StatusOK &&
		json.NewDecoder(io.LimitReader(response.Body, 2<<20)).Decode(result) == nil
}

func (catalog *onlineCatalog) enrich(ctx context.Context, book *onlineBook) bool {
	ctx, cancel := context.WithTimeout(ctx, 6*time.Second)
	defer cancel()
	var pending sync.WaitGroup
	pending.Go(func() { book.Rating = catalog.rating(ctx, book.Key) })
	var work struct {
		Description json.RawMessage `json:"description"`
		Subjects    []string        `json:"subjects"`
		Series      []struct {
			Series struct {
				Key string `json:"key"`
			} `json:"series"`
			Position string `json:"position"`
		} `json:"series"`
	}
	complete := catalog.readJSON(ctx, openLibraryURL+"/works/"+book.Key+".json", &work)
	similarOK := false
	if complete {
		var formatted struct {
			Value string `json:"value"`
		}
		if json.Unmarshal(work.Description, &book.Description) != nil && json.Unmarshal(work.Description, &formatted) == nil {
			book.Description = formatted.Value
		}
		pending.Go(func() { book.Similar, similarOK = catalog.similarBooks(ctx, book.Key, book.Title, work.Subjects) })
		for _, edge := range work.Series {
			id := strings.TrimPrefix(edge.Series.Key, "/series/")
			if !openLibrarySeries.MatchString(id) {
				continue
			}
			var series struct {
				Name string `json:"name"`
			}
			if catalog.readJSON(ctx, openLibraryURL+"/series/"+id+".json", &series) && series.Name != "" {
				book.Series = append(book.Series, onlineSeriesLink{id, series.Name, edge.Position})
			} else {
				complete = false
			}
		}
	}
	pending.Wait()
	return complete && similarOK && book.Rating != nil
}

func (catalog *onlineCatalog) similarBooks(ctx context.Context, id, title string, subjects []string) ([]onlineBook, bool) {
	var topical, general []string
	preferred := map[string]bool{"dystopias": true, "science fiction": true, "fantasy": true, "fantasy fiction": true, "historical fiction": true, "detective and mystery stories": true, "horror fiction": true}
	fiction := false
	seen := map[string]bool{"fiction": true, "literature": true, "accessible book": true, "protected daisy": true, "in library": true}
	quote := strings.NewReplacer(`\`, `\\`, `"`, `\"`)
	for _, subject := range subjects {
		subject = strings.TrimSpace(subject)
		key := strings.ToLower(subject)
		fiction = fiction || key == "fiction" || preferred[key]
		if subject == "" || len(subject) > 100 || seen[key] || strings.Contains(key, ":") {
			continue
		}
		seen[key] = true
		clause := `subject:"` + quote.Replace(subject) + `"`
		if preferred[key] {
			topical = append(topical, clause)
		} else if len(general) < 6 {
			general = append(general, clause)
		}
	}
	clauses := append(topical, general...)
	if len(clauses) == 0 {
		return nil, true
	}
	query := "(" + strings.Join(clauses, " OR ") + `) AND -key:"/works/` + id + `"`
	if fiction {
		query += ` AND subject:"Fiction"`
	}
	if len(topical) > 0 {
		query += " AND (" + strings.Join(topical, " OR ") + ")"
	}
	params := url.Values{
		"q":      {query},
		"fields": {onlineSearchFields},
		"limit":  {"15"},
	}
	var payload struct {
		Docs []onlineBook `json:"docs"`
	}
	if !catalog.readJSON(ctx, openLibraryURL+"/search.json?"+params.Encode(), &payload) || payload.Docs == nil {
		return nil, false
	}
	var books []onlineBook
	sourceTitle := catalogMatch(title)
	titles := map[string]bool{sourceTitle: true}
	for _, book := range payload.Docs {
		book.Key = strings.TrimPrefix(book.Key, "/works/")
		name := catalogMatch(book.Title)
		if book.Key == id || !openLibraryWork.MatchString(book.Key) || name == "" || titles[name] || (len(sourceTitle) >= 12 && strings.HasPrefix(name, sourceTitle)) {
			continue
		}
		titles[name] = true
		books = append(books, book)
		if len(books) == 5 {
			break
		}
	}
	return books, true
}

func catalogMatch(value string) string {
	return strings.Map(func(r rune) rune {
		if unicode.IsLetter(r) || unicode.IsNumber(r) {
			return unicode.ToLower(r)
		}
		return -1
	}, value)
}

func (catalog *onlineCatalog) series(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !openLibrarySeries.MatchString(id) {
		problem(w, 404, "Series not found.")
		return
	}
	base := openLibraryURL + "/series/" + id
	result := struct {
		Name  string       `json:"name"`
		Books []onlineBook `json:"books"`
	}{Books: make([]onlineBook, 0)}
	var seeds struct {
		Entries []struct {
			URL     string `json:"url"`
			Title   string `json:"title"`
			Picture struct {
				URL string `json:"url"`
			} `json:"picture"`
		} `json:"entries"`
	}
	if !catalog.readJSON(r.Context(), base+".json", &result) ||
		!catalog.readJSON(r.Context(), base+"/seeds.json", &seeds) {
		problem(w, 502, "Could not load the series from Open Library.")
		return
	}
	for _, seed := range seeds.Entries {
		id := strings.TrimPrefix(seed.URL, "/works/")
		if !openLibraryWork.MatchString(id) || seed.Title == "" {
			continue
		}
		book := onlineBook{Key: id, Title: seed.Title}
		if match := seriesCover.FindStringSubmatch(seed.Picture.URL); match != nil {
			book.Cover, _ = strconv.Atoi(match[1])
		}
		result.Books = append(result.Books, book)
	}
	jsonResponse(w, 200, result)
}
