package localpty

import (
	"fmt"
	"sync"
)

type StartOptions struct {
	Shell             string
	StartDir          string
	TerminalType      string
	PromptStyle       string
	FileColorEnhanced bool
}

type Session interface {
	Write(data []byte) error
	Resize(cols, rows int) error
	Close() error
}

type OutputCallback func(sessionID string, data []byte)
type ExitCallback func(sessionID string, errMsg string)

type Manager struct {
	mu       sync.RWMutex
	sessions map[string]Session
}

func NewManager() *Manager {
	return &Manager{
		sessions: make(map[string]Session),
	}
}

func (m *Manager) Start(sessionID string, cols, rows int, opts StartOptions, onOutput OutputCallback, onExit ExitCallback) error {
	sess, err := startPlatformPTY(sessionID, cols, rows, opts, onOutput, func(id, errMsg string) {
		m.mu.Lock()
		delete(m.sessions, id)
		m.mu.Unlock()
		if onExit != nil {
			onExit(id, errMsg)
		}
	})
	if err != nil {
		return err
	}
	m.mu.Lock()
	m.sessions[sessionID] = sess
	m.mu.Unlock()
	return nil
}

func (m *Manager) Write(sessionID string, data []byte) error {
	m.mu.RLock()
	sess, ok := m.sessions[sessionID]
	m.mu.RUnlock()
	if !ok {
		return fmt.Errorf("local PTY session not found: %s", sessionID)
	}
	return sess.Write(data)
}

func (m *Manager) Resize(sessionID string, cols, rows int) error {
	m.mu.RLock()
	sess, ok := m.sessions[sessionID]
	m.mu.RUnlock()
	if !ok {
		return nil
	}
	return sess.Resize(cols, rows)
}

func (m *Manager) Close(sessionID string) error {
	m.mu.Lock()
	sess, ok := m.sessions[sessionID]
	delete(m.sessions, sessionID)
	m.mu.Unlock()
	if !ok {
		return nil
	}
	return sess.Close()
}

func (m *Manager) CloseAll() {
	m.mu.Lock()
	all := make([]Session, 0, len(m.sessions))
	for _, s := range m.sessions {
		all = append(all, s)
	}
	m.sessions = make(map[string]Session)
	m.mu.Unlock()
	for _, s := range all {
		_ = s.Close()
	}
}
