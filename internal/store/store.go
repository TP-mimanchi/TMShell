package store

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"tmshell/internal/model"
)

const (
	encPrefix    = "enc:v1:"
	MaskedSecret = "__TMSHELL_MASKED__"
)

func MaskHostSecrets(h model.HostConfig) model.HostConfig {
	if h.Password != "" {
		h.Password = MaskedSecret
	}
	if h.Passphrase != "" {
		h.Passphrase = MaskedSecret
	}
	h.PrivateKeyContent = ""
	return h
}

type persistedData struct {
	Groups         []model.HostGroup      `json:"groups"`
	Hosts          []model.HostConfig     `json:"hosts"`
	Snippets       []model.CommandSnippet `json:"snippets,omitempty"`
	SnippetsSeeded bool                   `json:"snippetsSeeded,omitempty"`
	Settings       model.AppSettings      `json:"settings"`
}

type Store struct {
	mu          sync.RWMutex
	dir         string
	dataFP      string
	key         []byte
	gcm         cipher.AEAD
	data        persistedData
	touchTimer  *time.Timer
	touchDirty  bool
}

func New() (*Store, error) {
	cfgDir, err := os.UserConfigDir()
	if err != nil {
		cfgDir, err = os.UserHomeDir()
		if err != nil {
			return nil, fmt.Errorf("failed to locate config directory: %w", err)
		}
	}
	appDir := filepath.Join(cfgDir, "TMShell")
	if err := os.MkdirAll(appDir, 0o700); err != nil {
		return nil, fmt.Errorf("failed to create config directory: %w", err)
	}

	key, err := loadOrCreateKey(filepath.Join(appDir, ".key"))
	if err != nil {
		return nil, err
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}

	s := &Store{
		dir:    appDir,
		dataFP: filepath.Join(appDir, "data.json"),
		key:    key,
		gcm:    gcm,
		data: persistedData{
			Groups:         []model.HostGroup{},
			Hosts:          []model.HostConfig{},
			Snippets:       model.DefaultSnippets(),
			SnippetsSeeded: true,
			Settings:       model.DefaultSettings(),
		},
	}

	if err := s.load(); err != nil {
		return nil, err
	}
	return s, nil
}

func (s *Store) ConfigDir() string {
	return s.dir
}

func (s *Store) KnownHostsPath() string {
	return filepath.Join(s.dir, "known_hosts")
}

func (s *Store) ClearKnownHosts() error {
	p := s.KnownHostsPath()
	if err := os.Remove(p); err != nil && !os.IsNotExist(err) {
		return err
	}
	return nil
}

func loadOrCreateKey(path string) ([]byte, error) {
	if raw, err := os.ReadFile(path); err == nil && len(raw) == 32 {
		return raw, nil
	}
	key := make([]byte, 32)
	if _, err := io.ReadFull(rand.Reader, key); err != nil {
		return nil, fmt.Errorf("failed to generate encryption key: %w", err)
	}
	if err := os.WriteFile(path, key, 0o600); err != nil {
		return nil, fmt.Errorf("failed to write encryption key: %w", err)
	}
	return key, nil
}

func (s *Store) encrypt(plaintext string) (string, error) {
	if plaintext == "" || strings.HasPrefix(plaintext, encPrefix) {
		return plaintext, nil
	}
	nonce := make([]byte, s.gcm.NonceSize())
	if _, err := io.ReadFull(rand.Reader, nonce); err != nil {
		return "", err
	}
	sealed := s.gcm.Seal(nonce, nonce, []byte(plaintext), nil)
	return encPrefix + base64.StdEncoding.EncodeToString(sealed), nil
}

func (s *Store) decrypt(ciphertext string) (string, error) {
	if ciphertext == "" || !strings.HasPrefix(ciphertext, encPrefix) {
		return ciphertext, nil
	}
	raw, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(ciphertext, encPrefix))
	if err != nil {
		return "", err
	}
	nonceSize := s.gcm.NonceSize()
	if len(raw) < nonceSize {
		return "", errors.New("invalid ciphertext")
	}
	plain, err := s.gcm.Open(nil, raw[:nonceSize], raw[nonceSize:], nil)
	if err != nil {
		return "", err
	}
	return string(plain), nil
}

