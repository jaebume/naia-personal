package main

import (
	"bufio"
	"context"
	"encoding/hex"
	"encoding/json"
	"github.com/tailscale/go-winio"
	"golang.org/x/sys/windows"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode/utf16"
)

// The authenticated phone owns this in-memory outbox. The actual queue and
// session limit live on the desktop. Never sync unrelated PC transcripts.
type dispatchOrder struct {
	ID   string `json:"id"`
	Who  string `json:"who"`
	Task string `json:"task"`
	Mode string `json:"mode"`
}
type dispatchReport struct {
	ID      string `json:"id"`
	State   string `json:"state"`
	Phase   string `json:"phase"`
	Start   int64  `json:"start"`
	End     int64  `json:"end"`
	Model   string `json:"model"`
	Answer  string `json:"answer"`
	Partial bool   `json:"partial"`
}
type dispatchItem struct {
	Revision string         `json:"revision"`
	Order    dispatchOrder  `json:"order"`
	Report   dispatchReport `json:"report"`
	Stop     bool           `json:"stop"`
	Created  int64          `json:"created"`
	sent     bool
	ticket   string // private server-assigned identifier, never supplied by the browser
}
type dispatchCount struct {
	Running int `json:"running"`
	Queued  int `json:"queued"`
}
type dispatchPacket struct {
	Board, Access string
	Counts        map[string]dispatchCount
	Models        map[string]string
	Reports       []dispatchReport
}
type dispatchQueue struct {
	pc       dispatchPacket
	seen     time.Time
	items    []dispatchItem
	closed   bool
	previous []string
	revoked  []string
}

var dispatchID = regexp.MustCompile("^[0-9a-f]{32}$")

func (d *dispatchQueue) clear() {
	// A logout is not a revocation. This runs only on unpair/repair. Keep
	// no task text, answers or browser IDs from the previous registration.
	for _, j := range d.items {
		if j.sent && j.active() {
			d.revoked = append(d.revoked, j.ticket)
		}
	}
	if len(d.revoked) > 32 {
		d.revoked = d.revoked[len(d.revoked)-32:]
	}
	d.items = nil
	d.previous = nil
}
func (l dispatchItem) active() bool {
	switch l.Report.State {
	case "sending", "running", "queued", "stopping":
		return true
	}
	return false
}
func (d *dispatchQueue) active() int {
	n := 0
	for _, l := range d.items {
		if l.active() {
			n++
		}
	}
	return n
}
func (d *dispatchQueue) ready() bool {
	return !d.closed && d.pc.Board != "" && time.Since(d.seen) < 15*time.Second
}
func (d *dispatchQueue) find(id string) *dispatchItem {
	for i := range d.items {
		if d.items[i].Order.ID == id {
			return &d.items[i]
		}
	}
	return nil
}
func (d *dispatchQueue) accept(order dispatchOrder) string {
	if slices.Contains(d.previous, order.ID) {
		return "이전에 처리한 요청입니다. PC 작업 내역을 확인하세요."
	}
	if prev := d.find(order.ID); prev != nil {
		if prev.Order == order {
			return ""
		}
		return "중복 요청을 확인해 주세요."
	}
	if !d.ready() {
		return "PC 나이아를 열고 연결을 확인하세요."
	}
	if !(order.Mode == "ask" || order.Mode == "workspace" && (d.pc.Access == "workspace" || d.pc.Access == "project") || order.Mode == "project" && d.pc.Access == "project") {
		return "PC에서 모바일 작업 범위를 확인해 주세요."
	}
	if d.active() >= 24 {
		return "접수한 작업이 많아요. 작업이 끝나면 다시 보내세요."
	}
	if len(d.items) >= 32 {
		for i, item := range d.items {
			if !item.active() {
				d.previous = append(d.previous, item.Order.ID)
				if len(d.previous) > 256 {
					d.previous = d.previous[1:]
				}
				d.items = slices.Delete(d.items, i, i+1)
				break
			}
		}
	}
	d.items = append(d.items, dispatchItem{Order: order, ticket: hex.EncodeToString(randBytes(16)), Revision: token(), Created: time.Now().UnixMilli(), Report: dispatchReport{ID: order.ID, State: "sending", Phase: "PC에 전달 중"}})
	return ""
}
func (d *dispatchQueue) exchange(p dispatchPacket) obj {
	changed := d.pc.Board != p.Board
	for i := range d.items {
		j := &d.items[i]
		if !j.active() {
			continue
		}
		// Don't replay a possibly executed order after a desktop restart.
		if changed || !j.sent && time.Since(time.UnixMilli(j.Created)) > time.Minute {
			j.Report.State = "unknown"
			j.Revision = token()
			j.Report.Phase = "연결이 바뀌었어요. 다시 보내기 전에 PC 내역을 확인하세요."
		}
	}
	for _, r := range p.Reports {
		if !dispatchID.MatchString(r.ID) {
			continue
		}
		if r.State == "stopped" || r.State == "done" || r.State == "failed" {
			d.revoked = slices.DeleteFunc(d.revoked, func(ticket string) bool { return ticket == r.ID })
		}
		idx := slices.IndexFunc(d.items, func(item dispatchItem) bool { return item.ticket == r.ID })
		if idx < 0 {
			continue
		}
		j := &d.items[idx]
		if !j.sent || !j.active() {
			continue
		}
		switch r.State {
		case "queued", "running", "stopping", "done", "stopped", "failed":
			r.ID = j.Order.ID
			if j.Report != r {
				j.Report = r
				j.Revision = token()
			}
		}
	}
	p.Reports = nil
	d.pc = p
	d.seen = time.Now()
	var next *dispatchOrder
	watch, stop := slices.Clone(d.revoked), slices.Clone(d.revoked)
	for i := range d.items {
		j := &d.items[i]
		if !j.active() {
			continue
		}
		watch = append(watch, j.ticket)
		if j.Stop {
			stop = append(stop, j.ticket)
			continue
		}
		if j.Report.State == "sending" && next == nil {
			j.sent = true
			order := j.Order
			order.ID = j.ticket
			next = &order
		}
	}
	return obj{"next": next, "watch": watch, "stop": stop}
}

