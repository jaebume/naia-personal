package main

import (
	"bufio"
	"context"
	"crypto/tls"
	"encoding/base64"
	"fmt"
	qr "github.com/skip2/go-qrcode"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// Deployment and new chat / workspace jobs compete for the same slot.
// Once reserved the process must exit, so no request can start after the check.
func (g *gate) reserveDeployment() bool {
	g.Lock()
	defer g.Unlock()
	// A connection timeout is not an acknowledgement that queued work stopped.
	if g.job != nil && g.job.state == "unsaved" || g.dispatch.active() > 0 {
		return false
	}
	select {
	case busy <- struct{}{}:
		g.dispatch.closed = true
		return true
	default:
		return false
	}
}

func main() {
	log.SetOutput(io.Discard)
	exe, err := os.Executable()
	if err != nil || os.Chdir(filepath.Dir(exe)) != nil {
		return
	}
	s := newNode()
	defer s.Close()
	owner, host, e := connect(s)
	if e != nil {
		tell("error", "Tailscale 로그인이나 네트워크를 확인하세요.")
		return
	}
	if host == "" {
		tell("dns", "")
		return
	}
	lc, e := s.LocalClient()
	if e != nil {
		return
	}
	g := &gate{host: host, owner: owner}
	g.who = func(ctx context.Context, addr string) peer {
		info, err := lc.WhoIs(ctx, addr)
		if err != nil || info.Node == nil || info.Node.User == 0 || info.Node.Sharer != 0 || len(info.Node.Tags) > 0 {
			return peer{}
		}
		n := info.Node
		return peer{fmt.Sprint(int64(n.User)), string(n.StableID), strings.Split(n.Name, ".")[0]}
	}
	if !g.load() {
		tell("error", "기존 기기 등록과 계정이 다릅니다. 연결을 차단했습니다.")
		return
	}
	ln, e := s.Listen("tcp", ":443")
	if e != nil {
		tell("error", "전용 HTTPS 수신을 열 수 없습니다.")
		return
	}
	defer ln.Close()
	if stopDispatch, err := g.dispatchPipe(); err == nil {
		defer stopDispatch()
	} else {
		tell("notice", "아바타 작업 연결에 실패했습니다. PC에서 작업을 확인하세요.")
	}
	shutdown, err := g.confirmPipe()
	if err != nil {
		tell("notice", "휴대폰 승인 연결을 사용할 수 없습니다. PC에서 확인하세요.")
	} else {
		defer shutdown()
	}
	cfg := &tls.Config{MinVersion: tls.VersionTLS13, GetCertificate: func(hi *tls.ClientHelloInfo) (*tls.Certificate, error) {
		if !strings.EqualFold(hi.ServerName, host) {
			return nil, fmt.Errorf("wrong SNI")
		}
		cert, err := lc.GetCertificate(hi)
		if err != nil {
			tell("notice", "인증서 발급 실패 · Tailscale DNS 설정을 확인하세요.")
		}
		return cert, err
	}}
	srv := &http.Server{Handler: g, ReadHeaderTimeout: 60 * time.Second, ReadTimeout: 70 * time.Second, WriteTimeout: 160 * time.Second, IdleTimeout: 35 * time.Second, MaxHeaderBytes: 8192}
	go func() {
		if e := srv.Serve(tls.NewListener(ln, cfg)); e != nil && e != http.ErrServerClosed {
			tell("error", "연결이 중단됐습니다.")
		}
	}()
	defer srv.Close()
	link := "https://" + host + "/"
	png, _ := qr.Encode(link, qr.Medium, 228)
	tell("url", link)
	tell("qr", base64.StdEncoding.EncodeToString(png))
	g.status()
	go func() {
		checkVoice()
		for range time.Tick(22 * time.Second) {
			checkVoice()
		}
	}()
	in := bufio.NewScanner(os.Stdin)
	for in.Scan() {
		switch in.Text() {
		case "pair":
			ctx, cancel := context.WithTimeout(context.Background(), 6*time.Second)
			st, e := lc.Status(ctx)
			var chosen peer
			count := 0
			if e == nil {
				for _, p := range st.Peer {
					if fmt.Sprint(int64(p.UserID)) != owner || !p.Online || len(p.TailscaleIPs) == 0 || !(strings.EqualFold(p.OS, "android") || strings.EqualFold(p.OS, "ios")) {
						continue
					}
					info := g.who(ctx, p.TailscaleIPs[0].String())
					if info.Owner != owner || info.ID == "" {
						continue
					}
					count++
					chosen = info
				}
			}
			cancel()
			if count != 1 {
				tell("notice", "같은 계정의 스마트폰 한 대만 Tailscale에 연결하고 다시 시도하세요.")
				continue
			}
			tell("candidate", chosen.Name)
			g.pair(chosen.ID)
		case "repair":
			g.repair()
		case "revoke":
			g.revoke()
		case "deploy-stop":
			if g.reserveDeployment() {
				return
			}
			tell("notice", "진행 중인 작업이나 미저장 답변이 있어 배포를 보류했습니다.")
		case "stop":
			return
		case "check":
			g.status()
		}
	}
}
