package main

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// Keep /status in the legacy access tests offline during isolated runs.
type offlineTransport struct{}

func (offlineTransport) RoundTrip(*http.Request) (*http.Response, error) {
	return nil, errors.New("test offline")
}
func init() { client.Transport = offlineTransport{} }

func TestDailyConfirmation(t *testing.T) {
	script, err := os.ReadFile("mobile.js")
	if err != nil {
		t.Fatal(err)
	}
	for _, title := range []string{"AIChat 정기 발송 시작", "AIChat 정기 발송 중지"} {
		if !strings.Contains(string(script), "'"+title+"'") {
			t.Fatal("mobile prompt missing", title)
		}
		g := &gate{phone: device{Peer: peer{ID: "fake"}}}
		client, server := net.Pipe()
		defer client.Close()
		go g.waitConfirm(server)
		err := json.NewEncoder(client).Encode(obj{"Title": title, "Detail": "정기 발송 설정", "Source": "모바일", "Until": time.Now().Add(4 * time.Second).UnixMilli()})
		if err != nil {
			t.Fatal(err)
		}
		for deadline := time.Now().Add(time.Second); ; {
			g.Lock()
			p := g.approval
			g.Unlock()
			if p != nil {
				if p.remember || !strings.Contains(p.payload, title) {
					t.Fatal("only one-time confirmation allowed")
				}
				break
			}
			if time.Now().After(deadline) {
				t.Fatal("confirmation not delivered")
			}
			time.Sleep(time.Millisecond)
		}
	}
}

func TestDailySchedule(t *testing.T) {
	prompt, tools := modelPrompt(request{Text: "정기 발송 확인"}, profile{}, "/chat")
	if !tools || !strings.Contains(prompt, "aichat_history") || !strings.Contains(prompt, "throughSeq") {
		t.Fatal("missing room history or source lookup")
	}
	if !tools || !strings.Contains(prompt, "aichat_schedule_set") || !strings.Contains(prompt, "aichat_schedule로") {
		t.Fatal("the shared scheduler is not available in chat")
	}
	if _, tools := modelPrompt(request{Text: "예약"}, profile{}, "/work"); tools {
		t.Fatal("workspace content must not control schedules")
	}
	root := t.TempDir()
	t.Setenv("USERPROFILE", root)
	dir := filepath.Join(root, ".naia-runtime", "naia-access")
	if err := os.MkdirAll(dir, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "daily-v1.bin"), []byte{1}, 0600); err != nil {
		t.Fatal(err)
	}
	at := time.Date(2026, 12, 28, 15, 1, 0, 0, time.UTC)
	recordDailyCount(at, "done")
	recordDailyCount(at, "do not record me")
	b, err := os.ReadFile(filepath.Join(dir, "daily-phone-2026-12-29.log"))
	if err != nil || string(b) != "mobile done\nmobile failed\n" {
		t.Fatal("expected only fixed outcome labels in the KST day")
	}
}

func TestProgressHardLimit(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	j := &mobileJob{state: "running", started: time.Now().Add(-time.Hour), cancel: cancel}
	g := &gate{job: j}
	for i := 0; i < 80; i++ {
		j.note(string(rune('가' + i)))
	}
	if len(j.log) != 60 {
		t.Fatal("unbounded log")
	}
	g.expireJob(j, time.Now())
	if ctx.Err() == nil || j.state != "expiring" {
		t.Fatal("missing wall clock limit")
	}
}

