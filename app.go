package main

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	goruntime "runtime"
	"strings"
	"sync"
	"time"

	"github.com/wailsapp/wails/v2/pkg/runtime"

	"tmshell/internal/importer"
	"tmshell/internal/localpty"
	"tmshell/internal/metrics"
	"tmshell/internal/model"
	"tmshell/internal/sftpclient"
	"tmshell/internal/sshclient"
	"tmshell/internal/store"
	"tmshell/internal/termstream"
)

type cachedMetrics struct {
	data      model.ServerMetrics
	fetchedAt time.Time
}

type App struct {
	ctx          context.Context
	store        *store.Store
	localPTY     *localpty.Manager
	sshMgr       *sshclient.Manager
	sftpMgr      *sftpclient.Manager
	metricsCol   *metrics.Collector
	streamHub    *termstream.Hub
	metricsMu    sync.Mutex
	metricsCache map[string]cachedMetrics
}

func NewApp() *App {
	st, err := store.New()
	if err != nil {
		panic(fmt.Sprintf("failed to initialize TMShell store: %v", err))
	}
	app := &App{
		store:        st,
		localPTY:     localpty.NewManager(),
		sshMgr:       sshclient.NewManager(st.KnownHostsPath()),
		sftpMgr:      sftpclient.NewManager(),
		metricsCol:   metrics.NewCollector(),
		metricsCache: make(map[string]cachedMetrics),
	}
	app.streamHub = termstream.NewHub(func(id string, data []byte) {
		if app.ctx != nil && len(data) > 0 {
			runtime.EventsEmit(app.ctx, "terminal:data:"+id, base64.StdEncoding.EncodeToString(data))
		}
	})
	return app
}

func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
	setNativeDockIcon(appIcon)
}

func (a *App) domReady(ctx context.Context) {
	setNativeDockIcon(appIcon)
}

func (a *App) shutdown(ctx context.Context) {
	a.streamHub.CloseAll()
	a.sftpMgr.CloseAll()
	a.sshMgr.CloseAll()
	a.localPTY.CloseAll()
	a.store.Flush()
}

func (a *App) sshConnectOpts(s model.AppSettings) sshclient.ConnectOptions {
	return sshclient.ConnectOptions{
		TimeoutSec:        s.ConnectTimeout,
		TerminalType:      s.TerminalType,
		KeepAliveEnabled:  s.KeepAliveEnabled,
		KeepAliveInterval: s.KeepAliveInterval,
		HostKeyPolicy:     s.HostKeyPolicy,
		PromptStyle:       s.PromptStyle,
		FileColorEnhanced: s.FileColorEnhanced,
	}
}

func (a *App) sftpTransferOpts(s model.AppSettings) sftpclient.TransferOptions {
	return sftpclient.TransferOptions{
		BufferSizeKB:   s.SftpBufferSizeKB,
		ConflictAction: s.SftpConflictAction,
		PreserveMtime:  s.SftpPreserveMtime,
	}
}

// SetActiveSessions informs the backend output coalescer which terminal session IDs
// are currently visible on screen (single tab or split-pane grid) so active sessions
// enjoy a 0ms interactive fast-path while hidden background sessions coalesce IPC at 80ms.
func (a *App) SetActiveSessions(sessionIDs []string) {
	a.streamHub.SetActiveSessions(sessionIDs)
}

// BroadcastTerminalInput sends input simultaneously to multiple SSH and/or Local sessions
// in a single IPC call (used by Split-View / Multi-Server Broadcast Mode).
func (a *App) BroadcastTerminalInput(sessionIDs []string, data string) error {
	if data == "" || len(sessionIDs) == 0 {
		return nil
	}
	raw := []byte(data)
	var firstErr error
	for _, id := range sessionIDs {
		if strings.HasPrefix(id, "local_") {
			if err := a.localPTY.Write(id, raw); err != nil && firstErr == nil {
				firstErr = err
			}
		} else {
			if err := a.sshMgr.Write(id, raw); err != nil && firstErr == nil {
				firstErr = err
			}
		}
	}
	return firstErr
}

// --- Groups ---

func (a *App) ListGroups() []model.HostGroup {
	return a.store.ListGroups()
}

func (a *App) SaveGroup(g model.HostGroup) (model.HostGroup, error) {
	return a.store.SaveGroup(g)
}

func (a *App) DeleteGroup(id string) error {
	return a.store.DeleteGroup(id)
}

// --- Hosts & TCP Latency Ping ---

