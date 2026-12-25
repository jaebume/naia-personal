package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"syscall"
	"time"
	"unicode/utf8"
)

// The same session naming and JSONL pair layout as Naia Shell v0.2.3.
// No path, title or previous messages supplied by a browser become a filename.
const transcriptLimit = 16 << 20
const modelHistoryLimit = 96000

var sessionPattern = regexp.MustCompile("^chat-[0-9]{13}-[a-z0-9]{5}$")
var errChanged = errors.New("transcript changed")
var errUnsafe = errors.New("transcript unavailable")

type message struct {
	Role      string `json:"role"`
	Content   string `json:"content"`
	Timestamp int64  `json:"timestamp"`
	Emotion   string `json:"emotion,omitempty"`
}
type transcript struct {
	ID      string    `json:"id"`
	Label   string    `json:"label"`
	Updated int64     `json:"updated"`
	Count   int       `json:"count"`
	Rev     string    `json:"rev"`
	Rows    []message `json:"-"`
	Size    int       `json:"-"`
}

func sharedFolder() (*os.Root, error) {
	home, e := os.UserHomeDir()
	if e != nil {
		return nil, e
	}
	expected := filepath.Join(home, "naia-adk")
	path, e := os.ReadFile(filepath.Join(home, ".naia", "adk-path"))
	if e != nil || !strings.EqualFold(strings.TrimSpace(strings.TrimPrefix(string(path), "\ufeff")), expected) {
		return nil, errUnsafe
	}
	d := filepath.Join(expected, "conversations")
	for _, p := range []string{expected, d} {
		st, e := os.Lstat(p)
		if e != nil || !st.IsDir() || st.Sys().(*syscall.Win32FileAttributeData).FileAttributes&syscall.FILE_ATTRIBUTE_REPARSE_POINT != 0 {
			return nil, errUnsafe
		}
	}
	return os.OpenRoot(d)
}
func plainTranscript(d *os.Root, name string, f *os.File) bool {
	var info syscall.ByHandleFileInformation
	if syscall.GetFileInformationByHandle(syscall.Handle(f.Fd()), &info) != nil || info.NumberOfLinks != 1 || info.FileAttributes&syscall.FILE_ATTRIBUTE_REPARSE_POINT != 0 {
		return false
	}
	a, e := d.Lstat(name)
	if e != nil || !a.Mode().IsRegular() || a.Sys().(*syscall.Win32FileAttributeData).FileAttributes&syscall.FILE_ATTRIBUTE_REPARSE_POINT != 0 {
		return false
	}
	b, e := f.Stat()
	return e == nil && os.SameFile(a, b)
}
func readSession(d *os.Root, id string) (transcript, error) {
	var t transcript
	if !sessionPattern.MatchString(id) {
		return t, errUnsafe
	}
	name := id + ".jsonl"
	f, e := d.Open(name)
	if e != nil {
		return t, e
	}
	defer f.Close()
	if !plainTranscript(d, name, f) {
		return t, errUnsafe
	}
	b, e := io.ReadAll(io.LimitReader(f, transcriptLimit+1))
	if e != nil || len(b) == 0 || len(b) > transcriptLimit || b[len(b)-1] != '\n' || !utf8.Valid(b) {
		return t, errUnsafe
	}
	for line := range bytes.Lines(b) {
		if len(bytes.TrimSpace(line)) == 0 {
			continue
		}
		var row message
		if json.Unmarshal(line, &row) != nil || row.Timestamp <= 0 || row.Role != []string{"user", "assistant"}[len(t.Rows)%2] {
			return transcript{}, errUnsafe
		}
		t.Rows = append(t.Rows, row)
	}
	if len(t.Rows) == 0 || len(t.Rows)%2 != 0 {
		return transcript{}, errUnsafe
	}
	label := []rune(strings.Join(strings.Fields(t.Rows[0].Content), " "))
	t.Label = string(label[:min(len(label), 40)])
	t.ID = id
	t.Rev = version(b)
	t.Count = len(t.Rows)
	t.Updated = t.Rows[len(t.Rows)-1].Timestamp
	t.Size = len(b)
	return t, nil
}
func listSessions(d *os.Root) ([]transcript, error) {
	dir, e := d.Open(".")
	if e != nil {
		return nil, e
	}
	defer dir.Close()
	entries, e := dir.ReadDir(-1)
	if e != nil {
		return nil, e
	}
	out := []transcript{}
	for _, entry := range entries {
		name := entry.Name()
		if !strings.HasSuffix(name, ".jsonl") || !entry.Type().IsRegular() {
			continue
		}
		t, e := readSession(d, strings.TrimSuffix(name, ".jsonl"))
		if e != nil {
			continue
		}
		t.Rows = nil
		out = append(out, t)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Updated == out[j].Updated {
			return out[i].ID > out[j].ID
		}
		return out[i].Updated > out[j].Updated
	})
	return out, nil
}
func modelHistory(t transcript) []turn {
	out := []turn{}
	budget := modelHistoryLimit
	for i := len(t.Rows) - 2; i >= 0 && len(out) < 40; i -= 2 {
		pair := turn{t.Rows[i].Content, t.Rows[i+1].Content}
		b, _ := json.Marshal(pair)
		if len(b) > budget {
			if len(out) > 0 {
				break
			}
			q := []rune(pair.Question)
			a := []rune(pair.Reply)
			pair.Question = string(q[:min(3000, len(q))])
			pair.Reply = string(a[max(0, len(a)-11500):])
		}
		budget -= len(b) + 1
		out = append(out, pair)
	}
	for i, j := 0, len(out)-1; i < j; i, j = i+1, j-1 {
		out[i], out[j] = out[j], out[i]
	}
	return out
}
func writePair(ctx context.Context, d *os.Root, t transcript, q, reply string) (string, error) {
	id := t.ID
	fresh := id == ""
	if fresh {
		id = fmt.Sprintf("chat-%d-%s", time.Now().UnixMilli(), strings.ToLower(rand.Text()[:5]))
	}
	if !sessionPattern.MatchString(id) {
		return "", errUnsafe
	}
	name := id + ".jsonl"
	ts := time.Now().UnixMilli()
	var data bytes.Buffer
	enc := json.NewEncoder(&data)
	enc.SetEscapeHTML(false)
	body, mood := delivery(reply)
	if enc.Encode(message{Role: "user", Content: q, Timestamp: ts}) != nil || enc.Encode(message{Role: "assistant", Content: body, Timestamp: ts, Emotion: mood}) != nil || t.Size+data.Len() > transcriptLimit {
		return "", errUnsafe
	}
	flags := os.O_WRONLY | os.O_APPEND
	if fresh {
		flags |= os.O_CREATE | os.O_EXCL
	} else {
		now, e := readSession(d, id)
		if e != nil || now.Rev != t.Rev {
			return "", errChanged
		}
	}
	if ctx.Err() != nil {
		return "", ctx.Err()
	}
	f, e := d.OpenFile(name, flags, 0600)
	if e != nil {
		return "", e
	}
	defer f.Close()
	if !plainTranscript(d, name, f) {
		return "", errUnsafe
	}
	st, e := f.Stat()
	if e != nil || st.Size() != int64(t.Size) {
		return "", errChanged
	}
	// Single append. Never replace, truncate, delete or re-create an existing session.
	n, e := f.Write(data.Bytes())
	if e != nil || n != data.Len() {
		return "", errUnsafe
	}
	if f.Sync() != nil {
		return "", errUnsafe
	}
	return id, nil
}
func showHistory(w http.ResponseWriter, r *http.Request, q request) {
	d, e := sharedFolder()
	if e != nil {
		fail(w, 503, "나이아 대화 폴더를 확인하세요.")
		return
	}
	defer d.Close()
	list, e := listSessions(d)
	if e != nil {
		fail(w, 503, "대화 목록을 읽지 못했습니다.")
		return
	}
	id := q.Session
	if id == "latest" {
		id = ""
		if len(list) > 0 {
			id = list[0].ID
		}
	}
	out := obj{"sessions": list, "session": id, "portrait": activePortrait()}
	if id != "" {
		t, e := readSession(d, id)
		if e != nil {
			out["missing"] = true
			out["session"] = ""
		} else {
			out["rev"] = t.Rev
			if q.Rev != t.Rev || q.Session != id {
				out["rows"] = t.Rows
			}
		}
	}
	if r.Context().Err() == nil {
		answer(w, 200, out)
	}
}
func chatStart(q *request) (transcript, error) {
	if q.Session == "" && q.Rev == "new" {
		q.History = nil
		return transcript{}, nil
	}
	d, e := sharedFolder()
	if e != nil {
		return transcript{}, e
	}
	defer d.Close()
	t, e := readSession(d, q.Session)
	if e != nil || q.Rev != t.Rev {
		return transcript{}, errChanged
	}
	q.History = modelHistory(t)
	return t, nil
}
func finishChat(w http.ResponseWriter, ctx context.Context, t transcript, text, reply string) {
	d, e := sharedFolder()
	if e == nil {
		defer d.Close()
		id, err := writePair(ctx, d, t, text, reply)
		e = err
		if e == nil {
			tell("shared", "휴대폰 대화 저장 완료 · PC 채팅에서 + 다음 🕘 기록을 열어 이어가세요.")
			body, mood := delivery(reply)
			answer(w, 200, obj{"session": id, "text": body, "emotion": mood})
			return
		}
	}
	if errors.Is(e, errChanged) {
		fail(w, 409, "PC에서 대화가 바뀌어 저장하지 않았습니다. 기록 확인 후 다시 보내세요.")
		return
	}
	fail(w, 503, "저장 여부를 확인할 수 없습니다. 새로고침 후 대화 기록을 확인하세요.")
}