func TestProgressEvents(t *testing.T) {
	events := `{"type":"thread.started","thread_id":"secret"}
{"type":"turn.started"}
{"type":"item.started","item":{"type":"mcp_tool_call","tool":"chrome_read","arguments":{"token":"secret"}}}
{"type":"item.completed","item":{"type":"mcp_tool_call","tool":"chrome_read","result":{"value":"secret"}}}
{"type":"item.completed","item":{"type":"agent_message","text":"[HAPPY] 성공"}}
{"type":"turn.completed"}`
	var steps []string
	answer, err := readEvents(strings.NewReader(events), func(s string) { steps = append(steps, s) })
	log := strings.Join(steps, " ")
	if err != nil || answer != "[HAPPY] 성공" || len(steps) != 6 || strings.Contains(log, "secret") || !strings.Contains(log, "Chrome") || strings.Contains(log, "성공") {
		t.Fatal("event parse/privacy", log)
	}
	if _, err := readEvents(strings.NewReader(strings.Split(events, `{"type":"turn.completed"}`)[0]), nil); err == nil {
		t.Fatal("partial accepted")
	}
}
func TestProgressLifecycle(t *testing.T) {
	home := t.TempDir()
	t.Setenv("USERPROFILE", home)
	t.Chdir(home)
	ad := filepath.Join(home, "naia-adk")
	os.MkdirAll(filepath.Join(ad, "conversations"), 0700)
	os.MkdirAll(filepath.Join(home, ".naia"), 0700)
	os.WriteFile(filepath.Join(home, ".naia", "adk-path"), []byte(ad), 0600)
	p := peer{"me", "phone", "test"}
	g := &gate{host: "private.test", owner: "me", who: func(context.Context, string) peer { return p }, phone: device{Peer: p}, token: "test", idle: time.Now().Add(time.Minute), absolute: time.Now().Add(time.Hour)}
	g.session, g.cancel = context.WithCancel(context.Background())
	req := func(path, body, auth string, code int) obj {
		r := httptest.NewRequest("POST", "https://private.test/"+path, strings.NewReader(body))
		r.Header.Set("Authorization", "Bearer "+auth)
		r.Header.Set("X-Naia", "1")
		r.Header.Set("Origin", "https://private.test")
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		g.ServeHTTP(w, r)
		if w.Code != code {
			t.Fatalf("%s response %d", path, w.Code)
		}
		var m obj
		json.Unmarshal(w.Body.Bytes(), &m)
		return m
	}
	wait := func(state string) obj {
		deadline := time.Now().Add(2 * time.Second)
		for time.Now().Before(deadline) {
			out := req("progress", "{}", "test", 200)
			if out["state"] == state {
				return out
			}
			time.Sleep(10 * time.Millisecond)
		}
		t.Fatalf("missing %s", state)
		return nil
	}
	started := make(chan context.Context, 4)
	finish := make(chan struct{}, 1)
	fake := func(ctx context.Context, q request, _ profile, _ string) (string, error) {
		q.progress("Chrome 확인")
		started <- ctx
		select {
		case <-ctx.Done():
			return "", ctx.Err()
		case <-finish:
			return "[HAPPY] 처리 완료", nil
		}
	}
	start := func(id string, code int) {
		w := httptest.NewRecorder()
		g.startProgress(w, httptest.NewRequest("POST", "/chat", nil), g.session, id, request{Text: "질문", Rev: "new", Attachment: &chatAttachment{Name: "보고서.md", Body: "private body"}}, profile{}, fake)
		if w.Code != code {
			t.Fatalf("start %d, expected %d", w.Code, code)
		}
	}
	first, second, third, fourth := strings.Repeat("a", 36), strings.Repeat("b", 36), strings.Repeat("c", 36), strings.Repeat("d", 36)
	start(first, 202)
	ctx := <-started
	start(first, 200)
	start(second, 429)
	before := g.idle
	req("progress", "{}", "bad", 401)
	wait("running")
	if g.idle != before {
		t.Fatal("passive status extended auth")
	}
	req("logout", "{}", "test", 200)
	if ctx.Err() != nil {
		t.Fatal("page exit cancelled work")
	}
	req("progress", "{}", "test", 401)
	g.Lock()
	g.session, g.cancel = context.WithCancel(context.Background())
	g.token = "test"
	g.Unlock()
	finish <- struct{}{}
	out := wait("done")
	if out["emotion"] != "happy" || out["text"] != "처리 완료" {
		t.Fatal("wrong response")
	}
	d, err := sharedFolder()
	if err != nil {
		t.Fatal(err)
	}
	defer d.Close()
	tr, err := readSession(d, out["session"].(string))
	if err != nil || len(tr.Rows) != 2 || tr.Rows[0].Content != "질문\n[첨부: 보고서.md]" {
		t.Fatal("attachment history")
	}
	start(first, 200)
	start(second, 202)
	<-started
	req("interrupt", `{"id":"wrong"}`, "test", 409)
	req("interrupt", `{"id":"`+second+`"}`, "test", 200)
	wait("cancelled")
	start(first, 409)
	start(third, 202)
	<-started
	g.Lock()
	j := g.job
	at := j.last
	g.Unlock()
	g.expireJob(j, at.Add(progressIdle-time.Second))
	wait("running")
	g.expireJob(j, at.Add(progressIdle))
	wait("timeout")
	start(fourth, 202)
	ctx = <-started
	g.revoke()
	if ctx.Err() == nil || g.job != nil {
		t.Fatal("device revoke")
	}
	select {
	case busy <- struct{}{}:
		<-busy
	case <-time.After(2 * time.Second):
		t.Fatal("runner leaked")
	}
	sessions, err := listSessions(d)
	if err != nil || len(sessions) != 1 {
		t.Fatal("duplicate or cancelled turns")
	}
}
