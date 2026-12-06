package sshclient

import (
	"crypto/ed25519"
	"crypto/rand"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"golang.org/x/crypto/ssh"

	"tmshell/internal/model"
)

func generateTestPublicKey(t *testing.T) ssh.PublicKey {
	t.Helper()
	pub, _, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatalf("GenerateKey failed: %v", err)
	}
	sshPub, err := ssh.NewPublicKey(pub)
	if err != nil {
		t.Fatalf("NewPublicKey failed: %v", err)
	}
	return sshPub
}

func TestTOFUAndStrictHostKeyCallbacks(t *testing.T) {
	tmp := t.TempDir()
	khPath := filepath.Join(tmp, "known_hosts")
	mgr := NewManager(khPath)

	key1 := generateTestPublicKey(t)
	key2 := generateTestPublicKey(t)
	addr := &net.TCPAddr{IP: net.ParseIP("192.0.2.10"), Port: 22}
	host := "192.0.2.10:22"

	// 1. Strict mode must reject when known_hosts does not exist yet
	strictCB := mgr.strictHostKeyCallback()
	if err := strictCB(host, addr, key1); err == nil {
		t.Fatalf("strict callback should reject unknown host when known_hosts is missing")
	}

	// 2. TOFU (accept-new) trusts first-seen key and persists it
	tofuCB := mgr.tofuHostKeyCallback()
	if err := tofuCB(host, addr, key1); err != nil {
		t.Fatalf("first TOFU check failed: %v", err)
	}

	// 3. Subsequent TOFU & Strict checks succeed with the same key
	if err := tofuCB(host, addr, key1); err != nil {
		t.Fatalf("second TOFU check with matching key failed: %v", err)
	}
	if err := strictCB(host, addr, key1); err != nil {
		t.Fatalf("strict check with trusted key failed: %v", err)
	}

	// 4. Changed host key must be rejected in both TOFU and Strict modes
	if err := tofuCB(host, addr, key2); err == nil {
		t.Fatalf("TOFU callback must reject changed host key")
	}
	if err := strictCB(host, addr, key2); err == nil {
		t.Fatalf("strict callback must reject mismatched host key")
	}

	// 5. Malformed known_hosts must NOT silently bypass verification (P0-1 regression test)
	if err := os.WriteFile(khPath, []byte("invalid-malformed-known-hosts-line\n"), 0o600); err != nil {
		t.Fatalf("write malformed known_hosts failed: %v", err)
	}
	if err := tofuCB(host, addr, key2); err == nil {
		t.Fatalf("TOFU callback must reject when known_hosts is malformed instead of bypassing verification")
	}
}

func TestBuildStyledRemoteStartCmdEarlyCleanup(t *testing.T) {
	opts := ConnectOptions{
		PromptStyle:       "hacker",
		FileColorEnhanced: true,
	}

	zshCmd := buildStyledRemoteStartCmd("zsh", opts)
	rmIdx := strings.Index(zshCmd, `rm -rf "$_TMS_ZD"`)
	srcIdx := strings.Index(zshCmd, `source "$HOME/.zshrc"`)
	if rmIdx < 0 || srcIdx < 0 || rmIdx > srcIdx {
		t.Fatalf("zsh init script must remove temp ZDOTDIR before sourcing user .zshrc")
	}

	bashCmd := buildStyledRemoteStartCmd("bash", opts)
	bRmIdx := strings.Index(bashCmd, `rm -f "$_TMS_RC"`)
	bSrcIdx := strings.Index(bashCmd, `. "$HOME/.bashrc"`)
	if bRmIdx < 0 || bSrcIdx < 0 || bRmIdx > bSrcIdx {
		t.Fatalf("bash init script must remove temp rcfile before sourcing user .bashrc")
	}
}

