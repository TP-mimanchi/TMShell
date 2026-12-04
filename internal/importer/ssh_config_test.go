package importer

import (
	"os"
	"path/filepath"
	"testing"
)

func TestParseSSHConfigFile(t *testing.T) {
	tmp := t.TempDir()
	cfgPath := filepath.Join(tmp, "config")
	sample := `
# Global defaults
Host *
    ServerAliveInterval 60

Host prod-web
    HostName 10.0.0.15
    User ubuntu
    Port 2222
    IdentityFile ~/.ssh/id_ed25519

Host db-01
    HostName=192.168.1.50
    User=admin
`
	if err := os.WriteFile(cfgPath, []byte(sample), 0o600); err != nil {
		t.Fatal(err)
	}

	hosts, err := ParseSSHConfigFile(cfgPath)
	if err != nil {
		t.Fatalf("ParseSSHConfigFile failed: %v", err)
	}
	if len(hosts) != 2 {
		t.Fatalf("expected 2 hosts (wildcard skipped), got %d", len(hosts))
	}
	if hosts[0].Name != "prod-web" || hosts[0].Host != "10.0.0.15" || hosts[0].Port != 2222 || hosts[0].Username != "ubuntu" {
		t.Fatalf("unexpected first host: %+v", hosts[0])
	}
	if hosts[1].Name != "db-01" || hosts[1].Host != "192.168.1.50" || hosts[1].Port != 22 || hosts[1].Username != "admin" {
		t.Fatalf("unexpected second host: %+v", hosts[1])
	}
}
