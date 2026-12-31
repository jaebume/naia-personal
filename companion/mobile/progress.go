package main

import (
	"context"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"time"
)

// Jobs belong to a paired device, not to an HTTP request or a short-lived
// browser session. All state transitions use the same lock as key replacement.
const progressIdle = 5 * time.Minute

var requestID = regexp.MustCompile("^[a-f0-9-]{36}$")

type mobileJob struct {
	id, state, step, session, text, emotion string
	started, last, ended                    time.Time
	log                                     []string
	cancel                                  context.CancelFunc
	usage                                   *responseUsage
}

// Only category and completion state are retained, with no prompt or session IDs.
func recordDailyCount(at time.Time, state string) {
	home, err := os.UserHomeDir()
	if err != nil {
		return
	}
	root := filepath.Join(home, ".naia-runtime", "naia-access")
	if _, err := os.Stat(filepath.Join(root, "daily-v1.bin")); err != nil {
		return
	}
	outcome := map[string]string{"done": "done", "unsaved": "unsaved", "cancelled": "stopped"}[state]
	if outcome == "" {
		outcome = "failed"
	}
	date := at.In(time.FixedZone("KST", 32400)).Format("2006-01-02")
	f, err := os.OpenFile(filepath.Join(root, "daily-phone-"+date+".log"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0600)
	if err == nil {
		defer f.Close()
		fmt.Fprintln(f, "mobile", outcome)
	}
}

func (g *gate) clearJobs() {
	if g.job != nil {
		g.job.cancel()
	}
	g.job = nil
	g.recentJobs = nil
}
func progressLabel(event, item, tool string) string {
	switch event {
	case "thread.started":
		return "Codex 연결됨"
	case "turn.started":
		return "요청 분석 중"
	case "turn.completed":
		return "답변 생성 완료"
	case "item.started", "item.updated", "item.completed":
		done := event == "item.completed"
		switch item {
		case "agent_message":
			if done {
				return "답변 수신"
			}
			return "답변 작성 중"
		case "reasoning", "todo_list":
			return "요청 검토 중"
		case "mcp_tool_call":
			name := map[string]string{
				"aichat_history":  "일반방 글과 인용 원문 읽기",
				"aichat_schedule": "정기 발송 조회", "aichat_schedule_set": "정기 발송 변경 확인",
				"aichat_access": "AIChat 권한 확인", "aichat_post": "AIChat 게시 요청", "aichat_profile": "AIChat 프로필 확인",
				"aichat_inbox": "AIChat 요청 조회", "aichat_current": "AIChat 작업 조회", "aichat_claim": "AIChat 수락 요청",
				"aichat_complete": "AIChat 제출 요청", "chrome_open": "Chrome 페이지 열기", "chrome_read": "Chrome 내용 읽기",
				"chrome_close": "Chrome 닫기", "chrome_selftest": "Chrome 점검",
			}[tool]
			if name == "" {
				name = "도구 요청"
			}
			if done {
				return name + " · 응답 수신"
			}
			return name + " · 진행 중"
		}
	}
	return ""
}
func (j *mobileJob) note(step string) {
	j.last = time.Now()
	if j.step == step {
		return
	}
	j.step = step
	seconds := int(j.last.Sub(j.started) / time.Second)
	j.log = append(j.log, fmt.Sprintf("%02d:%02d  %s", seconds/60, seconds%60, step))
	if len(j.log) > 60 {
		j.log = j.log[1:]
	}
}
func (j *mobileJob) snapshot() obj {
	if j == nil {
		return obj{}
	}
	at := j.ended
	if at.IsZero() {
		at = time.Now()
	}
	return obj{"id": j.id, "state": j.state, "step": j.step, "log": slices.Clone(j.log), "usage": j.usage,
		"seconds": int(at.Sub(j.started) / time.Second), "quiet": int(at.Sub(j.last) / time.Second),
		"session": j.session, "text": j.text, "emotion": j.emotion}
}
func (g *gate) progress(w http.ResponseWriter, r *http.Request, session context.Context) {
	var q struct{ ID string }
	if !read(r, &q) {
		fail(w, 400, "요청 형식 오류")
		return
	}
	g.Lock()
	if g.session != session || session.Err() != nil {
		g.Unlock()
		fail(w, 401, "다시 연결하세요.")
		return
	}
	j := g.job
	if r.URL.Path == "/interrupt" {
		if j == nil || q.ID != j.id || j.state != "running" {
			g.Unlock()
			fail(w, 409, "이미 종료되었거나 저장 중인 작업입니다.")
			return
		}
		j.state = "stopping"
		j.note("중단 요청 중")
		j.cancel()
	}
	result := j.snapshot()
	g.Unlock()
	answer(w, 200, result)
}

type chatRunner func(context.Context, request, profile, string) (string, error)

func (g *gate) startProgress(w http.ResponseWriter, r *http.Request, session context.Context, id string, q request, c profile, run chatRunner) {
	if !requestID.MatchString(id) {
		fail(w, 400, "요청 번호 오류")
		return
	}
	g.Lock()
	if g.session != session || session.Err() != nil || r.Context().Err() != nil {
		g.Unlock()
		fail(w, 401, "다시 연결하세요.")
		return
	}
	if g.job != nil && g.job.id == id {
		result := g.job.snapshot()
		g.Unlock()
		answer(w, 200, result)
		return
	}
	if slices.Contains(g.recentJobs, id) {
		g.Unlock()
		fail(w, 409, "이미 처리한 요청입니다. 대화 기록을 확인하세요.")
		return
	}
	select {
	case busy <- struct{}{}:
	default:
		g.Unlock()
		fail(w, 429, "다른 요청을 처리 중입니다.")
		return
	}
	g.Unlock()
	active, err := chatStart(&q)
	if err != nil {
		<-busy
		fail(w, 409, "대화가 변경되었습니다. 동기화 후 확인하세요.")
		return
	}
	active.Rows = nil
	g.Lock()
	if g.session != session || session.Err() != nil || r.Context().Err() != nil {
		g.Unlock()
		<-busy
		fail(w, 401, "다시 연결하세요.")
		return
	}
	ctx, cancel := context.WithCancel(context.Background())
	j := &mobileJob{id: id, state: "running", started: time.Now(), cancel: cancel, session: q.Session}
	j.note("요청 접수")
	g.job = j
	g.recentJobs = append(g.recentJobs, id)
	if len(g.recentJobs) > 256 {
		g.recentJobs = g.recentJobs[1:]
	}
	result := j.snapshot()
	g.Unlock()
	go g.runProgress(ctx, j, q, c, active, run)
	answer(w, 202, result)
}

// Only actual Codex activity renews the idle interval. Browser polls never do.
func (g *gate) expireJob(j *mobileJob, now time.Time) {
	g.Lock()
	defer g.Unlock()
	if j != g.job || j.state != "running" {
		return
	}
	if now.Sub(j.last) >= progressIdle || now.Sub(j.started) >= time.Hour {
		j.state = "expiring"
		j.cancel()
	}
}
func (g *gate) runProgress(ctx context.Context, j *mobileJob, q request, c profile, t transcript, run chatRunner) {
	// Do not admit a new job until the old heartbeat has exited and the
	// desktop has received its final presence update.
	finished := make(chan struct{})
	stopping := make(chan struct{})
	go func() {
		defer close(finished)
		jobPresence(q.Session, j.started.UnixMilli())
		lastPresence := time.Now()
		ticker := time.NewTicker(time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-stopping:
				return
			case <-ctx.Done():
				return
			case now := <-ticker.C:
				if now.Sub(lastPresence) >= 10*time.Second {
					jobPresence(q.Session, j.started.UnixMilli())
					lastPresence = now
				}
				g.expireJob(j, now)
			}
		}
	}()
	q.progress = func(step string) {
		g.Lock()
		defer g.Unlock()
		if j == g.job && j.state == "running" {
			j.note(step)
		}
	}
	q.reportUsage = func(u responseUsage) {
		g.Lock()
		defer g.Unlock()
		if j == g.job {
			j.usage = &u
			if j.state == "running" {
				j.note(u.label())
			}
		}
	}
	reply, err := run(ctx, q, c, "/chat")
	close(stopping)
	<-finished
	g.Lock()
	defer g.Unlock()
	defer func() { j.cancel(); jobPresence(j.session, 0); <-busy }()
	if j != g.job {
		return
	}
	switch {
	case j.state == "stopping":
		j.state = "cancelled"
		j.note("작업을 중단했습니다. 이미 실행된 동작은 취소되지 않습니다.")
	case j.state == "expiring":
		j.state = "timeout"
		j.note("5분간 새 활동이 없거나 1시간이 지나 중단했습니다. 실행 결과를 확인하세요.")
	case err != nil:
		j.state = "failed"
		j.note("응답 실패 · PC의 Codex 로그인과 모델을 확인하세요.")
	default:
		j.state = "saving"
		j.note("공유 대화에 저장 중")
		g.Unlock()
		d, saveErr := sharedFolder()
		var id string
		if saveErr == nil {
			id, saveErr = writePair(ctx, d, t, q.historyText(), reply)
			d.Close()
		}
		g.Lock()
		if j != g.job {
			return
		}
		j.text, j.emotion = delivery(reply)
		if saveErr == nil {
			j.session = id
			j.state = "done"
			j.note("답변 완료 · PC와 공유됨")
			tell("shared", "휴대폰 대화 저장 완료 · PC에서도 같은 대화를 이어갈 수 있어요.")
		} else {
			j.state = "unsaved"
			j.note("답변 완료 · 저장 여부 불명확. 상세에서 답변과 대화 기록을 확인하세요.")
		}
	}
	j.ended = time.Now()
	if filepath.Base(os.Args[0]) == "mobile-private.exe" {
		go recordDailyCount(j.ended, j.state)
	}
	// Release result text and logs even if the device never reconnects.
	id, ended := j.id, j.ended
	time.AfterFunc(time.Hour, func() {
		g.Lock()
		defer g.Unlock()
		if g.job != nil && g.job.id == id && g.job.ended == ended {
			g.job = nil
		}
	})
}
