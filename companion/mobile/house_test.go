package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"
)

func TestHouseSpace(t *testing.T) {
	office := houseRoom{Space: "office", Light: "night", Items: []housePiece{}}
	for _, kind := range []string{"planter", "arcLamp", "espresso", "board", "aquarium", "player", "carpet"} {
		office.Items = append(office.Items, housePiece{Kind: kind, Scale: 100, X: 45, Y: 91, Unlit: true})
	}
	home := houseRoom{Light: "day", Items: []housePiece{}, Other: &office}
	encode := func() *houseRoom { data, _ := json.Marshal(home); return publicRoom(data) }
	if result := encode(); result == nil || result.Space != "hanok" || result.Other == nil || result.Other.Space != "office" || len(result.Other.Items) != 7 || !result.Other.Items[1].Unlit || result.Other.Items[0].Unlit {
		t.Fatal("separate layouts lost")
	}
	office.Items[2].Kind = "../file"
	if result := encode(); result == nil || result.Other != nil {
		t.Fatal("invalid secondary layout")
	}
	home.Space = "external"
	if encode() != nil {
		t.Fatal("unknown scene accepted")
	}
}

func TestStudioFurniture(t *testing.T) {
	var items []housePiece
	for _, kind := range []string{"workstation", "swivel", "files", "armchair"} {
		items = append(items, housePiece{Kind: kind, X: 40, Y: 78, Scale: 100, Unlit: true})
	}
	data, err := json.Marshal(houseRoom{Light: "day", Items: items})
	if err != nil {
		t.Fatal(err)
	}
	room := publicRoom(data)
	if room == nil || len(room.Items) != len(items) {
		t.Fatal("studio layout rejected")
	}
	for i, item := range room.Items {
		if item.Kind != items[i].Kind || item.Unlit != (i == 0) {
			t.Fatalf("unexpected studio item %d", i)
		}
	}
	if publicRoom(json.RawMessage("{\"light\":\"day\",\"items\":[{\"kind\":\"other\",\"x\":15,\"y\":79,\"scale\":100}]}")) != nil {
		t.Fatal("unknown furniture accepted")
	}
}

