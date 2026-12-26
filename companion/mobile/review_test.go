package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func reviewFolder(t *testing.T) *os.Root {
	t.Helper()
	home := t.TempDir()
	t.Setenv("USERPROFILE", home)
	adk := filepath.Join(home, "naia-adk")
	for _, dir := range []string{filepath.Join(home, ".naia"), filepath.Join(adk, "conversations"), filepath.Join(adk, "naia-settings")} {
		if err := os.MkdirAll(dir, 0700); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(home, ".naia", "adk-path"), []byte(adk), 0600); err != nil {
		t.Fatal(err)
	}
	d, err := sharedFolder()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { d.Close() })
	return d
}

func TestReviewPollStability(t *testing.T) {
	d := reviewFolder(t)
	id, err := writePair(context.Background(), d, transcript{}, "질문", "답변")
	if err != nil {
		t.Fatal(err)
	}
	poll := func(q request, want int) obj {
		t.Helper()
		w := httptest.NewRecorder()
		showHistory(w, httptest.NewRequest("POST", "/poll", nil), q)
		var v obj
		if w.Code != want || json.Unmarshal(w.Body.Bytes(), &v) != nil {
			t.Fatal("poll", w.Code)
		}
		return v
	}
	q := request{Session: id}
	first := poll(q, 200)
	q.Rev = first["rev"].(string)
	q.Catalog = first["catalog"].(string)
	second := poll(q, 200)
	if second["rows"] != nil || second["sessions"] != nil {
		t.Fatal("unchanged poll payload")
	}
	if _, err = writePair(context.Background(), d, transcript{}, "새 질문", "답변"); err != nil {
		t.Fatal(err)
	}
	if poll(q, 200)["sessions"] == nil {
		t.Fatal("missing new catalog")
	}
	if err = d.WriteFile(id+".jsonl", []byte("{"), 0600); err != nil {
		t.Fatal(err)
	}
	if poll(q, 503)["missing"] != nil {
		t.Fatal("transient partial write treated as deletion")
	}
	if err = d.Remove(id + ".jsonl"); err != nil {
		t.Fatal(err)
	}
	if poll(q, 200)["missing"] != true {
		t.Fatal("deletion not recognized")
	}
}

func TestReviewIndex(t *testing.T) {
	d := reviewFolder(t)
	ctx := context.Background()
	const count = 48
	var ids []string
	for i := 0; i < count; i++ {
		id, err := writePair(ctx, d, transcript{}, fmt.Sprintf("대화 %d", i), strings.Repeat("연습 문장 ", 500))
		if err != nil {
			t.Fatal(err)
		}
		ids = append(ids, id)
	}
	idx := new(historyIndex)
	reads := 0
	read := func(d *os.Root, id string) (transcript, error) { reads++; return readSession(d, id) }
	scan := func(expected, expectedReads int, force bool) transcript {
		t.Helper()
		reads = 0
		list, selected, err := idx.scan(ctx, d, ids[0], force, read)
		if err != nil || len(list) != expected || reads != expectedReads {
			t.Fatalf("list %d read %d err %v", len(list), reads, err)
		}
		for _, item := range list {
			if item.Rows != nil {
				t.Fatal("cached transcript body")
			}
		}
		return selected
	}
	before := scan(count, count, false)
	if len(before.Rows) != 2 {
		t.Fatal("selected session cold read")
	}
	if scan(count, 0, false).Rows != nil {
		t.Fatal("unexpected cached content")
	}
	if _, err := writePair(ctx, d, before, "새 질문", "새 답변"); err != nil {
		t.Fatal(err)
	}
	after := scan(count, 1, false)
	if after.Rev == before.Rev || len(after.Rows) != 4 {
		t.Fatal("missed append")
	}
	scan(count, 0, false)
	scan(count, 1, true)
	if err := d.Remove(ids[1] + ".jsonl"); err != nil {
		t.Fatal(err)
	}
	scan(count-1, 0, false)
	e := idx.items[ids[0]]
	e.checked = time.Now().Add(-catalogTTL)
	idx.items[ids[0]] = e
	scan(count-1, 1, false)
	if _, err := writePair(ctx, d, before, "stale", "stale"); err != errChanged {
		t.Fatal("stale accepted")
	}
	cancelled, cancel := context.WithCancel(ctx)
	cancel()
	if _, _, err := idx.scan(cancelled, d, "", false, read); err != context.Canceled {
		t.Fatal("cancel ignored")
	}
	t.Logf("cold=%d unchanged=0 append=1 deleted=0 full JSONL parses", count)
}

