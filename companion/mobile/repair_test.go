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

func TestBrowserRepair(t *testing.T) {
	t.Chdir(t.TempDir())
	phone := peer{"owner", "phone-1", "test-phone"}
	from := phone
	newGate := func() *gate {
		return &gate{host: "test.invalid", owner: phone.Owner, who: func(context.Context, string) peer { return from }}
	}
	g := newGate()
	post := func(path string, body obj, bearer string, want int) obj {
		t.Helper()
		data, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		req := httptest.NewRequest("POST", "https://test.invalid/"+path, bytes.NewReader(data))
		req.Header.Set("Origin", "https://test.invalid")
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Naia", "1")
		if bearer != "" {
			req.Header.Set("Authorization", "Bearer "+bearer)
		}
		rec := httptest.NewRecorder()
		g.ServeHTTP(rec, req)
		if rec.Code != want {
			t.Fatalf("%s returned %d, want %d", path, rec.Code, want)
		}
		var out obj
		if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	browser := func() (*ecdsa.PrivateKey, string) {
		key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
		if err != nil {
			t.Fatal(err)
		}
		der, err := x509.MarshalPKIXPublicKey(&key.PublicKey)
		if err != nil {
			t.Fatal(err)
		}
		return key, base64.StdEncoding.EncodeToString(der)
	}
	oldKey, oldPub := browser()
	newKey, newPub := browser()
	login := func(key *ecdsa.PrivateKey, want int) string {
		t.Helper()
		msg, _ := post("challenge", obj{}, "", 200)["challenge"].(string)
		if msg == "" {
			t.Fatal("expected a sign-in challenge")
		}
		digest := sha256.Sum256([]byte(msg))
		r, s, err := ecdsa.Sign(rand.Reader, key, digest[:])
		if err != nil {
			t.Fatal(err)
		}
		var sig [64]byte
		r.FillBytes(sig[:32])
		s.FillBytes(sig[32:])
		res := post("login", obj{"signature": base64.StdEncoding.EncodeToString(sig[:])}, "", want)
		tok, _ := res["token"].(string)
		if (tok != "") != (want == 200) {
			t.Fatal("unexpected login token state")
		}
		return tok
	}
	checkRegistration := func(key string) {
		t.Helper()
		restarted := newGate()
		if !restarted.load() || restarted.phone != g.phone || g.phone.Peer != phone || g.phone.Public != key {
			t.Fatal("unexpected in-memory or persisted phone registration")
		}
	}

	g.repair()
	if g.code != "" {
		t.Fatal("repair cannot enroll an unregistered phone")
	}
	g.pair(phone.ID)
	post("pair", obj{"public": oldPub, "code": g.code}, "", 200)
	originalToken := login(oldKey, 200)
	stale := post("challenge", obj{}, "", 200)["challenge"].(string)
	fresh := post("challenge", obj{}, "", 200)["challenge"].(string)
	signed := func(msg string) obj {
		digest := sha256.Sum256([]byte(msg))
		r, s, err := ecdsa.Sign(rand.Reader, oldKey, digest[:])
		if err != nil {
			t.Fatal(err)
		}
		var sig [64]byte
		r.FillBytes(sig[:32])
		s.FillBytes(sig[32:])
		return obj{"challenge": msg, "signature": base64.StdEncoding.EncodeToString(sig[:])}
	}
	post("login", signed(stale), "", 409)
	post("approvals", obj{}, originalToken, 200)
	nextToken := post("login", signed(fresh), "", 200)["token"].(string)
	post("login", signed(fresh), "", 409)
	post("approvals", obj{}, originalToken, 401)
	originalToken = nextToken
	originalSession := g.session
	post("pair", obj{"public": newPub, "code": ""}, "", 403)
	checkRegistration(oldPub)

	g.repair()
	if len(g.code) != 12 || g.target != phone.ID || post("challenge", obj{}, "", 200)["pair"] != true {
		t.Fatal("repair was not offered to the enrolled phone")
	}
	request := obj{"public": newPub, "code": g.code}
	from.ID = "other-phone"
	post("challenge", obj{}, "", 403)
	post("pair", request, "", 403)
	from = phone
	from.Owner = "other-owner"
	post("pair", request, "", 403)
	from = phone
	if g.tries != 0 {
		t.Fatal("other devices consumed registration attempts")
	}
	g.expires = time.Now().Add(-time.Second)
	post("pair", request, "", 403)
	checkRegistration(oldPub)
	post("approvals", obj{}, originalToken, 200)

	g.repair()
	request["code"] = g.code
	for i := 1; i <= 5; i++ {
		post("pair", obj{"public": newPub, "code": "wrong"}, "", 403)
		if g.tries != i {
			t.Fatalf("expected %d failed attempts", i)
		}
		checkRegistration(oldPub)
	}
	post("pair", request, "", 403)
	checkRegistration(oldPub)
	if originalSession.Err() != nil {
		t.Fatal("a failed replacement canceled the original session")
	}
	post("approvals", obj{}, originalToken, 200)

	g.repair()
	request["code"] = g.code
	g.approval = &confirmation{id: "pending"}
	post("pair", request, "", 200)
	if originalSession.Err() == nil || g.approval != nil || g.token != "" || g.code != "" {
		t.Fatal("successful replacement left stale authorization state")
	}
	post("pair", request, "", 403)
	post("approvals", obj{}, originalToken, 401)
	checkRegistration(newPub)
	login(oldKey, 403)
	replacementToken := login(newKey, 200)
	post("approvals", obj{}, replacementToken, 200)
	post("approvals", obj{}, originalToken, 401)
	g.end()

	g = newGate()
	if !g.load() {
		t.Fatal("failed to load replacement registration")
	}
	post("approvals", obj{}, replacementToken, 401)
	login(oldKey, 403)
	post("approvals", obj{}, login(newKey, 200), 200)
	g.end()
}
