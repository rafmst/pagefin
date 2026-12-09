package main

import (
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"time"
)

type progress struct {
	Rating     int       `json:"rating,omitempty"`
	Status     string    `json:"status"`
	Percent    int       `json:"percent"`
	PagesRead  int       `json:"pagesRead,omitempty"`
	TotalPages int       `json:"totalPages,omitempty"`
	Position   string    `json:"position,omitempty"`
	Updated    time.Time `json:"updated"`
}
type readerPreferences struct {
	Font string `json:"font"`
	Size int    `json:"size"`
	Mode string `json:"mode"`
	Zoom int    `json:"zoom"`
}

type account struct {
	Name              string
	Salt              string
	Digest            string
	Admin             bool
	Progress          map[string]progress
	ReaderPreferences *readerPreferences `json:",omitempty"`
}
type connection struct {
	URL   string
	Name  string
	ID    string
	User  string
	Token string
}
type database struct {
	Device  string
	Server  connection
	Users   map[string]account
	Invites map[string]time.Time
}

func token(bytes int) string {
	raw := make([]byte, bytes)
	rand.Read(raw)
	return base64.RawURLEncoding.EncodeToString(raw)
}

func digest(password, salt string) string {
	key, err := pbkdf2.Key(sha256.New, password, []byte(salt), 600000, 32)
	if err != nil {
		panic(err)
	}
	return base64.RawStdEncoding.EncodeToString(key)
}

func (a account) matches(password string) bool {
	return subtle.ConstantTimeCompare([]byte(a.Digest), []byte(digest(password, a.Salt))) == 1
}

func makeAccount(name, password string, admin bool) (account, error) {
	name = strings.TrimSpace(name)
	if len(name) < 2 || len(name) > 48 || strings.ContainsAny(name, "\r\n\t") {
		return account{}, errors.New("Enter a username of 2 to 48 characters.")
	}
	if len(password) < 10 || len(password) > 256 {
		return account{}, errors.New("Use a password of 10 to 256 characters.")
	}
	salt := token(24)
	return account{Name: name, Salt: salt, Digest: digest(password, salt), Admin: admin, Progress: make(map[string]progress)}, nil
}

func load(file string) (database, error) {
	db := database{Device: token(18), Users: make(map[string]account), Invites: make(map[string]time.Time)}
	content, err := os.ReadFile(file)
	if errors.Is(err, os.ErrNotExist) {
		return db, nil
	}
	if err != nil {
		return db, err
	}
	err = json.Unmarshal(content, &db)
	return db, err
}

// update holds the application lock while saving a candidate copy. Failed writes leave the active state intact.
func (a *application) update(edit func(*database) error) error {
	data, err := json.Marshal(a.db)
	if err != nil {
		return err
	}
	var next database
	if err = json.Unmarshal(data, &next); err != nil {
		return err
	}
	if err = edit(&next); err != nil {
		return err
	}
	data, err = json.Marshal(next)
	if err != nil {
		return err
	}
	if err = writePagefinFile(a.file, data); err != nil {
		return err
	}
	a.db = next
	return nil
}

func writePagefinFile(file string, data []byte) error {
	folder := filepath.Dir(file)
	if err := os.MkdirAll(folder, 0700); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(folder, ".pagefin-")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	_, err = tmp.Write(data)
	if err == nil {
		err = tmp.Sync()
	}
	closeErr := tmp.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	if err = os.Rename(tmp.Name(), file); err != nil {
		return err
	}
	return nil
}
