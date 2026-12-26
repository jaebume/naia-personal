package main

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"syscall"
	"time"
	"unicode"
)

// Only direct audio files of the app's own music directory are selectable.
// Names and paths supplied by the browser are never used as filesystem paths.
const musicPath = "/bgm-stream/"
const musicCookie = "__Secure-NaiaMusic"
const maxMusicSize = 2 << 30
const maxMusicTracks = 500
const maxMusicEntries = 4096

type pcSong struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	file  string
	mime  string
}
type musicGrant struct {
	key  string
	song pcSong
}

// Held under the gate lock and discarded on every session change. The index
// stores metadata only, never open files or unverified paths from requests.
type musicIndex struct {
	tracks             map[string]pcSong
	listing, preparing uint64
	pending            string
}

func musicType(ext string, b []byte) string {
	if len(b) < 32 {
		return ""
	}
	switch ext {
	case ".mp3":
		if string(b[:3]) == "ID3" && b[3] >= 2 && b[3] <= 4 || b[0] == 0xff && b[1]&0xe6 == 0xe2 && b[2]&0xf0 != 0xf0 {
			return "audio/mpeg"
		}
	case ".wav":
		if string(b[:4]) == "RIFF" && string(b[8:12]) == "WAVE" {
			return "audio/wav"
		}
	case ".flac":
		if string(b[:4]) == "fLaC" {
			return "audio/flac"
		}
	case ".m4a":
		if string(b[4:8]) == "ftyp" {
			return "audio/mp4"
		}
	case ".ogg", ".opus":
		if string(b[:4]) == "OggS" && (strings.Contains(string(b), "OpusHead") || strings.Contains(string(b), "vorbis")) {
			return "audio/ogg"
		}
	}
	return ""
}
func openSong(root *os.Root, name string) (*os.File, pcSong) {
	var song pcSong
	ext := filepath.Ext(name)
	title := strings.TrimSpace(strings.TrimSuffix(name, ext))
	if title == "" || strings.HasPrefix(name, ".") || !filepath.IsLocal(name) || filepath.Base(name) != name || strings.ContainsAny(name, ":/\\") ||
		strings.IndexFunc(name, func(r rune) bool { return unicode.IsControl(r) || unicode.Is(unicode.Cf, r) }) >= 0 {
		return nil, song
	}
	for _, builtin := range bgmLibrary {
		if strings.EqualFold(name, builtin.file) {
			return nil, song
		}
	}
	ext = strings.ToLower(ext)
	switch ext {
	case ".mp3", ".flac", ".m4a", ".wav", ".ogg", ".opus":
	default:
		return nil, song
	}
	st, err := root.Lstat(name)
	if err != nil || !st.Mode().IsRegular() || st.Size() < 32 || st.Size() > maxMusicSize ||
		st.Sys().(*syscall.Win32FileAttributeData).FileAttributes&(syscall.FILE_ATTRIBUTE_REPARSE_POINT|syscall.FILE_ATTRIBUTE_HIDDEN|syscall.FILE_ATTRIBUTE_SYSTEM) != 0 {
		return nil, song
	}
	if strings.EqualFold(name, "atelier.mp3") && st.Size() == bgmLibrary["afternoon"].size {
		return nil, song
	}
	f, err := root.Open(name)
	if err != nil {
		return nil, song
	}
	if !plainTranscript(root, name, f) {
		f.Close()
		return nil, song
	}
	var header [128]byte
	n, err := f.ReadAt(header[:], 0)
	media := musicType(ext, header[:n])
	info, statErr := f.Stat()
	if media == "" || err != nil && err != io.EOF || statErr != nil || !os.SameFile(st, info) {
		f.Close()
		return nil, song
	}
	id := "pc-" + version([]byte(fmt.Sprintf("%s\x00%d\x00%d", name, info.Size(), info.ModTime().UnixNano())))
	return f, pcSong{id, title, name, media}
}

