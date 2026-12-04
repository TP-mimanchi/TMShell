package shellstyle

import (
	"os/exec"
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
