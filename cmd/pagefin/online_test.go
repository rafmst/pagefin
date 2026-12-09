package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
)

type onlineTransport func(*http.Request) (*http.Response, error)

func (f onlineTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestOnlineSearchReturnsCatalogResultsAndCachesRequests(t *testing.T) {
	catalog := newOnlineCatalog()
	requests := 0
	catalog.client.Transport = onlineTransport(func(r *http.Request) (*http.Response, error) {
		requests++
		if r.URL.Host != "openlibrary.org" || r.URL.Path != "/search.json" || r.URL.Query().Get("q") != "The Book & Me" || r.URL.Query().Get("page") != "2" {
			t.Fatalf("unexpected provider request: %s", r.URL)
		}
		if r.Header.Get("Authorization") != "" || r.Header.Get("Cookie") != "" {
			t.Fatal("private credentials sent upstream")
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"numFound":42,"docs":[{"key":"/works/OL100W","title":"The Book & Me","author_name":["A. Reader"],"first_publish_year":2020,"cover_i":52},{"key":"OL102W","title":"Other Book"},{"key":"//other.example","title":"Invalid link"}]}`))}, nil
	})
	for range 2 {
		res := httptest.NewRecorder()
		catalog.search(res, httptest.NewRequest("GET", "/api/online-search?q=The+Book+%26+Me&page=2", nil))
		body := res.Body.String()
		if res.Code != 200 || !strings.Contains(body, `"total":42`) || !strings.Contains(body, `"key":"OL100W"`) || !strings.Contains(body, `"key":"OL102W"`) || strings.Contains(body, "other.example") {
			t.Fatalf("unexpected response %d: %s", res.Code, body)
		}
	}
	if requests != 1 {
		t.Fatalf("internal cache issued %d provider requests", requests)
	}
}

func TestOnlineBookDetails(t *testing.T) {
	folder := t.TempDir()
	catalog := newOnlineCatalog()
	catalog.detailsDir = folder
	var requests atomic.Int32
	catalog.client.Transport = onlineTransport(func(r *http.Request) (*http.Response, error) {
		requests.Add(1)
		var payload string
		switch r.URL.Path {
		case "/search.json":
			if strings.Contains(r.URL.Query().Get("q"), `subject:"Magic"`) {
				payload = `{"docs":[{"key":"OL100W","title":"The Book"},{"key":"OL101W","title":"Another Book"}]}`
				break
			}
			if r.URL.Query().Get("q") != `key:"/works/OL100W"` || !strings.Contains(r.URL.Query().Get("fields"), "number_of_pages_median") {
				t.Fatalf("unexpected work lookup: %s", r.URL)
			}
			payload = `{"docs":[{"key":"/works/OL100W","title":"The Book","author_name":["A. Reader"],"cover_i":52,"number_of_pages_median":240}]}`
		case "/works/OL100W.json":
			payload = `{"description":{"value":"A synopsis."},"subjects":["Magic"],"series":[{"series":{"key":"/series/OL42L"},"position":"1"}]}`
		case "/series/OL42L.json":
			payload = `{"name":"The Series"}`
		case "/works/OL100W/ratings.json":
			payload = `{"summary":{"average":4.25,"count":12}}`
		default:
			t.Fatalf("unexpected provider request: %s", r.URL)
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(payload))}, nil
	})
	for visit := range 3 {
		if visit == 2 {
			catalog = newOnlineCatalog()
			catalog.detailsDir = folder
			catalog.client.Transport = onlineTransport(func(*http.Request) (*http.Response, error) {
				t.Fatal("saved details should survive a restart without a provider request")
				return nil, nil
			})
		}
		res := httptest.NewRecorder()
		req := httptest.NewRequest("GET", "/api/online-books/OL100W", nil)
		req.SetPathValue("id", "OL100W")
		catalog.details(res, req)
		body := res.Body.String()
		if res.Code != 200 || !strings.Contains(body, `"number_of_pages_median":240`) ||
			!strings.Contains(body, `"rating":{"average":4.25,"count":12}`) ||
			!strings.Contains(body, `"description":"A synopsis."`) ||
			!strings.Contains(body, `"series":[{"id":"OL42L","name":"The Series","position":"1"}]`) ||
			!strings.Contains(body, `"similar":[{"key":"OL101W","title":"Another Book"}]`) {
			t.Fatalf("unexpected response %d: %s", res.Code, body)
		}
	}
	if requests.Load() != 5 {
		t.Fatalf("expected cached details, got %d provider requests", requests.Load())
	}
}
