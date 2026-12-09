package main

import (
	"context"
	"encoding/json"
	"math"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode"
)

func (catalog *onlineCatalog) details(w http.ResponseWriter, r *http.Request) {
	key := r.PathValue("id")
	id, err := strconv.Atoi(key)
	if err != nil || id < 1 || strconv.Itoa(id) != key {
		if !legacyWorkID.MatchString(key) {
			problem(w, 404, "Book not found in Hardcover.")
			return
		}
		if catalog.hardcoverToken == "" {
			problem(w, 503, "Hardcover is not configured on this Pagefin server.")
			return
		}
		id = catalog.resolveLegacyBook(r.Context(), key)
		if id == 0 {
			problem(w, 404, "This older book link could not be matched in Hardcover.")
			return
		}
		key = strconv.Itoa(id)
	}
	saved := catalog.savedDetails(key)
	if time.Now().Before(saved.Expires) {
		jsonResponse(w, 200, saved.Book)
		return
	}
	if catalog.hardcoverToken == "" {
		if saved.Book.Key != "" {
			jsonResponse(w, 200, saved.Book)
			return
		}
		problem(w, 503, "Hardcover is not configured on this Pagefin server.")
		return
	}
	var payload struct {
		Book *hardcoverBook `json:"books_by_pk"`
	}
	if !catalog.readHardcover(r.Context(), hardcoverBookQuery, map[string]any{"id": id}, &payload) {
		if saved.Book.Key != "" {
			jsonResponse(w, 200, saved.Book)
			return
		}
		problem(w, 502, "Could not load the book from Hardcover.")
		return
	}
	if payload.Book == nil || payload.Book.ID != id || payload.Book.Title == "" {
		problem(w, 404, "Book not found in Hardcover.")
		return
	}
	record := payload.Book
	book := record.onlineBook()
	book.Pages = record.Pages
	book.Description = record.Description
	if record.Count == 0 || (record.Count > 0 && record.Rating > 0 && record.Rating <= 5) {
		book.HardcoverRating = &onlineRating{Average: record.Rating, Count: record.Count}
	}
	for _, link := range record.Series {
		if link.Series.ID > 0 && link.Series.Name != "" {
			book.Series = append(book.Series, onlineSeriesLink{ID: strconv.Itoa(link.Series.ID), Name: link.Series.Name, Position: link.Position.String()})
		}
	}
	similar, ok := catalog.similarBooks(r.Context(), book, record.SimilarIDs)
	book.Similar = similar
	if ok {
		catalog.saveDetails(book)
	} else {
		book.Similar = saved.Book.Similar
	}
	jsonResponse(w, 200, book)
}

func (catalog *onlineCatalog) similarBooks(ctx context.Context, source onlineBook, candidates []int) ([]onlineBook, bool) {
	ids := make([]int, 0, min(12, len(candidates)))
	seen := make(map[int]bool)
	for _, id := range candidates {
		if id < 1 || strconv.Itoa(id) == source.Key || seen[id] {
			continue
		}
		seen[id] = true
		ids = append(ids, id)
		if len(ids) == 12 {
			break
		}
	}
	if len(ids) == 0 {
		return nil, true
	}
	var payload struct {
		Books []hardcoverBook `json:"books"`
	}
	if !catalog.readHardcover(ctx, hardcoverSummariesQuery, map[string]any{"ids": ids}, &payload) {
		return nil, false
	}
	byID := make(map[int]hardcoverBook, len(payload.Books))
	for _, book := range payload.Books {
		byID[book.ID] = book
	}
	var books []onlineBook
	titles := map[string]bool{catalogMatch(source.Title): true}
	for _, id := range ids {
		record := byID[id]
		title := catalogMatch(record.Title)
		if title == "" || titles[title] {
			continue
		}
		titles[title] = true
		books = append(books, record.onlineBook())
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

func (catalog *onlineCatalog) resolveLegacyBook(ctx context.Context, key string) int {
	const mappingQuery = `query PagefinLegacyBook($ids: [String!]!) {
		book_mappings(where: {platform_id: {_eq: 3}, external_id: {_in: $ids}, book: {book_status_id: {_eq: 1}}}, limit: 4) {
			book { id }
		}
	}`
	var mapping struct {
		Rows []struct {
			Book struct {
				ID int `json:"id"`
			} `json:"book"`
		} `json:"book_mappings"`
	}
	if catalog.readHardcover(ctx, mappingQuery, map[string]any{"ids": []string{key, "/works/" + key}}, &mapping) && len(mapping.Rows) > 0 {
		id := mapping.Rows[0].Book.ID
		for _, row := range mapping.Rows {
			if row.Book.ID != id {
				return 0
			}
		}
		if id > 0 {
			return id
		}
	}
	old := catalog.savedDetails(key).Book
	if old.Title == "" || len(old.Authors) == 0 {
		return 0
	}
	results, ok := catalog.searchHardcover(ctx, old.Title+" "+old.Authors[0], 1)
	if !ok {
		return 0
	}
	title := catalogMatch(old.Title)
	author := catalogMatch(old.Authors[0])
	for _, match := range results.Books {
		matchesTitle := catalogMatch(match.Title) == title
		for _, alternate := range match.Aliases {
			matchesTitle = matchesTitle || catalogMatch(alternate) == title
		}
		if !matchesTitle {
			continue
		}
		for _, name := range match.Authors {
			if catalogMatch(name) == author {
				id, _ := strconv.Atoi(match.Key)
				return id
			}
		}
	}
	return 0
}

type onlineSeriesBook struct {
	onlineBook
	Position int `json:"position"`
}

func (catalog *onlineCatalog) series(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.Atoi(r.PathValue("id"))
	if err != nil || id < 1 {
		problem(w, 404, "Series not found in Hardcover.")
		return
	}
	if catalog.hardcoverToken == "" {
		problem(w, 503, "Hardcover is not configured on this Pagefin server.")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 18*time.Second)
	defer cancel()
	result := struct {
		Name  string             `json:"name"`
		Books []onlineSeriesBook `json:"books"`
	}{Books: make([]onlineSeriesBook, 0)}
	seen := make(map[int]bool)
	for offset := 0; ; offset += 100 {
		var payload struct {
			Series []struct {
				Name  string `json:"name"`
				Books []struct {
					Book     hardcoverBook `json:"book"`
					Position json.Number   `json:"position"`
				} `json:"book_series"`
			} `json:"series"`
		}
		if !catalog.readHardcover(ctx, hardcoverSeriesQuery, map[string]any{"id": id, "offset": offset}, &payload) {
			problem(w, 502, "Could not load the series from Hardcover.")
			return
		}
		if len(payload.Series) == 0 {
			problem(w, 404, "Series not found in Hardcover.")
			return
		}
		series := payload.Series[0]
		result.Name = series.Name
		for _, entry := range series.Books {
			book := entry.Book
			position, err := entry.Position.Float64()
			if err == nil && position >= 1 && position <= math.MaxInt32 && position == math.Trunc(position) &&
				book.ID > 0 && book.Title != "" && !seen[book.ID] {
				seen[book.ID] = true
				result.Books = append(result.Books, onlineSeriesBook{onlineBook: book.onlineBook(), Position: int(position)})
			}
		}
		if len(series.Books) < 100 {
			break
		}
	}
	sort.SliceStable(result.Books, func(i, j int) bool { return result.Books[i].Position < result.Books[j].Position })
	jsonResponse(w, 200, result)
}