func normalizeSettings(s model.AppSettings) model.AppSettings {
	def := model.DefaultSettings()
	if strings.TrimSpace(s.FontFamily) == "" {
		s.FontFamily = def.FontFamily
	}
	if s.FontSize < 10 || s.FontSize > 32 {
		s.FontSize = def.FontSize
	}
	if s.LineHeight < 1.0 || s.LineHeight > 2.0 {
		s.LineHeight = def.LineHeight
	}
	if s.LetterSpacing < -2 || s.LetterSpacing > 6 {
		s.LetterSpacing = def.LetterSpacing
	}
	if s.CursorStyle != "block" && s.CursorStyle != "bar" && s.CursorStyle != "underline" {
		s.CursorStyle = def.CursorStyle
	}
	switch s.Theme {
	case "cyber", "dark", "cream", "onedark", "solarized", "monokai":
	case "dracula":
		s.Theme = "cream"
	default:
		s.Theme = def.Theme
	}
	if s.PromptStyle != "hacker" && s.PromptStyle != "minimal" && s.PromptStyle != "native" {
		s.PromptStyle = def.PromptStyle
	}
	if s.PromptIcon == "" {
		s.PromptIcon = def.PromptIcon
	}
	if s.GlassEffect == "" {
		s.GlassEffect = "all"
	}
	if s.SidebarOpacity < 20 || s.SidebarOpacity > 100 {
		s.SidebarOpacity = def.SidebarOpacity
	}
	if s.MainOpacity < 20 || s.MainOpacity > 100 {
		s.MainOpacity = def.MainOpacity
	}
	switch s.RendererMode {
	case "auto", "webgl", "canvas", "dom":
	default:
		s.RendererMode = def.RendererMode
	}
	if s.Scrollback < 500 || s.Scrollback > 100000 {
		s.Scrollback = def.Scrollback
	}
	if s.BellStyle != "none" && s.BellStyle != "sound" {
		s.BellStyle = def.BellStyle
	}
	if s.TerminalType == "" {
		s.TerminalType = def.TerminalType
	}
	if s.DefaultSshPort <= 0 || s.DefaultSshPort > 65535 {
		s.DefaultSshPort = def.DefaultSshPort
	}
	if strings.TrimSpace(s.DefaultSshUser) == "" {
		s.DefaultSshUser = def.DefaultSshUser
	}
	if s.ConnectTimeout < 3 || s.ConnectTimeout > 180 {
		s.ConnectTimeout = def.ConnectTimeout
	}
	if s.KeepAliveInterval < 5 || s.KeepAliveInterval > 600 {
		s.KeepAliveInterval = def.KeepAliveInterval
	}
	if s.HostKeyPolicy != "accept-new" && s.HostKeyPolicy != "strict" && s.HostKeyPolicy != "ignore" {
		s.HostKeyPolicy = def.HostKeyPolicy
	}
	if s.ReconnectDelay < 1 || s.ReconnectDelay > 60 {
		s.ReconnectDelay = def.ReconnectDelay
	}
	if s.SftpConflictAction != "overwrite" && s.SftpConflictAction != "skip" && s.SftpConflictAction != "rename" {
		s.SftpConflictAction = def.SftpConflictAction
	}
	if s.SftpSortBy != "name" && s.SftpSortBy != "size" && s.SftpSortBy != "modTime" {
		s.SftpSortBy = def.SftpSortBy
	}
	if s.SftpSortOrder != "asc" && s.SftpSortOrder != "desc" {
		s.SftpSortOrder = def.SftpSortOrder
	}
	if s.SftpBufferSizeKB != 32 && s.SftpBufferSizeKB != 64 && s.SftpBufferSizeKB != 128 && s.SftpBufferSizeKB != 256 {
		s.SftpBufferSizeKB = def.SftpBufferSizeKB
	}
	return s
}

