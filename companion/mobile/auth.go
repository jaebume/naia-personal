package main

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"crypto/x509"
	"embed"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"math/big"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"
)

//go:embed index.html mobile.js portrait.js style.css documents.mjs attachment-libs/*.mjs attachment-libs/*-LICENSE attachment-libs/cmaps/*.bcmap attachment-libs/cmaps/LICENSE
var files embed.FS

type peer struct{ Owner, ID, Name string }
type device struct {
	Peer   peer
	Public string
}
type gate struct {
	sync.Mutex
	dispatch                       dispatchQueue
	music                          musicGrant
	library                        musicIndex
	job                            *mobileJob
	recentJobs                     []string
	approval                       *confirmation
	target                         string
	host, owner                    string
	who                            func(context.Context, string) peer
	phone                          device
	code, challenge, token         string
	expires, valid, idle, absolute time.Time
	tries                          int
	cancel                         context.CancelFunc
	session                        context.Context
	sessionExpiry                  *time.Timer
}

func token() string         { return base64.RawURLEncoding.EncodeToString(randBytes(32)) }
func same(a, b string) bool { return a != "" && subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1 }
func (g *gate) load() bool {
	data, e := os.ReadFile("phone.json")
	if os.IsNotExist(e) {
		return true
	}
	return e == nil && json.Unmarshal(data, &g.phone) == nil && g.phone.Peer.ID != "" && g.phone.Peer.Owner == g.owner && pub(g.phone.Public) != nil
}
func (g *gate) status() {
	g.Lock()
	defer g.Unlock()
	tell("phone", g.phone.Peer.Name)
}
func (g *gate) pair(target string) {
	g.Lock()
	defer g.Unlock()
	if g.phone.Peer.ID != "" {
		return
	}
	g.issueCode(target)
}

// Called only from the local panel's stdin. No remote enrollment request.
func (g *gate) repair() {
	g.Lock()
	defer g.Unlock()
	if id := g.phone.Peer.ID; id != "" {
		g.challenge = ""
		g.issueCode(id)
	}
}
func (g *gate) issueCode(target string) {
	n, e := rand.Int(rand.Reader, big.NewInt(1000000000000))
	if e != nil {
		return
	}
	g.code = fmt.Sprintf("%012d", n.Int64())
	g.expires = time.Now().Add(5 * time.Minute)
	g.tries = 0
	g.target = target
	tell("code", g.code)
}
func (g *gate) end() {
	if g.sessionExpiry != nil {
		g.sessionExpiry.Stop()
		g.sessionExpiry = nil
	}
	g.music = musicGrant{}
	g.library = musicIndex{}
	if g.cancel != nil {
		g.cancel()
	}
	g.token = ""
	g.challenge = ""
}

// Called with the gate held. Expire idle sessions even if the browser's
// timers are suspended. A previous login's callback cannot end a new login.
// An extension only moves the deadline; recheck it on wake instead of
// resetting a timer on every request.
func (g *gate) watchExpiry(session context.Context) {
	if session == nil || session != g.session || g.token == "" {
		return
	}
	delay := min(time.Until(g.idle), time.Until(g.absolute))
	if delay <= 0 {
		// An in-flight device challenge is independent of the expired token.
		challenge := g.challenge
		g.end()
		g.challenge = challenge
		return
	}
	g.sessionExpiry = time.AfterFunc(delay, func() {
		g.Lock()
		defer g.Unlock()
		g.watchExpiry(session)
	})
}
func (g *gate) revoke() {
	g.Lock()
	defer g.Unlock()
	g.clearJobs()
	g.end()
	g.code = ""
	g.approval = nil
	if e := os.Remove("phone.json"); e != nil && !os.IsNotExist(e) {
		tell("error", "기기 해제에 실패했습니다. 연결을 종료하세요.")
		return
	}
	g.phone = device{}
	g.dispatch.clear()
	tell("phone", "")
}
func (g *gate) validPeer(p peer) bool {
	if p.Owner != g.owner || p.ID == "" || p.Name == "" {
		return false
	}
	if g.phone.Peer.ID != "" {
		return p.ID == g.phone.Peer.ID
	}
	return g.target == p.ID && g.code != "" && time.Now().Before(g.expires) && g.tries < 5
}
func (g *gate) allowed(p peer) bool { g.Lock(); defer g.Unlock(); return g.validPeer(p) }
func pub(s string) *ecdsa.PublicKey {
	der, e := base64.StdEncoding.DecodeString(s)
	if e != nil {
		return nil
	}
	k, e := x509.ParsePKIXPublicKey(der)
	if e != nil {
		return nil
	}
	key, ok := k.(*ecdsa.PublicKey)
	if !ok || key.Curve != elliptic.P256() {
		return nil
	}
	return key
}
func answer(w http.ResponseWriter, code int, data any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(data)
}

