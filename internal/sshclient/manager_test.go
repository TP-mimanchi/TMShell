package sshclient

import (
	"crypto/ed25519"
	"crypto/rand"
	"net"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"golang.org/x/crypto/ssh"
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
