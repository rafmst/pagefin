package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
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
