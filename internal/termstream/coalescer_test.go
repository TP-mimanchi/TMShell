package termstream

import (
	"bytes"
	"sync"
	"testing"
	"time"
)

func TestHubFastPathAndBurstCoalescing(t *testing.T) {
	var mu sync.Mutex
	var emits [][]byte

	hub := NewHub(func(sessionID string, data []byte) {
		mu.Lock()
		cp := make([]byte, len(data))
		copy(cp, data)
		emits = append(emits, cp)
		mu.Unlock()
	})
	defer hub.CloseAll()

	hub.SetActiveSessions([]string{"s1"})

	// 1. First interactive keystroke echo hits 0ms synchronous fast-path
	hub.Push("s1", []byte("a"))
	mu.Lock()
	if len(emits) != 1 || string(emits[0]) != "a" {
		t.Fatalf("expected immediate 0ms emit for interactive echo, got %d emits", len(emits))
	}
	mu.Unlock()

	// 2. Rapid burst of 50 small chunks within 1ms should coalesce into far fewer emits
	for i := 0; i < 50; i++ {
		hub.Push("s1", []byte("line-chunk\n"))
	}
	time.Sleep(25 * time.Millisecond)

	mu.Lock()
	totalCount := len(emits)
	joined := bytes.Join(emits, nil)
	mu.Unlock()

	if totalCount > 5 {
		t.Fatalf("expected burst of 50 chunks to coalesce into <=5 emits, got %d", totalCount)
	}
	wantLen := 1 + 50*len("line-chunk\n")
	if len(joined) != wantLen {
		t.Fatalf("expected all %d bytes preserved, got %d", wantLen, len(joined))
	}
}

func TestHubBackgroundThrottlingAndCloseFlush(t *testing.T) {
	var mu sync.Mutex
	emits := make(map[string]int)

	hub := NewHub(func(sessionID string, data []byte) {
		mu.Lock()
		emits[sessionID] += len(data)
		mu.Unlock()
	})
	defer hub.CloseAll()

	hub.SetActiveSessions([]string{"active"})

	// Push to inactive background session and immediately close: must flush before exit
	hub.Push("bg1", []byte("final-message"))
	hub.CloseSession("bg1")

	mu.Lock()
	got := emits["bg1"]
	mu.Unlock()
	if got != len("final-message") {
		t.Fatalf("expected CloseSession to flush pending bytes (%d), got %d", len("final-message"), got)
	}
}
