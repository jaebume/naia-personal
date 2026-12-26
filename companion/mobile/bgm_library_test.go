package main

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// Deliver another request before the original POST body becomes available.
type delayedSongRequest struct {
	io.Reader
	beforeRead func()
}

func (d *delayedSongRequest) Read(p []byte) (int, error) {
	if fn := d.beforeRead; fn != nil {
		d.beforeRead = nil
		fn()
	}
	return d.Reader.Read(p)
}

func TestMusicFolderAndRange(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("USERPROFILE", dir)
	base := filepath.Join(dir, "naia-adk", "naia-settings", "bgm-musics")
	if err := os.MkdirAll(filepath.Join(base, "sub"), 0700); err != nil {
		t.Fatal(err)
	}
	sample := append([]byte("ID3\x04"), bytes.Repeat([]byte("abc"), 200)...)
	put := func(name string, b []byte) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(base, name), b, 0600); err != nil {
			t.Fatal(err)
		}
	}
	put("눈 오는 날.MP3", sample)
	put("sub/invisible.mp3", sample)
	put("other.txt", sample)
	put(".temp.mp3", sample)
	put("fake.mp3", bytes.Repeat([]byte("notmusic"), 30))
	put("lounge.mp3", sample)
	put("hardlink.mp3", sample)
	if err := os.Link(filepath.Join(base, "hardlink.mp3"), filepath.Join(dir, "other")); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	p := peer{"user", "ok", "phone"}
	caller := p
	g := &gate{host: "test.local", owner: p.Owner, phone: device{Peer: p}, token: "auth", session: ctx, cancel: cancel, idle: time.Now().Add(time.Minute), absolute: time.Now().Add(time.Hour), who: func(context.Context, string) peer { return caller }}
	call := func(path, body string, c *http.Cookie, origin, auth, rg string, want int) *httptest.ResponseRecorder {
		t.Helper()
		method := "POST"
		if body == "" {
			method = "GET"
		}
		r := httptest.NewRequest(method, "https://test.local"+path, strings.NewReader(body))
		if c != nil {
			r.AddCookie(c)
		}
		if auth != "" {
			r.Header.Set("Authorization", "Bearer "+auth)
		}
		if origin != "" {
			r.Header.Set("Origin", origin)
		}
		if rg != "" {
			r.Header.Set("Range", rg)
		}
		r.Header.Set("X-Naia", "1")
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		g.ServeHTTP(w, r)
		if w.Code != want || w.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("%s returned %d, need %d", path, w.Code, want)
		}
		return w
	}
	origin := "https://test.local"
	getList := func(count int) []pcSong {
		t.Helper()
		w := call("/bgm-library", "{}", nil, origin, g.token, "", 200)
		var v struct{ Tracks []pcSong }
		if json.Unmarshal(w.Body.Bytes(), &v) != nil || len(v.Tracks) != count || strings.Contains(w.Body.String(), dir) {
			t.Fatalf("wrong list: %s", w.Body.String())
		}
		return v.Tracks
	}
	call("/bgm-library", "{}", nil, origin, "", "", 401)
	call("/bgm-library", `{"file":"other.txt"}`, nil, origin, "auth", "", 400)
	call("/bgm-prepare", `{"track":"../sub"}`, nil, origin, "auth", "", 400)
	call("/bgm-prepare", `{"track":"pc-`+strings.Repeat("a", 64)+`"}`, nil, origin, "auth", "", 409)
	song := getList(1)[0]
	if song.Title != "눈 오는 날" || len(song.ID) != 67 {
		t.Fatal(song.Title)
	}
	put("second.mp3", sample)
	both := getList(2)
	if len(g.library.tracks) != 2 {
		t.Fatal("expected session-local index")
	}
	other := both[0]
	if other.ID == song.ID {
		other = both[1]
	}
	otherReq := `{"track":"` + other.ID + `"}`
	req := `{"track":"` + song.ID + `"}`
	grant := func() *http.Cookie {
		w := call("/bgm-prepare", req, nil, origin, "auth", "", 200)
		cookies := w.Result().Cookies()
		if len(cookies) != 1 || !cookies[0].Secure || !cookies[0].HttpOnly || cookies[0].Path != musicPath || cookies[0].SameSite != http.SameSiteStrictMode {
			t.Fatal("invalid cookie scope")
		}
		return cookies[0]
	}
	stream := musicPath + song.ID
	old := grant()
	c := grant()
	call(stream, "", nil, "", "auth", "", 403)
	call(stream, "", old, "", "", "", 403)
	call(stream, "", c, "https://external.invalid", "", "", 403)
	call(stream+"0", "", c, "", "", "", 403)
	call("/bgm-library", "{}", c, origin, "", "", 401)
	caller.ID = "no"
	call(stream, "", c, "", "", "", 403)
	caller = p
	call(stream, "", c, "", "", "bytes=0-1,3-4", 416)
	w := call(stream, "", c, "", "", "bytes=35-81", 206)
	if !bytes.Equal(w.Body.Bytes(), sample[35:82]) || w.Header().Get("Content-Type") != "audio/mpeg" || w.Header().Get("Content-Range") != "bytes 35-81/604" {
		t.Fatal("range mismatch")
	}
	call("/bgm-stop", req, nil, origin, "", "", 401)
	call("/bgm-stop", req, nil, origin, "wrong", "", 401)
	call("/bgm-stop", req, nil, "https://other.invalid", "auth", "", 403)
	caller.ID = "no"
	call("/bgm-stop", req, nil, origin, "auth", "", 403)
	caller = p
	call("/bgm-stop", otherReq, nil, origin, "auth", "", 200)
	call(stream, "", c, "", "", "bytes=1-2", 206)
	beforeStop := g.idle
	call("/bgm-stop", req, nil, origin, "auth", "", 200)
	if g.idle != beforeStop || g.music.key != "" {
		t.Fatal("stop retained grant or extended idle timeout")
	}
	call(stream, "", c, "", "", "", 403)
	call("/bgm-stop", req, nil, origin, "auth", "", 200)
	// A slower first preparation must not set a cookie for its obsolete choice.
	late := httptest.NewRequest("POST", "https://test.local/bgm-prepare", &delayedSongRequest{
		Reader: strings.NewReader(otherReq), beforeRead: func() { c = grant() },
	})
	late.Header.Set("Content-Type", "application/json")
	late.Header.Set("Origin", origin)
	late.Header.Set("Authorization", "Bearer auth")
	late.Header.Set("X-Naia", "1")
	delayed := httptest.NewRecorder()
	g.ServeHTTP(delayed, late)
	if delayed.Code != 409 || delayed.Header().Get("Set-Cookie") != "" {
		t.Fatal("obsolete preparation published a cookie")
	}
	call(stream, "", c, "", "", "bytes=1-2", 206)
	g.idle = time.Now().Add(-time.Minute)
	call(stream, "", c, "", "", "", 403)
	g.idle = time.Now().Add(time.Minute)
	put("눈 오는 날.MP3", append(sample, 1))
	call(stream, "", c, "", "", "", 409)
	call("/bgm-prepare", req, nil, origin, "auth", "", 409)
	g.end()
	call(stream, "", c, "", "", "", 403)
	if g.library.tracks != nil || g.library.pending != "" || g.music.key != "" {
		t.Fatal("session ended without clearing library state")
	}
	g.session, g.cancel = context.WithCancel(context.Background())
	defer g.cancel()
	g.token = "new"
	call("/bgm-prepare", otherReq, nil, origin, "new", "", 409)
	getList(2)
	call("/bgm-prepare", otherReq, nil, origin, "new", "", 200)
}
