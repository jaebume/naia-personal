package main

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"time"
)

const stt = "http://127.0.0.1:18242"
const tts = "http://127.0.0.1:18243"

var client = http.Client{Transport: &http.Transport{Proxy: nil}, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }, Timeout: 60 * time.Second}

func local(ctx context.Context, url, typ string, buf []byte, max int64) []byte {
	method := "POST"
	if typ == "" {
		method = "GET"
	}
	r, e := http.NewRequestWithContext(ctx, method, url, bytes.NewReader(buf))
	if e != nil {
		return nil
	}
	if typ != "" {
		r.Header.Set("Content-Type", typ)
	}
	resp, e := client.Do(r)
	if e != nil {
		return nil
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return nil
	}
	b, e := io.ReadAll(io.LimitReader(resp.Body, max+1))
	if e != nil || int64(len(b)) > max {
		return nil
	}
	return b
}
func voiceStatus() string {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	var a, b struct{ Service, Voice string }
	json.Unmarshal(local(ctx, stt+"/health", "", nil, 4096), &a)
	json.Unmarshal(local(ctx, tts+"/health", "", nil, 4096), &b)
	if a.Service != "naia-local-whisper-ko" || b.Service != "naia-pulip-ko" {
		return "PC에서 Naia 한국어 음성을 실행하세요"
	}
	return "Whisper · " + map[string]string{"pulip": "풀잎", "seori": "서리", "baram": "바람"}[b.Voice]
}
func checkVoice() { tell("voice", voiceStatus()) }

var speak = make(chan struct{}, 2)

func speechIn(w http.ResponseWriter, r *http.Request) {
	select {
	case speak <- struct{}{}:
		defer func() { <-speak }()
	default:
		fail(w, 429, "음성 처리 중")
		return
	}
	data, e := io.ReadAll(r.Body)
	if e != nil || r.Header.Get("Content-Type") != "audio/pcm" || len(data) < 6400 || len(data) > 1600000 || len(data)%2 != 0 {
		fail(w, 400, "0.2~50초로 녹음하세요.")
		return
	}
	var b bytes.Buffer
	m := multipart.NewWriter(&b)
	f, _ := m.CreateFormFile("file", "phone.wav")
	n := uint32(len(data))
	io.WriteString(f, "RIFF")
	binary.Write(f, binary.LittleEndian, n+36)
	io.WriteString(f, "WAVEfmt ")
	binary.Write(f, binary.LittleEndian, []uint32{16, 65537, 16000, 32000, 1048578})
	io.WriteString(f, "data")
	binary.Write(f, binary.LittleEndian, n)
	f.Write(data)
	m.Close()
	result := local(r.Context(), stt+"/v1/audio/transcriptions", m.FormDataContentType(), b.Bytes(), 30000)
	var v struct{ Text string }
	if json.Unmarshal(result, &v) != nil {
		fail(w, 503, "Whisper 연결 실패")
		return
	}
	if v.Text == "" {
		fail(w, 422, "말소리가 인식되지 않았어요.")
		return
	}
	answer(w, 200, obj{"text": v.Text})
}
func speechOut(w http.ResponseWriter, r *http.Request, text string) {
	select {
	case speak <- struct{}{}:
		defer func() { <-speak }()
	default:
		fail(w, 429, "음성 처리 중")
		return
	}
	s := []rune(text)
	if len(s) > 1500 {
		text = string(s[:1500]) + " 나머지 답변은 화면에서 확인해 주세요."
	}
	b, _ := json.Marshal(obj{"model": "tts", "voice": "default", "input": text, "response_format": "wav"})
	audio := local(r.Context(), tts+"/v1/audio/speech", "application/json", b, 8500000)
	if len(audio) < 44 || string(audio[:4]) != "RIFF" {
		fail(w, 503, "풀잎TTS 연결 실패")
		return
	}
	w.Header().Set("Content-Type", "audio/wav")
	w.Write(audio)
}
