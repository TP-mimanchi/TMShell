package sshclient

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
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

var readBufPool = sync.Pool{
	New: func() any {
		b := make([]byte, 32*1024)
		return &b
	},
}

// preferredCiphers prioritizes hardware-accelerated AEAD ciphers with minimal CPU/latency overhead
// while keeping CTR fallbacks for older OpenSSH daemons.
var preferredCiphers = []string{
	"aes128-gcm@openssh.com",
	"chacha20-poly1305@openssh.com",
	"aes256-gcm@openssh.com",
	"aes128-ctr",
	"aes192-ctr",
	"aes256-ctr",
}

type sharedConn struct {
	key    string
	client *ssh.Client
	stopKA chan struct{}
	mu     sync.Mutex
	refs   int
	dead   bool
}

type inflightDial struct {
	done chan struct{}
	sc   *sharedConn
	err  error
}

type Session struct {
	ID        string
	Host      model.HostConfig
	Client    *ssh.Client
	shared    *sharedConn
	SSHSess   *ssh.Session
	Stdin     io.WriteCloser
	writeCh   chan []byte
	stopWrite chan struct{}
	mu        sync.Mutex
	closed    bool
}

type Manager struct {
	mu             sync.RWMutex
	sessions       map[string]*Session
	poolMu         sync.Mutex
	pool           map[string]*sharedConn
	dialing        map[string]*inflightDial
	knownHostsPath string
	knownHostsMu   sync.Mutex
}

func NewManager(knownHostsPath string) *Manager {
	return &Manager{
		sessions:       make(map[string]*Session),
		pool:           make(map[string]*sharedConn),
		dialing:        make(map[string]*inflightDial),
		knownHostsPath: knownHostsPath,
	}
}

func poolKey(h model.HostConfig, opts ConnectOptions) string {
	sum := sha256.Sum256([]byte(fmt.Sprintf(
		"%s|%d|%s|%s|%s|%s|%s|%s|%s",
		strings.TrimSpace(h.Host),
		h.Port,
		h.Username,
		h.AuthType,
		h.Password,
		h.PrivateKeyPath,
		h.PrivateKeyContent,
		h.Passphrase,
		opts.HostKeyPolicy,
	)))
	return hex.EncodeToString(sum[:16])
}

// BuildClientConfig creates an ssh.ClientConfig tuned for low-latency interactive sessions.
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
		Config: ssh.Config{
			Ciphers: preferredCiphers,
		},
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

// buildSingleShotBootstrapCmd eliminates the extra SSH probe session round-trip by detecting
// zsh/bash and bootstrapping the styled interactive shell inside one single SSH channel.
func buildSingleShotBootstrapCmd(opts ConnectOptions) string {
	zshStart := buildStyledRemoteStartCmd("zsh", opts)
	bashStart := buildStyledRemoteStartCmd("bash", opts)
	return fmt.Sprintf(`if command -v mktemp >/dev/null 2>&1; then
  _tms_sh=$(basename "${SHELL:-}")
  if [ "$_tms_sh" = "zsh" ] && command -v zsh >/dev/null 2>&1; then
    unset _tms_sh
    %s
  elif command -v bash >/dev/null 2>&1; then
    unset _tms_sh
    %s
  fi
  unset _tms_sh
fi
if [ -n "${SHELL:-}" ] && [ -x "${SHELL}" ]; then
  exec "${SHELL}" -l
fi
exec /bin/sh -l`, zshStart, bashStart)
}

// DialClient dials an SSH server with TCP_NODELAY and KeepAlive enabled.
func (m *Manager) DialClient(h model.HostConfig, opts ConnectOptions) (*ssh.Client, error) {
	cfg, err := m.BuildClientConfig(h, opts)
	if err != nil {
		return nil, err
	}
	port := h.Port
	if port <= 0 {
		port = 22
	}
	addr := net.JoinHostPort(h.Host, fmt.Sprintf("%d", port))
	dialer := net.Dialer{
		Timeout:   cfg.Timeout,
		KeepAlive: 30 * time.Second,
	}
	rawConn, err := dialer.Dial("tcp", addr)
	if err != nil {
		return nil, fmt.Errorf("SSH 连接失败 (%s): %w", addr, err)
	}
	if tcpConn, ok := rawConn.(*net.TCPConn); ok {
		_ = tcpConn.SetNoDelay(true)
		_ = tcpConn.SetKeepAlive(true)
		_ = tcpConn.SetKeepAlivePeriod(30 * time.Second)
	}

	if cfg.Timeout > 0 {
		_ = rawConn.SetDeadline(time.Now().Add(cfg.Timeout))
	}
	sshConn, chans, reqs, err := ssh.NewClientConn(rawConn, addr, cfg)
	if err != nil {
		_ = rawConn.Close()
		return nil, fmt.Errorf("SSH 握手或认证失败 (%s): %w", addr, err)
	}
	_ = rawConn.SetDeadline(time.Time{})

	return ssh.NewClient(sshConn, chans, reqs), nil
}