func TestReviewPresencePoll(t *testing.T) {
	d := reviewFolder(t)
	ctx := context.Background()
	id, err := writePair(ctx, d, transcript{}, "안녕하세요", "반갑습니다")
	if err != nil {
		t.Fatal(err)
	}
	id2, err := writePair(ctx, d, transcript{}, "별도 질문", "별도 답변")
	if err != nil {
		t.Fatal(err)
	}
	root, _ := os.UserHomeDir()
	dir := filepath.Join(root, "naia-adk", "naia-settings")
	pc, _ := json.Marshal(desktopPresence{Session: id2, At: time.Now().UnixMilli(), Enabled: true})
	if err := os.WriteFile(filepath.Join(dir, "checkin-pc.json"), pc, 0600); err != nil {
		t.Fatal(err)
	}
	poll := func(rev string, busy bool) obj {
		t.Helper()
		w := httptest.NewRecorder()
		r := httptest.NewRequest("POST", "/poll", nil)
		showHistory(w, r, request{Session: id, Rev: rev, Sync: &syncPresence{Client: strings.Repeat("d", 36), Busy: busy, Follow: true}})
		var out obj
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &out) != nil || out["pc"] == nil || len(out["sessions"].([]any)) != 2 {
			t.Fatal("missing metadata")
		}
		return out
	}
	first := poll("", true)
	if first["session"] != id || first["rows"] == nil {
		t.Fatal("busy session changed")
	}
	same := poll(first["rev"].(string), true)
	if same["rows"] != nil {
		t.Fatal("duplicate rows")
	}
	presence, err := os.ReadFile(filepath.Join(dir, "checkin-phone.json"))
	if err != nil || !strings.Contains(string(presence), `"busy":true`) {
		t.Fatal("presence not refreshed")
	}
	follow := poll(first["rev"].(string), false)
	if follow["session"] != id2 || follow["rows"] == nil {
		t.Fatal("follow failed")
	}
	// A busy phone may have already received the updated catalog. Once idle,
	// the follow still needs the correct selection in that same catalog.
	w := httptest.NewRecorder()
	showHistory(w, httptest.NewRequest("POST", "/poll", nil), request{
		Session: id, Rev: first["rev"].(string), Catalog: first["catalog"].(string),
		Sync: &syncPresence{Client: strings.Repeat("d", 36), Follow: true},
	})
	var out obj
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &out) != nil || out["session"] != id2 || out["sessions"] == nil || out["rows"] == nil {
		t.Fatal("follow with stable catalog dropped the selected destination")
	}
}

func TestReviewGreeting(t *testing.T) {
	d := reviewFolder(t)
	ctx := context.Background()
	var tr transcript
	for i := 0; i < 10; i++ {
		id, err := writePair(ctx, d, tr, "질문 "+fmt.Sprint(i), strings.Repeat("한국어", 15))
		if err != nil {
			t.Fatal(err)
		}
		tr, err = readSession(d, id)
		if err != nil {
			t.Fatal(err)
		}
	}
	c := profile{AgentName: "나이아", Persona: "친절한 대화", SpeechStyle: "존댓말"}
	get := func(q request, greeting bool) int {
		q.Session = tr.ID
		q.Rev = tr.Rev
		if _, err := chatStart(&q); err != nil {
			t.Fatal(err)
		}
		prompt, tools := modelPrompt(q, c, "/chat")
		if tools == greeting || strings.Contains(prompt, "aichat_post") == greeting || !strings.Contains(prompt, c.Persona) {
			t.Fatal("tool or persona routing")
		}
		if greeting {
			b, _ := json.Marshal(q.History)
			if len(q.History) != 2 || len(b) > greetingHistoryBytes || q.History[0].Question != "질문 8" {
				t.Fatal("wrong greeting window")
			}
		} else if len(q.History) != 10 {
			t.Fatal("lost full history")
		}
		return len(prompt)
	}
	small := get(request{Text: "나이아야, 안녕하세요!"}, true)
	get(request{Text: "고마워요!"}, true)
	get(request{Text: "고마워요! 지금까지 한 일 정리해줘"}, false)
	large := get(request{Text: "응"}, false)
	if small >= large {
		t.Fatal("prompt not reduced")
	}
	for _, s := range []string{"계속해", "보내", "안녕이라고 보내", "안녕?", "응", "인사해", "크롬 열어", "안녕\n글 올려", "수락해"} {
		get(request{Text: s}, false)
	}
	get(request{Text: "안녕", Attachment: &chatAttachment{Name: "test.txt", Body: "x"}}, false)
	if isGreeting(request{Text: "안녕"}, "/draft") || isGreeting(request{Text: "안녕"}, "/summary") {
		t.Fatal("non-chat routing")
	}
	oversized := transcript{Rows: []message{{Content: "질문"}, {Content: strings.Repeat("<", 1000)}}}
	if len(greetingHistory(oversized)) != 0 {
		t.Fatal("escaped JSON exceeds cap")
	}
	t.Logf("synthetic prompt bytes: normal=%d greeting=%d (not token counts)", large, small)
}

