package main

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
)

// Only the active, known NVA is visible. Never resolve a path sent by the phone.
func activePortrait() string {
	root := stateFolder()
	if root == nil {
		return ""
	}
	defer root.Close()
	if id := pendingAvatar(root); id != "" {
		return id
	}
	dir := root.Name()
	f, err := root.Open("ui-config.json")
	if err != nil {
		return ""
	}
	defer f.Close()
	b, err := io.ReadAll(io.LimitReader(f, 512<<10))
	var s struct{ AvatarProvider, NvaModel string }
	if err != nil || json.Unmarshal(bytes.TrimPrefix(b, []byte{239, 187, 191}), &s) != nil || s.AvatarProvider != "naia-video-avatar" {
		return ""
	}
	for id := range portraitFiles {
		if strings.EqualFold(filepath.Clean(s.NvaModel), filepath.Join(dir, "nva-files", id)) || s.NvaModel == id {
			return id
		}
	}
	return ""
}

var portraitSlots = make(chan struct{}, 2)

func portraitVideo(w http.ResponseWriter, r *http.Request, q request) {
	id := activePortrait()
	if id == "" || q.Name != id {
		fail(w, 409, "PC 아바타 선택이 변경되었습니다.")
		return
	}
	clip, ok := portraitFiles[id][q.Version]
	if !ok {
		fail(w, 404, "아바타 영상이 없습니다.")
		return
	}
	select {
	case portraitSlots <- struct{}{}:
		defer func() { <-portraitSlots }()
	default:
		fail(w, 429, "아바타 준비 중")
		return
	}
	if b := checkedClip(id, clip); b != nil && r.Context().Err() == nil && activePortrait() == id {
		if q.Version == "mesh" {
			w.Header().Set("Content-Type", "model/gltf-binary")
		} else {
			w.Header().Set("Content-Type", "video/webm")
		}
		w.Write(b)
		return
	}
	fail(w, 409, "PC의 아바타 파일을 확인하세요.")
}

type portraitClip struct{ file, hash string }

func clipLimit(clip portraitClip) int64 {
	if clip.file == "face.glb" {
		return 12 << 20
	}
	return 3 << 20
}

func checkedClip(id string, clip portraitClip) []byte {
	home, err := os.UserHomeDir()
	if err != nil {
		return nil
	}
	dir, err := os.OpenRoot(filepath.Join(home, "naia-adk", "naia-settings", "nva-files"))
	if err != nil {
		return nil
	}
	defer dir.Close()
	file := filepath.Join(id, "clips", clip.file)
	f, err := dir.Open(file)
	if err != nil {
		return nil
	}
	defer f.Close()
	if !plainTranscript(dir, file, f) {
		return nil
	}
	limit := clipLimit(clip)
	st, err := f.Stat()
	if err != nil || st.Size() < 1 || st.Size() > limit {
		return nil
	}
	b, err := io.ReadAll(io.LimitReader(f, limit+1))
	if err != nil || int64(len(b)) != st.Size() || version(b) != clip.hash {
		return nil
	}
	return b
}

// Keep stage directions out of speech, message text and model history.
func delivery(reply string) (string, string) {
	clean := strings.TrimSpace(reply)
	for _, m := range []string{"happy", "sad", "angry", "surprised", "neutral", "think"} {
		tag := "[" + strings.ToUpper(m) + "]"
		if strings.HasPrefix(clean, tag) {
			if content := strings.TrimSpace(clean[len(tag):]); content != "" {
				return content, m
			}
		}
	}
	return reply, ""
}
