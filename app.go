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

	"github.com/wailsapp/wails/v2/pkg/runtime"

	"tmshell/internal/importer"
	"tmshell/internal/localpty"
	"tmshell/internal/metrics"
	"tmshell/internal/model"
	"tmshell/internal/sftpclient"
	"tmshell/internal/sshclient"
	"tmshell/internal/store"
)

type App struct {
	ctx        context.Context
	store      *store.Store
	localPTY   *localpty.Manager
	sshMgr     *sshclient.Manager
	sftpMgr    *sftpclient.Manager
	metricsCol *metrics.Collector
}

func NewApp() *App {
	st, err := store.New()
	if err != nil {
		panic(fmt.Sprintf("failed to initialize TMShell store: %v", err))
	}
	return &App{
		store:      st,
		localPTY:   localpty.NewManager(),
		sshMgr:     sshclient.NewManager(st.KnownHostsPath()),
		sftpMgr:    sftpclient.NewManager(),
		metricsCol: metrics.NewCollector(),
	}
}

func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
	setNativeDockIcon(appIcon)
}

func (a *App) domReady(ctx context.Context) {
	setNativeDockIcon(appIcon)
}

func (a *App) shutdown(ctx context.Context) {
	a.sftpMgr.CloseAll()
	a.sshMgr.CloseAll()
	a.localPTY.CloseAll()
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

// --- Hosts ---

func (a *App) ListHosts() []model.HostConfig {
	return a.store.ListHosts()
}

func (a *App) SaveHost(h model.HostConfig) (model.HostConfig, error) {
	return a.store.SaveHost(h)
}

func (a *App) DeleteHost(id string) error {
	return a.store.DeleteHost(id)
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
			runtime.EventsEmit(a.ctx, "terminal:data:"+id, base64.StdEncoding.EncodeToString(data))
		},
		func(id string, errMsg string) {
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
			runtime.EventsEmit(a.ctx, "terminal:data:"+id, base64.StdEncoding.EncodeToString(data))
		},
		func(id string, errMsg string) {
			runtime.EventsEmit(a.ctx, "terminal:exit:"+id, errMsg)
		},
	)
	if err == nil {
		a.store.TouchHostConnected(hostID)
	}
	return err
}

func (a *App) ConnectQuickSSH(sessionID string, cfg model.HostConfig, cols, rows int) error {
	settings := a.store.GetSettings()
	if cfg.Port <= 0 {
		cfg.Port = settings.DefaultSshPort
		if cfg.Port <= 0 {
			cfg.Port = 22
		}
	}
	if cfg.Username == "" {
		cfg.Username = settings.DefaultSshUser
		if cfg.Username == "" {
			cfg.Username = "root"
		}
	}
	if cfg.KeepAliveInterval <= 0 {
		cfg.KeepAliveInterval = settings.KeepAliveInterval
	}
	return a.sshMgr.Connect(
		sessionID,
		cfg,
		cols,
		rows,
		a.sshConnectOpts(settings),
		func(id string, data []byte) {
			runtime.EventsEmit(a.ctx, "terminal:data:"+id, base64.StdEncoding.EncodeToString(data))
		},
		func(id string, errMsg string) {
			runtime.EventsEmit(a.ctx, "terminal:exit:"+id, errMsg)
		},
	)
}

func (a *App) WriteSSH(sessionID string, data string) error {
	return a.sshMgr.Write(sessionID, []byte(data))
}

func (a *App) ResizeSSH(sessionID string, cols, rows int) error {
	return a.sshMgr.Resize(sessionID, cols, rows)
}

func (a *App) CloseSSH(sessionID string) error {
	a.metricsCol.Forget(sessionID)
	_ = a.sftpMgr.Close(sessionID)
	return a.sshMgr.Close(sessionID)
}

// --- Server & Local Metrics ---

func (a *App) GetSSHMetrics(sessionID string) (model.ServerMetrics, error) {
	cmd := a.metricsCol.RemoteProbeCommand(sessionID)
	out, err := a.sshMgr.RunCommand(sessionID, cmd)
	if err != nil && strings.TrimSpace(out) == "" {
		return model.ServerMetrics{}, err
	}
	return a.metricsCol.Parse(sessionID, out)
}

func (a *App) GetLocalMetrics(sessionID string) (model.ServerMetrics, error) {
	if goruntime.GOOS == "windows" {
		return model.ServerMetrics{}, fmt.Errorf("local metrics not supported on windows yet")
	}
	cmdStr := a.metricsCol.RemoteProbeCommand(sessionID)
	out, err := exec.Command("/bin/sh", "-c", cmdStr).Output()
	if err != nil && len(out) == 0 {
		return model.ServerMetrics{}, err
	}
	return a.metricsCol.Parse(sessionID, string(out))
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
	return a.sftpMgr.Delete(sessionID, remotePath)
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
	ctx, finish := a.sftpMgr.BeginTransfer(sessionID)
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
	ctx, finish := a.sftpMgr.BeginTransfer(sessionID)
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
	ctx, finish := a.sftpMgr.BeginTransfer(dstSessionID)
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

	ctx, finish := a.sftpMgr.BeginTransfer(sessionID)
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
