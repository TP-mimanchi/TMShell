package store

import (
	"os"
	"strings"
	"testing"

	"tmshell/internal/model"
)

func TestStoreEncryptionAndCRUD(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	t.Setenv("XDG_CONFIG_HOME", t.TempDir())

	s, err := New()
	if err != nil {
		t.Fatalf("New store failed: %v", err)
	}

	g, err := s.SaveGroup(model.HostGroup{Name: "ahu"})
	if err != nil {
		t.Fatalf("SaveGroup failed: %v", err)
	}

	h, err := s.SaveHost(model.HostConfig{
		Name:     "65-L20",
		GroupID:  g.ID,
		Host:     "172.17.4.65",
		Port:     34659,
		Username: "user",
		AuthType: "password",
		Password: "super-secret-password",
		ColorTag: "green",
	})
	if err != nil {
		t.Fatalf("SaveHost failed: %v", err)
	}

	// Verify password is encrypted on disk
	raw, err := os.ReadFile(s.dataFP)
	if err != nil {
		t.Fatalf("read data.json failed: %v", err)
	}
	if strings.Contains(string(raw), "super-secret-password") {
		t.Fatalf("password must not be stored in plaintext on disk")
	}

	// Reload from disk and verify password decrypts cleanly
	s2, err := New()
	if err != nil {
		t.Fatalf("reload store failed: %v", err)
	}
	loaded, ok := s2.GetHost(h.ID)
	if !ok {
		t.Fatalf("expected host %s after reload", h.ID)
	}
	if loaded.Password != "super-secret-password" {
		t.Fatalf("expected decrypted password, got %q", loaded.Password)
	}

	// Deleting group should unassign host, not delete it
	if err := s2.DeleteGroup(g.ID); err != nil {
		t.Fatalf("DeleteGroup failed: %v", err)
	}
	afterDel, ok := s2.GetHost(h.ID)
	if !ok || afterDel.GroupID != "" {
		t.Fatalf("expected host unassigned after group delete, got ok=%v group=%q", ok, afterDel.GroupID)
	}
}