func (a *App) ListHosts() []model.HostConfig {
	return a.store.ListHostsSafe()
}

func (a *App) SaveHost(h model.HostConfig) (model.HostConfig, error) {
	saved, err := a.store.SaveHost(h)
	if err != nil {
		return model.HostConfig{}, err
	}
	return store.MaskHostSecrets(saved), nil
}

func (a *App) DeleteHost(id string) error {
	return a.store.DeleteHost(id)
}

func (a *App) PingHost(hostID string) model.HostPingResult {
	h, ok := a.store.GetHost(hostID)
	if !ok {
		return model.HostPingResult{HostID: hostID, Reachable: false, Error: "host not found"}
	}
	ms, err := sshclient.PingHostTCP(h.Host, h.Port, 2500*time.Millisecond)
	if err != nil {
		return model.HostPingResult{HostID: hostID, Reachable: false, Error: err.Error()}
	}
	return model.HostPingResult{HostID: hostID, Reachable: true, LatencyMs: ms}
}

func (a *App) PingHosts(hostIDs []string) []model.HostPingResult {
	if len(hostIDs) == 0 {
		hosts := a.store.ListHosts()
		hostIDs = make([]string, len(hosts))
		for i, h := range hosts {
			hostIDs[i] = h.ID
		}
	}
	results := make([]model.HostPingResult, len(hostIDs))
	sem := make(chan struct{}, 10)
	var wg sync.WaitGroup
	for i, id := range hostIDs {
		wg.Add(1)
		sem <- struct{}{}
		go func(idx int, hid string) {
			defer wg.Done()
			defer func() { <-sem }()
			results[idx] = a.PingHost(hid)
		}(i, id)
	}
	wg.Wait()
	return results
}

// --- Command Snippets ---

func (a *App) ListSnippets() []model.CommandSnippet {
	return a.store.ListSnippets()
}

func (a *App) SaveSnippet(sn model.CommandSnippet) (model.CommandSnippet, error) {
	return a.store.SaveSnippet(sn)
}

func (a *App) DeleteSnippet(id string) error {
	return a.store.DeleteSnippet(id)
}

// --- Import ~/.ssh/config ---

func (a *App) PreviewSSHConfig() ([]model.ImportedHost, error) {
	return importer.ParseDefaultSSHConfig()
}

func (a *App) ImportSSHHosts(items []model.ImportedHost, groupID string) (int, error) {
	count := 0
	for _, it := range items {
		authType := "password"
		if it.PrivateKeyPath != "" {
			authType = "privateKey"
		}
		h := model.HostConfig{
			Name:           it.Name,
			GroupID:        groupID,
			Host:           it.Host,
			Port:           it.Port,
			Username:       it.Username,
			AuthType:       authType,
			PrivateKeyPath: it.PrivateKeyPath,
			ColorTag:       "none",
		}
		if _, err := a.store.SaveHost(h); err == nil {
			count++
		}
	}
	return count, nil
}

// --- Local Terminal PTY ---

func (a *App) StartLocalTerminal(sessionID string, cols, rows int) error {
	settings := a.store.GetSettings()
	opts := localpty.StartOptions{
		Shell:             settings.LocalShell,
		StartDir:          settings.LocalStartDir,
		TerminalType:      settings.TerminalType,
		PromptStyle:       settings.PromptStyle,
		FileColorEnhanced: settings.FileColorEnhanced,
	}
	return a.localPTY.Start(
		sessionID,
		cols,
		rows,
		opts,
		func(id string, data []byte) {
			a.streamHub.Push(id, data)
		},
		func(id string, errMsg string) {
			a.streamHub.CloseSession(id)
			runtime.EventsEmit(a.ctx, "terminal:exit:"+id, errMsg)
		},
	)
}

func (a *App) WriteLocalTerminal(sessionID string, data string) error {
	return a.localPTY.Write(sessionID, []byte(data))
}

func (a *App) ResizeLocalTerminal(sessionID string, cols, rows int) error {
	return a.localPTY.Resize(sessionID, cols, rows)
}

func (a *App) CloseLocalTerminal(sessionID string) error {
	a.streamHub.CloseSession(sessionID)
	a.metricsCol.Forget(sessionID)
	return a.localPTY.Close(sessionID)
}

// --- SSH Terminal ---

