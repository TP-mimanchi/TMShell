package sshclient

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"golang.org/x/crypto/ssh"
	"golang.org/x/crypto/ssh/knownhosts"

	"tmshell/internal/model"
	"tmshell/internal/shellstyle"
)

type OutputCallback func(sessionID string, data []byte)
type ExitCallback func(sessionID string, errMsg string)

type ConnectOptions struct {
	TimeoutSec        int
	TerminalType      string
	KeepAliveEnabled  bool
	KeepAliveInterval int
	HostKeyPolicy     string // "accept-new" | "strict" | "ignore"
	PromptStyle       string // "hacker" | "minimal" | "native"
	FileColorEnhanced bool
}

type Session struct {
	ID      string
	Host    model.HostConfig
	Client  *ssh.Client
	SSHSess *ssh.Session
	Stdin   io.WriteCloser
	stopKA  chan struct{}
	mu      sync.Mutex
	closed  bool
}

type Manager struct {
	mu             sync.RWMutex
	sessions       map[string]*Session
	knownHostsPath string
	knownHostsMu   sync.Mutex
}

func NewManager(knownHostsPath string) *Manager {
	return &Manager{
		sessions:       make(map[string]*Session),
		knownHostsPath: knownHostsPath,
	}
}

// BuildClientConfig creates an ssh.ClientConfig for the given host config.
func (m *Manager) BuildClientConfig(h model.HostConfig, opts ConnectOptions) (*ssh.ClientConfig, error) {
	timeoutSec := opts.TimeoutSec
	if timeoutSec <= 0 {
		timeoutSec = 15
	}

	var authMethods []ssh.AuthMethod

	if h.AuthType == "privateKey" {
		signer, err := loadSigner(h.PrivateKeyPath, h.PrivateKeyContent, h.Passphrase)
		if err != nil {
			return nil, fmt.Errorf("私钥加载失败: %w", err)
		}
		authMethods = append(authMethods, ssh.PublicKeys(signer))
	}

	if h.Password != "" {
		authMethods = append(authMethods, ssh.Password(h.Password))
		authMethods = append(authMethods, ssh.KeyboardInteractive(
			func(user, instruction string, questions []string, echos []bool) ([]string, error) {
				answers := make([]string, len(questions))
				for i := range questions {
					answers[i] = h.Password
				}
				return answers, nil
			},
		))
	}

	if len(authMethods) == 0 {
		if signers := loadDefaultSigners(); len(signers) > 0 {
			authMethods = append(authMethods, ssh.PublicKeys(signers...))
		}
	}

	if len(authMethods) == 0 {
		return nil, errors.New("请提供密码或私钥凭据（未找到可用的默认 SSH 密钥）")
	}

	var hostKeyCB ssh.HostKeyCallback
	switch opts.HostKeyPolicy {
	case "ignore":
		hostKeyCB = ssh.InsecureIgnoreHostKey()
	case "strict":
		hostKeyCB = m.strictHostKeyCallback()
	default:
		hostKeyCB = m.tofuHostKeyCallback()
	}

	return &ssh.ClientConfig{
		User:            h.Username,
		Auth:            authMethods,
		HostKeyCallback: hostKeyCB,
		Timeout:         time.Duration(timeoutSec) * time.Second,
	}, nil
}

func loadDefaultSigners() []ssh.Signer {
	home, err := os.UserHomeDir()
	if err != nil {
		return nil
	}
	candidates := []string{
		filepath.Join(home, ".ssh", "id_ed25519"),
		filepath.Join(home, ".ssh", "id_rsa"),
		filepath.Join(home, ".ssh", "id_ecdsa"),
	}
	var signers []ssh.Signer
	for _, p := range candidates {
		raw, err := os.ReadFile(p)
		if err != nil {
			continue
		}
		if s, err := ssh.ParsePrivateKey(raw); err == nil {
			signers = append(signers, s)
		}
	}
	return signers
}

func loadSigner(keyPath, keyContent, passphrase string) (ssh.Signer, error) {
	var raw []byte
	var err error
	if strings.TrimSpace(keyContent) != "" {
		raw = []byte(keyContent)
	} else if strings.TrimSpace(keyPath) != "" {
		p := strings.TrimSpace(keyPath)
		if strings.HasPrefix(p, "~/") {
			if home, herr := os.UserHomeDir(); herr == nil {
				p = filepath.Join(home, p[2:])
			}
		}
		raw, err = os.ReadFile(p)
		if err != nil {
			return nil, fmt.Errorf("读取私钥文件失败: %w", err)
		}
	} else {
		if signers := loadDefaultSigners(); len(signers) > 0 {
			return signers[0], nil
		}
		return nil, errors.New("未指定私钥路径或私钥内容")
	}

	if passphrase != "" {
		return ssh.ParsePrivateKeyWithPassphrase(raw, []byte(passphrase))
	}
	return ssh.ParsePrivateKey(raw)
}