func (s *Store) load() error {
	raw, err := os.ReadFile(s.dataFP)
	if err != nil {
		if os.IsNotExist(err) {
			return s.saveLocked()
		}
		return err
	}
	loaded := persistedData{
		Groups:   []model.HostGroup{},
		Hosts:    []model.HostConfig{},
		Settings: model.DefaultSettings(),
	}
	if err := json.Unmarshal(raw, &loaded); err != nil {
		return fmt.Errorf("failed to parse data.json: %w", err)
	}
	if loaded.Groups == nil {
		loaded.Groups = []model.HostGroup{}
	}
	if loaded.Hosts == nil {
		loaded.Hosts = []model.HostConfig{}
	}
	if !loaded.SnippetsSeeded && len(loaded.Snippets) == 0 {
		loaded.Snippets = model.DefaultSnippets()
		loaded.SnippetsSeeded = true
	} else if loaded.Snippets == nil {
		loaded.Snippets = []model.CommandSnippet{}
	}
	loaded.Settings = normalizeSettings(loaded.Settings)

	// Decrypt secrets in memory
	for i := range loaded.Hosts {
		if dec, err := s.decrypt(loaded.Hosts[i].Password); err == nil {
			loaded.Hosts[i].Password = dec
		}
		if dec, err := s.decrypt(loaded.Hosts[i].Passphrase); err == nil {
			loaded.Hosts[i].Passphrase = dec
		}
	}
	s.data = loaded
	return nil
}

func (s *Store) saveLocked() error {
	s.touchDirty = false
	if s.touchTimer != nil {
		s.touchTimer.Stop()
		s.touchTimer = nil
	}
	toWrite := persistedData{
		Groups:         s.data.Groups,
		Hosts:          make([]model.HostConfig, len(s.data.Hosts)),
		Snippets:       s.data.Snippets,
		SnippetsSeeded: true,
		Settings:       s.data.Settings,
	}
	for i, h := range s.data.Hosts {
		cp := h
		if enc, err := s.encrypt(cp.Password); err == nil {
			cp.Password = enc
		}
		if enc, err := s.encrypt(cp.Passphrase); err == nil {
			cp.Passphrase = enc
		}
		toWrite.Hosts[i] = cp
	}
	raw, err := json.MarshalIndent(toWrite, "", "  ")
	if err != nil {
		return err
	}
	tmp := s.dataFP + ".tmp"
	if err := os.WriteFile(tmp, raw, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, s.dataFP)
}

// Flush persists any pending debounced timestamp updates before shutdown.
func (s *Store) Flush() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.touchDirty {
		_ = s.saveLocked()
	}
}

func newID(prefix string) string {
	b := make([]byte, 6)
	_, _ = rand.Read(b)
	return fmt.Sprintf("%s_%d_%x", prefix, time.Now().UnixMilli(), b)
}

// --- Groups ---

func (s *Store) ListGroups() []model.HostGroup {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]model.HostGroup, len(s.data.Groups))
	copy(out, s.data.Groups)
	return out
}

func (s *Store) SaveGroup(g model.HostGroup) (model.HostGroup, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	g.Name = strings.TrimSpace(g.Name)
	if g.Name == "" {
		return g, errors.New("分组名称不能为空")
	}

	if g.ID == "" {
		g.ID = newID("grp")
		g.CreatedAt = time.Now().UnixMilli()
		g.SortOrder = len(s.data.Groups)
		s.data.Groups = append(s.data.Groups, g)
	} else {
		found := false
		for i := range s.data.Groups {
			if s.data.Groups[i].ID == g.ID {
				s.data.Groups[i].Name = g.Name
				s.data.Groups[i].SortOrder = g.SortOrder
				g = s.data.Groups[i]
				found = true
				break
			}
		}
		if !found {
			g.CreatedAt = time.Now().UnixMilli()
			s.data.Groups = append(s.data.Groups, g)
		}
	}
	return g, s.saveLocked()
}