func sendKeepAliveWithTimeout(client *ssh.Client, timeout time.Duration) (time.Duration, error) {
	start := time.Now()
	errCh := make(chan error, 1)
	go func() {
		_, _, err := client.SendRequest("keepalive@openssh.com", true, nil)
		errCh <- err
	}()
	select {
	case err := <-errCh:
		return time.Since(start), err
	case <-time.After(timeout):
		return timeout, errors.New("keepalive timeout")
	}
}

// acquireSharedClient multiplexes multiple SSH tabs to the same host over one *ssh.Client
// with singleflight deduplication and automatic stale-connection eviction.
func (m *Manager) acquireSharedClient(h model.HostConfig, opts ConnectOptions) (*sharedConn, error) {
	key := poolKey(h, opts)

	for attempt := 0; attempt < 2; attempt++ {
		m.poolMu.Lock()
		if existing, ok := m.pool[key]; ok {
			existing.mu.Lock()
			if !existing.dead {
				existing.refs++
				existing.mu.Unlock()
				m.poolMu.Unlock()

				// Quick liveness check when reusing an existing pooled connection
				if _, err := sendKeepAliveWithTimeout(existing.client, 2*time.Second); err == nil {
					return existing, nil
				}
				// Underlying connection is stale; mark dead and retry a fresh dial
				m.markDeadAndRelease(existing)
				continue
			}
			existing.mu.Unlock()
		}

		if flight, busy := m.dialing[key]; busy {
			m.poolMu.Unlock()
			<-flight.done
			if flight.err != nil {
				return nil, flight.err
			}
			flight.sc.mu.Lock()
			if !flight.sc.dead {
				flight.sc.refs++
				flight.sc.mu.Unlock()
				return flight.sc, nil
			}
			flight.sc.mu.Unlock()
			continue
		}

		flight := &inflightDial{done: make(chan struct{})}
		m.dialing[key] = flight
		m.poolMu.Unlock()

		client, err := m.DialClient(h, opts)
		if err != nil {
			m.poolMu.Lock()
			delete(m.dialing, key)
			m.poolMu.Unlock()
			flight.err = err
			close(flight.done)
			return nil, err
		}

		sc := &sharedConn{
			key:    key,
			client: client,
			stopKA: make(chan struct{}),
			refs:   1,
		}

		if opts.KeepAliveEnabled {
			kaSec := h.KeepAliveInterval
			if kaSec <= 0 {
				kaSec = opts.KeepAliveInterval
			}
			if kaSec <= 0 {
				kaSec = 30
			}
			go m.runSharedKeepAlive(sc, time.Duration(kaSec)*time.Second)
		}

		m.poolMu.Lock()
		m.pool[key] = sc
		delete(m.dialing, key)
		m.poolMu.Unlock()

		flight.sc = sc
		close(flight.done)
		return sc, nil
	}

	// Final direct fallback
	client, err := m.DialClient(h, opts)
	if err != nil {
		return nil, err
	}
	sc := &sharedConn{
		key:    key,
		client: client,
		stopKA: make(chan struct{}),
		refs:   1,
	}
	return sc, nil
}

func (m *Manager) runSharedKeepAlive(sc *sharedConn, interval time.Duration) {
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	missed := 0
	for {
		select {
		case <-sc.stopKA:
			return
		case <-ticker.C:
			if _, err := sendKeepAliveWithTimeout(sc.client, 10*time.Second); err != nil {
				missed++
				if missed >= 2 {
					// Proactively tear down half-open dead TCP sockets so sessions fail fast
					sc.mu.Lock()
					sc.dead = true
					sc.mu.Unlock()
					m.poolMu.Lock()
					if cur, ok := m.pool[sc.key]; ok && cur == sc {
						delete(m.pool, sc.key)
					}
					m.poolMu.Unlock()
					_ = sc.client.Close()
					return
				}
			} else {
				missed = 0
			}
		}
	}
}

func (m *Manager) markDeadAndRelease(sc *sharedConn) {
	var shouldClose bool
	m.poolMu.Lock()
	if cur, ok := m.pool[sc.key]; ok && cur == sc {
		delete(m.pool, sc.key)
	}
	sc.mu.Lock()
	sc.dead = true
	sc.refs--
	if sc.refs <= 0 {
		shouldClose = true
	}
	sc.mu.Unlock()
	m.poolMu.Unlock()

	if shouldClose {
		select {
		case <-sc.stopKA:
		default:
			close(sc.stopKA)
		}
		_ = sc.client.Close()
	}
}

