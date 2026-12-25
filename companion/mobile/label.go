package main

import (
	"crypto/rand"
	"encoding/hex"
	"os"
	"strings"
)

func nodeLabel() string {
	b, err := os.ReadFile("label.txt")
	if err == nil && len(b) == 12 {
		return strings.TrimSpace(string(b))
	}
	b = []byte(hex.EncodeToString(randBytes(6)))
	if os.WriteFile("label.txt", b, 0600) != nil {
		panic("label")
	}
	return string(b)
}
func randBytes(n int) []byte { b := make([]byte, n); rand.Read(b); return b }
