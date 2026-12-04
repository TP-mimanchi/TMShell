//go:build !windows

package localpty

import (
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"

	"github.com/creack/pty"

	"tmshell/internal/shellstyle"
)

type unixPTYSession struct {
	ptmx     *os.File
	cmd      *exec.Cmd
	tempPath string
	mu       sync.Mutex
	closed   bool
}

func startPlatformPTY(sessionID string, cols, rows int, opts StartOptions, onOutput OutputCallback, onExit ExitCallback) (Session, error) {
	shell := strings.TrimSpace(opts.Shell)
	if shell == "" {
		shell = os.Getenv("SHELL")
	}
	if shell == "" {
		if runtime.GOOS == "darwin" {
			shell = "/bin/zsh"
		} else {
			shell = "/bin/bash"
		}
	}

	home, _ := os.UserHomeDir()
	baseShell := filepath.Base(shell)
	termType := strings.TrimSpace(opts.TerminalType)
	if termType == "" {
		termType = "xterm-256color"
	}

	env := os.Environ()
	env = append(env,
		"TERM="+termType,
		"COLORTERM=truecolor",
		"LANG=en_US.UTF-8",
	)
	if opts.FileColorEnhanced {
		env = append(env,
			"CLICOLOR=1",
			"LSCOLORS="+shellstyle.MacOSLSCOLORS,
			"LS_COLORS="+shellstyle.EyeFriendlyLSColors,
		)
	}

	var cmd *exec.Cmd
	var tempPath string

	useCustomInit := opts.PromptStyle != "native" || opts.FileColorEnhanced

	switch {
	case useCustomInit && baseShell == "zsh":
		if zd, err := os.MkdirTemp("", "tmshell-zsh-*"); err == nil {
			tempPath = zd
			zshrc := fmt.Sprintf(`export ZDOTDIR="$HOME"
[ -f "$HOME/.zshenv" ] && source "$HOME/.zshenv" 2>/dev/null
[ -f "$HOME/.zprofile" ] && source "$HOME/.zprofile" 2>/dev/null
[ -f "$HOME/.zshrc" ] && source "$HOME/.zshrc" 2>/dev/null
%s
`, shellstyle.ZshInitSnippet(opts.PromptStyle, opts.FileColorEnhanced))
			_ = os.WriteFile(filepath.Join(zd, ".zshrc"), []byte(zshrc), 0o600)
			env = append(env, "ZDOTDIR="+zd)
			cmd = exec.Command(shell, "-i")
		}
	case useCustomInit && baseShell == "bash":
		if f, err := os.CreateTemp("", "tmshell-bash-*.rc"); err == nil {
			tempPath = f.Name()
			rc := fmt.Sprintf(`[ -f /etc/profile ] && source /etc/profile 2>/dev/null
if [ -f "$HOME/.bash_profile" ]; then source "$HOME/.bash_profile" 2>/dev/null; elif [ -f "$HOME/.profile" ]; then source "$HOME/.profile" 2>/dev/null; fi
[ -f "$HOME/.bashrc" ] && source "$HOME/.bashrc" 2>/dev/null
%s
`, shellstyle.BashInitSnippet(opts.PromptStyle, opts.FileColorEnhanced))
			_, _ = f.WriteString(rc)
			_ = f.Close()
			cmd = exec.Command(shell, "--rcfile", tempPath, "-i")
		}
	}

	if cmd == nil {
		cmd = exec.Command(shell, "-l")
	}

	startDir := strings.TrimSpace(opts.StartDir)
	if startDir != "" {
		if strings.HasPrefix(startDir, "~/") && home != "" {
			startDir = filepath.Join(home, startDir[2:])
		} else if startDir == "~" && home != "" {
			startDir = home
		}
		if st, err := os.Stat(startDir); err == nil && st.IsDir() {
			cmd.Dir = startDir
		} else if home != "" {
			cmd.Dir = home
		}
	} else if home != "" {
		cmd.Dir = home
	}

	cmd.Env = env

	if cols <= 0 {
		cols = 80
	}
	if rows <= 0 {
		rows = 24
	}

	ptmx, err := pty.StartWithSize(cmd, &pty.Winsize{
		Rows: uint16(rows),
		Cols: uint16(cols),
	})
	if err != nil {
		if tempPath != "" {
			_ = os.RemoveAll(tempPath)
		}
		return nil, fmt.Errorf("启动本地终端失败 (%s): %w", shell, err)
	}

	sess := &unixPTYSession{
		ptmx:     ptmx,
		cmd:      cmd,
		tempPath: tempPath,
	}

	go func() {
		buf := make([]byte, 8192)
		for {
			n, err := ptmx.Read(buf)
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
				_ = cmd.Wait()
				if tempPath != "" {
					_ = os.RemoveAll(tempPath)
				}
				if onExit != nil {
					onExit(sessionID, errMsg)
				}
				return
			}
		}
	}()

	return sess, nil
}

func (s *unixPTYSession) Write(data []byte) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return fmt.Errorf("session closed")
	}
	_, err := s.ptmx.Write(data)
	return err
}

func (s *unixPTYSession) Resize(cols, rows int) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed || cols <= 0 || rows <= 0 {
		return nil
	}
	return pty.Setsize(s.ptmx, &pty.Winsize{
		Rows: uint16(rows),
		Cols: uint16(cols),
	})
}

func (s *unixPTYSession) Close() error {
	s.mu.Lock()
	if s.closed {
		s.mu.Unlock()
		return nil
	}
	s.closed = true
	tp := s.tempPath
	s.mu.Unlock()

	if s.cmd != nil && s.cmd.Process != nil {
		_ = s.cmd.Process.Kill()
	}
	if tp != "" {
		_ = os.RemoveAll(tp)
	}
	return s.ptmx.Close()
}
