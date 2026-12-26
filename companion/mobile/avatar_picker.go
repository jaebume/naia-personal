package main

import (
	"context"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"sync"
	"syscall"
	"time"
)

const avatarFile = "mobile-avatar.json"

// The desktop owns ui-config.json. It consumes only this narrowly typed request
// and acknowledges the matching nonce after persisting its selection.
type avatarRequest struct {
	V         int    `json:"v"`
	ID        string `json:"id"`
	Nonce     string `json:"nonce"`
	CreatedAt int64  `json:"createdAt"`
}

var avatarMu sync.Mutex

func pendingAvatar(dir *os.Root) string {
	f, err := dir.Open(avatarFile)
	if err != nil {
		return ""
	}
	defer f.Close()
	if !plainTranscript(dir, avatarFile, f) {
		return ""
	}
	var req avatarRequest
	b, err := io.ReadAll(io.LimitReader(f, 513))
	if err != nil || len(b) > 512 || json.Unmarshal(b, &req) != nil || req.V != 1 || len(req.Nonce) != 32 ||
		req.CreatedAt <= 0 || req.CreatedAt > time.Now().UnixMilli()+60000 {
		return ""
	}
	if _, err := hex.DecodeString(req.Nonce); err != nil || !installedAvatar(dir, req.ID) {
		return ""
	}
	return req.ID
}

// Listing is on demand. Verify small manifests and the existence of their
// registered clips here. Full media hashes are checked on selection and serving.
func installedAvatar(dir *os.Root, id string) bool {
	hash, ok := portraitManifests[id]
	if !ok || portraitFiles[id] == nil {
		return false
	}
	base := filepath.Join("nva-files", id)
	// Match the desktop's rules for junctions and symbolic links.
	for _, part := range []string{"nva-files", base, filepath.Join(base, "clips")} {
		st, err := dir.Lstat(part)
		if err != nil || !st.IsDir() || st.Sys().(*syscall.Win32FileAttributeData).FileAttributes&syscall.FILE_ATTRIBUTE_REPARSE_POINT != 0 {
			return false
		}
	}
	name := filepath.Join(base, "manifest.json")
	f, err := dir.Open(name)
	if err != nil {
		return false
	}
	defer f.Close()
	if !plainTranscript(dir, name, f) {
		return false
	}
	b, err := io.ReadAll(io.LimitReader(f, 65537))
	if err != nil || len(b) > 65536 || version(b) != hash {
		return false
	}
	for _, clip := range portraitFiles[id] {
		st, err := dir.Lstat(filepath.Join(base, "clips", clip.file))
		if err != nil || !st.Mode().IsRegular() || st.Size() < 1 || st.Size() > clipLimit(clip) {
			return false
		}
	}
	return true
}

func saveAvatar(ctx context.Context, dir *os.Root, id string) bool {
	req := avatarRequest{1, id, hex.EncodeToString(randBytes(16)), time.Now().UnixMilli()}
	tmp := ".avatar-" + req.Nonce + ".tmp"
	f, err := dir.OpenFile(tmp, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return false
	}
	defer dir.Remove(tmp)
	err = json.NewEncoder(f).Encode(req)
	if err == nil {
		err = f.Sync()
	}
	closing := f.Close()
	return err == nil && closing == nil && ctx.Err() == nil && dir.Rename(tmp, avatarFile) == nil
}

func avatarPicker(w http.ResponseWriter, r *http.Request) {
	var q struct{ Name, Version string }
	if !read(r, &q) {
		fail(w, 400, "아바타 요청 형식을 확인하세요.")
		return
	}
	dir := stateFolder()
	if dir == nil {
		fail(w, 503, "PC의 아바타 폴더를 확인하세요.")
		return
	}
	defer dir.Close()
	if r.URL.Path == "/avatars" {
		ids := []string{}
		for id := range portraitFiles {
			if installedAvatar(dir, id) {
				ids = append(ids, id)
			}
		}
		sort.Strings(ids)
		active := activePortrait()
		answer(w, 200, obj{"ids": ids, "portrait": active, "version": version([]byte(active))})
		return
	}
	avatarMu.Lock()
	defer avatarMu.Unlock()
	if r.Context().Err() != nil || !installedAvatar(dir, q.Name) {
		fail(w, 409, "설치된 아바타를 다시 확인하세요.")
		return
	}
	for _, clip := range portraitFiles[q.Name] {
		if checkedClip(q.Name, clip) == nil {
			fail(w, 409, "PC의 아바타 파일이 변경되었습니다.")
			return
		}
	}
	active := activePortrait()
	if q.Version != version([]byte(active)) {
		fail(w, 409, "다른 화면에서 아바타가 바뀌었습니다. 목록을 다시 여세요.")
		return
	}
	if active != q.Name && !saveAvatar(r.Context(), dir, q.Name) {
		fail(w, 503, "변경을 저장하지 못했습니다. 다시 시도하세요.")
		return
	}
	answer(w, 200, obj{"portrait": q.Name})
}