// The gate verified the device and bearer on entry. Recheck the same session
// after blocking I/O before changing the index or issuing a stream grant.
func (g *gate) musicSessionLocked(session context.Context) bool {
	now := time.Now()
	return session != nil && g.session == session && session.Err() == nil && g.token != "" && now.Before(g.idle) && now.Before(g.absolute)
}

func (g *gate) musicRequest(w http.ResponseWriter, r *http.Request, session context.Context) {
	var q struct{ Track string }
	list := r.URL.Path == "/bgm-library"
	stop := r.URL.Path == "/bgm-stop"
	// Assign before reading the body so a delayed earlier prepare cannot
	// overwrite a later choice. List refreshes have their own generation.
	var generation uint64
	g.Lock()
	if !g.musicSessionLocked(session) {
		g.Unlock()
		fail(w, 401, "다시 연결하세요.")
		return
	}
	if list {
		g.library.listing++
		generation = g.library.listing
	} else if !stop {
		g.library.preparing++
		g.library.pending = ""
		generation = g.library.preparing
	}
	g.Unlock()
	if !read(r, &q) || list && q.Track != "" || !list && (len(q.Track) != 67 || !strings.HasPrefix(q.Track, "pc-")) {
		fail(w, 400, "곡을 다시 선택해 주세요.")
		return
	}
	var selected pcSong
	if !list {
		g.Lock()
		if !g.musicSessionLocked(session) {
			g.Unlock()
			fail(w, 401, "다시 연결하세요.")
			return
		}
		if stop {
			// A late stop for a different song must not disturb playback.
			if g.library.pending == q.Track {
				g.library.preparing++
				g.library.pending = ""
			}
			if g.music.song.ID == q.Track {
				g.music = musicGrant{}
			}
			g.Unlock()
			answer(w, 200, obj{"ok": true})
			return
		}
		selected = g.library.tracks[q.Track]
		if selected.ID != q.Track || generation != g.library.preparing {
			g.Unlock()
			fail(w, 409, "목록을 새로고침하고 곡을 다시 선택하세요.")
			return
		}
		g.library.pending = q.Track
		g.Unlock()
	}
	select {
	case bgmSlots <- struct{}{}:
		defer func() { <-bgmSlots }()
	default:
		fail(w, 429, "잠시 후 다시 시도해 주세요.")
		return
	}
	root := openMusicFolder()
	if root == nil {
		fail(w, 409, "PC 음악 폴더를 열 수 없습니다.")
		return
	}
	defer root.Close()
	if !list {
		// Avoid rescanning every folder entry on selection. Verify the same
		// file ID, media format and directory protections as a new listing.
		f, song := openSong(root, selected.file)
		if f == nil {
			fail(w, 409, "곡이 바뀌었습니다. 목록을 새로고침해 주세요.")
			return
		}
		f.Close()
		key := token()
		g.Lock()
		if !g.musicSessionLocked(session) {
			g.Unlock()
			fail(w, 401, "다시 연결하세요.")
			return
		}
		if r.Context().Err() != nil || generation != g.library.preparing || selected != song || g.library.tracks[q.Track] != selected {
			g.Unlock()
			fail(w, 409, "곡이 바뀌었습니다. 목록을 새로고침해 주세요.")
			return
		}
		g.library.pending = ""
		g.music = musicGrant{key, song}
		g.Unlock()
		http.SetCookie(w, &http.Cookie{Name: musicCookie, Value: key, Path: musicPath, Secure: true, HttpOnly: true, SameSite: http.SameSiteStrictMode})
		answer(w, 200, obj{"ok": true})
		return
	}
	dir, err := root.Open(".")
	if err != nil {
		fail(w, 409, "음악 폴더를 확인하세요.")
		return
	}
	defer dir.Close()
	songs := make([]pcSong, 0)
	index := make(map[string]pcSong)
	scanned := 0
	var truncated bool
	for {
		names, err := dir.Readdirnames(128)
		if err == io.EOF {
			break
		}
		if err != nil {
			fail(w, 409, "음악 목록을 다시 불러오세요.")
			return
		}
		for _, name := range names {
			if r.Context().Err() != nil {
				return
			}
			// Count rejected entries too. Many unrelated files must not
			// turn a library refresh into an unbounded directory scan.
			if scanned >= maxMusicEntries {
				truncated = true
				break
			}
			scanned++
			f, song := openSong(root, name)
			if f == nil {
				continue
			}
			f.Close()
			if len(songs) == maxMusicTracks {
				truncated = true
				break
			}
			songs = append(songs, song)
			index[song.ID] = song
		}
		if truncated {
			break
		}
	}
	sort.Slice(songs, func(i, j int) bool { return strings.ToLower(songs[i].Title) < strings.ToLower(songs[j].Title) })
	g.Lock()
	if !g.musicSessionLocked(session) {
		g.Unlock()
		fail(w, 401, "다시 연결하세요.")
		return
	}
	if generation != g.library.listing || r.Context().Err() != nil {
		g.Unlock()
		fail(w, 409, "음악 목록을 다시 불러오세요.")
		return
	}
	g.library.tracks = index
	if g.music.key != "" && index[g.music.song.ID] != g.music.song {
		g.music = musicGrant{}
	}
	g.Unlock()
	answer(w, 200, obj{"tracks": songs, "truncated": truncated})
}