type obj = map[string]any

func fail(w http.ResponseWriter, n int, msg string) { answer(w, n, obj{"error": msg}) }
func read(r *http.Request, v any) bool {
	if r.Header.Get("Content-Type") != "application/json" {
		return false
	}
	d := json.NewDecoder(r.Body)
	d.DisallowUnknownFields()
	return d.Decode(v) == nil && d.Decode(new(any)) == io.EOF
}
func (g *gate) auth(w http.ResponseWriter, r *http.Request, p peer) {
	var req struct{ Code, Public, Signature, Challenge string }
	if !read(r, &req) {
		fail(w, 400, "요청 형식 오류")
		return
	}
	g.Lock()
	defer g.Unlock()
	denied := func() { fail(w, 403, "기기 등록 또는 인증을 확인하세요.") }
	if !g.validPeer(p) {
		denied()
		return
	}
	canPair := g.target == p.ID && g.code != "" && g.tries < 5 && time.Now().Before(g.expires)
	switch r.URL.Path {
	case "/pair":
		if !canPair {
			denied()
			return
		}
		g.tries++
		if !same(g.code, req.Code) {
			tell("notice", "코드가 일치하지 않습니다. 남은 횟수 "+fmt.Sprint(5-g.tries))
		}
		if !same(g.code, req.Code) || pub(req.Public) == nil {
			if g.tries == 5 {
				g.code = ""
				tell("phone", g.phone.Peer.Name)
			}
			denied()
			return
		}
		deviceInfo := device{p, req.Public}
		b, _ := json.Marshal(deviceInfo)
		if os.WriteFile("pair.tmp", b, 0600) != nil || os.Rename("pair.tmp", "phone.json") != nil {
			fail(w, 500, "등록 실패")
			return
		}
		g.end()
		g.approval = nil
		g.clearJobs()
		g.phone = deviceInfo
		g.dispatch.clear()
		g.code = ""
		tell("phone", p.Name)
		answer(w, 200, obj{"ok": true})
	case "/challenge":
		if canPair {
			answer(w, 200, obj{"pair": true})
			return
		}
		g.challenge = "naia-mobile-v1:" + g.host + ":" + token()
		g.valid = time.Now().Add(60 * time.Second)
		kid := sha256.Sum256([]byte(g.phone.Public))
		answer(w, 200, obj{"challenge": g.challenge, "kid": base64.StdEncoding.EncodeToString(kid[:])})
	case "/login":
		msg := g.challenge
		// An older tab must not consume a newer tab's one-use challenge.
		// The field is optional only for the previous signed client.
		if req.Challenge != "" && (!same(msg, req.Challenge) || time.Now().After(g.valid)) {
			fail(w, 409, "연결 요청이 만료됐거나 다른 탭에서 새 요청을 시작했습니다. 등록은 유지됩니다. 다시 연결하세요.")
			return
		}
		g.challenge = ""
		sig, e := base64.StdEncoding.DecodeString(req.Signature)
		key := pub(g.phone.Public)
		digest := sha256.Sum256([]byte(msg))
		if canPair || msg == "" || time.Now().After(g.valid) {
			fail(w, 403, "인증 시간이 지났습니다. 다른 나이아 탭을 닫고 다시 시도하세요.")
			return
		}
		if e != nil || len(sig) != 64 || key == nil || !ecdsa.Verify(key, digest[:], new(big.Int).SetBytes(sig[:32]), new(big.Int).SetBytes(sig[32:])) {
			tell("notice", "브라우저 키 불일치 · 본인 휴대폰이라면 브라우저 재등록을 이용하세요.")
			fail(w, 403, "등록 키가 다릅니다. PC 나이아 모바일에서 ‘브라우저 재등록’을 누르고 여기서 다시 연결하세요.")
			return
		}
		g.end()
		g.session, g.cancel = context.WithCancel(context.Background())
		g.token = token()
		g.idle = time.Now().Add(15 * time.Minute)
		g.absolute = time.Now().Add(4 * time.Hour)
		g.watchExpiry(g.session)
		tell("authenticated", p.Name)
		answer(w, 200, obj{"token": g.token})
	}
}
func (g *gate) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	h := w.Header()
	h.Set("Cache-Control", "no-store")
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Referrer-Policy", "no-referrer")
	h.Set("X-Frame-Options", "DENY")
	h.Set("Permissions-Policy", "microphone=(self), camera=(), geolocation=()")
	// GLTFLoader decodes the embedded PNG in a verified mesh via a local
	// object URL. No remote image, script or network origin is added.
	h.Set("Content-Security-Policy", "default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'self'; connect-src 'self' blob:; img-src data: blob:; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
	if r.TLS == nil || r.Host != g.host || r.URL.RawQuery != "" || r.URL.RawPath != "" {
		fail(w, 403, "접근 거부")
		return
	}
	p := g.who(r.Context(), r.RemoteAddr)
	if !g.allowed(p) && r.Method == "GET" && r.URL.Path == "/" && p.Owner == g.owner && p.ID != "" {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.WriteHeader(403)
		io.WriteString(w, "<!doctype html><html lang=ko><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><title>나이아 모바일</title><h2>휴대폰 등록을 확인하세요</h2><p>PC의 나이아 모바일 창에서 휴대폰 등록을 눌러 주세요. 12자리 숫자가 표시되면 아래 버튼을 누르세요.</p><p><a href='/'>등록 화면 다시 열기</a></p><p>이미 다른 기기를 등록했다면 기존 기기로만 접속할 수 있습니다.</p></html>")
		return
	}
	if !g.allowed(p) {
		fail(w, 403, "PC에서 기기를 확인하세요.")
		return
	}
	if r.Method == "GET" {
		if strings.HasPrefix(r.URL.Path, "/bgm-stream/") {
			g.streamMusic(w, r, p)
			return
		}
		typ := map[string]string{"/": "text/html", "/mobile.js": "text/javascript", "/portrait.js": "text/javascript", "/style.css": "text/css"}[r.URL.Path]
		if r.URL.Path == "/documents.mjs" || strings.HasPrefix(r.URL.Path, "/attachment-libs/") {
			switch {
			case strings.HasSuffix(r.URL.Path, ".mjs"):
				typ = "text/javascript"
			case strings.HasSuffix(r.URL.Path, ".bcmap"):
				typ = "application/octet-stream"
			case strings.HasSuffix(r.URL.Path, "LICENSE"):
				typ = "text/plain"
			}
		}
		if typ == "" {
			http.NotFound(w, r)
			return
		}
		file := strings.TrimPrefix(r.URL.Path, "/")
		if file == "" {
			file = "index.html"
		}
		if file == "index.html" {
			tell("notice", "등록 가능한 스마트폰에서 웹 화면을 열었습니다.")
		}
		b, err := files.ReadFile(file)
		if err != nil {
			http.NotFound(w, r)
			return
		}
		if strings.HasPrefix(typ, "text/") {
			typ += "; charset=utf-8"
		}
		h.Set("Content-Type", typ)
		w.Write(b)
		return
	}
	if r.Method != "POST" || r.Header.Get("Origin") != "https://"+g.host || r.Header.Get("X-Naia") != "1" {
		fail(w, 403, "접근 거부")
		return
	}
	limit := int64(512 << 10)
	if r.URL.Path == "/stt" {
		limit = 1600044
	}
	r.Body = http.MaxBytesReader(w, r.Body, limit)
	switch r.URL.Path {
	case "/pair", "/challenge", "/login":
		g.auth(w, r, p)
		return
	}
	g.Lock()
	if g.token != "" && (!time.Now().Before(g.idle) || !time.Now().Before(g.absolute)) {
		g.watchExpiry(g.session)
	}
	if !g.validPeer(p) || g.token == "" || !same("Bearer "+g.token, r.Header.Get("Authorization")) || !time.Now().Before(g.idle) || !time.Now().Before(g.absolute) {
		g.Unlock()
		fail(w, 401, "다시 연결하세요.")
		return
	}
	if r.URL.Path != "/poll" && r.URL.Path != "/approvals" && r.URL.Path != "/portrait" && r.URL.Path != "/progress" && r.URL.Path != "/bgm-stop" &&
		r.URL.Path != "/house" && r.URL.Path != "/house-portrait" && r.URL.Path != "/house-jobs" {
		g.idle = time.Now().Add(15 * time.Minute)
	}
	session := g.session
	if r.URL.Path == "/logout" {
		g.end()
		g.Unlock()
		answer(w, 200, obj{})
		return
	}
	g.Unlock()
	if r.URL.Path == "/approvals" || r.URL.Path == "/decide" {
		g.confirmHTTP(w, r, session)
		return
	}
	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()
	stop := context.AfterFunc(session, cancel)
	defer stop()
	if r.URL.Path == "/progress" || r.URL.Path == "/interrupt" {
		g.progress(w, r, session)
		return
	}
	if r.URL.Path == "/house" || r.URL.Path == "/house-portrait" {
		houseHTTP(w, r.WithContext(ctx))
		return
	}
	if r.URL.Path == "/house-jobs" || r.URL.Path == "/house-assign" || r.URL.Path == "/house-stop" {
		g.dispatchHTTP(w, r.WithContext(ctx), session)
		return
	}
	g.handleWork(w, r.WithContext(ctx), session)
}