func (s *Store) DeleteGroup(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	next := make([]model.HostGroup, 0, len(s.data.Groups))
	for _, g := range s.data.Groups {
		if g.ID != id {
			next = append(next, g)
		}
	}
	s.data.Groups = next
	for i := range s.data.Hosts {
		if s.data.Hosts[i].GroupID == id {
			s.data.Hosts[i].GroupID = ""
		}
	}
	return s.saveLocked()
}

// --- Hosts ---

func (s *Store) ListHosts() []model.HostConfig {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]model.HostConfig, len(s.data.Hosts))
	copy(out, s.data.Hosts)
	return out
}

// ListHostsSafe returns a copy of all hosts with secrets replaced by MaskedSecret
// so plaintext passwords/passphrases never cross the IPC boundary to the WebView.
func (s *Store) ListHostsSafe() []model.HostConfig {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]model.HostConfig, len(s.data.Hosts))
	for i, h := range s.data.Hosts {
		out[i] = MaskHostSecrets(h)
	}
	return out
}

func (s *Store) GetHost(id string) (model.HostConfig, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	for _, h := range s.data.Hosts {
		if h.ID == id {
			return h, true
		}
	}
	return model.HostConfig{}, false
}

func (s *Store) SaveHost(h model.HostConfig) (model.HostConfig, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	h.Host = strings.TrimSpace(h.Host)
	if h.Host == "" {
		return h, errors.New("主机地址不能为空")
	}
	if h.Name == "" {
		h.Name = h.Host
	}
	if h.Port <= 0 || h.Port > 65535 {
		h.Port = s.data.Settings.DefaultSshPort
		if h.Port <= 0 {
			h.Port = 22
		}
	}
	if h.Username == "" {
		h.Username = s.data.Settings.DefaultSshUser
		if h.Username == "" {
			h.Username = "root"
		}
	}
	if h.AuthType == "" {
		h.AuthType = "password"
	}
	if h.ColorTag == "" {
		h.ColorTag = "none"
	}
	if h.KeepAliveInterval <= 0 {
		h.KeepAliveInterval = s.data.Settings.KeepAliveInterval
	}

	now := time.Now().UnixMilli()
	if h.ID == "" {
		if h.Password == MaskedSecret {
			h.Password = ""
		}
		if h.Passphrase == MaskedSecret {
			h.Passphrase = ""
		}
		h.ID = newID("host")
		h.CreatedAt = now
		h.UpdatedAt = now
		s.data.Hosts = append(s.data.Hosts, h)
	} else {
		found := false
		for i := range s.data.Hosts {
			if s.data.Hosts[i].ID == h.ID {
				if h.Password == MaskedSecret {
					h.Password = s.data.Hosts[i].Password
				}
				if h.Passphrase == MaskedSecret {
					h.Passphrase = s.data.Hosts[i].Passphrase
				}
				if h.PrivateKeyContent == "" && s.data.Hosts[i].PrivateKeyContent != "" && h.PrivateKeyPath == s.data.Hosts[i].PrivateKeyPath {
					h.PrivateKeyContent = s.data.Hosts[i].PrivateKeyContent
				}
				h.CreatedAt = s.data.Hosts[i].CreatedAt
				h.LastConnectedAt = s.data.Hosts[i].LastConnectedAt
				h.UpdatedAt = now
				s.data.Hosts[i] = h
				found = true
				break
			}
		}
		if !found {
			if h.Password == MaskedSecret {
				h.Password = ""
			}
			if h.Passphrase == MaskedSecret {
				h.Passphrase = ""
			}
			h.CreatedAt = now
			h.UpdatedAt = now
			s.data.Hosts = append(s.data.Hosts, h)
		}
	}
	return h, s.saveLocked()
}