func TestHouse(t *testing.T) {
	// Exercise the real gate and local file validation with a synthetic profile.
	home := t.TempDir()
	t.Setenv("USERPROFILE", home)
	dir := filepath.Join(home, "naia-adk", "naia-settings")
	files, manifests, stills := portraitFiles, portraitManifests, houseStills
	t.Cleanup(func() { portraitFiles, portraitManifests, houseStills = files, manifests, stills })
	portraitFiles = map[string]map[string]portraitClip{}
	portraitManifests = map[string]string{}
	houseStills = map[string][]byte{}
	write := func(path, content string) {
		t.Helper()
		if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(content), 0600); err != nil {
			t.Fatal(err)
		}
	}
	still, err := base64.StdEncoding.DecodeString("UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA")
	if err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"A", "Moonwhite", "B", "Changed", "Missing", "Broken", "Unknown"} {
		root := filepath.Join(dir, "nva-files", id)
		write(filepath.Join(root, "manifest.json"), id)
		write(filepath.Join(root, "clips", "portrait.webm"), "clip-"+id)
		if id != "Missing" {
			houseStills[id] = still
		}
		if id == "Unknown" {
			continue
		}
		portraitManifests[id] = version([]byte(id))
		portraitFiles[id] = map[string]portraitClip{"idle": {"portrait.webm", version([]byte("clip-" + id))}}
	}
	houseStills["Broken"] = []byte("invalid")
	write(filepath.Join(dir, "nva-files", "Changed", "manifest.json"), "other")
	config := filepath.Join(dir, "ui-config.json")
	write(config, `{"avatarProvider":"naia-video-avatar","nvaModel":"B","other":"private"}`)
	p := peer{"owner", "fixture", "phone"}
	idle := time.Now().Add(time.Minute)
	g := gate{host: "local.invalid", owner: p.Owner, who: func(context.Context, string) peer { return p },
		token: "test", idle: idle, absolute: time.Now().Add(time.Hour), session: context.Background()}
	g.phone.Peer = p
	post := func(path, auth, body string, want int) []byte {
		t.Helper()
		r := httptest.NewRequest("POST", "https://local.invalid/"+path, strings.NewReader(body))
		r.Header.Set("Origin", "https://local.invalid")
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("X-Naia", "1")
		r.Header.Set("Authorization", "Bearer "+auth)
		w := httptest.NewRecorder()
		g.ServeHTTP(w, r)
		if w.Code != want || w.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("%s expected %d got %d", path, want, w.Code)
		}
		if path == "house-portrait" && want == 200 && w.Header().Get("Content-Type") != "image/webp" {
			t.Fatal("wrong thumbnail content type")
		}
		return w.Body.Bytes()
	}
	get := func() houseView {
		t.Helper()
		data := post("house", "test", "{}", 200)
		var view houseView
		if json.Unmarshal(data, &view) != nil || bytes.Contains(data, []byte("private")) {
			t.Fatal("invalid or unsafe house response")
		}
		return view
	}
	const requestA = `{"name":"A","version":"still"}`
	post("house", "", "{}", 401)
	post("house-portrait", "", requestA, 401)
	post("house-jobs", "", "{}", 401)
	post("house-assign", "", "{}", 401)
	p.ID = "other"
	post("house-assign", "test", "{}", 403)
	post("house", "test", "{}", 403)
	post("house-portrait", "test", requestA, 403)
	p.ID = "fixture"
	g.dispatch.exchange(deskPacket())
	assign, _ := json.Marshal(order("a"))
	post("house-assign", "test", string(assign), 200)
	post("house-assign", "test", string(assign), 200)
	if g.dispatch.active() != 1 {
		t.Fatal("duplicate job")
	}
	post("house-assign", "test", strings.Replace(string(assign), `"A"`, `"Unknown"`, 1), 400)
	post("house-assign", "test", strings.Replace(string(assign), `"A"`, `"../A"`, 1), 400)
	post("house-assign", "test", strings.Replace(string(assign), `"A"`, `"A","path":"escape"`, 1), 400)
	post("house-stop", "test", `{"id":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}`, 200)
	if g.dispatch.active() != 0 {
		t.Fatal("unsent cancellation failed")
	}
	if !g.idle.After(idle) {
		t.Fatal("explicit action should extend session")
	}
	g.idle = idle
	post("house-jobs", "test", "{}", 200)
	if !g.idle.Equal(idle) {
		t.Fatal("poll extended login")
	}
	g.dispatch.clear()
	for _, body := range []string{`{"members":["A"]}`, `{"room":{}}`, `{"path":"other"}`, "null", "{}{}", strings.Repeat(" ", 520) + "{}"} {
		post("house", "test", body, 400)
	}
	initial := get()
	if initial.Room != nil || initial.Limit != 4 || !reflect.DeepEqual(initial.Members, []string{"B"}) ||
		!reflect.DeepEqual(initial.IDs, []string{"A", "B", "Moonwhite"}) {
		t.Fatal("initial catalog, lead or unavailable snapshot")
	}
	// A local invitation can only retrieve the generated still, never the source.
	if !bytes.Equal(still, post("house-portrait", "test", requestA, 200)) {
		t.Fatal("wrong thumbnail")
	}
	for _, id := range []string{"../A", "a", "Unknown", "Changed", "Missing", "Broken"} {
		body, _ := json.Marshal(obj{"name": id, "version": "still"})
		post("house-portrait", "test", string(body), 404)
	}
	for _, mode := range []string{"idle", "talk", "mesh", "../clip"} {
		body, _ := json.Marshal(obj{"name": "A", "version": mode})
		post("house-portrait", "test", string(body), 400)
	}
	post("house-portrait", "test", `{"name":"A","version":"still","path":"other"}`, 400)
	if !g.idle.Equal(idle) {
		t.Fatal("passive house reads extended login")
	}
	snapshot := filepath.Join(dir, "house.json")
	const saved = `{"v":1,"members":["Moonwhite","private","Moonwhite","Changed","A","B"],"limit":2,
		"room":{"light":"dusk","followClock":false,"private":"private","items":[
		{"kind":"lamp","x":20.5,"y":31,"scale":110,"unlit":true,"slot":999,"note":"private"},
		{"kind":"cat","x":58,"y":87,"scale":90,"unlit":true}]},"jobs":["private"]}`
	write(snapshot, saved)
	v := get()
	if v.Limit != 2 || !reflect.DeepEqual(v.Members, []string{"Moonwhite", "A"}) ||
		v.Room == nil || v.Room.Light != "dusk" || v.Room.FollowClock == nil || *v.Room.FollowClock ||
		len(v.Room.Items) != 2 || v.Room.Items[0].X != 20.5 || !v.Room.Items[0].Unlit || v.Room.Items[0].Slot != 0 ||
		v.Room.Items[1].Unlit || v.Room.Items[1].Slot != 1 {
		t.Fatal("invalid projected room")
	}
	post("portrait", "test", `{"name":"A","version":"idle"}`, 409)
	post("house", "test", `{"members":["A"]}`, 400)
	if data, err := os.ReadFile(snapshot); err != nil || string(data) != saved {
		t.Fatal("the phone changed desktop state")
	}
	for _, bad := range []string{
		strings.Replace(saved, `"v":1`, `"v":2`, 1),
		strings.Replace(saved, `"limit":2`, `"limit":5`, 1),
		strings.Replace(saved, "dusk", "private", 1),
		strings.Replace(saved, "cat", "private", 1),
		strings.Replace(saved, "20.5", "-1", 1),
		strings.Replace(saved, "110", "200", 1),
		strings.Replace(saved, `"y":31`, `"y":88`, 1),
		saved + strings.Repeat(" ", 16<<10),
	} {
		write(snapshot, bad)
		if get().Room != nil {
			t.Fatal("unsafe snapshot accepted")
		}
	}
	write(snapshot, saved)
	if err := os.Link(snapshot, filepath.Join(dir, "another.json")); err != nil {
		t.Fatal(err)
	}
	if get().Room != nil {
		t.Fatal("accepted a hard-linked snapshot")
	}
	houseStills = map[string][]byte{}
	if empty := get(); empty.IDs == nil || empty.Members == nil || len(empty.IDs)+len(empty.Members) != 0 {
		t.Fatal("build without guest thumbnails must serve empty lists")
	}
}

func TestHouseRoomLimits(t *testing.T) {
	for _, n := range []int{0, 28, 29} {
		items := make([]obj, n)
		for i := range items {
			items[i] = obj{"kind": "lotus", "unlit": true, "x": 30, "y": 75, "scale": 90}
		}
		raw, _ := json.Marshal(obj{"light": "night", "followClock": true, "items": items})
		room := publicRoom(raw)
		if (room != nil) != (n <= 28) || (room != nil && (len(room.Items) != n || !*room.FollowClock)) {
			t.Fatalf("room limit %d", n)
		}
	}
}