// An open panel already holds its last snapshot. Reference unchanged rows
// only on explicit opt-in. Reload, mutation and older browsers always get
// complete rows. A revision conveys no authority and is not a PC ticket.
func (d *dispatchQueue) view(known []string) []any {
	items := make([]any, 0, len(d.items))
	for _, j := range d.items {
		if j.Revision != "" && slices.Contains(known, j.Revision) {
			items = append(items, j.Revision)
		} else {
			items = append(items, j)
		}
	}
	return items
}
func (g *gate) dispatchHTTP(w http.ResponseWriter, r *http.Request, session context.Context) {
	r.Body = http.MaxBytesReader(w, r.Body, 40<<10)
	var q dispatchOrder
	var known []string
	switch r.URL.Path {
	case "/house-assign":
		if !read(r, &q) || !dispatchID.MatchString(q.ID) || len(q.Who) > 48 || strings.TrimSpace(q.Task) == "" || len(utf16.Encode([]rune(q.Task))) > 6000 || strings.ContainsRune(q.Task, 0) {
			fail(w, 400, "담당자와 작업 내용을 확인하세요.")
			return
		}
		dir := stateFolder()
		if dir == nil {
			fail(w, 503, "PC의 아바타 폴더를 확인하세요.")
			return
		}
		valid := houseStill(dir, q.Who) != nil
		dir.Close()
		if !valid {
			fail(w, 400, "설치된 아바타를 선택하세요.")
			return
		}
	case "/house-stop":
		var cancel struct{ ID string }
		if !read(r, &cancel) || !dispatchID.MatchString(cancel.ID) {
			fail(w, 400, "요청을 확인하세요.")
			return
		}
		q.ID = cancel.ID
	case "/house-jobs":
		var cursor *struct {
			Known []string `json:"known"`
		}
		if !read(r, &cursor) || cursor == nil || len(cursor.Known) > 32 {
			fail(w, 400, "조회 요청을 확인하세요.")
			return
		}
		known = cursor.Known
	default:
		fail(w, 404, "요청을 확인하세요.")
		return
	}
	g.Lock()
	if g.session != session || session.Err() != nil || r.Context().Err() != nil {
		g.Unlock()
		fail(w, 401, "다시 연결하세요.")
		return
	}
	d := &g.dispatch
	if r.URL.Path == "/house-assign" {
		if msg := d.accept(q); msg != "" {
			g.Unlock()
			fail(w, 409, msg)
			return
		}
	}
	if r.URL.Path == "/house-stop" {
		j := d.find(q.ID)
		if j == nil {
			g.Unlock()
			fail(w, 404, "작업을 찾을 수 없어요.")
			return
		}
		if j.active() && !j.Stop {
			j.Revision = token()
			if !j.sent {
				j.Report.State = "stopped"
				j.Report.Phase = "전달 취소"
			} else {
				j.Stop = true
			}
		}
	}
	snapshot := obj{"ready": d.ready(), "access": d.pc.Access, "models": d.pc.Models, "counts": d.pc.Counts, "items": d.view(known)}
	g.Unlock()
	answer(w, 200, snapshot)
}

