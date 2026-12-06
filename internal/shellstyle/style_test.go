package shellstyle

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func TestBashAndZshSnippetsSyntax(t *testing.T) {
	for _, style := range []string{"hacker", "minimal", "native"} {
		bashCode := BashInitSnippet(style, true)
		if !strings.Contains(bashCode, "LS_COLORS=") {
			t.Fatalf("bash snippet (%s) missing LS_COLORS", style)
		}
		if bashPath, err := exec.LookPath("bash"); err == nil {
			cmd := exec.Command(bashPath, "-n")
			cmd.Stdin = strings.NewReader(bashCode)
			if out, err := cmd.CombinedOutput(); err != nil {
				t.Fatalf("bash -n syntax error for style %s: %v\n%s", style, err, string(out))
			}
		}

		zshCode := ZshInitSnippet(style, true)
		if !strings.Contains(zshCode, "LS_COLORS=") {
			t.Fatalf("zsh snippet (%s) missing LS_COLORS", style)
		}
		if zshPath, err := exec.LookPath("zsh"); err == nil {
			cmd := exec.Command(zshPath, "-n")
			cmd.Stdin = strings.NewReader(zshCode)
			if out, err := cmd.CombinedOutput(); err != nil {
				t.Fatalf("zsh -n syntax error for style %s: %v\n%s", style, err, string(out))
			}
		}
	}
}

func TestZeroForkGitBranchResolution(t *testing.T) {
	bashPath, err := exec.LookPath("bash")
	if err != nil {
		t.Skip("bash not installed")
	}

	repoDir := t.TempDir()
	subDir := filepath.Join(repoDir, "a", "b")
	if err := os.MkdirAll(filepath.Join(repoDir, ".git"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(subDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(repoDir, ".git", "HEAD"), []byte("ref: refs/heads/feature/fast-ssh\n"), 0o644); err != nil {
		t.Fatal(err)
	}

	script := BashInitSnippet("hacker", false) + `
cd "` + subDir + `"
PATH="" # prove zero external commands (no git binary needed!)
__tmshell_fast_git_ref
printf "%s" "$__TMS_BR"
`
	out, err := exec.Command(bashPath, "-c", script).Output()
	if err != nil {
		t.Fatalf("zero-fork git branch script failed: %v", err)
	}
	if string(out) != "feature/fast-ssh" {
		t.Fatalf("expected branch feature/fast-ssh without git binary, got %q", string(out))
	}
}