// TouchHostConnected updates LastConnectedAt in memory immediately and coalesces
// disk persistence so opening 10+ SSH tabs concurrently never stalls on disk I/O.
func (s *Store) TouchHostConnected(id string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for i := range s.data.Hosts {
		if s.data.Hosts[i].ID == id {
			s.data.Hosts[i].LastConnectedAt = time.Now().UnixMilli()
			s.touchDirty = true
			if s.touchTimer == nil {
				s.touchTimer = time.AfterFunc(800*time.Millisecond, func() {
					s.mu.Lock()
					defer s.mu.Unlock()
					if s.touchDirty {
						_ = s.saveLocked()
					}
				})
			}
			return
		}
	}
}

func (s *Store) DeleteHost(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	next := make([]model.HostConfig, 0, len(s.data.Hosts))
	for _, h := range s.data.Hosts {
		if h.ID != id {
			next = append(next, h)
		}
	}
	s.data.Hosts = next
	return s.saveLocked()
}

// --- Command Snippets ---

func (s *Store) ListSnippets() []model.CommandSnippet {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]model.CommandSnippet, len(s.data.Snippets))
	copy(out, s.data.Snippets)
	sort.Slice(out, func(i, j int) bool {
		if out[i].SortOrder != out[j].SortOrder {
			return out[i].SortOrder < out[j].SortOrder
		}
		return out[i].CreatedAt < out[j].CreatedAt
	})
	return out
}

func (s *Store) SaveSnippet(sn model.CommandSnippet) (model.CommandSnippet, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	sn.Title = strings.TrimSpace(sn.Title)
	sn.Command = strings.TrimSpace(sn.Command)
	sn.Category = strings.TrimSpace(sn.Category)
	if sn.Title == "" {
		return sn, errors.New("命令名称不能为空")
	}
	if sn.Command == "" {
		return sn, errors.New("命令内容不能为空")
	}
	if sn.Category == "" {
		sn.Category = "通用"
	}

	if sn.ID == "" {
		sn.ID = newID("snip")
		sn.CreatedAt = time.Now().UnixMilli()
		sn.SortOrder = len(s.data.Snippets)
		s.data.Snippets = append(s.data.Snippets, sn)
	} else {
		found := false
		for i := range s.data.Snippets {
			if s.data.Snippets[i].ID == sn.ID {
				sn.CreatedAt = s.data.Snippets[i].CreatedAt
				s.data.Snippets[i] = sn
				found = true
				break
			}
		}
		if !found {
			sn.CreatedAt = time.Now().UnixMilli()
			s.data.Snippets = append(s.data.Snippets, sn)
		}
	}
	return sn, s.saveLocked()
}

func (s *Store) DeleteSnippet(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	next := make([]model.CommandSnippet, 0, len(s.data.Snippets))
	for _, sn := range s.data.Snippets {
		if sn.ID != id {
			next = append(next, sn)
		}
	}
	s.data.Snippets = next
	return s.saveLocked()
}

// --- Settings ---

func (s *Store) GetSettings() model.AppSettings {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.data.Settings
}

func (s *Store) SaveSettings(settings model.AppSettings) (model.AppSettings, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.data.Settings = normalizeSettings(settings)
	return s.data.Settings, s.saveLocked()
}

func (s *Store) ResetSettings() (model.AppSettings, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.data.Settings = model.DefaultSettings()
	return s.data.Settings, s.saveLocked()
}

// --- Export ---

func (s *Store) ExportJSON() (string, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	safe := persistedData{
		Groups:         s.data.Groups,
		Hosts:          make([]model.HostConfig, len(s.data.Hosts)),
		Snippets:       s.data.Snippets,
		SnippetsSeeded: true,
		Settings:       s.data.Settings,
	}
	for i, h := range s.data.Hosts {
		cp := h
		cp.Password = ""
		cp.Passphrase = ""
		safe.Hosts[i] = cp
	}
	raw, err := json.MarshalIndent(safe, "", "  ")
	if err != nil {
		return "", err
	}
	return string(raw), nil
}