// Range requests use browser-native buffering for long songs. Verify the
// device and the current song's session cookie on every new connection.
func (g *gate) streamMusic(w http.ResponseWriter, r *http.Request, p peer) {
	cookie, err := r.Cookie(musicCookie)
	origin, site := r.Header.Get("Origin"), r.Header.Get("Sec-Fetch-Site")
	if err != nil || origin != "" && origin != "https://"+g.host || site != "" && site != "same-origin" {
		fail(w, 403, "재생을 다시 눌러 주세요.")
		return
	}
	g.Lock()
	grant, session := g.music, g.session
	valid := g.validPeer(p) && g.token != "" && session != nil && session.Err() == nil && time.Now().Before(g.idle) && time.Now().Before(g.absolute) && same(grant.key, cookie.Value) && r.URL.Path == musicPath+grant.song.ID
	g.Unlock()
	if !valid {
		fail(w, 403, "재생을 다시 눌러 주세요.")
		return
	}
	if strings.Contains(r.Header.Get("Range"), ",") {
		fail(w, 416, "한 구간씩 요청하세요.")
		return
	}
	select {
	case streams <- struct{}{}:
		defer func() { <-streams }()
	default:
		fail(w, 429, "잠시 후 다시 재생하세요.")
		return
	}
	root := openMusicFolder()
	if root == nil {
		fail(w, 409, "PC 음악 폴더를 확인하세요.")
		return
	}
	defer root.Close()
	f, song := openSong(root, grant.song.file)
	if f == nil {
		fail(w, 404, "PC 음악 폴더를 확인하세요.")
		return
	}
	defer f.Close()
	if song != grant.song {
		fail(w, 409, "목록을 새로고침하세요.")
		return
	}
	w.Header().Set("Content-Type", song.mime)
	w.Header().Set("Cross-Origin-Resource-Policy", "same-origin")
	rd := &songReader{file: f, gate: g, session: session, key: grant.key, ctx: r.Context(), response: http.NewResponseController(w)}
	http.ServeContent(w, r, "", time.Time{}, rd)
}

var streams = make(chan struct{}, 4)

type songReader struct {
	file         *os.File
	gate         *gate
	session, ctx context.Context
	key          string
	response     *http.ResponseController
	refresh      time.Time
}

func (s *songReader) Seek(n int64, whence int) (int64, error) { return s.file.Seek(n, whence) }
func (s *songReader) Read(b []byte) (int, error) {
	now := time.Now()
	g := s.gate
	g.Lock()
	allowed := now.Before(g.idle) && now.Before(g.absolute) && same(g.music.key, s.key)
	g.Unlock()
	if !allowed || s.session.Err() != nil || s.ctx.Err() != nil {
		return 0, context.Canceled
	}
	if now.After(s.refresh) {
		_ = s.response.SetWriteDeadline(now.Add(120 * time.Second))
		s.refresh = now.Add(15 * time.Second)
	}
	return s.file.Read(b)
}
