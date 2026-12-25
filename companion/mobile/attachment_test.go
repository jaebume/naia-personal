package main

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/jpeg"
	"strings"
	"testing"
)

func TestChatAttachment(t *testing.T) {
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, image.NewRGBA(image.Rect(0, 0, 2, 2)), nil); err != nil {
		t.Fatal(err)
	}
	uri := "data:image/jpeg;base64," + base64.StdEncoding.EncodeToString(buf.Bytes())
	for _, a := range []chatAttachment{{Name: "사진.jpg", Image: uri}, {Name: "글.txt", Body: "본문"}, {Name: "보고서.PDF", Body: "요약"}, {Name: "회의록.hwpx", Body: "내용"}} {
		if !a.valid() {
			t.Fatal(a.Name)
		}
	}
	for _, a := range []chatAttachment{
		{Name: "a"}, {Name: "../a.txt", Body: "x"}, {Name: "a.txt", Body: strings.Repeat("x", maxFile+1)},
		{Name: "a.png", Image: "bad"}, {Name: "a.jpg", Body: "x", Image: uri}, {Name: "a.exe", Body: "x"},
		{Name: "x.pdf", Image: uri}, {Name: "x.txt", Body: "x\x00"}, {Name: "x\u202e.txt", Body: "x"},
		{Name: "a.jpg", Image: uri[:len(uri)-20]},
	} {
		if a.valid() {
			t.Fatal("accepted invalid attachment")
		}
	}
}

func TestAttachmentHistory(t *testing.T) {
	q := request{Text: "설명해 주세요.", Attachment: &chatAttachment{Name: "문서.docx", Body: "private"}}
	if q.historyText() != "설명해 주세요.\n[첨부: 문서.docx]" {
		t.Fatal("unexpected history content")
	}
	q.Attachment = nil
	if q.historyText() != q.Text {
		t.Fatal("expected plain chat")
	}
}
