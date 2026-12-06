package termstream

import (
	"sync"
	"time"
)

const (
	// activeBatchWindow coalesces bursty streaming output (~160fps) on visible terminals
	// while interactive typing echoes bypass the timer via the 0ms fast path.
	activeBatchWindow = 6 * time.Millisecond
	// backgroundBatchWindow throttles IPC updates for hidden tabs so 10+ background
	// SSH sessions running logs/top never saturate the WebView main thread.
	backgroundBatchWindow = 80 * time.Millisecond
	// fastPathMaxBytes allows interactive echoes (keystrokes, tab-complete, prompts)
	// to emit synchronously with zero timer latency when the stream was quiet.
	fastPathMaxBytes = 2048
	// maxCoalesceBytes flushes immediately once a batch reaches 64KB.
	maxCoalesceBytes = 64 * 1024
	// maxBackgroundBufferBytes caps buffered output for hidden runaway streams (`yes`)
	// to keep memory bounded per session.
	maxBackgroundBufferBytes = 256 * 1024
)

type EmitFunc func(sessionID string, data []byte)

type sessionBuf struct {
	mu       sync.Mutex
	id       string
	buf      []byte
	timer    *time.Timer
	lastEmit time.Time
	closed   bool
	emit     EmitFunc
	isActive func(string) bool
}

func (s *sessionBuf) push(chunk []byte) {
	if len(chunk) == 0 {
		return
	}

	var toEmit []byte

	s.mu.Lock()
	if s.closed {
		s.mu.Unlock()
		return
	}

	active := s.isActive(s.id)
	now := time.Now()

	// 0ms Fast-Path: Active terminal that was idle >= activeBatchWindow receiving interactive echo
	if active && len(s.buf) == 0 && len(chunk) <= fastPathMaxBytes && now.Sub(s.lastEmit) >= activeBatchWindow {
		s.lastEmit = now
		toEmit = make([]byte, len(chunk))
		copy(toEmit, chunk)
		s.mu.Unlock()
		s.emit(s.id, toEmit)
		return
	}

	s.buf = append(s.buf, chunk...)

	// Guard against runaway output (`yes` / `cat /dev/zero`) on background tabs
	if !active && len(s.buf) > maxBackgroundBufferBytes {
		// Retain the most recent maxCoalesceBytes tail so memory never balloons
		tail := s.buf[len(s.buf)-maxCoalesceBytes:]
		copy(s.buf, tail)
		s.buf = s.buf[:maxCoalesceBytes]
	}

	if len(s.buf) >= maxCoalesceBytes {
		if s.timer != nil {
			s.timer.Stop()
			s.timer = nil
		}
		toEmit = s.takeLocked(now)
		s.mu.Unlock()
		if len(toEmit) > 0 {
			s.emit(s.id, toEmit)
		}
		return
	}

	if s.timer == nil {
		win := backgroundBatchWindow
		if active {
			win = activeBatchWindow
		}
		s.timer = time.AfterFunc(win, s.onTimer)
	}
	s.mu.Unlock()
}

func (s *sessionBuf) onTimer() {
	s.mu.Lock()
	s.timer = nil
	if s.closed || len(s.buf) == 0 {
		s.mu.Unlock()
		return
	}
	toEmit := s.takeLocked(time.Now())
	s.mu.Unlock()
	if len(toEmit) > 0 {
		s.emit(s.id, toEmit)
	}
}

func (s *sessionBuf) flushNow() {
	s.mu.Lock()
	if s.timer != nil {
		s.timer.Stop()
		s.timer = nil
	}
	if len(s.buf) == 0 {
		s.mu.Unlock()
		return
	}
	toEmit := s.takeLocked(time.Now())
	s.mu.Unlock()
	if len(toEmit) > 0 {
		s.emit(s.id, toEmit)
	}
}

func (s *sessionBuf) closeAndFlush() {
	s.mu.Lock()
	if s.closed {
		s.mu.Unlock()
		return
	}
	s.closed = true
	if s.timer != nil {
		s.timer.Stop()
		s.timer = nil
	}
	var toEmit []byte
	if len(s.buf) > 0 {
		toEmit = s.takeLocked(time.Now())
	}
	s.buf = nil
	s.mu.Unlock()
	if len(toEmit) > 0 {
		s.emit(s.id, toEmit)
	}
}

func (s *sessionBuf) takeLocked(now time.Time) []byte {
	s.lastEmit = now
	out := make([]byte, len(s.buf))
	copy(out, s.buf)
	// Shrink backing array if it grew large so idle sessions keep near-zero heap
	if cap(s.buf) > 16*1024 {
		s.buf = nil
	} else {
		s.buf = s.buf[:0]
	}
	return out
}

// Hub manages adaptive terminal output coalescing across all open SSH & Local PTY sessions.
type Hub struct {
	mu          sync.RWMutex
	streams     map[string]*sessionBuf
	activeSet   map[string]struct{}
	hasExplicit bool
	emit        EmitFunc
}

func NewHub(emit EmitFunc) *Hub {
	return &Hub{
		streams:   make(map[string]*sessionBuf),
		activeSet: make(map[string]struct{}),
		emit:      emit,
	}
}

func (h *Hub) isActive(sessionID string) bool {
	h.mu.RLock()
	defer h.mu.RUnlock()
	if !h.hasExplicit {
		return true
	}
	_, ok := h.activeSet[sessionID]
	return ok
}

// SetActiveSessions updates which terminal session IDs are currently visible in the UI
// (supporting both single-tab and multi-pane split views) and immediately flushes newly visible ones.
func (h *Hub) SetActiveSessions(ids []string) {
	var toFlush []*sessionBuf

	h.mu.Lock()
	h.hasExplicit = true
	next := make(map[string]struct{}, len(ids))
	for _, id := range ids {
		if id == "" {
			continue
		}
		next[id] = struct{}{}
		if _, wasActive := h.activeSet[id]; !wasActive {
			if sb, ok := h.streams[id]; ok {
				toFlush = append(toFlush, sb)
			}
		}
	}
	h.activeSet = next
	h.mu.Unlock()

	for _, sb := range toFlush {
		sb.flushNow()
	}
}

func (h *Hub) Push(sessionID string, chunk []byte) {
	if len(chunk) == 0 {
		return
	}
	h.mu.RLock()
	sb, ok := h.streams[sessionID]
	h.mu.RUnlock()

	if !ok {
		h.mu.Lock()
		sb, ok = h.streams[sessionID]
		if !ok {
			sb = &sessionBuf{
				id:       sessionID,
				emit:     h.emit,
				isActive: h.isActive,
			}
			h.streams[sessionID] = sb
		}
		h.mu.Unlock()
	}
	sb.push(chunk)
}

func (h *Hub) CloseSession(sessionID string) {
	h.mu.Lock()
	sb, ok := h.streams[sessionID]
	delete(h.streams, sessionID)
	delete(h.activeSet, sessionID)
	h.mu.Unlock()
	if ok {
		sb.closeAndFlush()
	}
}

func (h *Hub) CloseAll() {
	h.mu.Lock()
	all := make([]*sessionBuf, 0, len(h.streams))
	for _, sb := range h.streams {
		all = append(all, sb)
	}
	h.streams = make(map[string]*sessionBuf)
	h.activeSet = make(map[string]struct{})
	h.mu.Unlock()
	for _, sb := range all {
		sb.closeAndFlush()
	}
}
