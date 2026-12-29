package main

import (
	"encoding/binary"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"slices"
	"sort"
)

// Optional, generated at build time. No browser-chosen asset path or full
// portrait clip is ever used to serve a guest.
var houseStills = map[string][]byte{}

const maxHouseSeats = 4

type housePiece struct {
	Kind  string  `json:"kind"`
	X     float64 `json:"x"`
	Y     float64 `json:"y"`
	Scale int     `json:"scale"`
	Slot  int     `json:"slot"`
	Unlit bool    `json:"unlit,omitempty"`
}

type houseRoom struct {
	Space       string       `json:"space"`
	Other       *houseRoom   `json:"other,omitempty"`
	Light       string       `json:"light"`
	FollowClock *bool        `json:"followClock,omitempty"`
	Items       []housePiece `json:"items"`
}

type houseView struct {
	Members []string   `json:"members"`
	Limit   int        `json:"limit"`
	Room    *houseRoom `json:"room"`
	IDs     []string   `json:"ids"`
}

// Rebuild the public layout from the same vocabulary as HouseInterior.
// Never return the snapshot JSON, app settings, jobs or storage keys.
func publicRoom(data json.RawMessage) *houseRoom {
	var room houseRoom
	if json.Unmarshal(data, &room) != nil || !validateLayout(&room) {
		return nil
	}
	if room.Other != nil && (room.Other.Other != nil || !validateLayout(room.Other) || room.Other.Space == room.Space) {
		room.Other = nil
	}
	return &room
}

func validateLayout(room *houseRoom) bool {
	if room.Items == nil || len(room.Items) > 28 {
		return false
	}
	if room.Space == "" {
		room.Space = "hanok"
	}
	if room.Space != "office" && room.Space != "hanok" {
		return false
	}
	switch room.Light {
	case "day", "dusk", "night":
	default:
		return false
	}
	for i := range room.Items {
		p := &room.Items[i]
		if p.X <= 0 || p.X >= 100 || p.Scale < 60 || p.Scale > 150 {
			return false
		}
		switch p.Kind {
		case "lamp":
			if p.Y < 18 || p.Y > 61 {
				return false
			}
		case "desk", "tea", "cushion", "chest", "rug", "pine", "jar", "books", "screen",
			"cat", "star", "peony", "treats", "rabbit", "tulips", "finch", "lotus",
			"workstation", "files", "swivel", "armchair", "planter", "arcLamp", "espresso", "board", "aquarium", "player", "carpet":
			if p.Y < 67 || p.Y > 99 {
				return false
			}
		default:
			return false
		}
		// Slot identities are internal to the editor. Restore in display order.
		p.Slot = i
		p.Unlit = p.Unlit && (p.Kind == "lamp" || p.Kind == "lotus" || p.Kind == "workstation" || p.Kind == "arcLamp")
	}
	return true
}

func houseStill(dir *os.Root, id string) []byte {
	b := houseStills[id]
	if len(b) < 20 || len(b) > 1<<20 || string(b[:4]) != "RIFF" ||
		binary.LittleEndian.Uint32(b[4:8]) != uint32(len(b)-8) || string(b[8:12]) != "WEBP" {
		return nil
	}
	if !installedAvatar(dir, id) {
		return nil
	}
	return b
}

func (v *houseView) loadSnapshot(dir *os.Root) {
	const name = "house.json"
	f, err := dir.Open(name)
	if err != nil {
		return
	}
	defer f.Close()
	if !plainTranscript(dir, name, f) {
		return
	}
	const maxBytes = 16 << 10
	data, err := io.ReadAll(io.LimitReader(f, maxBytes+1))
	var snapshot struct {
		V, Limit int
		Members  []string
		Room     json.RawMessage
	}
	if err != nil || len(data) > maxBytes || json.Unmarshal(data, &snapshot) != nil || snapshot.V != 1 ||
		snapshot.Limit < 1 || snapshot.Limit > maxHouseSeats {
		return
	}
	v.Limit = snapshot.Limit
	v.Room = publicRoom(snapshot.Room)
	for _, id := range snapshot.Members {
		if slices.Contains(v.IDs, id) && !slices.Contains(v.Members, id) {
			v.Members = append(v.Members, id)
			if len(v.Members) == v.Limit {
				break
			}
		}
	}
}

// Both requests use the existing authenticated POST transport. Invites on
// the phone are local to that device. Only the desktop writes house.json.
func houseHTTP(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 512)
	still := r.URL.Path == "/house-portrait"
	var q struct{ Name, Version string }
	if still {
		if !read(r, &q) || q.Name == "" || q.Version != "still" {
			fail(w, 400, "손님 그림 요청 형식을 확인하세요.")
			return
		}
	} else {
		var empty *struct{}
		if !read(r, &empty) || empty == nil {
			fail(w, 400, "집 조회 요청 형식을 확인하세요.")
			return
		}
	}
	dir := stateFolder()
	if dir == nil {
		fail(w, 503, "PC의 아바타 폴더를 확인하세요.")
		return
	}
	defer dir.Close()
	if still {
		b := houseStill(dir, q.Name)
		if b == nil {
			fail(w, 404, "손님 그림을 찾을 수 없습니다.")
			return
		}
		if r.Context().Err() == nil {
			w.Header().Set("Content-Type", "image/webp")
			w.Write(b)
		}
		return
	}
	view := houseView{Members: []string{}, Limit: maxHouseSeats, IDs: []string{}}
	for id := range houseStills {
		if r.Context().Err() != nil {
			return
		}
		if houseStill(dir, id) != nil {
			view.IDs = append(view.IDs, id)
		}
	}
	sort.Strings(view.IDs)
	view.loadSnapshot(dir)
	if len(view.Members) == 0 && len(view.IDs) > 0 {
		lead := activePortrait()
		if !slices.Contains(view.IDs, lead) {
			lead = "Moonwhite"
			if !slices.Contains(view.IDs, lead) {
				lead = view.IDs[0]
			}
		}
		view.Members = append(view.Members, lead)
	}
	answer(w, 200, view)
}