func (m *Manager) strictHostKeyCallback() ssh.HostKeyCallback {
	return func(hostname string, remote net.Addr, key ssh.PublicKey) error {
		if m.knownHostsPath == "" {
			return errors.New("未配置 known_hosts 文件路径")
		}
		m.knownHostsMu.Lock()
		defer m.knownHostsMu.Unlock()

		if _, err := os.Stat(m.knownHostsPath); os.IsNotExist(err) {
			return fmt.Errorf("严格校验模式下未找到主机 %s 的已知指纹（可在设置中切换为「首次自动信任」）", hostname)
		}
		cb, err := knownhosts.New(m.knownHostsPath)
		if err != nil {
			return fmt.Errorf("读取 known_hosts 失败: %w", err)
		}
		err = cb(hostname, remote, key)
		if err != nil {
			return fmt.Errorf("主机指纹严格校验未通过 (%s): %w", hostname, err)
		}
		return nil
	}
}

func (m *Manager) tofuHostKeyCallback() ssh.HostKeyCallback {
	return func(hostname string, remote net.Addr, key ssh.PublicKey) error {
		if m.knownHostsPath == "" {
			return errors.New("未配置 known_hosts 文件路径")
		}
		m.knownHostsMu.Lock()
		defer m.knownHostsMu.Unlock()

		if _, err := os.Stat(m.knownHostsPath); os.IsNotExist(err) {
			if err := os.MkdirAll(filepath.Dir(m.knownHostsPath), 0o700); err != nil {
				return fmt.Errorf("创建 known_hosts 目录失败: %w", err)
			}
			if err := os.WriteFile(m.knownHostsPath, []byte{}, 0o600); err != nil {
				return fmt.Errorf("初始化 known_hosts 文件失败: %w", err)
			}
		}

		cb, err := knownhosts.New(m.knownHostsPath)
		if err != nil {
			return fmt.Errorf("读取或解析 known_hosts 失败 (%s): %w（可在「设置 → 数据与安全」清空已知指纹）", m.knownHostsPath, err)
		}
		err = cb(hostname, remote, key)
		if err == nil {
			return nil
		}

		var keyErr *knownhosts.KeyError
		if errors.As(err, &keyErr) {
			if len(keyErr.Want) == 0 {
				line := knownhosts.Line([]string{knownhosts.Normalize(hostname)}, key)
				f, ferr := os.OpenFile(m.knownHostsPath, os.O_APPEND|os.O_WRONLY|os.O_CREATE, 0o600)
				if ferr != nil {
					return fmt.Errorf("写入主机指纹失败: %w", ferr)
				}
				_, werr := f.WriteString(line + "\n")
				cerr := f.Close()
				if werr != nil {
					return fmt.Errorf("保存主机指纹失败: %w", werr)
				}
				if cerr != nil {
					return fmt.Errorf("关闭 known_hosts 失败: %w", cerr)
				}
				return nil
			}
			return fmt.Errorf("主机指纹已变更 (%s)，可在「设置 → 数据与安全」清空已知指纹或检查 %s", hostname, m.knownHostsPath)
		}
		return err
	}
}

// detectRemoteShell silently probes whether the remote host has bash/zsh and mktemp.
func detectRemoteShell(client *ssh.Client) string {
	s, err := client.NewSession()
	if err != nil {
		return ""
	}
	done := make(chan string, 1)
	go func() {
		defer s.Close()
		var out bytes.Buffer
		s.Stdout = &out
		cmd := `sh -c 'command -v mktemp >/dev/null 2>&1 || exit 1; shname=$(basename "${SHELL:-}"); if [ "$shname" = "zsh" ] && command -v zsh >/dev/null 2>&1; then echo zsh; elif command -v bash >/dev/null 2>&1; then echo bash; fi'`
		if err := s.Run(cmd); err != nil {
			done <- ""
			return
		}
		done <- strings.TrimSpace(out.String())
	}()

	select {
	case sh := <-done:
		return sh
	case <-time.After(2 * time.Second):
		// Actively close the probe session so the goroutine unblocks immediately
		_ = s.Close()
		return ""
	}
}

