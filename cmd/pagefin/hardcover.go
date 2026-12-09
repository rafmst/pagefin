package main

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
)

const hardcoverURL = "https://api.hardcover.app/v1/graphql"

const hardcoverSummaryFields = `id slug title release_year image { url } contributions { author { name } }`
const hardcoverBookQuery = `query PagefinBook($id: Int!) {
	books_by_pk(id: $id) {
		` + hardcoverSummaryFields + `
		pages description rating ratings_count cached_similar_book_ids
		book_series { position series { id name } }
	}
}`
const hardcoverSearchQuery = `query PagefinSearch($query: String!, $page: Int!) {
	search(query: $query, query_type: "book", page: $page, per_page: 20) { results error }
}`
const hardcoverSummariesQuery = `query PagefinSummaries($ids: [Int!]!) {
	books(where: {id: {_in: $ids}}) { ` + hardcoverSummaryFields + ` }
}`
const hardcoverSeriesQuery = `query PagefinSeries($id: Int!, $offset: Int!) {
	series(where: {id: {_eq: $id}}, limit: 1) {
		name book_series(
			where: { position: { _gte: 1 }, book: { canonical_id: { _is_null: true }, book_status_id: { _eq: 1 }, _or: [{ compilation: { _eq: false } }, { compilation: { _is_null: true } }] } }
			order_by: [{position: asc}, {id: asc}], limit: 100, offset: $offset
		) {
			position
			book { ` + hardcoverSummaryFields + ` }
		}
	}
}`

type hardcoverImage struct {
	URL string `json:"url"`
}

type hardcoverBook struct {
	ID            int            `json:"id"`
	Slug          string         `json:"slug"`
	Title         string         `json:"title"`
	Year          int            `json:"release_year"`
	Image         hardcoverImage `json:"image"`
	Rating        float64        `json:"rating"`
	Count         int            `json:"ratings_count"`
	Pages         int            `json:"pages"`
	Description   string         `json:"description"`
	SimilarIDs    []int          `json:"cached_similar_book_ids"`
	Contributions []struct {
		Author struct {
			Name string `json:"name"`
		} `json:"author"`
	} `json:"contributions"`
	Series []struct {
		Position json.Number `json:"position"`
		Series   struct {
			ID   int    `json:"id"`
			Name string `json:"name"`
		} `json:"series"`
	} `json:"book_series"`
}

func hardcoverCover(value string) string {
	parsed, err := url.Parse(value)
	if err != nil || parsed.Scheme != "https" || parsed.Host != "assets.hardcover.app" || parsed.User != nil {
		return ""
	}
	return parsed.String()
}

func (book hardcoverBook) onlineBook() onlineBook {
	result := onlineBook{Key: strconv.Itoa(book.ID), Slug: book.Slug, Title: book.Title, Year: book.Year, CoverURL: hardcoverCover(book.Image.URL)}
	seen := make(map[string]bool)
	for _, credit := range book.Contributions {
		name := credit.Author.Name
		if name != "" && !seen[name] {
			seen[name] = true
			result.Authors = append(result.Authors, name)
		}
	}
	return result
}

func loadHardcoverToken(dataFile string) string {
	if token := strings.TrimSpace(os.Getenv("HARDCOVER_API_TOKEN")); token != "" {
		return token
	}
	token, err := os.ReadFile(dataFile + ".hardcover-token")
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(token))
}

func (catalog *onlineCatalog) readHardcover(ctx context.Context, query string, variables map[string]any, result any) bool {
	body, err := json.Marshal(struct {
		Query     string         `json:"query"`
		Variables map[string]any `json:"variables"`
	}{query, variables})
	if err != nil {
		return false
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, hardcoverURL, bytes.NewReader(body))
	if err != nil {
		return false
	}
	request.Header.Set("Authorization", "Bearer "+catalog.hardcoverToken)
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Accept", "application/json")
	request.Header.Set("User-Agent", "Pagefin/0.1.0")
	response, err := catalog.client.Do(request)
	if err != nil {
		return false
	}
	defer response.Body.Close()
	var payload struct {
		Data   json.RawMessage   `json:"data"`
		Errors []json.RawMessage `json:"errors"`
	}
	return response.StatusCode == http.StatusOK &&
		json.NewDecoder(io.LimitReader(response.Body, 8<<20)).Decode(&payload) == nil &&
		len(payload.Errors) == 0 && len(payload.Data) > 0 && string(payload.Data) != "null" &&
		json.Unmarshal(payload.Data, result) == nil
}
