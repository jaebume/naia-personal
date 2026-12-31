package main

import (
	"bufio"
	"context"
	"crypto/ecdsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"github.com/tailscale/go-winio"
	"golang.org/x/sys/windows"
	"io"
	"math/big"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"time"
)

// No TCP listener. The directory is private to this Windows account.
func (g *gate) confirmPipe() (func(), error) {
	user, e := windows.GetCurrentProcessToken().GetTokenUser()
	if e != nil {
		return nil, e
	}
	addr := "\\\\.\\pipe\\NaiaConfirm-" + token()
	ln, e := winio.ListenPipe(addr, &winio.PipeConfig{SecurityDescriptor: "D:P(A;;GA;;;" + user.User.Sid.String() + ")", InputBufferSize: 65536, OutputBufferSize: 4096})
	if e != nil {
		return nil, e
	}
	path := filepath.Join("..", "naia-access", "confirmation-endpoint.json")
	data, _ := json.Marshal(obj{"pipe": addr, "pid": os.Getpid()})
	if e = os.WriteFile(path+".tmp", data, 0600); e == nil {
		e = os.Rename(path+".tmp", path)
	}
	if e != nil {
		ln.Close()
		return nil, e
	}
	go func() {
		for {
			c, e := ln.Accept()
			if e != nil {
				return
			}
			go g.waitConfirm(c)
		}
	}()
	return func() { ln.Close(); os.Remove(path) }, nil
}

type confirmation struct {
	remember    bool
	id, payload string
	until       time.Time
	vote        chan string
	ack         chan bool
}

func (g *gate) waitConfirm(c net.Conn) {
	defer c.Close()
	c.SetDeadline(time.Now().Add(3 * time.Second))
	reader := bufio.NewReaderSize(c, 40000)
	raw, e := reader.ReadSlice('\n')
	var item struct {
		Title, Detail, Source, Site string
		Until                       int64
	}
	if e != nil || json.Unmarshal(raw, &item) != nil || len(item.Detail) == 0 || len(item.Detail) > 18000 {
		return
	}
	switch item.Title {
	case "AIChat 일반방 게시", "Chrome 페이지 열기", "AIChat 작업 수락", "AIChat 답변 전송",
		"AIChat 정기 발송 시작", "AIChat 정기 발송 중지":
	default:
		return
	}
	if item.Source != "PC" && item.Source != "모바일" {
		return
	}
	until := time.UnixMilli(item.Until)
	if time.Until(until) <= 0 || time.Until(until) > 60*time.Second {
		return
	}
	p := &confirmation{id: token(), payload: string(raw), until: until, vote: make(chan string, 1), ack: make(chan bool, 1)}
	p.remember = item.Title == "Chrome 페이지 열기" && item.Site != ""
	g.Lock()
	if g.phone.Peer.ID == "" || g.approval != nil {
		g.Unlock()
		return
	}
	g.approval = p
	g.Unlock()
	defer func() {
		g.Lock()
		if g.approval == p {
			g.approval = nil
		}
		g.Unlock()
	}()
	c.SetDeadline(until)
	done := make(chan bool, 1)
	go func() { s, e := reader.ReadString('\n'); done <- e == nil && s == "ok\n" }()
	select {
	case <-done:
		return
	case <-time.After(time.Until(until)):
		return
	case v := <-p.vote:
		if _, e := io.WriteString(c, v+"\n"); e != nil {
			p.ack <- false
			return
		}
		p.ack <- <-done
	}
}
func (g *gate) confirmHTTP(w http.ResponseWriter, r *http.Request, session context.Context) {
	var q struct{ ID, Choice, Signature string }
	if !read(r, &q) {
		fail(w, 400, "요청 형식 오류")
		return
	}
	g.Lock()
	if session == nil || session != g.session || session.Err() != nil || g.token == "" || time.Now().After(g.absolute) || time.Now().After(g.idle) {
		g.Unlock()
		fail(w, 401, "다시 연결하세요.")
		return
	}
	p := g.approval
	if p != nil && !time.Now().Before(p.until) {
		p = nil
	}
	if r.URL.Path == "/approvals" {
		out := obj{}
		if p != nil {
			out = obj{"id": p.id, "payload": p.payload, "ms": time.Until(p.until).Milliseconds()}
		}
		g.Unlock()
		answer(w, 200, out)
		return
	}
	if p == nil || !same(q.ID, p.id) || (q.Choice != "allow" && q.Choice != "deny" && !(q.Choice == "always" && p.remember)) {
		g.Unlock()
		fail(w, 409, "이미 처리됐거나 만료된 요청입니다.")
		return
	}
	sig, e := base64.StdEncoding.DecodeString(q.Signature)
	key := pub(g.phone.Public)
	msg := fmt.Sprintf("naia-approval-v1:%s:%s:%s:%s", g.host, p.id, q.Choice, p.payload)
	digest := sha256.Sum256([]byte(msg))
	if e != nil || key == nil || len(sig) != 64 || !ecdsa.Verify(key, digest[:], new(big.Int).SetBytes(sig[:32]), new(big.Int).SetBytes(sig[32:])) {
		g.Unlock()
		fail(w, 403, "기기 키 확인 실패")
		return
	}
	g.approval = nil
	p.vote <- q.Choice
	g.Unlock()
	select {
	case ok := <-p.ack:
		if ok {
			answer(w, 200, obj{"ok": true})
			return
		}
	case <-time.After(3 * time.Second):
	}
	fail(w, 409, "결과 미확인 · PC 또는 나이아의 작업 결과를 확인하세요.")
}
