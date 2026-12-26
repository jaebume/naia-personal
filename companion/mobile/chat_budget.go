package main

import (
	"encoding/json"
	"fmt"
	"strings"
)

// This is intentionally a narrow allowlist. Do not infer intent from length:
// "보내", "승인", "응" and other short follow-ups depend on the full context.
func isGreeting(q request, mode string) bool {
	if mode != "/chat" || q.Attachment != nil || q.Name != "" || q.Body != "" || len(q.Text) > 80 {
		return false
	}
	text := strings.ToLower(strings.TrimSpace(strings.TrimRight(strings.TrimSpace(q.Text), ".!！~")))
	for _, prefix := range []string{"나이아야 ", "나이아 ", "나이아야, ", "나이아, "} {
		if strings.HasPrefix(text, prefix) {
			text = strings.TrimPrefix(text, prefix)
			break
		}
	}
	switch text {
	case "안녕", "안녕하세요", "안녕하십니까", "반가워", "반가워요", "반갑습니다", "좋은 아침", "좋은 아침이에요", "하이", "hello", "hi",
		"고마워", "고마워요", "감사해요", "감사합니다", "잘 지내", "잘 지내요", "잘 지냈어", "좋은 하루 보내", "좋은 밤", "thanks", "thank you", "good morning":
		return true
	}
	return false
}

const greetingHistoryBytes = 2048

func greetingHistory(t transcript) []turn {
	out := []turn{}
	remaining := greetingHistoryBytes - 2 // JSON array brackets
	for i := len(t.Rows) - 1; i >= 0 && len(out) < 2; i-- {
		pair := turn{Reply: t.Rows[i].Content}
		if !t.Rows[i].Proactive {
			if i == 0 {
				break
			}
			i--
			pair.Question = t.Rows[i].Content
		}
		if len(pair.Question)+len(pair.Reply) > remaining {
			break
		}
		b, _ := json.Marshal(pair)
		if len(b) > remaining {
			break
		}
		remaining -= len(b) + 1
		out = append(out, pair)
	}
	if len(out) == 2 {
		out[0], out[1] = out[1], out[0]
	}
	return out
}

type tokenUsage struct {
	Input  int64  `json:"input_tokens"`
	Cached *int64 `json:"cached_input_tokens,omitempty"`
	Output int64  `json:"output_tokens"`
}
type responseUsage struct {
	EstimatedPrompt int         `json:"estimatedPromptTokens"`
	Actual          *tokenUsage `json:"actual,omitempty"`
	turns, measured int
}

// A local byte heuristic for text passed through stdin. It cannot measure the
// provider's extra instructions, tool schemas, images or billable amounts.
func estimatePrompt(text string) responseUsage {
	return responseUsage{EstimatedPrompt: (len(text) + 2) / 3}
}
func (u *responseUsage) addTurn(raw json.RawMessage) {
	u.turns++
	var v struct {
		Input  *int64 `json:"input_tokens"`
		Cached *int64 `json:"cached_input_tokens"`
		Output *int64 `json:"output_tokens"`
	}
	if json.Unmarshal(raw, &v) != nil || v.Input == nil || v.Output == nil || *v.Input < 0 || *v.Output < 0 ||
		(v.Cached != nil && (*v.Cached < 0 || *v.Cached > *v.Input)) || *v.Input > 1<<40 || *v.Output > 1<<40 {
		return
	}
	u.measured++
	if u.Actual == nil {
		u.Actual = &tokenUsage{Cached: new(int64)}
	}
	u.Actual.Input += *v.Input
	if v.Cached == nil {
		u.Actual.Cached = nil
	} else if u.Actual.Cached != nil {
		*u.Actual.Cached += *v.Cached // subset of input; never add twice
	}
	u.Actual.Output += *v.Output
}
func (u responseUsage) complete() responseUsage {
	// If any completed turn lacks usage, never present a partial sum as exact.
	if u.measured != u.turns {
		u.Actual = nil
	}
	return u
}
func (u responseUsage) label() string {
	if a := u.Actual; a != nil {
		if a.Cached == nil {
			return fmt.Sprintf("실측 토큰 · 입력 %d · 출력 %d", a.Input, a.Output)
		}
		return fmt.Sprintf("실측 토큰 · 입력 %d (캐시 %d 포함) · 출력 %d", a.Input, *a.Cached, a.Output)
	}
	return fmt.Sprintf("입력문 추정 약 %d토큰 · 실제 사용량 미제공", u.EstimatedPrompt)
}
