package main

import (
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"sync"
	"syscall"
	"time"
)

type syncPresence struct {
	Client string `json:"client"`
	Audio  bool   `json:"audio"`
	Busy   bool   `json:"busy"`
	Follow bool   `json:"follow"`
	Since  int64  `json:"since"`
}
type desktopPresence struct {
	At      int64  `json:"at"`
	Session string `json:"session"`
	Enabled bool   `json:"enabled"`
	Busy    bool   `json:"busy"`
	Next    int64  `json:"next"`
	Last    int64  `json:"last"`
	Working int64  `json:"working"`
}

var pageID = regexp.MustCompile("^[0-9a-f-]{36}$")
var phoneLock sync.Mutex

// Publish only server-owned task times and session ID, including while the phone sleeps.
func jobPresence(id string, started int64) {
	if id != "" && !sessionPattern.MatchString(id) {
		return
	}
	phoneLock.Lock()
	defer phoneLock.Unlock()
	dir := stateFolder()
	if dir == nil {
		return
	}
	defer dir.Close()
	const tmp = "checkin-job.tmp"
	_ = dir.Remove(tmp)
	f, e := dir.OpenFile(tmp, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if e != nil {
		return
	}
	defer dir.Remove(tmp)
	e = json.NewEncoder(f).Encode(obj{"at": time.Now().UnixMilli(), "working": started, "session": id})
	if f.Close() == nil && e == nil {
		_ = dir.Rename(tmp, "checkin-job.json")
	}
}

func stateFolder() *os.Root {
	home, err := os.UserHomeDir()
	if err != nil {
		return nil
	}
	dir := filepath.Join(home, "naia-adk", "naia-settings")
	for _, p := range []string{filepath.Dir(dir), dir} {
		a, e := os.Lstat(p)
		if e != nil || !a.IsDir() || a.Sys().(*syscall.Win32FileAttributeData).FileAttributes&syscall.FILE_ATTRIBUTE_REPARSE_POINT != 0 {
			return nil
		}
	}
	root, _ := os.OpenRoot(dir)
	return root
}
func desktopStatus() *desktopPresence {
	dir := stateFolder()
	if dir == nil {
		return nil
	}
	defer dir.Close()
	const name = "checkin-pc.json"
	f, e := dir.Open(name)
	if e != nil {
		return nil
	}
	defer f.Close()
	if !plainTranscript(dir, name, f) {
		return nil
	}
	var p desktopPresence
	b, e := io.ReadAll(io.LimitReader(f, 2049))
	now := time.Now().UnixMilli()
	if e != nil || len(b) > 2048 || json.Unmarshal(b, &p) != nil || !sessionPattern.MatchString(p.Session) || p.At > now+1000 || p.At < now-95000 {
		return nil
	}
	return &p
}

// Only a visible, authenticated mobile chat may claim playback. No account
// token, chat text or persisted device key is part of the presence file.
func phonePresence(q syncPresence, id string) {
	if !pageID.MatchString(q.Client) || (id != "" && !sessionPattern.MatchString(id)) {
		return
	}
	phoneLock.Lock()
	defer phoneLock.Unlock()
	dir := stateFolder()
	if dir == nil {
		return
	}
	defer dir.Close()
	const tmp = "checkin-phone.tmp"
	_ = dir.Remove(tmp)
	f, e := dir.OpenFile(tmp, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if e != nil {
		return
	}
	defer dir.Remove(tmp)
	e = json.NewEncoder(f).Encode(obj{"client": q.Client, "at": time.Now().UnixMilli(), "audio": q.Audio, "busy": q.Busy || len(busy) > 0, "follow": q.Follow, "session": id})
	if f.Close() == nil && e == nil {
		_ = dir.Rename(tmp, "checkin-phone.json")
	}
}
