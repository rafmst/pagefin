package main

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

type onlineTransport func(*http.Request) (*http.Response, error)

func (f onlineTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func hardcoverFixture(t *testing.T, handler func(string, map[string]any) string) *onlineCatalog {
	t.Helper()
	catalog := newOnlineCatalog()
	catalog.hardcoverToken = "test-token"
	catalog.client.Transport = onlineTransport(func(r *http.Request) (*http.Response, error) {
		t.Helper()
		var request struct {
			Query     string         `json:"query"`
			Variables map[string]any `json:"variables"`
		}
		if r.Method != "POST" || r.URL.String() != hardcoverURL || r.Header.Get("Authorization") != "Bearer test-token" ||
			json.NewDecoder(r.Body).Decode(&request) != nil {
			t.Fatal("Invalid Hardcover request")
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(handler(request.Query, request.Variables)))}, nil
	})
	return catalog
}

func TestOnlineSearchReturnsCatalogResultsAndCachesRequests(t *testing.T) {
	requests := 0
	catalog := hardcoverFixture(t, func(query string, variables map[string]any) string {
		requests++
		if !strings.Contains(query, "PagefinSearch") || variables["query"] != "The Book & Me" || variables["page"] != float64(2) {
			t.Fatalf("unexpected search variables: %v", variables)
		}
		return `{"data":{"search":{"results":{"found":42,"hits":[{"document":{"id":"100","title":"The Book & Me","author_names":["A. Reader"],"release_year":2020,"image":{"url":"https://assets.hardcover.app/cover.jpg"}}},{"document":{"id":"102","title":"Other Book","image":{"url":"https://other.example/cover.jpg"}}}]}}}}`
	})
	for range 2 {
		res := httptest.NewRecorder()
		catalog.search(res, httptest.NewRequest("GET", "/api/online-search?q=The+Book+%26+Me&page=2", nil))
		body := res.Body.String()
		if res.Code != 200 || !strings.Contains(body, `"total":42`) || !strings.Contains(body, `"key":"100"`) ||
			!strings.Contains(body, `"cover_url":"https://assets.hardcover.app/cover.jpg"`) || strings.Contains(body, "other.example") {
			t.Fatalf("unexpected response %d: %s", res.Code, body)
		}
	}
	if requests != 1 {
		t.Fatalf("expected one Hardcover request, got %d", requests)
	}
}

func TestOnlineBookDetails(t *testing.T) {
	requests := 0
	catalog := hardcoverFixture(t, func(query string, variables map[string]any) string {
		requests++
		switch {
		case strings.Contains(query, "PagefinBook"):
			if variables["id"] != float64(100) {
				t.Fatal(variables)
			}
			return `{"data":{"books_by_pk":{"id":100,"title":"The Book","pages":240,"rating":4.25,"ratings_count":12,"description":"A synopsis.","book_series":[{"position":1,"series":{"id":42,"name":"The Series"}}],"cached_similar_book_ids":[100,101,102,101]}}}`
		case strings.Contains(query, "PagefinSummaries"):
			return `{"data":{"books":[{"id":102,"title":"Second Similar Book"},{"id":101,"title":"First Similar Book"}]}}`
		default:
			t.Fatal("unexpected Hardcover query")
			return ""
		}
	})
	catalog.detailsDir = t.TempDir()
	for visit := range 3 {
		if visit == 2 {
			restarted := hardcoverFixture(t, func(string, map[string]any) string {
				t.Fatal("saved details should survive a restart without a provider request")
				return ""
			})
			restarted.detailsDir = catalog.detailsDir
			catalog = restarted
		}
		res := httptest.NewRecorder()
		req := httptest.NewRequest("GET", "/api/online-books/100", nil)
		req.SetPathValue("id", "100")
		catalog.details(res, req)
		body := res.Body.String()
		if res.Code != 200 || !strings.Contains(body, `"pages":240`) ||
			!strings.Contains(body, `"hardcover_rating":{"average":4.25,"count":12}`) ||
			!strings.Contains(body, `"description":"A synopsis."`) ||
			!strings.Contains(body, `"series":[{"id":"42","name":"The Series","position":"1"}]`) ||
			!strings.Contains(body, `"similar":[{"key":"101","title":"First Similar Book"},{"key":"102","title":"Second Similar Book"}]`) {
			t.Fatalf("unexpected response %d: %s", res.Code, body)
		}
	}
	if requests != 2 {
		t.Fatalf("expected two Hardcover requests, got %d", requests)
	}
}

func TestSeriesListsOnlyMainNumberedBooksInOrder(t *testing.T) {
	catalog := hardcoverFixture(t, func(query string, variables map[string]any) string {
		if !strings.Contains(query, "compilation: { _eq: false }") || !strings.Contains(query, "canonical_id: { _is_null: true }") {
			t.Fatal("expected Hardcover to exclude compilations and alternate editions")
		}
		return `{"data":{"series":[{"name":"Example Series","book_series":[
			{"position":2,"book":{"id":102,"title":"Book Two"}},
			{"position":0.5,"book":{"id":99,"title":"Prequel"}},
			{"position":1.5,"book":{"id":199,"title":"Side Story"}},
			{"position":1.0,"book":{"id":101,"title":"Book One"}},
			{"position":null,"book":{"id":300,"title":"Companion"}}
		]}]}}`
	})
	req := httptest.NewRequest("GET", "/api/online-series/42", nil)
	req.SetPathValue("id", "42")
	res := httptest.NewRecorder()
	catalog.series(res, req)
	var result struct {
		Books []onlineSeriesBook `json:"books"`
	}
	if err := json.Unmarshal(res.Body.Bytes(), &result); err != nil || res.Code != 200 || len(result.Books) != 2 ||
		result.Books[0].Position != 1 || result.Books[0].Title != "Book One" ||
		result.Books[1].Position != 2 || result.Books[1].Title != "Book Two" {
		t.Fatalf("unexpected series response %d: %s", res.Code, res.Body.String())
	}
}
