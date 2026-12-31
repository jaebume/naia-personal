package main

import (
	"context"
	"encoding/json"
	"net"
	"strings"
	"testing"
	"time"
)

func deskPacket() dispatchPacket {
	return dispatchPacket{Board: strings.Repeat("x", 36), Access: "project"}
}
func order(id string) dispatchOrder {
	return dispatchOrder{ID: strings.Repeat(id, 32), Task: "test " + id, Who: "A", Mode: "workspace"}
}
func TestDispatchLifecycle(t *testing.T) {
	var d dispatchQueue
	p := deskPacket()
	a, b := order("a"), order("b")
	if d.accept(a) == "" {
		t.Fatal("accepted offline")
	}
	d.exchange(p)
	if d.accept(a) != "" || d.accept(a) != "" || d.accept(b) != "" || d.active() != 2 {
		t.Fatal("idempotence")
	}
	ta, tb := d.find(a.ID).ticket, d.find(b.ID).ticket
	if ta == a.ID || tb == b.ID || ta == tb {
		t.Fatal("unscoped tickets")
	}
	if d.exchange(p)["next"].(*dispatchOrder).ID != ta || d.exchange(p)["next"].(*dispatchOrder).ID != ta {
		t.Fatal("lost ack changed the request")
	}
	p.Reports = []dispatchReport{{ID: ta, State: "running"}, {ID: "private", State: "done", Answer: "not requested"}}
	if d.exchange(p)["next"].(*dispatchOrder).ID != tb || d.find("private") != nil {
		t.Fatal("order or private PC data")
	}
	d.find(b.ID).Stop = true
	p.Reports = []dispatchReport{{ID: ta, State: "done", Answer: "ok"}, {ID: tb, State: "queued"}}
	out := d.exchange(p)
	if len(out["stop"].([]string)) != 1 || d.active() != 1 {
		t.Fatal("cancel target")
	}
	p.Board = strings.Repeat("y", 36)
	out = d.exchange(p)
	if d.active() != 0 || d.find(a.ID).Report.Answer != "ok" || d.find(b.ID).Report.State != "unknown" || len(out["watch"].([]string)) != 0 {
		t.Fatal("replayed after restart")
	}
	d.clear()
	if d.find(a.ID) != nil {
		t.Fatal("previous phone retained")
	}
}
func TestDispatchAccessAndConnection(t *testing.T) {
	var d dispatchQueue
	p := deskPacket()
	p.Access = "ask"
	d.exchange(p)
	a := order("a")
	if d.accept(a) == "" {
		t.Fatal("granted tools")
	}
	a.Mode = "ask"
	if d.accept(a) != "" {
		t.Fatal("question denied")
	}
	a.Task = "other"
	if d.accept(a) == "" {
		t.Fatal("id reused")
	}
	d.seen = time.Now().Add(-time.Minute)
	if d.ready() {
		t.Fatal("stale")
	}
	d.items[0].Created = time.Now().Add(-2 * time.Minute).UnixMilli()
	d.exchange(p)
	if d.active() != 0 {
		t.Fatal("stale unclaimed job")
	}
}
func TestDispatchWire(t *testing.T) {
	var g gate
	client, server := net.Pipe()
	defer client.Close()
	defer server.Close()
	client.SetDeadline(time.Now().Add(3 * time.Second))
	server.SetDeadline(time.Now().Add(3 * time.Second))
	p := deskPacket()
	g.dispatch.exchange(p)
	if g.dispatch.accept(order("b")) != "" {
		t.Fatal("accept")
	}
	finish := make(chan bool, 1)
	go func() { finish <- g.exchangeDesktop(server) }()
	if json.NewEncoder(client).Encode(p) != nil {
		t.Fatal("request")
	}
	var out struct {
		Next  dispatchOrder
		Watch []string
	}
	if json.NewDecoder(client).Decode(&out) != nil || len(out.Watch) != 1 || out.Next.ID != out.Watch[0] || out.Next.ID == order("b").ID || !<-finish {
		t.Fatal("wire")
	}
}
func TestDispatchDeployment(t *testing.T) {
	g := gate{session: context.Background()}
	g.dispatch.exchange(deskPacket())
	_ = g.dispatch.accept(order("a"))
	if g.reserveDeployment() {
		t.Fatal("deployment accepted during handoff")
	}
	g.dispatch.seen = time.Now().Add(-time.Minute)
	if g.reserveDeployment() {
		t.Fatal("disconnected PC still owns an unfinished order")
	}
}

