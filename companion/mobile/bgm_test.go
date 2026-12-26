package main

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func bgmTestRequest(t *testing.T, id, method, auth, caller, origin string, body obj) *httptest.ResponseRecorder {
	t.Helper()
	p := peer{"owner", "registered", "phone"}
	g := gate{
		host: "private.test", owner: p.Owner, phone: device{Peer: p}, token: "demo-token",
		session: context.Background(), idle: time.Now().Add(time.Minute), absolute: time.Now().Add(time.Hour),
		who: func(context.Context, string) peer { return peer{"owner", caller, "phone"} },
	}
	if auth == "expired" {
		g.idle = time.Now().Add(-time.Second)
		auth = "demo-token"
	}
	if body == nil {
		body = obj{"track": id}
	}
	b, _ := json.Marshal(body)
	r := httptest.NewRequest(method, "https://private.test/bgm", bytes.NewReader(b))
	r.Header.Set("Content-Type", "application/json")
	r.Header.Set("Origin", origin)
	r.Header.Set("X-Naia", "1")
	if auth != "" {
		r.Header.Set("Authorization", "Bearer "+auth)
	}
	w := httptest.NewRecorder()
	g.ServeHTTP(w, r)
	if w.Header().Get("Cache-Control") != "no-store" {
		t.Fatal("missing no-store")
	}
	return w
}

func TestBGMGate(t *testing.T) {
	home := t.TempDir()
	t.Setenv("USERPROFILE", home)
	dir := filepath.Join(home, "naia-adk", "naia-settings", "bgm-musics")
	if err := os.MkdirAll(dir, 0700); err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(dir, "intro.mp3")
	// Non-audio test bytes, including the exact known size for tampering.
	if err := os.WriteFile(file, bytes.Repeat([]byte("x"), int(bgmLibrary["intro"].size)), 0600); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		id, method, token, caller, origin string
		want                              int
	}{
		{"intro", "GET", "demo-token", "registered", "https://private.test", 404},
		{"intro", "POST", "", "registered", "https://private.test", 401},
		{"intro", "POST", "expired", "registered", "https://private.test", 401},
		{"intro", "POST", "demo-token", "other", "https://private.test", 403},
		{"intro", "POST", "demo-token", "registered", "https://foreign.test", 403},
		{"../config.json", "POST", "demo-token", "registered", "https://private.test", 404},
		{"intro.mp3", "POST", "demo-token", "registered", "https://private.test", 404},
		{"intro", "POST", "demo-token", "registered", "https://private.test", 409},
		{"lounge", "POST", "demo-token", "registered", "https://private.test", 409},
	} {
		w := bgmTestRequest(t, tc.id, tc.method, tc.token, tc.caller, tc.origin, nil)
		if w.Code != tc.want || w.Header().Get("Content-Type") == "audio/mpeg" || w.Body.Len() > 500 {
			t.Fatalf("%q: got status %d", tc.id, w.Code)
		}
	}
	w := bgmTestRequest(t, "", "POST", "demo-token", "registered", "https://private.test", obj{"track": "intro", "name": "other.mp3"})
	if w.Code != http.StatusBadRequest {
		t.Fatal("extra field accepted")
	}
	data := []byte("synthetic fixture, no audio")
	if err := os.WriteFile(file, data, 0600); err != nil {
		t.Fatal(err)
	}
	track := bgmTrack{"intro.mp3", version(data), int64(len(data))}
	if !bytes.Equal(checkedBGM(track), data) {
		t.Fatal("fixture rejected")
	}
	if err := os.Link(file, filepath.Join(dir, "copy")); err != nil {
		t.Fatal(err)
	}
	if checkedBGM(track) != nil {
		t.Fatal("hardlink accepted")
	}
}

// Explicit local-only check. Read approved tracks in memory through the same
// authenticated handlers. No production configuration, real sessions or network.
func TestBGMPCTracks(t *testing.T) {
	if os.Getenv("NAIA_TEST_LOCAL_BGM") != "1" {
		t.Skip("requires local PC library")
	}
	if len(bgmLibrary) != 4 {
		t.Fatal("unexpected library size")
	}
	for id, track := range bgmLibrary {
		w := bgmTestRequest(t, id, "POST", "demo-token", "registered", "https://private.test", nil)
		if w.Code != 200 || w.Header().Get("Content-Type") != "audio/mpeg" || version(w.Body.Bytes()) != track.digest {
			t.Fatalf("%s unavailable (%d)", id, w.Code)
		}
	}
}
