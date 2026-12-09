package main

import (
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"log"
	"math"
	"mime"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"
)

type loginSession struct {
	User  string
	Until time.Time
}
type application struct {
	mu           sync.Mutex
	file         string
	db           database
	jelly        jellyfin
	online       *onlineCatalog
	sessions     map[string]loginSession
	assets       fs.FS
	passwordWork chan struct{}
}
type credentials struct {
	Username string `json:"username"`
	Password string `json:"password"`
	Invite   string `json:"invite"`
}
type connectionInput struct {
	URL           string `json:"url"`
	JellyUser     string `json:"jellyUser"`
	JellyPassword string `json:"jellyPassword"`
}
type setupInput struct {
	credentials
	connectionInput
}

func newApp(file string, assets fs.FS) (*application, error) {
	db, err := load(file)
	if err != nil {
		return nil, err
	}
	catalog := newOnlineCatalog()
	catalog.detailsDir = file + ".online-books"
	catalog.hardcoverToken = loadHardcoverToken(file)
	return &application{file: file, db: db, jelly: newJellyfin(db.Device), online: catalog, sessions: make(map[string]loginSession), assets: assets, passwordWork: make(chan struct{}, 2)}, nil
}

func jsonResponse(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(value); err != nil {
		log.Print(err)
	}
}
func problem(w http.ResponseWriter, status int, message string) {
	jsonResponse(w, status, map[string]string{"error": message})
}
func parse(w http.ResponseWriter, r *http.Request, target any) bool {
	err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 32<<10)).Decode(target)
	if err != nil {
		problem(w, 400, "Invalid request data.")
	}
	return err == nil
}
func (a *application) writeFailed(w http.ResponseWriter, err error) {
	log.Printf("save Pagefin data: %v", err)
	problem(w, 500, "Could not save Pagefin data. Check server storage.")
}

const cookieName = "pagefin_session"

func setCookie(w http.ResponseWriter, r *http.Request, value string, maxAge int) {
	http.SetCookie(w, &http.Cookie{Name: cookieName, Value: value, Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode, Secure: r.TLS != nil || r.Header.Get("X-Forwarded-Proto") == "https", MaxAge: maxAge})
}
func (a *application) signIn(w http.ResponseWriter, r *http.Request, key string) {
	until := time.Now().Add(14 * 24 * time.Hour)
	for sid, session := range a.sessions {
		if time.Now().After(session.Until) {
			delete(a.sessions, sid)
		}
	}
	sid := token(32)
	a.sessions[sid] = loginSession{key, until}
	setCookie(w, r, sid, int(time.Until(until).Seconds()))
}
func (a *application) current(r *http.Request) (string, account) {
	cookie, err := r.Cookie(cookieName)
	if err != nil {
		return "", account{}
	}
	session := a.sessions[cookie.Value]
	if session.Until.Before(time.Now()) {
		return "", account{}
	}
	return session.User, a.db.Users[session.User]
}
func profile(user account, server connection) map[string]any {
	return map[string]any{"username": user.Name, "admin": user.Admin, "serverName": server.Name, "serverUrl": server.URL}
}
func (a *application) state(w http.ResponseWriter, r *http.Request) {
	a.mu.Lock()
	defer a.mu.Unlock()
	_, user := a.current(r)
	result := map[string]any{"configured": len(a.db.Users) > 0}
	if user.Name != "" {
		result["user"] = profile(user, a.db.Server)
	}
	jsonResponse(w, 200, result)
}