func TestDesktopHandshakeOnBoardChange(t *testing.T) {
	g := gate{session: context.Background()}
	calls := 0
	publish := func(linked bool) error {
		if !linked {
			t.Fatal("unexpected disconnect")
		}
		calls++
		if calls == 2 {
			return context.DeadlineExceeded
		}
		return nil
	}
	previous := g.noteDesktop("", publish)
	p := deskPacket()
	g.dispatch.exchange(p)
	previous = g.noteDesktop(previous, publish)
	previous = g.noteDesktop(previous, publish)
	if previous != p.Board || calls != 1 {
		t.Fatal("first connection and unchanged heartbeat")
	}
	p.Board = strings.Repeat("d", 32)
	g.dispatch.exchange(p)
	previous = g.noteDesktop(previous, publish)
	if previous == p.Board || calls != 2 {
		t.Fatal("failed update must not be marked published")
	}
	if g.noteDesktop(previous, publish) != p.Board || calls != 3 {
		t.Fatal("new desktop exchange was not recorded")
	}
}

func TestDispatchStopBeforeReceipt(t *testing.T) {
	var d dispatchQueue
	p := deskPacket()
	d.exchange(p)
	a, b := order("a"), order("b")
	_ = d.accept(a)
	_ = d.accept(b)
	// Simulate a dropped reply, followed by a cancel on the phone. The next
	// poll may transmit only B and an instruction to stop A.
	lost := d.exchange(p)["next"].(*dispatchOrder)
	d.find(a.ID).Stop = true
	reply := d.exchange(p)
	if reply["next"].(*dispatchOrder).ID != d.find(b.ID).ticket || reply["stop"].([]string)[0] != lost.ID {
		t.Fatal("cancelled instruction retransmitted")
	}
	p.Reports = []dispatchReport{{ID: lost.ID, State: "stopped"}}
	d.exchange(p)
	if d.find(a.ID).Report.State != "stopped" || d.find(a.ID).Report.ID != a.ID {
		t.Fatal("missing cancel confirmation")
	}
}
func TestDispatchRevocation(t *testing.T) {
	var d dispatchQueue
	p := deskPacket()
	d.exchange(p)
	a := order("c")
	_ = d.accept(a)
	old := d.exchange(p)["next"].(*dispatchOrder)
	d.clear()
	_ = d.accept(a)
	out := d.exchange(p)
	if out["next"].(*dispatchOrder).ID == old.ID || out["stop"].([]string)[0] != old.ID {
		t.Fatal("registration isolation")
	}
	p.Reports = []dispatchReport{{ID: old.ID, State: "done", Answer: "previous"}}
	d.exchange(p)
	if d.find(a.ID).Report.Answer != "" || len(d.revoked) != 0 {
		t.Fatal("report crossed registration")
	}
}

func TestDispatchDelta(t *testing.T) {
	var d dispatchQueue
	p := deskPacket()
	d.exchange(p)
	a := order("d")
	a.Task = strings.Repeat("점검", 3000)
	_ = d.accept(a)
	ord := d.exchange(p)["next"].(*dispatchOrder)
	first := d.view(nil)[0].(dispatchItem)
	if first.Revision == "" || first.Revision == ord.ID {
		t.Fatal("invalid revision")
	}
	if d.view([]string{first.Revision})[0] != first.Revision {
		t.Fatal("resent unchanged order")
	}
	p.Reports = []dispatchReport{{ID: ord.ID, State: "running", Answer: "preview"}}
	d.exchange(p)
	running := d.view([]string{first.Revision})[0].(dispatchItem)
	d.exchange(p)
	if d.view([]string{running.Revision})[0] != running.Revision {
		t.Fatal("duplicate PC report caused retransmit")
	}
	p.Reports = []dispatchReport{{ID: ord.ID, State: "done", Answer: strings.Repeat("결과", 6000)}}
	d.exchange(p)
	last := d.view([]string{running.Revision})[0].(dispatchItem)
	full, _ := json.Marshal(d.view(nil))
	delta, _ := json.Marshal(d.view([]string{last.Revision}))
	if len(delta) > 64 || len(full) < 50000 || strings.Contains(string(full), ord.ID) || d.view(nil)[0].(dispatchItem).Report.Answer != last.Report.Answer {
		t.Fatal("missing result or private ticket in response")
	}
	t.Logf("initial bytes=%d, unchanged=%d", len(full), len(delta))
}
func TestDispatchEvictionAndCapacity(t *testing.T) {
	var d dispatchQueue
	p := deskPacket()
	d.exchange(p)
	for i := 0; i < 60; i++ {
		q := order("a")
		q.ID = strings.Repeat("0", 30) + string("0123456789abcdef"[i/16]) + string("0123456789abcdef"[i%16])
		if reason := d.accept(q); reason != "" {
			t.Fatal(reason)
		}
		next := d.exchange(p)["next"].(*dispatchOrder)
		if i < 36 {
			p.Reports = []dispatchReport{{ID: next.ID, State: "done"}}
		} else {
			p.Reports = []dispatchReport{{ID: next.ID, State: "running"}}
		}
		d.exchange(p)
	}
	if d.active() != 24 || len(d.items) != 32 || d.accept(order("b")) == "" {
		t.Fatal("queue capacity")
	}
	if reason := d.accept(order("0")); !strings.Contains(reason, "이전에") {
		t.Fatal("evicted order accepted twice")
	}
}