func buildStyledRemoteStartCmd(remoteShell string, opts ConnectOptions) string {
	switch remoteShell {
	case "zsh":
		snippet := shellstyle.ZshInitSnippet(opts.PromptStyle, opts.FileColorEnhanced)
		return fmt.Sprintf(`_TMS_ZD=$(mktemp -d /tmp/.tmshell_zsh.XXXXXX) && export _TMS_ZD && cat <<'__TMSHELL_EOF__' > "$_TMS_ZD/.zshrc"
export ZDOTDIR="$HOME"
rm -rf "$_TMS_ZD" 2>/dev/null
unset _TMS_ZD
[ -f "$HOME/.zshenv" ] && source "$HOME/.zshenv" 2>/dev/null
[ -f "$HOME/.zprofile" ] && source "$HOME/.zprofile" 2>/dev/null
[ -f "$HOME/.zshrc" ] && source "$HOME/.zshrc" 2>/dev/null
%s
__TMSHELL_EOF__
ZDOTDIR="$_TMS_ZD" exec zsh -i`, snippet)
	case "bash":
		snippet := shellstyle.BashInitSnippet(opts.PromptStyle, opts.FileColorEnhanced)
		return fmt.Sprintf(`_TMS_RC=$(mktemp /tmp/.tmshell_rc.XXXXXX) && export _TMS_RC && cat <<'__TMSHELL_EOF__' > "$_TMS_RC"
rm -f "$_TMS_RC" 2>/dev/null
unset _TMS_RC
[ -f /etc/profile ] && . /etc/profile 2>/dev/null
if [ -f "$HOME/.bash_profile" ]; then . "$HOME/.bash_profile" 2>/dev/null; elif [ -f "$HOME/.profile" ]; then . "$HOME/.profile" 2>/dev/null; fi
[ -f "$HOME/.bashrc" ] && . "$HOME/.bashrc" 2>/dev/null
%s
__TMSHELL_EOF__
exec bash --rcfile "$_TMS_RC" -i`, snippet)
	default:
		return ""
	}
}

// DialClient dials an SSH server and returns the raw *ssh.Client (useful for standalone SFTP).
func (m *Manager) DialClient(h model.HostConfig, opts ConnectOptions) (*ssh.Client, error) {
	cfg, err := m.BuildClientConfig(h, opts)
	if err != nil {
		return nil, err
	}
	addr := net.JoinHostPort(h.Host, fmt.Sprintf("%d", h.Port))
	client, err := ssh.Dial("tcp", addr, cfg)
	if err != nil {
		return nil, fmt.Errorf("SSH 连接失败 (%s): %w", addr, err)
	}
	return client, nil
}