func (a *App) ConnectSSH(sessionID, hostID string, cols, rows int) error {
	h, ok := a.store.GetHost(hostID)
	if !ok {
		return fmt.Errorf("未找到主机配置: %s", hostID)
	}
	settings := a.store.GetSettings()
	if h.KeepAliveInterval <= 0 {
		h.KeepAliveInterval = settings.KeepAliveInterval
	}
	err := a.sshMgr.Connect(
		sessionID,
		h,
		cols,
		rows,
		a.sshConnectOpts(settings),
		func(id string, data []byte) {
			a.streamHub.Push(id, data)
		},
		func(id string, errMsg string) {
			a.streamHub.CloseSession(id)
			runtime.EventsEmit(a.ctx, "terminal:exit:"+id, errMsg)
		},
	)
	if err == nil {
		a.store.TouchHostConnected(hostID)
	}
	return err
}

func (a *App) WriteSSH(sessionID string, data string) error {
	return a.sshMgr.Write(sessionID, []byte(data))
}

func (a *App) ResizeSSH(sessionID string, cols, rows int) error {
	return a.sshMgr.Resize(sessionID, cols, rows)
}

func (a *App) CloseSSH(sessionID string) error {
	a.streamHub.CloseSession(sessionID)
	a.metricsCol.Forget(sessionID)
	_ = a.sftpMgr.Close(sessionID)
	return a.sshMgr.Close(sessionID)
}

// --- Server & Local Metrics (with Host Deduplication Cache + RTT Measurement) ---

func (a *App) GetSSHMetrics(sessionID string) (model.ServerMetrics, error) {
	cacheKey := a.sshMgr.GetSessionHostID(sessionID)
	if cacheKey == "" {
		cacheKey = sessionID
	}

	a.metricsMu.Lock()
	if cached, ok := a.metricsCache[cacheKey]; ok && time.Since(cached.fetchedAt) < 2200*time.Millisecond {
		a.metricsMu.Unlock()
		return cached.data, nil
	}
	a.metricsMu.Unlock()

	var rttMs int64
	var rttWG sync.WaitGroup
	rttWG.Add(1)
	go func() {
		defer rttWG.Done()
		if ms, err := a.sshMgr.MeasureRTT(sessionID); err == nil {
			rttMs = ms
		}
	}()

	cmd := a.metricsCol.RemoteProbeCommand(cacheKey)
	out, err := a.sshMgr.RunCommand(sessionID, cmd)
	rttWG.Wait()

	if err != nil && strings.TrimSpace(out) == "" {
		return model.ServerMetrics{LatencyMs: rttMs}, err
	}
	parsed, perr := a.metricsCol.Parse(cacheKey, out)
	if perr != nil {
		return model.ServerMetrics{LatencyMs: rttMs}, perr
	}
	parsed.LatencyMs = rttMs

	a.metricsMu.Lock()
	a.metricsCache[cacheKey] = cachedMetrics{data: parsed, fetchedAt: time.Now()}
	a.metricsMu.Unlock()
	return parsed, nil
}

func (a *App) GetLocalMetrics(sessionID string) (model.ServerMetrics, error) {
	const cacheKey = "__local__"
	a.metricsMu.Lock()
	if cached, ok := a.metricsCache[cacheKey]; ok && time.Since(cached.fetchedAt) < 2200*time.Millisecond {
		a.metricsMu.Unlock()
		return cached.data, nil
	}
	a.metricsMu.Unlock()

	ctx, cancel := context.WithTimeout(context.Background(), 3500*time.Millisecond)
	defer cancel()

	var out []byte
	var err error
	if goruntime.GOOS == "windows" {
		script := a.metricsCol.WindowsLocalProbeScript()
		out, err = exec.CommandContext(ctx, "powershell.exe", "-NoProfile", "-NonInteractive", "-Command", script).Output()
	} else {
		cmdStr := a.metricsCol.RemoteProbeCommand(cacheKey)
		out, err = exec.CommandContext(ctx, "/bin/sh", "-c", cmdStr).Output()
	}
	if err != nil && len(out) == 0 {
		return model.ServerMetrics{}, err
	}
	parsed, perr := a.metricsCol.Parse(cacheKey, string(out))
	if perr != nil {
		return model.ServerMetrics{}, perr
	}

	a.metricsMu.Lock()
	a.metricsCache[cacheKey] = cachedMetrics{data: parsed, fetchedAt: time.Now()}
	a.metricsMu.Unlock()
	return parsed, nil
}

// --- SFTP ---

