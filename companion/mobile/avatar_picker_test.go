package main

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"testing"
	"time"
)

func TestAvatarPicker(t *testing.T) {
	// Synthetic catalog and Windows profile. Never read or write the real ADK.
	home := t.TempDir()
	t.Setenv("USERPROFILE", home)
	settings := filepath.Join(home, "naia-adk", "naia-settings")
	files, manifests := portraitFiles, portraitManifests
	t.Cleanup(func() { portraitFiles, portraitManifests = files, manifests })
	portraitFiles = map[string]map[string]portraitClip{}
	portraitManifests = map[string]string{}
	write := func(name, data string) {
		if err := os.MkdirAll(filepath.Dir(name), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(name, []byte(data), 0600); err != nil {
			t.Fatal(err)
		}
	}
	for _, id := range []string{"A", "B", "New3D", "Removed", "Changed", "Unknown"} {
		root := filepath.Join(settings, "nva-files", id)
		manifest := `{"name":"` + id + `"}`
		write(filepath.Join(root, "manifest.json"), manifest)
		if id != "Removed" {
			write(filepath.Join(root, "clips", "portrait.webm"), id)
		}
		if id == "Unknown" {
			continue
		}
		if id == "Changed" {
			manifest += " "
		}
		portraitManifests[id] = version([]byte(manifest))
		portraitFiles[id] = map[string]portraitClip{"idle": {"portrait.webm", version([]byte(id))}}
	}
	mesh := filepath.Join(settings, "nva-files", "New3D", "clips", "face.glb")
	write(mesh, "mesh")
	portraitFiles["New3D"]["mesh"] = portraitClip{"face.glb", version([]byte("mesh"))}
	config := filepath.Join(settings, "ui-config.json")
	first := `{"avatarProvider":"naia-video-avatar","nvaModel":"A","theme":"dark"}`
	write(config, first)
	p := peer{"owner", "fixture", "phone"}
	g := gate{host: "local.invalid", owner: "owner", who: func(context.Context, string) peer { return p }, token: "test", idle: time.Now().Add(time.Minute), absolute: time.Now().Add(time.Hour), session: context.Background()}
	g.phone.Peer = p
	post := func(path, auth string, body obj, want int) []byte {
		t.Helper()
		b, _ := json.Marshal(body)
		r := httptest.NewRequest("POST", "https://local.invalid/"+path, bytes.NewReader(b))
		r.Header.Set("Origin", "https://local.invalid")
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("X-Naia", "1")
		r.Header.Set("Authorization", "Bearer "+auth)
		w := httptest.NewRecorder()
		g.ServeHTTP(w, r)
		if w.Code != want || w.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("%s expected %d got %d", path, want, w.Code)
		}
		return w.Body.Bytes()
	}
	post("avatars", "", obj{}, 401)
	post("avatar", "", obj{"name": "B"}, 401)
	p.ID = "other"
	post("avatar", "test", obj{"name": "B"}, 403)
	p.ID = "fixture"
	list := post("avatars", "test", obj{}, 200)
	var catalog struct {
		IDs               []string
		Portrait, Version string
	}
	if json.Unmarshal(list, &catalog) != nil || !reflect.DeepEqual(catalog.IDs, []string{"A", "B", "New3D"}) || catalog.Portrait != "A" || bytes.Contains(list, []byte("theme")) {
		t.Fatalf("catalog %s", list)
	}
	post("avatar", "test", obj{"name": "B", "path": "other"}, 400)
	for _, id := range []string{"", "Unknown", "Removed", "Changed", "../B", "b"} {
		post("avatar", "test", obj{"name": id, "version": catalog.Version}, 409)
	}
	write(mesh, "unverified")
	choose := obj{"name": "New3D", "version": catalog.Version}
	post("avatar", "test", choose, 409)
	write(mesh, "mesh")
	post("avatar", "test", choose, 200)
	if activePortrait() != "New3D" {
		t.Fatal("pending selection not visible")
	}
	post("portrait", "test", obj{"name": "New3D", "version": "mesh"}, 200)
	post("portrait", "test", obj{"name": "A", "version": "idle"}, 409)
	pending := filepath.Join(settings, avatarFile)
	readPending := func(id string) string {
		b, err := os.ReadFile(pending)
		var req avatarRequest
		if err != nil || json.Unmarshal(b, &req) != nil || req.ID != id || req.V != 1 || len(req.Nonce) != 32 || req.CreatedAt < time.Now().Add(-time.Minute).UnixMilli() {
			t.Fatal("invalid request")
		}
		return req.Nonce
	}
	before := readPending("New3D")
	post("avatar", "test", obj{"name": "B", "version": catalog.Version}, 409)
	post("avatar", "test", obj{"name": "B", "version": version([]byte("New3D"))}, 200)
	if readPending("B") == before || activePortrait() != "B" {
		t.Fatal("pending update")
	}
	if b, err := os.ReadFile(config); err != nil || string(b) != first {
		t.Fatal("mobile changed desktop settings")
	}
	// Mock the desktop's commit, acknowledgement and a later desktop change.
	write(config, `{"avatarProvider":"naia-video-avatar","nvaModel":"B"}`)
	if err := os.Remove(pending); err != nil || activePortrait() != "B" {
		t.Fatal("ack")
	}
	write(config, first)
	if activePortrait() != "A" {
		t.Fatal("did not resume desktop updates")
	}
	write(pending, `{"v":1,"id":"Unknown","nonce":"00000000000000000000000000000000","createdAt":1}`)
	if activePortrait() != "A" {
		t.Fatal("accepted unregistered pending ID")
	}
}