func (m *Manager) releaseSharedClient(sc *sharedConn) {
	if sc == nil {
		return
	}
	var shouldClose bool
	m.poolMu.Lock()
	sc.mu.Lock()
	sc.refs--
	if sc.refs <= 0 {
		shouldClose = true
		sc.dead = true
		if cur, ok := m.pool[sc.key]; ok && cur == sc {
			delete(m.pool, sc.key)
		}
	}
	sc.mu.Unlock()
	m.poolMu.Unlock()

	if shouldClose {
		select {
		case <-sc.stopKA:
		default:
			close(sc.stopKA)
		}
		_ = sc.client.Close()
	}
}

// Connect establishes an interactive SSH PTY session over a multiplexed transport.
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

	sc, err := m.acquireSharedClient(h, opts)
	if err != nil {
		return err
	}

	sshSess, err := sc.client.NewSession()
	if err != nil {
		// Pooled connection might have dropped right between health check and NewSession: retry once
		m.markDeadAndRelease(sc)
		sc, err = m.acquireSharedClient(h, opts)
		if err != nil {
			return err
		}
		sshSess, err = sc.client.NewSession()
		if err != nil {
			m.releaseSharedClient(sc)
			return fmt.Errorf("创建 SSH 会话失败: %w", err)
		}
	}

	termType := strings.TrimSpace(opts.TerminalType)
	if termType == "" {
		termType = "xterm-256color"
	}

	modes := ssh.TerminalModes{
		ssh.ECHO:          1,
		ssh.TTY_OP_ISPEED: 115200,
		ssh.TTY_OP_OSPEED: 115200,
	}
	if err := sshSess.RequestPty(termType, rows, cols, modes); err != nil {
		_ = sshSess.Close()
		m.releaseSharedClient(sc)
		return fmt.Errorf("申请 PTY 失败: %w", err)
	}

	stdin, err := sshSess.StdinPipe()
	if err != nil {
		_ = sshSess.Close()
		m.releaseSharedClient(sc)
		return fmt.Errorf("获取 Stdin 失败: %w", err)
	}
	stdout, err := sshSess.StdoutPipe()
	if err != nil {
		_ = sshSess.Close()
		m.releaseSharedClient(sc)
		return fmt.Errorf("获取 Stdout 失败: %w", err)
	}
	stderr, err := sshSess.StderrPipe()
	if err != nil {
		_ = sshSess.Close()
		m.releaseSharedClient(sc)
		return fmt.Errorf("获取 Stderr 失败: %w", err)
	}

	useStyledBootstrap := opts.PromptStyle != "native" || opts.FileColorEnhanced
	if useStyledBootstrap {
		bootstrap := buildSingleShotBootstrapCmd(opts)
		if err := sshSess.Start(bootstrap); err != nil {
			if serr := sshSess.Shell(); serr != nil {
				_ = sshSess.Close()
				m.releaseSharedClient(sc)
				return fmt.Errorf("启动远程 Shell 失败: %w", serr)
			}
		}
	} else {
		if err := sshSess.Shell(); err != nil {
			_ = sshSess.Close()
			m.releaseSharedClient(sc)
			return fmt.Errorf("启动远程 Shell 失败: %w", err)
		}
	}

	sess := &Session{
		ID:        sessionID,
		Host:      h,
		Client:    sc.client,
		shared:    sc,
		SSHSess:   sshSess,
		Stdin:     stdin,
		writeCh:   make(chan []byte, 256),
		stopWrite: make(chan struct{}),
	}

	m.mu.Lock()
	m.sessions[sessionID] = sess
	m.mu.Unlock()

	// Dedicated non-blocking write loop with opportunistic batching of queued keystrokes
	go sess.writeLoop()

	readStream := func(r io.Reader) {
		bufPtr := readBufPool.Get().(*[]byte)
		buf := *bufPtr
		defer readBufPool.Put(bufPtr)

		for {
			n, rerr := r.Read(buf)
			if n > 0 && onOutput != nil {
				onOutput(sessionID, buf[:n])
			}
			if rerr != nil {
				return
			}
		}
	}

	var streamWG sync.WaitGroup
	streamWG.Add(1)
	go func() {
		defer streamWG.Done()
		readStream(stderr)
	}()

	go func() {
		readStream(stdout)
		streamWG.Wait()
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

func (s *Session) writeLoop() {
	var coalesced []byte
	for {
		select {
		case <-s.stopWrite:
			return
		case first, ok := <-s.writeCh:
			if !ok {
				return
			}
			coalesced = append(coalesced[:0], first...)
		drainLoop:
			for len(coalesced) < 32*1024 {
				select {
				case more, ok := <-s.writeCh:
					if !ok {
						break drainLoop
					}
					coalesced = append(coalesced, more...)
				default:
					break drainLoop
				}
			}
			if _, err := s.Stdin.Write(coalesced); err != nil {
				return
			}
			if cap(coalesced) > 16*1024 {
				coalesced = nil
			}
		}
	}
}

// Write enqueues terminal input without blocking the UI RPC caller unless the queue is saturated.
func (m *Manager) Write(sessionID string, data []byte) error {
	if len(data) == 0 {
		return nil
	}
	m.mu.RLock()
	sess, ok := m.sessions[sessionID]
	m.mu.RUnlock()
	if !ok {
		return fmt.Errorf("SSH session not found: %s", sessionID)
	}
	sess.mu.Lock()
	if sess.closed {
		sess.mu.Unlock()
		return errors.New("SSH session closed")
	}
	stopCh := sess.stopWrite
	writeCh := sess.writeCh
	sess.mu.Unlock()

	cp := make([]byte, len(data))
	copy(cp, data)

	select {
	case writeCh <- cp:
		return nil
	case <-stopCh:
		return errors.New("SSH session closed")
	case <-time.After(3 * time.Second):
		return errors.New("SSH write timeout")
	}
}

func (m *Manager) Resize(sessionID string, cols, rows int) error {
	m.mu.RLock()
	sess, ok := m.sessions[sessionID]
	m.mu.RUnlock()
	if !ok || cols <= 0 || rows <= 0 {
		return nil
	}
	sess.mu.Lock()
	closed := sess.closed
	sess.mu.Unlock()
	if closed {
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

func (m *Manager) GetSessionHostID(sessionID string) string {
	m.mu.RLock()
	defer m.mu.RUnlock()
	if sess, ok := m.sessions[sessionID]; ok {
		return sess.Host.ID
	}
	return ""
}

// MeasureRTT measures exact SSH transport round-trip latency in milliseconds with zero remote process forks.
func (m *Manager) MeasureRTT(sessionID string) (int64, error) {
	client, ok := m.GetClient(sessionID)
	if !ok {
		return 0, errors.New("SSH session not found")
	}
	d, err := sendKeepAliveWithTimeout(client, 3*time.Second)
	if err != nil {
		return 0, err
	}
	ms := d.Milliseconds()
	if ms < 1 && d > 0 {
		ms = 1
	}
	return ms, nil
}

// PingHostTCP measures TCP handshake latency to host:port for pre-connection reachability checks.
func PingHostTCP(host string, port int, timeout time.Duration) (int64, error) {
	host = strings.TrimSpace(host)
	if host == "" {
		return 0, errors.New("empty host")
	}
	if port <= 0 {
		port = 22
	}
	if timeout <= 0 {
		timeout = 3 * time.Second
	}
	addr := net.JoinHostPort(host, fmt.Sprintf("%d", port))
	start := time.Now()
	conn, err := net.DialTimeout("tcp", addr, timeout)
	if err != nil {
		return 0, err
	}
	ms := time.Since(start).Milliseconds()
	_ = conn.Close()
	if ms < 1 {
		ms = 1
	}
	return ms, nil
}

// RunCommand executes a non-interactive probe command with a strict 4.5s timeout so hung
// remote commands (e.g. stale NFS mounts) never leak goroutines or SSH channels.
func (m *Manager) RunCommand(sessionID, command string) (string, error) {
	client, ok := m.GetClient(sessionID)
	if !ok {
		return "", errors.New("SSH session not found")
	}
	s, err := client.NewSession()
	if err != nil {
		return "", err
	}

	type cmdRes struct {
		out string
		err error
	}
	done := make(chan cmdRes, 1)
	go func() {
		defer s.Close()
		var out bytes.Buffer
		s.Stdout = &out
		rerr := s.Run(command)
		done <- cmdRes{out: out.String(), err: rerr}
	}()

	select {
	case res := <-done:
		return res.out, res.err
	case <-time.After(4500 * time.Millisecond):
		_ = s.Close()
		return "", errors.New("remote command timed out")
	}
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
	close(sess.stopWrite)
	sc := sess.shared
	sess.shared = nil
	sess.mu.Unlock()

	_ = sess.Stdin.Close()
	err := sess.SSHSess.Close()
	m.releaseSharedClient(sc)
	return err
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