// Connect establishes an interactive SSH PTY session and starts streaming output.
func (m *Manager) Connect(
	sessionID string,
	h model.HostConfig,
	cols, rows int,
	opts ConnectOptions,
	onOutput OutputCallback,
	onExit ExitCallback,
) error {
	if cols <= 0 {
		cols = 80
	}
	if rows <= 0 {
		rows = 24
	}

	client, err := m.DialClient(h, opts)
	if err != nil {
		return err
	}

	// Detect remote shell if hacker prompt or enhanced file colors are enabled
	var styledCmd string
	if opts.PromptStyle != "native" || opts.FileColorEnhanced {
		if sh := detectRemoteShell(client); sh != "" {
			styledCmd = buildStyledRemoteStartCmd(sh, opts)
		}
	}

	sshSess, err := client.NewSession()
	if err != nil {
		_ = client.Close()
		return fmt.Errorf("创建 SSH 会话失败: %w", err)
	}

	termType := strings.TrimSpace(opts.TerminalType)
	if termType == "" {
		termType = "xterm-256color"
	}

	modes := ssh.TerminalModes{
		ssh.ECHO:          1,
		ssh.TTY_OP_ISPEED: 14400,
		ssh.TTY_OP_OSPEED: 14400,
	}
	if err := sshSess.RequestPty(termType, rows, cols, modes); err != nil {
		_ = sshSess.Close()
		_ = client.Close()
		return fmt.Errorf("申请 PTY 失败: %w", err)
	}

	stdin, err := sshSess.StdinPipe()
	if err != nil {
		_ = sshSess.Close()
		_ = client.Close()
		return fmt.Errorf("获取 Stdin 失败: %w", err)
	}
	stdout, err := sshSess.StdoutPipe()
	if err != nil {
		_ = sshSess.Close()
		_ = client.Close()
		return fmt.Errorf("获取 Stdout 失败: %w", err)
	}
	stderr, err := sshSess.StderrPipe()
	if err != nil {
		_ = sshSess.Close()
		_ = client.Close()
		return fmt.Errorf("获取 Stderr 失败: %w", err)
	}

	if styledCmd != "" {
		if err := sshSess.Start(styledCmd); err != nil {
			// Fallback to plain login shell
			if serr := sshSess.Shell(); serr != nil {
				_ = sshSess.Close()
				_ = client.Close()
				return fmt.Errorf("启动远程 Shell 失败: %w", serr)
			}
		}
	} else {
		if err := sshSess.Shell(); err != nil {
			_ = sshSess.Close()
			_ = client.Close()
			return fmt.Errorf("启动远程 Shell 失败: %w", err)
		}
	}

	sess := &Session{
		ID:      sessionID,
		Host:    h,
		Client:  client,
		SSHSess: sshSess,
		Stdin:   stdin,
		stopKA:  make(chan struct{}),
	}

	m.mu.Lock()
	m.sessions[sessionID] = sess
	m.mu.Unlock()

	if opts.KeepAliveEnabled {
		kaSec := h.KeepAliveInterval
		if kaSec <= 0 {
			kaSec = opts.KeepAliveInterval
		}
		if kaSec <= 0 {
			kaSec = 30
		}
		go func() {
			ticker := time.NewTicker(time.Duration(kaSec) * time.Second)
			defer ticker.Stop()
			for {
				select {
				case <-sess.stopKA:
					return
				case <-ticker.C:
					_, _, err := client.SendRequest("keepalive@openssh.com", true, nil)
					if err != nil {
						return
					}
				}
			}
		}()
	}

	readStream := func(r io.Reader) {
		buf := make([]byte, 8192)
		for {
			n, err := r.Read(buf)
			if n > 0 && onOutput != nil {
				chunk := make([]byte, n)
				copy(chunk, buf[:n])
				onOutput(sessionID, chunk)
			}
			if err != nil {
				return
			}
		}
	}

	go readStream(stderr)
	go func() {
		readStream(stdout)
		waitErr := sshSess.Wait()
		var errMsg string
		if waitErr != nil && !errors.Is(waitErr, io.EOF) {
			sess.mu.Lock()
			wasClosed := sess.closed
			sess.mu.Unlock()
			if !wasClosed {
				errMsg = waitErr.Error()
			}
		}
		_ = m.Close(sessionID)
		if onExit != nil {
			onExit(sessionID, errMsg)
		}
	}()

	return nil
}

func (m *Manager) Write(sessionID string, data []byte) error {
	m.mu.RLock()
	sess, ok := m.sessions[sessionID]
	m.mu.RUnlock()
	if !ok {
		return fmt.Errorf("SSH session not found: %s", sessionID)
	}
	sess.mu.Lock()
	defer sess.mu.Unlock()
	if sess.closed {
		return errors.New("SSH session closed")
	}
	_, err := sess.Stdin.Write(data)
	return err
}

func (m *Manager) Resize(sessionID string, cols, rows int) error {
	m.mu.RLock()
	sess, ok := m.sessions[sessionID]
	m.mu.RUnlock()
	if !ok || cols <= 0 || rows <= 0 {
		return nil
	}
	return sess.SSHSess.WindowChange(rows, cols)
}

func (m *Manager) GetClient(sessionID string) (*ssh.Client, bool) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	sess, ok := m.sessions[sessionID]
	if !ok {
		return nil, false
	}
	return sess.Client, true
}

func (m *Manager) RunCommand(sessionID, command string) (string, error) {
	client, ok := m.GetClient(sessionID)
	if !ok {
		return "", errors.New("SSH session not found")
	}
	s, err := client.NewSession()
	if err != nil {
		return "", err
	}
	defer s.Close()
	var out bytes.Buffer
	s.Stdout = &out
	if err := s.Run(command); err != nil {
		return out.String(), err
	}
	return out.String(), nil
}

func (m *Manager) Close(sessionID string) error {
	m.mu.Lock()
	sess, ok := m.sessions[sessionID]
	delete(m.sessions, sessionID)
	m.mu.Unlock()
	if !ok {
		return nil
	}
	sess.mu.Lock()
	if sess.closed {
		sess.mu.Unlock()
		return nil
	}
	sess.closed = true
	close(sess.stopKA)
	sess.mu.Unlock()

	_ = sess.SSHSess.Close()
	return sess.Client.Close()
}

func (m *Manager) CloseAll() {
	m.mu.Lock()
	ids := make([]string, 0, len(m.sessions))
	for id := range m.sessions {
		ids = append(ids, id)
	}
	m.mu.Unlock()
	for _, id := range ids {
		_ = m.Close(id)
	}
}
