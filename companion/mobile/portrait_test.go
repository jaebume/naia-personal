package main

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestPortraitHistory(t *testing.T) {
	d, e := os.OpenRoot(t.TempDir())
	if e != nil {
		t.Fatal(e)
	}
	defer d.Close()
	id, e := writePair(context.Background(), d, transcript{}, "첫 질문", "[HAPPY] 반가워요.")
	if e != nil {
		t.Fatal(e)
	}
	a, e := readSession(d, id)
	if e != nil || a.Rows[1].Emotion != "happy" || a.Rows[1].Content != "반가워요." || modelHistory(a)[0].Reply != "반가워요." {
		t.Fatal("speech cue")
	}
	for _, s := range []string{"[기타] 내용", "앞 [THINK] 글", "본문"} {
		if text, tag := delivery(s); text != s || tag != "" {
			t.Fatal("unrelated text")
		}
	}
}

func TestPortraitSelection(t *testing.T) {
	home := t.TempDir()
	t.Setenv("USERPROFILE", home)
	settings := filepath.Join(home, "naia-adk", "naia-settings")
	if e := os.MkdirAll(settings, 0700); e != nil {
		t.Fatal(e)
	}
	set := func(model string) {
		b, _ := json.Marshal(obj{"avatarProvider": "naia-video-avatar", "nvaModel": model})
		if e := os.WriteFile(filepath.Join(settings, "ui-config.json"), b, 0600); e != nil {
			t.Fatal(e)
		}
	}
	for id := range portraitFiles {
		set(filepath.Join(settings, "nva-files", id))
		if activePortrait() != id {
			t.Fatal(id)
		}
	}
	set(filepath.Join(home, "other", "SnowDrum"))
	if activePortrait() != "" {
		t.Fatal("non-library path")
	}
}