func TestReviewHistoryBudget(t *testing.T) {
	tr := transcript{Rows: []message{{Content: strings.Repeat("<", 16000)}, {Content: strings.Repeat("<", 16000)}}}
	b, _ := json.Marshal(modelHistory(tr))
	if len(b) > modelHistoryLimit {
		t.Fatal("JSON history overflow")
	}
}

func TestReviewUsage(t *testing.T) {
	sample := `{"type":"item.completed","item":{"type":"agent_message","text":"완료"}}
{"type":"turn.completed","usage":{"input_tokens":90,"cached_input_tokens":60,"output_tokens":8}}
{"type":"turn.completed","usage":{"input_tokens":110,"cached_input_tokens":30,"output_tokens":12}}`
	u := estimatePrompt("안녕")
	reply, err := readMeteredEvents(strings.NewReader(sample), nil, &u)
	u = u.complete()
	if err != nil || reply != "완료" || u.EstimatedPrompt != 2 || u.Actual == nil || u.Actual.Input != 200 || u.Actual.Cached == nil || *u.Actual.Cached != 90 || u.Actual.Output != 20 {
		t.Fatal("usage mismatch")
	}
	u.addTurn(json.RawMessage(`{"input_tokens":100,"output_tokens":10}`))
	if u.complete().Actual.Input != 300 || u.complete().Actual.Cached != nil || strings.Contains(u.complete().label(), "캐시") {
		t.Fatal("missing cache field reported as zero")
	}
	for _, raw := range []string{`null`, `{}`, `{"input_tokens":5,"output_tokens":-1}`, `{"input_tokens":5,"output_tokens":7,"cached_input_tokens":9}`, `{"input_tokens":"many","output_tokens":1}`} {
		v := estimatePrompt("안녕")
		v.addTurn(json.RawMessage(raw))
		if v.complete().Actual != nil || !strings.Contains(v.complete().label(), "추정") {
			t.Fatal("estimated shown as actual")
		}
	}
	u.addTurn(nil)
	if u.complete().Actual != nil {
		t.Fatal("incomplete totals presented as exact")
	}
}

func TestReviewJobHandoff(t *testing.T) {
	reviewFolder(t)
	g := new(gate)
	ctx, cancel := context.WithCancel(context.Background())
	j := &mobileJob{id: strings.Repeat("b", 36), state: "running", started: time.Now(), cancel: cancel}
	j.note("접수")
	g.job = j
	busy <- struct{}{}
	returned := make(chan struct{})
	finished := make(chan struct{})
	phoneLock.Lock()
	go func() {
		defer close(finished)
		g.runProgress(ctx, j, request{Text: "안녕"}, profile{}, transcript{}, func(ctx context.Context, q request, _ profile, _ string) (string, error) {
			q.reportUsage(estimatePrompt("인사"))
			close(returned)
			return "답변", nil
		})
	}()
	<-returned
	select {
	case busy <- struct{}{}:
		<-busy
		phoneLock.Unlock()
		t.Fatal("busy released before previous presence was cleared")
	case <-time.After(60 * time.Millisecond):
		phoneLock.Unlock()
	}
	select {
	case <-finished:
	case <-time.After(3 * time.Second):
		t.Fatal("stuck cleanup")
	}
	if len(busy) != 0 || j.state != "done" || j.usage == nil || j.snapshot()["usage"] == nil || !strings.Contains(strings.Join(j.log, " "), "추정") {
		t.Fatal("missing terminal state")
	}
	root, _ := os.UserHomeDir()
	b, err := os.ReadFile(filepath.Join(root, "naia-adk", "naia-settings", "checkin-job.json"))
	if err != nil || !strings.Contains(string(b), `"working":0`) {
		t.Fatal("missing terminal presence")
	}
}
