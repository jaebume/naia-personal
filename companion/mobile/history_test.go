package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestHistoryAPI(t *testing.T) {
	home := t.TempDir()
	t.Setenv("USERPROFILE", home)
	ad := filepath.Join(home, "naia-adk")
	dir := filepath.Join(ad, "conversations")
	os.MkdirAll(dir, 0700)
	os.MkdirAll(filepath.Join(home, ".naia"), 0700)
	os.WriteFile(filepath.Join(home, ".naia", "adk-path"), []byte(ad), 0600)
	d, err := sharedFolder()
	if err != nil {
		t.Fatal(err)
	}
	defer d.Close()
	route := func(q obj) obj {
		data, _ := json.Marshal(q)
		req := httptest.NewRequest("POST", "/poll", bytes.NewReader(data))
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		work(w, req)
		if w.Code != 200 {
			t.Fatal("history endpoint", w.Code)
		}
		var out obj
		json.Unmarshal(w.Body.Bytes(), &out)
		return out
	}
	if route(obj{"session": "latest"})["session"] != "" {
		t.Fatal("empty")
	}
	ctx := context.Background()
	id, e := writePair(ctx, d, transcript{}, "첫 대화", "응답")
	if e != nil {
		t.Fatal(e)
	}
	first := route(obj{"session": "latest"})
	if first["session"] != id || first["rows"] == nil {
		t.Fatal("wrong latest")
	}
	poll := obj{"session": id, "rev": first["rev"]}
	if route(poll)["rows"] != nil {
		t.Fatal("unchanged")
	}
	turn, e := chatStart(&request{Session: id, Rev: fmt.Sprint(first["rev"])})
	if e != nil {
		t.Fatal(e)
	}
	if _, e := writePair(ctx, d, turn, "둘", "두번째"); e != nil {
		t.Fatal(e)
	}
	if len(route(poll)["rows"].([]any)) != 4 {
		t.Fatal("refresh")
	}
	if _, e = chatStart(&request{Session: id, Rev: turn.Rev}); e != errChanged {
		t.Fatal("stale")
	}
	if _, e := writePair(ctx, d, transcript{}, "다른 대화", "독립적으로"); e != nil {
		t.Fatal(e)
	}
	if len(route(poll)["rows"].([]any)) != 4 {
		t.Fatal("session leak")
	}
}
