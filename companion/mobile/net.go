package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/url"
	"os"
	"strings"
	"sync"
	"tailscale.com/tsnet"
	"time"
)

var events sync.Mutex

func tell(event, value string) {
	events.Lock()
	defer events.Unlock()
	json.NewEncoder(os.Stdout).Encode(map[string]string{"event": event, "value": value})
}
func newNode() *tsnet.Server {
	for _, key := range []string{"TS_AUTHKEY", "TSNET_FORCE_LOGIN", "TS_CLIENT_ID", "TS_CLIENT_SECRET", "TS_ID_TOKEN", "TS_AUDIENCE", "TS_CONTROL_URL"} {
		os.Unsetenv(key)
	}
	return &tsnet.Server{Dir: "./private-net", Hostname: "voice-" + nodeLabel(), UserLogf: func(format string, args ...any) {
		for _, f := range strings.Fields(fmt.Sprintf(format, args...)) {
			if u, e := url.Parse(f); e == nil && u.Scheme == "https" && (u.Host == "login.tailscale.com" || u.Host == "controlplane.tailscale.com") && strings.HasPrefix(u.Path, "/a/") && u.User == nil {
				tell("login", u.String())
			}
		}
	}, Logf: func(string, ...any) {}}
}
func connect(s *tsnet.Server) (string, string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Minute)
	defer cancel()
	st, e := s.Up(ctx)
	if e != nil || st.Self == nil || st.Self.UserID == 0 {
		return "", "", fmt.Errorf("offline")
	}
	id := fmt.Sprint(int64(st.Self.UserID))
	tell("online", "")
	if len(st.CertDomains) == 0 {
		return id, "", nil
	}
	return id, st.CertDomains[0], nil
}