func (a *App) OpenSFTPForTerminal(sessionID string) (string, error) {
	client, ok := a.sshMgr.GetClient(sessionID)
	if !ok {
		return "", fmt.Errorf("SSH 终端会话未连接")
	}
	return a.sftpMgr.OpenWithSSHClient(sessionID, client)
}

func (a *App) OpenStandaloneSFTP(sessionID, hostID string) (string, error) {
	h, ok := a.store.GetHost(hostID)
	if !ok {
		return "", fmt.Errorf("未找到主机配置: %s", hostID)
	}
	settings := a.store.GetSettings()
	client, err := a.sshMgr.DialClient(h, a.sshConnectOpts(settings))
	if err != nil {
		return "", err
	}
	wd, err := a.sftpMgr.OpenStandalone(sessionID, client)
	if err == nil {
		a.store.TouchHostConnected(hostID)
	}
	return wd, err
}

func (a *App) CloseSFTP(sessionID string) error {
	return a.sftpMgr.Close(sessionID)
}

func (a *App) ListSFTPDir(sessionID, remotePath string, showHidden bool) ([]model.SFTPFileInfo, error) {
	return a.sftpMgr.ListDir(sessionID, remotePath, showHidden)
}

func (a *App) SFTPMkdir(sessionID, remotePath string) error {
	return a.sftpMgr.Mkdir(sessionID, remotePath)
}

func (a *App) SFTPCreateFile(sessionID, remotePath string) error {
	return a.sftpMgr.CreateFile(sessionID, remotePath)
}

func (a *App) SFTPRename(sessionID, oldPath, newPath string) error {
	return a.sftpMgr.Rename(sessionID, oldPath, newPath)
}

func (a *App) SFTPDelete(sessionID, remotePath string) error {
	ctx, finish, err := a.sftpMgr.BeginTransfer(sessionID)
	if err != nil {
		return err
	}
	defer finish()

	_, err = a.sftpMgr.DeleteWithProgress(ctx, sessionID, remotePath, func(p model.TransferProgress) {
		runtime.EventsEmit(a.ctx, "sftp:progress", p)
	})
	if errors.Is(err, sftpclient.ErrTransferCancelled) {
		return nil
	}
	return err
}

func (a *App) SFTPCancelTransfer(sessionID string) bool {
	return a.sftpMgr.CancelTransfer(sessionID)
}

func (a *App) SFTPUploadWithDialog(sessionID, remoteDir string) (int, error) {
	files, err := runtime.OpenMultipleFilesDialog(a.ctx, runtime.OpenDialogOptions{
		Title: "选择要上传到远程服务器的文件",
	})
	if err != nil || len(files) == 0 {
		return 0, err
	}
	ctx, finish, err := a.sftpMgr.BeginTransfer(sessionID)
	if err != nil {
		return 0, err
	}
	defer finish()

	opts := a.sftpTransferOpts(a.store.GetSettings())
	uploaded := 0
	for _, localPath := range files {
		skipped, err := a.sftpMgr.UploadFile(ctx, sessionID, localPath, remoteDir, opts, func(p model.TransferProgress) {
			runtime.EventsEmit(a.ctx, "sftp:progress", p)
		})
		if err != nil {
			if errors.Is(err, sftpclient.ErrTransferCancelled) {
				return uploaded, nil
			}
			return uploaded, err
		}
		if !skipped {
			uploaded++
		}
	}
	return uploaded, nil
}

func (a *App) SFTPUploadFolderWithDialog(sessionID, remoteDir string) (int, error) {
	localDir, err := runtime.OpenDirectoryDialog(a.ctx, runtime.OpenDialogOptions{
		Title: "选择要上传到远程服务器的文件夹",
	})
	if err != nil || localDir == "" {
		return 0, err
	}
	ctx, finish, err := a.sftpMgr.BeginTransfer(sessionID)
	if err != nil {
		return 0, err
	}
	defer finish()

	opts := a.sftpTransferOpts(a.store.GetSettings())
	count, err := a.sftpMgr.UploadFolder(ctx, sessionID, localDir, remoteDir, opts, func(p model.TransferProgress) {
		runtime.EventsEmit(a.ctx, "sftp:progress", p)
	})
	if errors.Is(err, sftpclient.ErrTransferCancelled) {
		return count, nil
	}
	return count, err
}

