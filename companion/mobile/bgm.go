package main

import (
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"syscall"
)

type bgmTrack struct {
	file, digest string
	size         int64
}

// The four distinct tracks in the standard PC library. No client-provided
// path is accepted. The fifth name (atelier.mp3) aliases Afternoon Whispers.
var bgmLibrary = map[string]bgmTrack{
	"afternoon": {"Afternoon Whispers.mp3", "4a504bc3054218d57afef8def091f8af5a1fd6a5af3f668b8d69923001d455ba", 3445293},
	"frosted":   {"Frosted Horizons.mp3", "b5f06830dc074044c2dec7affa7e47ec893d8c4ef69e09ba924ba9d6f2a8bbd5", 4326237},
	"intro":     {"intro.mp3", "9e1aa7dd986552934bb14b1e2a7d36c75b45773467458372d6950896754d1860", 2902245},
	"lounge":    {"lounge.mp3", "6bd06ad787136fe69c5c441360d3bdd0e59725372357b2d6cc085e7e76a9a332", 3106413},
}

var bgmSlots = make(chan struct{}, 2)

func openMusicFolder() *os.Root {
	dir, err := os.UserHomeDir()
	if err != nil {
		return nil
	}
	for _, part := range []string{"naia-adk", "naia-settings", "bgm-musics"} {
		dir = filepath.Join(dir, part)
		st, err := os.Lstat(dir)
		if err != nil || !st.IsDir() || st.Sys().(*syscall.Win32FileAttributeData).FileAttributes&syscall.FILE_ATTRIBUTE_REPARSE_POINT != 0 {
			return nil
		}
	}
	root, err := os.OpenRoot(dir)
	if err != nil {
		return nil
	}
	return root
}

func checkedBGM(track bgmTrack) []byte {
	if track.size < 1 || track.size > 5<<20 {
		return nil
	}
	root := openMusicFolder()
	if root == nil {
		return nil
	}
	defer root.Close()
	f, err := root.Open(track.file)
	if err != nil {
		return nil
	}
	defer f.Close()
	if !plainTranscript(root, track.file, f) {
		return nil
	}
	st, err := f.Stat()
	if err != nil || st.Size() != track.size {
		return nil
	}
	// Verify exactly the bytes sent, with no second open or client-provided range.
	data := make([]byte, int(track.size))
	if _, err := io.ReadFull(f, data); err != nil || version(data) != track.digest {
		return nil
	}
	return data
}

// The gate checks device, bearer token, origin and session expiry first.
func serveBGM(w http.ResponseWriter, r *http.Request) {
	var body struct{ Track string }
	if !read(r, &body) {
		fail(w, 400, "곡 선택을 확인해 주세요.")
		return
	}
	track, ok := bgmLibrary[body.Track]
	if !ok {
		fail(w, 404, "등록된 곡만 선택할 수 있어요.")
		return
	}
	select {
	case bgmSlots <- struct{}{}:
		defer func() { <-bgmSlots }()
	default:
		fail(w, 429, "잠시 후 다시 재생해 주세요.")
		return
	}
	if r.Context().Err() != nil {
		return
	}
	b := checkedBGM(track)
	if r.Context().Err() != nil {
		return
	}
	if b == nil {
		fail(w, 409, "PC에서 이 곡의 원본 파일을 확인해 주세요.")
		return
	}
	w.Header().Set("Content-Type", "audio/mpeg")
	w.Header().Set("Content-Length", strconv.Itoa(len(b)))
	w.Write(b)
}
