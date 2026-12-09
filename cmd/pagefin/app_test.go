package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

func TestHouseholdReadingProgress(t *testing.T) {
	jellyfin := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/System/Info/Public":
			w.Write([]byte(`{"Id":"shelf-1","ServerName":"Home Jellyfin"}`))
		case "/Users/AuthenticateByName":
			w.Write([]byte(`{"AccessToken":"private-token","User":{"Id":"jelly-user"}}`))
		case "/Items":
			if r.URL.Query().Get("includeItemTypes") != "Book" || !strings.Contains(r.Header.Get("Authorization"), "private-token") {
				t.Error("catalog query did not authenticate and restrict results to books")
			}
			w.Write([]byte(`{"Items":[{"Id":"book-1","Name":"A Book","Type":"Book","Path":"/books/a.epub"}],"TotalRecordCount":1}`))
		case "/Items/book-1":
			w.Write([]byte(`{"Id":"book-1","Name":"A Book","Type":"Book","Path":"/books/a.epub"}`))
		case "/Items/book-1/Download":
			w.Write([]byte("epub bytes"))
		default:
			http.NotFound(w, r)
		}
	}))
	defer jellyfin.Close()
	file := t.TempDir() + "/data.json"
	app, err := newApp(file, os.DirFS("."))
	if err != nil {
		t.Fatal(err)
	}
	host := httptest.NewServer(app.routes())
	defer host.Close()
	client := func() *http.Client { jar, _ := cookiejar.New(nil); return &http.Client{Jar: jar} }
	alice, bob := client(), client()
	call := func(c *http.Client, method, path string, body any, code int) string {
		t.Helper()
		payload, _ := json.Marshal(body)
		req, _ := http.NewRequest(method, host.URL+path, bytes.NewReader(payload))
		req.Header.Set("Content-Type", "application/json")
		res, err := c.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		buf := new(bytes.Buffer)
		buf.ReadFrom(res.Body)
		if res.StatusCode != code {
			t.Fatalf("%s %s: %d %s", method, path, res.StatusCode, buf)
		}
		return buf.String()
	}
	call(alice, "GET", "/api/books", nil, 401)
	setup := map[string]string{"url": jellyfin.URL, "jellyUser": "reader", "jellyPassword": "pw", "username": "Alice", "password": "a long password"}
	call(alice, "POST", "/api/setup", setup, 201)
	preferences := map[string]any{"username": "Alice", "font": "lora", "size": 23, "mode": "dark", "zoom": 125}
	call(alice, "PUT", "/api/reader-preferences", preferences, 204)
	if got := call(alice, "GET", "/api/reader-preferences", nil, 200); !strings.Contains(got, `"size":23`) {
		t.Fatal(got)
	}
	call(bob, "POST", "/api/setup", setup, 409)
	books := call(alice, "GET", "/api/books", nil, 200)
	if !strings.Contains(books, "A Book") || strings.Contains(books, "private-token") {
		t.Fatal(books)
	}
	if got := call(alice, "GET", "/api/books/book-1/file", nil, 200); got != "epub bytes" {
		t.Fatal(got)
	}
	call(alice, "PUT", "/api/ratings/book-1", map[string]int{"rating": 6}, 400)
	call(alice, "PUT", "/api/ratings/book-1", map[string]int{"rating": 4}, 200)
	call(alice, "PUT", "/api/progress/book-1", map[string]any{"status": "unread", "percent": 0}, 200)
	if got := call(alice, "GET", "/api/progress", nil, 200); !strings.Contains(got, `"rating":4`) {
		t.Fatal(got)
	}
	call(alice, "PUT", "/api/progress/book-1", map[string]any{"status": "reading", "percent": 42, "position": "epubcfi(/6/2)"}, 200)
	call(alice, "PUT", "/api/ratings/book-1", map[string]float64{"rating": 4.7}, 400)
	if got := call(alice, "PUT", "/api/ratings/book-1", map[string]float64{"rating": 0.25}, 200); !strings.Contains(got, `"rating":0.25`) {
		t.Fatal(got)
	}
	call(alice, "PUT", "/api/ratings/book-1", map[string]float64{"rating": 4.75}, 200)
	var invite map[string]string
	json.Unmarshal([]byte(call(alice, "POST", "/api/invites", nil, 201)), &invite)
	registration := map[string]string{"username": "Bob", "password": "another long password", "invite": invite["code"]}
	call(bob, "POST", "/api/register", registration, 201)
	call(client(), "POST", "/api/register", registration, 400)
	call(bob, "PUT", "/api/reader-preferences", preferences, 409)
	if got := call(bob, "GET", "/api/reader-preferences", nil, 200); strings.TrimSpace(got) != "null" {
		t.Fatal("reader preferences leaked between accounts")
	}
	if got := call(bob, "GET", "/api/progress", nil, 200); strings.Contains(got, "book-1") {
		t.Fatal(got)
	}
	restarted, err := newApp(file, os.DirFS("."))
	if err != nil {
		t.Fatal(err)
	}
	for _, u := range restarted.db.Users {
		if u.Name == "Alice" {
			if u.ReaderPreferences == nil || u.ReaderPreferences.Font != "lora" || u.ReaderPreferences.Size != 23 ||
				u.ReaderPreferences.Mode != "dark" || u.ReaderPreferences.Zoom != 125 {
				t.Fatal("reader preferences did not persist")
			}
			if u.Progress["shelf-1:book-1"].Percent != 42 || u.Progress["shelf-1:book-1"].Rating != 4.75 {
				t.Fatal("bookmark or rating did not persist")
			}
			return
		}
	}
	t.Fatal("Alice did not persist")
}