func (a *App) SFTPTransferBetween(srcSessionID, srcPath, dstSessionID, dstDir string) (int, error) {
	ctx, finish, err := a.sftpMgr.BeginTransfer(dstSessionID)
	if err != nil {
		return 0, err
	}
	defer finish()

	opts := a.sftpTransferOpts(a.store.GetSettings())
	count, err := a.sftpMgr.TransferBetweenSessions(ctx, srcSessionID, srcPath, dstSessionID, dstDir, opts, func(p model.TransferProgress) {
		runtime.EventsEmit(a.ctx, "sftp:progress", p)
	})
	if errors.Is(err, sftpclient.ErrTransferCancelled) {
		return count, nil
	}
	return count, err
}

func expandHomePath(p string) string {
	p = strings.TrimSpace(p)
	if p == "" {
		return ""
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return p
	}
	if p == "~" {
		return home
	}
	if strings.HasPrefix(p, "~/") {
		return filepath.Join(home, p[2:])
	}
	return p
}

func (a *App) SFTPDownloadWithDialog(sessionID, remotePath string) (string, error) {
	settings := a.store.GetSettings()
	defaultName := path.Base(remotePath)
	downloadDir := expandHomePath(settings.SftpDownloadDir)

	var savePath string
	if !settings.SftpAskDownloadPath && downloadDir != "" {
		savePath = filepath.Join(downloadDir, defaultName)
	} else {
		opts := runtime.SaveDialogOptions{
			Title:           "保存远程文件到本地",
			DefaultFilename: defaultName,
		}
		if downloadDir != "" {
			if st, err := os.Stat(downloadDir); err == nil && st.IsDir() {
				opts.DefaultDirectory = downloadDir
			}
		}
		var err error
		savePath, err = runtime.SaveFileDialog(a.ctx, opts)
		if err != nil || savePath == "" {
			return "", err
		}
	}

	ctx, finish, err := a.sftpMgr.BeginTransfer(sessionID)
	if err != nil {
		return "", err
	}
	defer finish()

	finalPath, skipped, err := a.sftpMgr.DownloadFile(ctx, sessionID, remotePath, savePath, a.sftpTransferOpts(settings), func(p model.TransferProgress) {
		runtime.EventsEmit(a.ctx, "sftp:progress", p)
	})
	if err != nil {
		if errors.Is(err, sftpclient.ErrTransferCancelled) {
			return "", nil
		}
		return "", err
	}
	if skipped {
		return "SKIPPED:" + finalPath, nil
	}
	return finalPath, nil
}

// --- Settings & Native Dialogs ---

func (a *App) SelectPrivateKeyFile() (string, error) {
	home, _ := os.UserHomeDir()
	sshDir := filepath.Join(home, ".ssh")
	opts := runtime.OpenDialogOptions{
		Title: "选择 SSH 私钥文件",
	}
	if st, err := os.Stat(sshDir); err == nil && st.IsDir() {
		opts.DefaultDirectory = sshDir
	}
	return runtime.OpenFileDialog(a.ctx, opts)
}

func (a *App) SelectDirectoryDialog(title string) (string, error) {
	if strings.TrimSpace(title) == "" {
		title = "选择目录"
	}
	home, _ := os.UserHomeDir()
	return runtime.OpenDirectoryDialog(a.ctx, runtime.OpenDialogOptions{
		Title:            title,
		DefaultDirectory: home,
	})
}

func (a *App) GetSettings() model.AppSettings {
	return a.store.GetSettings()
}

func (a *App) SaveSettings(s model.AppSettings) (model.AppSettings, error) {
	return a.store.SaveSettings(s)
}

func (a *App) ResetSettings() (model.AppSettings, error) {
	return a.store.ResetSettings()
}

func (a *App) GetConfigDir() string {
	return a.store.ConfigDir()
}

func (a *App) GetKnownHostsPath() string {
	return a.store.KnownHostsPath()
}

func (a *App) ClearKnownHosts() error {
	return a.store.ClearKnownHosts()
}

func (a *App) GetPlatform() string {
	return goruntime.GOOS
}

func (a *App) ExportConfigWithDialog() (string, error) {
	content, err := a.store.ExportJSON()
	if err != nil {
		return "", err
	}
	savePath, err := runtime.SaveFileDialog(a.ctx, runtime.SaveDialogOptions{
		Title:           "导出 TMShell 配置（不含密码明文）",
		DefaultFilename: "tmshell-config.json",
		Filters: []runtime.FileFilter{
			{DisplayName: "JSON 文件", Pattern: "*.json"},
		},
	})
	if err != nil || savePath == "" {
		return "", err
	}
	if err := os.WriteFile(savePath, []byte(content), 0o600); err != nil {
		return "", err
	}
	return savePath, nil
}
