package main

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestCheckinHistory(t *testing.T) {
	d, e := os.OpenRoot(t.TempDir())
	if e != nil {
		t.Fatal(e)
	}
	defer d.Close()
	id := "chat-1798183449184-abcde"
	row := message{Role: "assistant", Content: "안녕하세요.", Proactive: true, Timestamp: time.Now().UnixMilli(), PlayOn: "test"}
	b, _ := json.Marshal(row)
	name := id + ".jsonl"
	if e = d.WriteFile(name, append(b, '\n'), 0600); e != nil {
		t.Fatal(e)
	}
	first, e := readSession(d, id)
	if e != nil {
		t.Fatal(e)
	}
	if _, e = writePair(context.Background(), d, first, "안녕", "반가워요"); e != nil {
		t.Fatal(e)
	}
	next, e := readSession(d, id)
	if e != nil {
		t.Fatal(e)
	}
	h := modelHistory(next)
	if len(h) != 2 || h[0].Question != "" || h[0].Reply != row.Content || h[1].Question != "안녕" || next.Rows[1].Origin != "mobile" {
		t.Fatal("wrong attribution")
	}
	if _, e = writePair(context.Background(), d, first, "stale", "stale"); e == nil {
		t.Fatal("stale write")
	}
	for _, bad := range []string{strings.Replace(string(b), "true", "false", 1), strings.Replace(string(b), "assistant", "user", 1)} {
		if e = d.WriteFile(name, []byte(bad+"\n"), 0600); e != nil {
			t.Fatal(e)
		}
		if _, e = readSession(d, id); e == nil {
			t.Fatal("unpaired row accepted")
		}
	}
}
func TestPresence(t *testing.T) {
	home := t.TempDir()
	t.Setenv("USERPROFILE", home)
	dir := filepath.Join(home, "naia-adk", "naia-settings")
	if os.MkdirAll(dir, 0700) != nil {
		t.Fatal("dir")
	}
	id := "chat-1798183449184-abcde"
	now := time.Now().UnixMilli()
	client := "dddddddd-aaaa-bbbb-cccc-123456789012"
	phonePresence(syncPresence{Client: client, Audio: true}, id)
	phonePresence(syncPresence{Client: client, Busy: true}, id)
	b, e := os.ReadFile(filepath.Join(dir, "checkin-phone.json"))
	if e != nil || !strings.Contains(string(b), "\"busy\":true") {
		t.Fatal("lease")
	}
	for _, age := range []int64{0, 99000} {
		b, _ = json.Marshal(desktopPresence{Session: id, At: now - age, Enabled: true})
		if e = os.WriteFile(filepath.Join(dir, "checkin-pc.json"), b, 0600); e != nil {
			t.Fatal(e)
		}
		if (desktopStatus() != nil) != (age == 0) {
			t.Fatal("stale presence")
		}
	}
}
