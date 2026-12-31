package main

import (
	"bytes"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"net/http/httptest"
	"testing"
	"time"
)

func TestSessionDeadline(t *testing.T) {
	for _, absolute := range []bool{false, true} {
		g := &gate{token: "test", challenge: "new-signature", idle: time.Now().Add(time.Hour), absolute: time.Now().Add(time.Hour)}
		g.session, g.cancel = context.WithCancel(context.Background())
		if absolute {
			g.absolute = time.Now().Add(30 * time.Millisecond)
		} else {
			g.idle = time.Now().Add(30 * time.Millisecond)
		}
		ctx := g.session
		g.watchExpiry(ctx)
		select {
		case <-ctx.Done():
		case <-time.After(3 * time.Second):
			t.Fatal("silent browser did not expire")
		}
		g.Lock()
		if g.token != "" || g.sessionExpiry != nil || g.challenge != "new-signature" {
			t.Fatal("bad expiry state")
		}
		g.Unlock()
	}
}

func TestSessionExtensionAndReentry(t *testing.T) {
	g := &gate{token: "next", idle: time.Now().Add(time.Minute), absolute: time.Now().Add(time.Hour)}
	g.session, g.cancel = context.WithCancel(context.Background())
	defer g.end()
	// A stale wake following "extend" must schedule the remaining time.
	g.watchExpiry(g.session)
	if g.sessionExpiry == nil || g.session.Err() != nil {
		t.Fatal("lost extension")
	}
	old := g.session
	g.end()
	g.session, g.cancel = context.WithCancel(context.Background())
	g.token = "replacement"
	g.watchExpiry(old)
	if g.token != "replacement" || g.session.Err() != nil || g.sessionExpiry != nil {
		t.Fatal("old timer affected next login")
	}
}

func TestAccess(t *testing.T) {
	t.Chdir(t.TempDir())
	p := peer{"me", "phone1", "myphone"}
	g := gate{host: "private.test", owner: "me", target: "phone1", who: func(context.Context, string) peer { return p }}
	request := func(path string, data obj, auth string, code int) obj {
		b, _ := json.Marshal(data)
		r := httptest.NewRequest("POST", "https://private.test/"+path, bytes.NewReader(b))
		r.Header.Set("Origin", "https://private.test")
		r.Header.Set("X-Naia", "1")
		r.Header.Set("Content-Type", "application/json")
		if auth == "foreign" {
			r.Header.Set("Origin", "https://other.test")
		}
		if auth != "" {
			r.Header.Set("Authorization", "Bearer "+auth)
		}
		w := httptest.NewRecorder()
		g.ServeHTTP(w, r)
		if w.Code != code {
			t.Fatalf("%s: %v wanted %v", path, w.Code, code)
		}
		var m obj
		json.Unmarshal(w.Body.Bytes(), &m)
		return m
	}
	request("challenge", obj{}, "", 403)
	g.code = "test-only"
	g.expires = time.Now().Add(time.Minute)
	p.ID = "phone2"
	request("challenge", obj{}, "", 403)
	p.ID = "phone1"
	p.Owner = "someone"
	request("challenge", obj{}, "", 403)
	p.Owner = "me"
	request("challenge", obj{}, "foreign", 403)
	request("status", obj{}, "wrong", 401)
	key, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	der, _ := x509.MarshalPKIXPublicKey(&key.PublicKey)
	payload := obj{"code": "wrong", "public": base64.StdEncoding.EncodeToString(der)}
	for i := 0; i < 5; i++ {
		request("pair", payload, "", 403)
	}
	if g.allowed(p) {
		t.Fatal("rate limit")
	}
	g.pair(p.ID)
	payload["code"] = g.code
	request("pair", payload, "", 200)
	if !g.load() {
		t.Fatal("device persistence")
	}
	request("pair", payload, "", 403)
	request("challenge", obj{}, "", 200)
	request("login", obj{"signature": "bad"}, "", 403)
	c := request("challenge", obj{}, "", 200)
	digest := sha256.Sum256([]byte(c["challenge"].(string)))
	r, s, _ := ecdsa.Sign(rand.Reader, key, digest[:])
	b := make([]byte, 64)
	r.FillBytes(b[:32])
	s.FillBytes(b[32:])
	sign := obj{"signature": base64.StdEncoding.EncodeToString(b)}
	access := request("login", sign, "", 200)["token"].(string)
	request("login", sign, "", 403)
	request("status", obj{}, access, 200)
	idle := g.idle
	prompt := &confirmation{id: token(), payload: "가상 요청", until: time.Now().Add(time.Minute), vote: make(chan string, 1), ack: make(chan bool, 1)}
	g.approval = prompt
	request("approvals", obj{}, "", 401)
	p.ID = "phone2"
	request("approvals", obj{}, access, 403)
	p.ID = "phone1"
	info := request("approvals", obj{}, access, 200)
	if info["id"] != prompt.id || g.idle != idle {
		t.Fatal("pending or idle timeout changed")
	}
	vote := obj{"id": prompt.id, "choice": "allow", "signature": "bad"}
	request("decide", vote, access, 403)
	vote["choice"] = "always"
	request("decide", vote, access, 409)
	vote["choice"] = "allow"
	voteHash := sha256.Sum256([]byte("naia-approval-v1:" + g.host + ":" + prompt.id + ":deny:" + prompt.payload))
	r, s, _ = ecdsa.Sign(rand.Reader, key, voteHash[:])
	r.FillBytes(b[:32])
	s.FillBytes(b[32:])
	vote["signature"] = base64.StdEncoding.EncodeToString(b)
	request("decide", vote, access, 403)
	vote["choice"] = "deny"
	prompt.until = time.Now().Add(-time.Second)
	request("decide", vote, access, 409)
	prompt.until = time.Now().Add(time.Minute)
	prompt.ack <- true
	request("decide", vote, access, 200)
	if <-prompt.vote != "deny" {
		t.Fatal("decision")
	}
	request("decide", vote, access, 409)
	p.ID = "phone2"
	request("status", obj{}, access, 403)
	p.ID = "phone1"
	request("logout", obj{}, access, 200)
	request("status", obj{}, access, 401)
	g.revoke()
	request("challenge", obj{}, "", 403)
}