// Mutual process checks supplement the current-user-only pipe ACL. A random
// endpoint contains no command data and is only used for local discovery.
func desktopPeer(c net.Conn) bool {
	fd, ok := c.(interface{ Fd() uintptr })
	if !ok {
		return false
	}
	var pid uint32
	if windows.GetNamedPipeClientProcessId(windows.Handle(fd.Fd()), &pid) != nil || pid == 0 {
		return false
	}
	h, e := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
	if e != nil {
		return false
	}
	defer windows.CloseHandle(h)
	b := make([]uint16, 2048)
	n := uint32(len(b))
	if windows.QueryFullProcessImageName(h, 0, &b[0], &n) != nil {
		return false
	}
	home, e := os.UserHomeDir()
	return e == nil && strings.EqualFold(windows.UTF16ToString(b[:n]), filepath.Join(home, ".naia-runtime", "naia-floating-023", "naia-shell.exe"))
}
// Record the first successful exchange after each PC board change. A failed
// write must be retried. Do not publish the board ID or write on every tick.
func (g *gate) noteDesktop(previous string, publish func(bool) error) string {
	g.Lock()
	current := g.dispatch.pc.Board
	g.Unlock()
	if current != "" && current != previous && publish(true) == nil {
		return current
	}
	return previous
}

func (g *gate) dispatchPipe() (func(), error) {
	user, e := windows.GetCurrentProcessToken().GetTokenUser()
	if e != nil {
		return nil, e
	}
	addr := "\\\\.\\pipe\\NaiaHouse-" + token()
	ln, e := winio.ListenPipe(addr, &winio.PipeConfig{SecurityDescriptor: "D:P(A;;GA;;;" + user.User.Sid.String() + ")", InputBufferSize: 65536, OutputBufferSize: 65536})
	if e != nil {
		return nil, e
	}
	path := filepath.Join("..", "naia-access", "house-endpoint.json")
	publish := func(linked bool) error {
		data, _ := json.Marshal(obj{"pipe": addr, "pid": os.Getpid(), "linked": linked})
		if e := os.WriteFile(path+".tmp", data, 0600); e != nil {
			return e
		}
		return os.Rename(path+".tmp", path)
	}
	if e = publish(false); e != nil {
		ln.Close()
		return nil, e
	}
	done := make(chan struct{})
	go func() {
		defer close(done)
		var linkedBoard string
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			c.SetDeadline(time.Now().Add(2 * time.Second))
			if desktopPeer(c) && g.exchangeDesktop(c) {
				linkedBoard = g.noteDesktop(linkedBoard, publish)
			}
			c.Close()
		}
	}()
	return func() { ln.Close(); <-done; os.Remove(path) }, nil
}
func (g *gate) exchangeDesktop(c net.Conn) bool {
	// Two megabytes is a ceiling for rare batches of long final answers.
	// Most heartbeats have no reports and fit in a few hundred bytes.
	raw, err := bufio.NewReader(io.LimitReader(c, 2000001)).ReadBytes('\n')
	var p dispatchPacket
	if err != nil || json.Unmarshal(raw, &p) != nil || len(p.Board) != 36 || len(p.Reports) > 56 {
		return false
	}
	g.Lock()
	out := g.dispatch.exchange(p)
	g.Unlock()
	return json.NewEncoder(c).Encode(out) == nil
}