func (a *application) credentialHandler(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		select {
		case a.passwordWork <- struct{}{}:
			defer func() { <-a.passwordWork }()
		default:
			problem(w, 429, "Too many requests. Try again shortly.")
			return
		}
		next(w, r)
	}
}
func (a *application) setup(w http.ResponseWriter, r *http.Request) {
	var input setupInput
	if !parse(w, r, &input) {
		return
	}
	a.mu.Lock()
	configured := len(a.db.Users) > 0
	a.mu.Unlock()
	if configured {
		problem(w, 409, "Pagefin is already configured.")
		return
	}
	user, err := makeAccount(input.Username, input.Password, true)
	if err != nil {
		problem(w, 400, err.Error())
		return
	}
	c, err := a.jelly.connect(r.Context(), input.URL, input.JellyUser, input.JellyPassword)
	if err != nil {
		problem(w, 502, err.Error())
		return
	}
	key := strings.ToLower(user.Name)
	a.mu.Lock()
	defer a.mu.Unlock()
	if len(a.db.Users) > 0 {
		problem(w, 409, "Pagefin is already configured.")
		return
	}
	err = a.update(func(db *database) error { db.Server = c; db.Users[key] = user; return nil })
	if err != nil {
		a.writeFailed(w, err)
		return
	}
	a.signIn(w, r, key)
	jsonResponse(w, 201, profile(user, c))
}
func (a *application) login(w http.ResponseWriter, r *http.Request) {
	var input credentials
	if !parse(w, r, &input) {
		return
	}
	key := strings.ToLower(strings.TrimSpace(input.Username))
	a.mu.Lock()
	user := a.db.Users[key]
	a.mu.Unlock()
	if len(input.Password) > 256 || !user.matches(input.Password) {
		problem(w, 401, "That username or password is incorrect.")
		return
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	a.signIn(w, r, key)
	jsonResponse(w, 200, profile(user, a.db.Server))
}
func (a *application) logout(w http.ResponseWriter, r *http.Request) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if cookie, err := r.Cookie(cookieName); err == nil {
		delete(a.sessions, cookie.Value)
	}
	setCookie(w, r, "", -1)
	w.WriteHeader(204)
}
func (a *application) register(w http.ResponseWriter, r *http.Request) {
	var input credentials
	if !parse(w, r, &input) {
		return
	}
	code := strings.TrimSpace(input.Invite)
	a.mu.Lock()
	valid := a.db.Invites[code].After(time.Now())
	a.mu.Unlock()
	if !valid {
		problem(w, 400, "That invite code is invalid or expired.")
		return
	}
	user, err := makeAccount(input.Username, input.Password, false)
	if err != nil {
		problem(w, 400, err.Error())
		return
	}
	key := strings.ToLower(user.Name)
	a.mu.Lock()
	defer a.mu.Unlock()
	if !a.db.Invites[code].After(time.Now()) {
		problem(w, 400, "That invite code is invalid or expired.")
		return
	}
	if _, exists := a.db.Users[key]; exists {
		problem(w, 409, "That username is already in use.")
		return
	}
	err = a.update(func(db *database) error { db.Users[key] = user; delete(db.Invites, code); return nil })
	if err != nil {
		a.writeFailed(w, err)
		return
	}
	a.signIn(w, r, key)
	jsonResponse(w, 201, profile(user, a.db.Server))
}
func (a *application) invite(w http.ResponseWriter, r *http.Request) {
	a.mu.Lock()
	defer a.mu.Unlock()
	_, user := a.current(r)
	if !user.Admin {
		problem(w, 403, "Only the Pagefin administrator can invite a reader.")
		return
	}
	code := token(18)
	now := time.Now()
	err := a.update(func(db *database) error {
		for key, expiry := range db.Invites {
			if expiry.Before(now) {
				delete(db.Invites, key)
			}
		}
		db.Invites[code] = now.Add(24 * time.Hour)
		return nil
	})
	if err != nil {
		a.writeFailed(w, err)
		return
	}
	jsonResponse(w, 201, map[string]string{"code": code})
}
func (a *application) changeServer(w http.ResponseWriter, r *http.Request) {
	a.mu.Lock()
	_, user := a.current(r)
	a.mu.Unlock()
	if !user.Admin {
		problem(w, 403, "Only the Pagefin administrator can configure Jellyfin.")
		return
	}
	var input connectionInput
	if !parse(w, r, &input) {
		return
	}
	c, err := a.jelly.connect(r.Context(), input.URL, input.JellyUser, input.JellyPassword)
	if err != nil {
		problem(w, 502, err.Error())
		return
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	if err = a.update(func(db *database) error { db.Server = c; return nil }); err != nil {
		a.writeFailed(w, err)
		return
	}
	jsonResponse(w, 200, profile(user, c))
}

type readerHandler func(http.ResponseWriter, *http.Request, string, account, connection)

func (a *application) reader(handle readerHandler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		a.mu.Lock()
		key, user := a.current(r)
		c := a.db.Server
		a.mu.Unlock()
		if key == "" {
			problem(w, 401, "Sign in to Pagefin first.")
			return
		}
		handle(w, r, key, user, c)
	}
}

func (a *application) listBooks(w http.ResponseWriter, r *http.Request, _ string, _ account, c connection) {
	books, err := a.jelly.books(r.Context(), c)
	if err != nil {
		problem(w, 502, err.Error())
		return
	}
	jsonResponse(w, 200, books)
}
func (a *application) listProgress(w http.ResponseWriter, _ *http.Request, _ string, user account, c connection) {
	result := make(map[string]progress)
	for key, p := range user.Progress {
		if id, ok := strings.CutPrefix(key, c.ID+":"); ok {
			result[id] = p
		}
	}
	jsonResponse(w, 200, result)
}

