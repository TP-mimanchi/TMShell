//go:build windows

package localpty

import (
	"context"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"

	"github.com/UserExistsError/conpty"
)

type windowsPTYSession struct {
	cpty   *conpty.ConPty
	mu     sync.Mutex
	closed bool
}

func startPlatformPTY(sessionID string, cols, rows int, opts StartOptions, onOutput OutputCallback, onExit ExitCallback) (Session, error) {
	if cols <= 0 {
		cols = 80
	}
	if rows <= 0 {
		rows = 24
	}

	shell := strings.TrimSpace(opts.Shell)
	if shell == "" {
		shell = "powershell.exe"
		if _, err := exec.LookPath(shell); err != nil {
			shell = "cmd.exe"
		}
	}

	cptyOpts := []conpty.ConPtyOption{
		conpty.ConPtyDimensions(cols, rows),
	}
	home, _ := os.UserHomeDir()
	startDir := strings.TrimSpace(opts.StartDir)
	if startDir != "" {
		if (strings.HasPrefix(startDir, "~/") || strings.HasPrefix(startDir, `~\`)) && home != "" {
			startDir = filepath.Join(home, startDir[2:])
		} else if startDir == "~" && home != "" {
			startDir = home
		}
		if st, err := os.Stat(startDir); err == nil && st.IsDir() {
			cptyOpts = append(cptyOpts, conpty.ConPtyWorkDir(startDir))
		} else if home != "" {
			cptyOpts = append(cptyOpts, conpty.ConPtyWorkDir(home))
		}
	} else if home != "" {
		cptyOpts = append(cptyOpts, conpty.ConPtyWorkDir(home))
	}

	cpty, err := conpty.Start(shell, cptyOpts...)
	if err != nil {
		return nil, fmt.Errorf("failed to start Windows ConPTY (%s): %w", shell, err)
	}

	sess := &windowsPTYSession{
		cpty: cpty,
	}

	go func() {
		buf := make([]byte, 8192)
		for {
			n, err := cpty.Read(buf)
			if n > 0 && onOutput != nil {
				chunk := make([]byte, n)
				copy(chunk, buf[:n])
				onOutput(sessionID, chunk)
			}
			if err != nil {
				var errMsg string
				if err != io.EOF {
					sess.mu.Lock()
					wasClosed := sess.closed
					sess.mu.Unlock()
					if !wasClosed {
						errMsg = err.Error()
					}
				}
				_, _ = cpty.Wait(context.Background())
				if onExit != nil {
					onExit(sessionID, errMsg)
				}
				return
			}
		}
	}()

	return sess, nil
}

func (s *windowsPTYSession) Write(data []byte) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return fmt.Errorf("session closed")
	}
	_, err := s.cpty.Write(data)
	return err
}

func (s *windowsPTYSession) Resize(cols, rows int) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed || cols <= 0 || rows <= 0 {
		return nil
	}
	return s.cpty.Resize(cols, rows)
}

func (s *windowsPTYSession) Close() error {
	s.mu.Lock()
	if s.closed {
		s.mu.Unlock()
		return nil
	}
	s.closed = true
	s.mu.Unlock()
	return s.cpty.Close()
}
