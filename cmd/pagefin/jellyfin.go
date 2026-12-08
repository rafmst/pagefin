package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/url"
	"path"
	"strconv"
	"strings"
	"time"
)

type jellyfin struct {
	client *http.Client
	device string
}
type mediaItem struct {
	ID             string
	Name           string
	Type           string
	Overview       string
	ProductionYear int
	Path           string
	DateCreated    string
	Genres         []string
	ImageTags      map[string]string
	MediaSources   []struct {
		Path      string
		Container string
	}
	People []struct {
		Name string
		Type string
		Role string
	}
}
type book struct {
	ID       string   `json:"id"`
	Title    string   `json:"title"`
	Author   string   `json:"author,omitempty"`
	Overview string   `json:"overview,omitempty"`
	Format   string   `json:"format,omitempty"`
	Year     int      `json:"year,omitempty"`
	Genres   []string `json:"genres,omitempty"`
	Cover    bool     `json:"cover"`
	Added    string   `json:"added,omitempty"`
}

func (item mediaItem) book() book {
	format := strings.TrimPrefix(strings.ToLower(path.Ext(strings.ReplaceAll(item.Path, "\\", "/"))), ".")
	if format == "" && len(item.MediaSources) > 0 {
		src := item.MediaSources[0]
		format = strings.ToLower(src.Container)
		if format == "" {
			format = strings.TrimPrefix(strings.ToLower(path.Ext(src.Path)), ".")
		}
	}
	authors := []string{}
	for _, person := range item.People {
		if strings.EqualFold(person.Type, "Author") || strings.EqualFold(person.Role, "Author") || strings.EqualFold(person.Type, "Writer") {
			authors = append(authors, person.Name)
		}
	}
	return book{ID: item.ID, Title: item.Name, Author: strings.Join(authors, ", "), Overview: item.Overview, Format: format, Year: item.ProductionYear, Genres: item.Genres, Cover: item.ImageTags["Primary"] != "", Added: item.DateCreated}
}

func serverURL(value string) (string, error) {
	u, err := url.Parse(strings.TrimSpace(value))
	if err != nil || u.Hostname() == "" || (u.Scheme != "http" && u.Scheme != "https") || u.User != nil {
		return "", errors.New("Enter a Jellyfin address starting with http:// or https://.")
	}
	u.RawQuery = ""
	u.ForceQuery = false
	u.Fragment = ""
	p := strings.TrimRight(u.Path, "/")
	p = strings.TrimSuffix(strings.TrimSuffix(p, "/web/index.html"), "/web")
	u.Path = p
	u.RawPath = ""
	return u.String(), nil
}

func newJellyfin(device string) jellyfin {
	return jellyfin{device: device, client: &http.Client{
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		Transport:     &http.Transport{ResponseHeaderTimeout: 15 * time.Second, IdleConnTimeout: 60 * time.Second, MaxIdleConnsPerHost: 8},
	}}
}
func (j jellyfin) request(ctx context.Context, c connection, endpoint string, payload any, rangeHeader string) (*http.Response, error) {
	method := http.MethodGet
	var body io.Reader
	if payload != nil {
		b, err := json.Marshal(payload)
		if err != nil {
			return nil, err
		}
		body = bytes.NewReader(b)
		method = http.MethodPost
	}
	req, err := http.NewRequestWithContext(ctx, method, c.URL+endpoint, body)
	if err != nil {
		return nil, errors.New("The Jellyfin request could not be created.")
	}
	auth := fmt.Sprintf(`MediaBrowser Client="Pagefin", Device="Server", DeviceId="%s", Version="0.1.0"`, j.device)
	if c.Token != "" {
		auth += fmt.Sprintf(`, Token="%s"`, url.QueryEscape(c.Token))
	}
	req.Header.Set("Authorization", auth)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if rangeHeader != "" {
		req.Header.Set("Range", rangeHeader)
	}
	res, err := j.client.Do(req)
	if err != nil {
		return nil, errors.New("Could not reach Jellyfin from the Pagefin server. Check the address and network.")
	}
	if res.StatusCode >= 200 && res.StatusCode < 300 || res.StatusCode == http.StatusRequestedRangeNotSatisfiable && rangeHeader != "" {
		return res, nil
	}
	res.Body.Close()
	if res.StatusCode == 401 || res.StatusCode == 403 {
		return nil, errors.New("Jellyfin denied access. Check the Jellyfin credentials and library permissions.")
	}
	return nil, fmt.Errorf("Jellyfin returned HTTP %d. Check the server address and library access", res.StatusCode)
}
func readJellyfin[T any](ctx context.Context, j jellyfin, c connection, endpoint string, payload any) (T, error) {
	var value T
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	response, err := j.request(ctx, c, endpoint, payload, "")
	if err != nil {
		return value, err
	}
	defer response.Body.Close()
	if err = json.NewDecoder(io.LimitReader(response.Body, 32<<20)).Decode(&value); err != nil {
		return value, errors.New("The server did not return valid Jellyfin data.")
	}
	return value, nil
}