func (a *application) getReaderPreferences(w http.ResponseWriter, _ *http.Request, _ string, user account, _ connection) {
	jsonResponse(w, http.StatusOK, user.ReaderPreferences)
}

func (a *application) putReaderPreferences(w http.ResponseWriter, r *http.Request, key string, user account, _ connection) {
	var input struct {
		Username string `json:"username"`
		readerPreferences
	}
	if !parse(w, r, &input) {
		return
	}
	if input.Username != user.Name {
		problem(w, http.StatusConflict, "The active Pagefin account changed.")
		return
	}
	preferences := input.readerPreferences
	switch preferences.Font {
	case "literata", "bookerly", "baskerville", "lora", "merriweather", "newsreader", "crimson", "atkinson", "inter", "mono":
	default:
		problem(w, http.StatusBadRequest, "Invalid reader font.")
		return
	}
	if preferences.Size < 12 || preferences.Size > 32 || preferences.Zoom < 75 || preferences.Zoom > 200 ||
		(preferences.Mode != "light" && preferences.Mode != "sepia" && preferences.Mode != "dark") {
		problem(w, http.StatusBadRequest, "Invalid reader settings.")
		return
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	if err := a.update(func(db *database) error {
		user := db.Users[key]
		user.ReaderPreferences = &preferences
		db.Users[key] = user
		return nil
	}); err != nil {
		a.writeFailed(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

var itemID = regexp.MustCompile(`^[a-zA-Z0-9-]{1,80}$`)

func (a *application) putProgress(w http.ResponseWriter, r *http.Request, key string, _ account, c connection) {
	id := r.PathValue("id")
	var p progress
	if !parse(w, r, &p) {
		return
	}
	if !itemID.MatchString(id) || p.Percent < 0 || p.Percent > 100 || len(p.Position) > 4096 || (p.Status != "unread" && p.Status != "reading" && p.Status != "read") {
		problem(w, 400, "Invalid book progress.")
		return
	}
	if p.TotalPages < 0 || p.TotalPages > 2147483647 || p.PagesRead < 0 || p.PagesRead > p.TotalPages {
		problem(w, 400, "Invalid page progress.")
		return
	}
	p.Updated = time.Now().UTC()
	if p.TotalPages > 0 && p.Status == "reading" {
		if p.PagesRead == p.TotalPages {
			p.Status = "read"
		} else {
			p.Percent = min(99, int((int64(p.PagesRead)*100+int64(p.TotalPages)/2)/int64(p.TotalPages)))
		}
	}
	if p.Status == "read" {
		p.Percent = 100
		p.PagesRead = p.TotalPages
	}
	if p.Status == "unread" {
		p.Percent = 0
		p.PagesRead = 0
		p.TotalPages = 0
		p.Position = ""
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.db.Server.ID != c.ID {
		problem(w, 409, "The Jellyfin connection changed. Reload your library.")
		return
	}
	err := a.update(func(db *database) error {
		user := db.Users[key]
		if user.Progress == nil {
			return errors.New("reader progress is unavailable")
		}
		bookKey := c.ID + ":" + id
		p.Rating = user.Progress[bookKey].Rating
		if p.Status == "unread" && p.Rating == 0 {
			delete(user.Progress, bookKey)
		} else {
			user.Progress[bookKey] = p
		}
		return nil
	})
	if err != nil {
		a.writeFailed(w, err)
		return
	}
	jsonResponse(w, 200, p)
}
func (a *application) putRating(w http.ResponseWriter, r *http.Request, key string, _ account, c connection) {
	id := r.PathValue("id")
	var input struct {
		Rating *float64 `json:"rating"`
	}
	if !parse(w, r, &input) {
		return
	}
	if !itemID.MatchString(id) || input.Rating == nil || *input.Rating < 0 || *input.Rating > 5 ||
		math.Trunc(*input.Rating*4) != *input.Rating*4 {
		problem(w, 400, "Choose a rating from 0.25 to 5 stars in quarter-star steps, or clear your rating.")
		return
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.db.Server.ID != c.ID {
		problem(w, 409, "The Jellyfin connection changed. Reload your library.")
		return
	}
	var saved progress
	err := a.update(func(db *database) error {
		user := db.Users[key]
		bookKey := c.ID + ":" + id
		saved = user.Progress[bookKey]
		if saved.Status == "" {
			saved.Status = "unread"
		}
		saved.Rating = *input.Rating
		if saved.Status == "unread" && saved.Rating == 0 {
			delete(user.Progress, bookKey)
		} else {
			user.Progress[bookKey] = saved
		}
		return nil
	})
	if err != nil {
		a.writeFailed(w, err)
		return
	}
	jsonResponse(w, 200, saved)
}
func (a *application) media(w http.ResponseWriter, r *http.Request, _ string, _ account, c connection) {
	id := r.PathValue("id")
	if !itemID.MatchString(id) {
		problem(w, 404, "Book not found.")
		return
	}
	item, err := a.jelly.item(r.Context(), c, id)
	if err != nil {
		problem(w, 502, err.Error())
		return
	}
	format := item.book().Format
	cover := r.PathValue("kind") == "cover"
	endpoint := "/Items/" + id + "/Download"
	if cover {
		endpoint = "/Items/" + id + "/Images/Primary?maxWidth=480&quality=85"
	}
	ctx := r.Context()
	response, err := a.jelly.request(ctx, c, endpoint, nil, r.Header.Get("Range"))
	if err != nil {
		problem(w, 502, err.Error())
		return
	}
	defer response.Body.Close()
	if cover {
		contentType, _, _ := mime.ParseMediaType(response.Header.Get("Content-Type"))
		switch contentType {
		case "image/png", "image/jpeg", "image/gif", "image/webp", "image/avif":
			w.Header().Set("Content-Type", contentType)
		default:
			problem(w, 502, "Jellyfin returned an unsupported cover image.")
			return
		}
		w.Header().Set("Cache-Control", "private, max-age=300")
	} else {
		w.Header().Set("Content-Type", ebookMIME(format))
		w.Header().Set("Content-Disposition", attachment(item.Name, format))
	}
	if r.PathValue("kind") == "file" && format == "" {
		w.Header().Set("Content-Type", "application/octet-stream")
	}
	for _, key := range []string{"Content-Length", "Content-Range", "Accept-Ranges"} {
		if value := response.Header.Get(key); value != "" {
			w.Header().Set(key, value)
		}
	}
	w.WriteHeader(response.StatusCode)
	if _, err = io.Copy(w, response.Body); err != nil && ctx.Err() == nil {
		log.Printf("stream book %s: %v", id, err)
	}
}

func (a *application) routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/state", a.state)
	mux.HandleFunc("POST /api/setup", a.credentialHandler(a.setup))
	mux.HandleFunc("POST /api/login", a.credentialHandler(a.login))
	mux.HandleFunc("POST /api/register", a.credentialHandler(a.register))
	mux.HandleFunc("POST /api/logout", a.logout)
	mux.HandleFunc("POST /api/invites", a.invite)
	mux.HandleFunc("PUT /api/server", a.changeServer)
	mux.HandleFunc("GET /api/books", a.reader(a.listBooks))
	mux.HandleFunc("GET /api/online-search", a.reader(func(w http.ResponseWriter, r *http.Request, _ string, _ account, _ connection) {
		a.online.search(w, r)
	}))
	mux.HandleFunc("GET /api/online-books/{id}", a.reader(func(w http.ResponseWriter, r *http.Request, _ string, _ account, _ connection) {
		a.online.details(w, r)
	}))
	mux.HandleFunc("GET /api/online-series/{id}", a.reader(func(w http.ResponseWriter, r *http.Request, _ string, _ account, _ connection) {
		a.online.series(w, r)
	}))
	mux.HandleFunc("GET /api/reader-preferences", a.reader(a.getReaderPreferences))
	mux.HandleFunc("PUT /api/reader-preferences", a.reader(a.putReaderPreferences))
	mux.HandleFunc("GET /api/progress", a.reader(a.listProgress))
	mux.HandleFunc("PUT /api/progress/{id}", a.reader(a.putProgress))
	mux.HandleFunc("PUT /api/ratings/{id}", a.reader(a.putRating))
	mux.HandleFunc("GET /api/books/{id}/{kind}", a.reader(func(w http.ResponseWriter, r *http.Request, key string, user account, c connection) {
		if kind := r.PathValue("kind"); kind != "file" && kind != "cover" {
			problem(w, 404, "Unknown book resource.")
			return
		}
		a.media(w, r, key, user, c)
	}))
	mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) { problem(w, 404, "Unknown API endpoint.") })
	mux.Handle("/", http.FileServer(http.FS(a.assets)))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "same-origin")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline' blob: data:; img-src 'self' blob: data: https://assets.hardcover.app https://archive.org https://*.archive.org; font-src 'self' blob: data:; frame-src 'self' blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'self'")
		if strings.HasPrefix(r.URL.Path, "/api/") {
			w.Header().Set("Cache-Control", "no-store")
			if r.Method != "GET" && r.Method != "HEAD" {
				content, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
				if content != "application/json" || r.Header.Get("Sec-Fetch-Site") == "cross-site" {
					problem(w, 403, "Use the Pagefin interface to make this change.")
					return
				}
			}
		}
		mux.ServeHTTP(w, r)
	})
}