func TestMultiplexing12ConcurrentSSHSessionsOverSingleTCPConn(t *testing.T) {
	_, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatalf("generate host key: %v", err)
	}
	signer, err := ssh.NewSignerFromKey(priv)
	if err != nil {
		t.Fatalf("new signer: %v", err)
	}

	srvCfg := &ssh.ServerConfig{
		PasswordCallback: func(c ssh.ConnMetadata, pass []byte) (*ssh.Permissions, error) {
			if string(pass) == "secret" {
				return nil, nil
			}
			return nil, fmt.Errorf("bad password")
		},
	}
	srvCfg.AddHostKey(signer)

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen tcp: %v", err)
	}
	defer ln.Close()

	var acceptedTCPConns atomic.Int32

	go func() {
		for {
			nc, err := ln.Accept()
			if err != nil {
				return
			}
			acceptedTCPConns.Add(1)
			go func(conn net.Conn) {
				_, chans, reqs, err := ssh.NewServerConn(conn, srvCfg)
				if err != nil {
					return
				}
				go func() {
					for r := range reqs {
						if r.WantReply {
							_ = r.Reply(true, nil)
						}
					}
				}()
				for newChan := range chans {
					if newChan.ChannelType() != "session" {
						_ = newChan.Reject(ssh.UnknownChannelType, "unsupported")
						continue
					}
					ch, requests, err := newChan.Accept()
					if err != nil {
						continue
					}
					go func(c ssh.Channel, in <-chan *ssh.Request) {
						for req := range in {
							if req.WantReply {
								_ = req.Reply(true, nil)
							}
							if req.Type == "shell" || req.Type == "exec" {
								go func() {
									buf := make([]byte, 1024)
									for {
										n, rerr := c.Read(buf)
										if n > 0 {
											_, _ = c.Write(buf[:n])
										}
										if rerr != nil {
											_ = c.Close()
											return
										}
									}
								}()
							}
						}
					}(ch, requests)
				}
			}(nc)
		}
	}()

	tcpAddr := ln.Addr().(*net.TCPAddr)
	mgr := NewManager(filepath.Join(t.TempDir(), "known_hosts"))
	defer mgr.CloseAll()

	hostCfg := model.HostConfig{
		ID:       "h1",
		Name:     "TestNode",
		Host:     "127.0.0.1",
		Port:     tcpAddr.Port,
		Username: "root",
		AuthType: "password",
		Password: "secret",
	}
	opts := ConnectOptions{
		TimeoutSec:        5,
		TerminalType:      "xterm-256color",
		KeepAliveEnabled:  true,
		KeepAliveInterval: 15,
		HostKeyPolicy:     "accept-new",
		PromptStyle:       "native",
	}

	const sessionCount = 12
	var wg sync.WaitGroup
	var outMu sync.Mutex
	echoed := make(map[string]string)

	for i := 0; i < sessionCount; i++ {
		wg.Add(1)
		sid := fmt.Sprintf("sess_%d", i)
		go func(id string) {
			defer wg.Done()
			err := mgr.Connect(id, hostCfg, 120, 36, opts, func(sessionID string, data []byte) {
				outMu.Lock()
				echoed[sessionID] += string(data)
				outMu.Unlock()
			}, nil)
			if err != nil {
				t.Errorf("Connect %s failed: %v", id, err)
				return
			}
			msg := "ping-" + id
			if err := mgr.Write(id, []byte(msg)); err != nil {
				t.Errorf("Write %s failed: %v", id, err)
			}
		}(sid)
	}
	wg.Wait()

	// Wait briefly for echoes
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		outMu.Lock()
		doneCount := 0
		for i := 0; i < sessionCount; i++ {
			sid := fmt.Sprintf("sess_%d", i)
			if strings.Contains(echoed[sid], "ping-"+sid) {
				doneCount++
			}
		}
		outMu.Unlock()
		if doneCount == sessionCount {
			break
		}
		time.Sleep(15 * time.Millisecond)
	}

	// Verify all 12 concurrent SSH tabs shared a SINGLE underlying TCP/SSH connection!
	if got := acceptedTCPConns.Load(); got != 1 {
		t.Fatalf("expected 12 concurrent SSH tabs to multiplex onto 1 TCP connection, got %d", got)
	}

	rtt, err := mgr.MeasureRTT("sess_0")
	if err != nil || rtt < 1 {
		t.Fatalf("expected valid MeasureRTT >= 1ms, got rtt=%d err=%v", rtt, err)
	}
}