func (j jellyfin) connect(ctx context.Context, address, user, password string) (connection, error) {
	root, err := serverURL(address)
	if err != nil {
		return connection{}, err
	}
	c := connection{URL: root}
	info, err := readJellyfin[struct{ ID, ServerName string }](ctx, j, c, "/System/Info/Public", nil)
	if err != nil {
		return c, err
	}
	if info.ID == "" || info.ServerName == "" {
		return c, errors.New("The address did not identify a Jellyfin server.")
	}
	auth, err := readJellyfin[struct {
		AccessToken string
		User        struct{ ID string }
	}](ctx, j, c, "/Users/AuthenticateByName", map[string]string{"Username": strings.TrimSpace(user), "Pw": password})
	if err != nil {
		return c, err
	}
	if auth.AccessToken == "" || auth.User.ID == "" {
		return c, errors.New("Jellyfin did not provide an access token.")
	}
	c.Name = info.ServerName
	c.ID = info.ID
	c.Token = auth.AccessToken
	c.User = auth.User.ID
	return c, nil
}

const itemFields = "Overview,People,Genres,Path,MediaSources,DateCreated"

func (j jellyfin) books(ctx context.Context, c connection) ([]book, error) {
	output := []book{}
	seen := map[string]bool{}
	for start := 0; ; {
		query := url.Values{"userId": {c.User}, "includeItemTypes": {"Book"}, "recursive": {"true"}, "fields": {itemFields}, "startIndex": {strconv.Itoa(start)}, "limit": {"200"}, "sortBy": {"SortName"}, "enableTotalRecordCount": {"true"}}
		page, err := readJellyfin[struct {
			Items            []mediaItem
			TotalRecordCount int
		}](ctx, j, c, "/Items?"+query.Encode(), nil)
		if err != nil {
			return nil, err
		}
		before := len(seen)
		for _, item := range page.Items {
			if item.ID == "" || seen[item.ID] {
				continue
			}
			seen[item.ID] = true
			if item.Type == "Book" {
				output = append(output, item.book())
			}
		}
		start += len(page.Items)
		if len(seen) == before || page.TotalRecordCount > 0 && start >= page.TotalRecordCount || page.TotalRecordCount == 0 && len(page.Items) < 200 {
			return output, nil
		}
	}
}
func (j jellyfin) item(ctx context.Context, c connection, id string) (mediaItem, error) {
	query := url.Values{"userId": {c.User}, "fields": {itemFields}}
	item, err := readJellyfin[mediaItem](ctx, j, c, "/Items/"+id+"?"+query.Encode(), nil)
	if err != nil {
		return item, err
	}
	if item.ID == "" || item.Type != "Book" {
		return item, errors.New("This item is not a book.")
	}
	return item, nil
}

func ebookMIME(format string) string {
	switch format {
	case "epub":
		return "application/epub+zip"
	case "pdf":
		return "application/pdf"
	default:
		return "application/octet-stream"
	}
}
func attachment(title, format string) string {
	name := strings.NewReplacer("/", "-", "\\", "-", "\r", "", "\n", "").Replace(title)
	if format != "" && len(format) < 12 && !strings.ContainsAny(format, "/\\\r\n") {
		name += "." + format
	}
	return mime.FormatMediaType("attachment", map[string]string{"filename": name})
}
