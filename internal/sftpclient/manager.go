package sftpclient

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/pkg/sftp"
	"golang.org/x/crypto/ssh"

	"tmshell/internal/model"
)

var (
	ErrTransferCancelled = errors.New("transfer cancelled")
	ErrTransferBusy      = errors.New("当前窗口已有正在进行的传输或删除任务，请等待完成或先取消")
)

type ProgressCallback func(p model.TransferProgress)

type TransferOptions struct {
	BufferSizeKB   int
	ConflictAction string // "overwrite" | "skip" | "rename"
	PreserveMtime  bool
}

type sftpSession struct {
	sftpClient *sftp.Client
	ownedSSH   *ssh.Client
}

type activeTransfer struct {
	id     uint64
	cancel context.CancelFunc
}

type Manager struct {
	mu          sync.RWMutex
	sessions    map[string]*sftpSession
	transfersMu sync.Mutex
	transferSeq uint64
	transfers   map[string]activeTransfer
}

func NewManager() *Manager {
	return &Manager{
		sessions:  make(map[string]*sftpSession),
		transfers: make(map[string]activeTransfer),
	}
}

// BeginTransfer registers a cancellable transfer context for the given sessionID.
// Returns ErrTransferBusy if a transfer is already active on the same sessionID.
func (m *Manager) BeginTransfer(sessionID string) (context.Context, func(), error) {
	m.transfersMu.Lock()
	if _, exists := m.transfers[sessionID]; exists {
		m.transfersMu.Unlock()
		return nil, nil, ErrTransferBusy
	}
	ctx, cancel := context.WithCancel(context.Background())
	m.transferSeq++
	id := m.transferSeq
	m.transfers[sessionID] = activeTransfer{id: id, cancel: cancel}
	m.transfersMu.Unlock()

	cleanup := func() {
		cancel()
		m.transfersMu.Lock()
		if cur, ok := m.transfers[sessionID]; ok && cur.id == id {
			delete(m.transfers, sessionID)
		}
		m.transfersMu.Unlock()
	}
	return ctx, cleanup, nil
}

// CancelTransfer cancels any active upload/download/transfer associated with sessionID.
func (m *Manager) CancelTransfer(sessionID string) bool {
	m.transfersMu.Lock()
	cur, ok := m.transfers[sessionID]
	m.transfersMu.Unlock()
	if !ok {
		return false
	}
	cur.cancel()
	return true
}

func (m *Manager) OpenWithSSHClient(sessionID string, client *ssh.Client) (string, error) {
	m.mu.RLock()
	existing, ok := m.sessions[sessionID]
	m.mu.RUnlock()
	if ok {
		wd, err := existing.sftpClient.Getwd()
		if err == nil {
			return wd, nil
		}
		_ = m.Close(sessionID)
	}

	sc, err := sftp.NewClient(
		client,
		sftp.UseConcurrentWrites(true),
		sftp.UseConcurrentReads(true),
		sftp.MaxPacket(32768),
	)
	if err != nil {
		return "", fmt.Errorf("打开 SFTP 子系统失败: %w", err)
	}
	wd, err := sc.Getwd()
	if err != nil {
		wd = "/"
	}

	m.mu.Lock()
	m.sessions[sessionID] = &sftpSession{
		sftpClient: sc,
		ownedSSH:   nil,
	}
	m.mu.Unlock()
	return wd, nil
}

func (m *Manager) OpenStandalone(sessionID string, client *ssh.Client) (string, error) {
	_ = m.Close(sessionID)

	sc, err := sftp.NewClient(
		client,
		sftp.UseConcurrentWrites(true),
		sftp.UseConcurrentReads(true),
		sftp.MaxPacket(32768),
	)
	if err != nil {
		_ = client.Close()
		return "", fmt.Errorf("打开 SFTP 子系统失败: %w", err)
	}
	wd, err := sc.Getwd()
	if err != nil {
		wd = "/"
	}

	m.mu.Lock()
	m.sessions[sessionID] = &sftpSession{
		sftpClient: sc,
		ownedSSH:   client,
	}
	m.mu.Unlock()
	return wd, nil
}

func (m *Manager) get(sessionID string) (*sftp.Client, error) {
	m.mu.RLock()
	sess, ok := m.sessions[sessionID]
	m.mu.RUnlock()
	if !ok {
		return nil, fmt.Errorf("SFTP 会话未连接: %s", sessionID)
	}
	return sess.sftpClient, nil
}

func (m *Manager) ListDir(sessionID, remotePath string, showHidden bool) ([]model.SFTPFileInfo, error) {
	sc, err := m.get(sessionID)
	if err != nil {
		return nil, err
	}
	if remotePath == "" {
		remotePath, err = sc.Getwd()
		if err != nil {
			remotePath = "/"
		}
	}

	entries, err := sc.ReadDir(remotePath)
	if err != nil {
		return nil, fmt.Errorf("读取目录失败 (%s): %w", remotePath, err)
	}

	result := make([]model.SFTPFileInfo, 0, len(entries))
	var symlinkIdxs []int
	for _, entry := range entries {
		name := entry.Name()
		if !showHidden && strings.HasPrefix(name, ".") {
			continue
		}
		fullPath := path.Join(remotePath, name)
		isSymlink := entry.Mode()&os.ModeSymlink != 0
		isDir := entry.IsDir()
		idx := len(result)
		if isSymlink {
			symlinkIdxs = append(symlinkIdxs, idx)
		}
		result = append(result, model.SFTPFileInfo{
			Name:      name,
			Path:      fullPath,
			IsDir:     isDir,
			Size:      entry.Size(),
			Mode:      entry.Mode().String(),
			ModTime:   entry.ModTime().UnixMilli(),
			IsSymlink: isSymlink,
		})
	}

	// Resolve symlink directory targets concurrently (bounded to avoid N+1 WAN latency spikes
	// on directories like /usr/bin or node_modules/.bin with hundreds of symlinks).
	if len(symlinkIdxs) > 0 && len(symlinkIdxs) <= 64 {
		sem := make(chan struct{}, 6)
		var wg sync.WaitGroup
		for _, rIdx := range symlinkIdxs {
			wg.Add(1)
			sem <- struct{}{}
			go func(i int) {
				defer wg.Done()
				defer func() { <-sem }()
				if st, serr := sc.Stat(result[i].Path); serr == nil && st.IsDir() {
					result[i].IsDir = true
				}
			}(rIdx)
		}
		wg.Wait()
	}

	sort.Slice(result, func(i, j int) bool {
		if result[i].IsDir != result[j].IsDir {
			return result[i].IsDir
		}
		return strings.ToLower(result[i].Name) < strings.ToLower(result[j].Name)
	})
	return result, nil
}

func (m *Manager) Mkdir(sessionID, remotePath string) error {
	sc, err := m.get(sessionID)
	if err != nil {
		return err
	}
	return sc.MkdirAll(remotePath)
}

func (m *Manager) CreateFile(sessionID, remotePath string) error {
	sc, err := m.get(sessionID)
	if err != nil {
		return err
	}
	f, err := sc.OpenFile(remotePath, os.O_WRONLY|os.O_CREATE|os.O_EXCL)
	if err != nil {
		return fmt.Errorf("创建文件失败: %w", err)
	}
	return f.Close()
}

func (m *Manager) Rename(sessionID, oldPath, newPath string) error {
	sc, err := m.get(sessionID)
	if err != nil {
		return err
	}
	if err := sc.PosixRename(oldPath, newPath); err == nil {
		return nil
	}
	return sc.Rename(oldPath, newPath)
}

func (m *Manager) Delete(sessionID, remotePath string) error {
	_, err := m.DeleteWithProgress(context.Background(), sessionID, remotePath, nil)
	return err
}

// DeleteWithProgress deletes a remote file, symlink, or directory tree with real-time
// TransferProgress updates (Direction: "delete"), bounded concurrency for files, and instant cancellation.
func (m *Manager) DeleteWithProgress(ctx context.Context, sessionID, remotePath string, onProgress ProgressCallback) (int, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if ctx.Err() != nil {
		return 0, ErrTransferCancelled
	}
	sc, err := m.get(sessionID)
	if err != nil {
		return 0, err
	}

	remotePath = path.Clean(remotePath)
	baseName := path.Base(remotePath)

	info, err := sc.Lstat(remotePath)
	if err != nil {
		return 0, fmt.Errorf("读取待删除目标失败: %w", err)
	}

	// Single regular file or symlink (never traverse symlink targets!)
	if !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
		if onProgress != nil {
			onProgress(model.TransferProgress{
				SessionID:   sessionID,
				Filename:    baseName,
				Direction:   "delete",
				Transferred: 0,
				Total:       1,
				Percent:     0,
				FileIndex:   1,
				FileCount:   1,
				Done:        false,
			})
		}
		if ctx.Err() != nil {
			if onProgress != nil {
				onProgress(model.TransferProgress{
					SessionID: sessionID, Filename: baseName, Direction: "delete",
					FileIndex: 1, FileCount: 1, Done: true, Cancelled: true,
				})
			}
			return 0, ErrTransferCancelled
		}
		if err := sc.Remove(remotePath); err != nil {
			if onProgress != nil {
				onProgress(model.TransferProgress{
					SessionID: sessionID, Filename: baseName, Direction: "delete",
					FileIndex: 1, FileCount: 1, Done: true, Error: err.Error(),
				})
			}
			return 0, err
		}
		if onProgress != nil {
			onProgress(model.TransferProgress{
				SessionID:   sessionID,
				Filename:    baseName,
				Direction:   "delete",
				Transferred: 1,
				Total:       1,
				Percent:     100,
				SpeedBps:    1,
				FileIndex:   1,
				FileCount:   1,
				Done:        true,
			})
		}
		return 1, nil
	}

	// Directory tree deletion:
	// 1. Emit immediate 0% scanning state so the bottom floating bar appears right away
	folderLabel := baseName + "/"
	startedAt := time.Now()
	lastScanReport := startedAt
	if onProgress != nil {
		onProgress(model.TransferProgress{
			SessionID: sessionID,
			Filename:  folderLabel,
			Direction: "delete",
			Percent:   0,
			Done:      false,
		})
	}

	var files []string
	var dirsPostOrder []string

	var scanDir func(cur string) error
	scanDir = func(cur string) error {
		if ctx.Err() != nil {
			return ErrTransferCancelled
		}
		entries, rerr := sc.ReadDir(cur)
		if rerr != nil {
			return rerr
		}
		for _, e := range entries {
			if ctx.Err() != nil {
				return ErrTransferCancelled
			}
			child := path.Join(cur, e.Name())
			if e.Mode()&os.ModeSymlink != 0 || !e.IsDir() {
				files = append(files, child)
			} else {
				if err := scanDir(child); err != nil {
					return err
				}
			}
			if onProgress != nil && time.Since(lastScanReport) >= 150*time.Millisecond {
				lastScanReport = time.Now()
				scanned := len(files) + len(dirsPostOrder)
				onProgress(model.TransferProgress{
					SessionID: sessionID,
					Filename:  folderLabel + e.Name(),
					Direction: "delete",
					Percent:   0,
					FileIndex: 0,
					FileCount: scanned,
					Done:      false,
				})
			}
		}
		dirsPostOrder = append(dirsPostOrder, cur)
		return nil
	}

	if err := scanDir(remotePath); err != nil {
		if errors.Is(err, ErrTransferCancelled) {
			if onProgress != nil {
				onProgress(model.TransferProgress{
					SessionID: sessionID, Filename: folderLabel, Direction: "delete",
					Done: true, Cancelled: true,
				})
			}
			return 0, ErrTransferCancelled
		}
		if onProgress != nil {
			onProgress(model.TransferProgress{
				SessionID: sessionID, Filename: folderLabel, Direction: "delete",
				Done: true, Error: err.Error(),
			})
		}
		return 0, err
	}

	totalItems := len(files) + len(dirsPostOrder)
	if totalItems <= 0 {
		totalItems = 1
	}

	var progMu sync.Mutex
	deletedItems := 0
	lastReportAt := time.Time{}
	var firstErr error

	reportLocked := func(curName string, force bool) {
		if onProgress == nil {
			return
		}
		now := time.Now()
		if !force && now.Sub(lastReportAt) < 100*time.Millisecond {
			return
		}
		lastReportAt = now
		elapsed := now.Sub(startedAt).Seconds()
		rate := 0.0
		if elapsed > 0.01 {
			rate = float64(deletedItems) / elapsed
		}
		pct := float64(deletedItems) * 100.0 / float64(totalItems)
		if pct > 100 {
			pct = 100
		}
		onProgress(model.TransferProgress{
			SessionID:   sessionID,
			Filename:    curName,
			Direction:   "delete",
			Transferred: int64(deletedItems),
			Total:       int64(totalItems),
			Percent:     pct,
			SpeedBps:    rate,
			FileIndex:   deletedItems,
			FileCount:   totalItems,
			Done:        false,
		})
	}

	emitCancelled := func(curName string) {
		if onProgress == nil {
			return
		}
		progMu.Lock()
		doneCnt := deletedItems
		progMu.Unlock()
		pct := float64(doneCnt) * 100.0 / float64(totalItems)
		onProgress(model.TransferProgress{
			SessionID:   sessionID,
			Filename:    curName,
			Direction:   "delete",
			Transferred: int64(doneCnt),
			Total:       int64(totalItems),
			Percent:     pct,
			FileIndex:   doneCnt,
			FileCount:   totalItems,
			Done:        true,
			Cancelled:   true,
		})
	}

	// 2. Delete files concurrently (up to 6 workers for fast node_modules / log cleanup)
	if len(files) > 0 {
		workerCount := 6
		if len(files) < workerCount {
			workerCount = len(files)
		}
		jobCh := make(chan string)
		var wg sync.WaitGroup

		for w := 0; w < workerCount; w++ {
			wg.Add(1)
			go func() {
				defer wg.Done()
				for fp := range jobCh {
					if ctx.Err() != nil {
						return
					}
					rerr := sc.Remove(fp)
					progMu.Lock()
					if rerr != nil && firstErr == nil {
						firstErr = rerr
					} else if rerr == nil {
						deletedItems++
						rel := strings.TrimPrefix(fp, path.Dir(remotePath)+"/")
						reportLocked(rel, false)
					}
					progMu.Unlock()
				}
			}()
		}

		for _, fp := range files {
			if ctx.Err() != nil {
				break
			}
			progMu.Lock()
			hasErr := firstErr != nil
			progMu.Unlock()
			if hasErr {
				break
			}
			select {
			case <-ctx.Done():
			case jobCh <- fp:
			}
		}
		close(jobCh)
		wg.Wait()

		if ctx.Err() != nil {
			emitCancelled(folderLabel)
			return deletedItems, ErrTransferCancelled
		}
		if firstErr != nil {
			if onProgress != nil {
				onProgress(model.TransferProgress{
					SessionID: sessionID, Filename: folderLabel, Direction: "delete",
					Transferred: int64(deletedItems), Total: int64(totalItems),
					FileIndex: deletedItems, FileCount: totalItems,
					Done: true, Error: firstErr.Error(),
				})
			}
			return deletedItems, firstErr
		}
	}

	// 3. Remove empty directories bottom-up (post-order)
	for _, d := range dirsPostOrder {
		if ctx.Err() != nil {
			emitCancelled(folderLabel)
			return deletedItems, ErrTransferCancelled
		}
		if err := sc.RemoveDirectory(d); err != nil {
			if onProgress != nil {
				onProgress(model.TransferProgress{
					SessionID: sessionID, Filename: path.Base(d) + "/", Direction: "delete",
					Transferred: int64(deletedItems), Total: int64(totalItems),
					FileIndex: deletedItems, FileCount: totalItems,
					Done: true, Error: err.Error(),
				})
			}
			return deletedItems, err
		}
		progMu.Lock()
		deletedItems++
		rel := strings.TrimPrefix(d, path.Dir(remotePath)+"/") + "/"
		reportLocked(rel, false)
		progMu.Unlock()
	}

	if onProgress != nil {
		elapsed := time.Since(startedAt).Seconds()
		rate := 0.0
		if elapsed > 0.01 {
			rate = float64(deletedItems) / elapsed
		}
		onProgress(model.TransferProgress{
			SessionID:   sessionID,
			Filename:    folderLabel,
			Direction:   "delete",
			Transferred: int64(totalItems),
			Total:       int64(totalItems),
			Percent:     100,
			SpeedBps:    rate,
			FileIndex:   totalItems,
			FileCount:   totalItems,
			Done:        true,
		})
	}
	return deletedItems, nil
}

func resolveRemoteConflict(sc *sftp.Client, remoteDir, filename, policy string) (string, bool) {
	candidate := path.Join(remoteDir, filename)
	if _, err := sc.Stat(candidate); err != nil {
		return candidate, false
	}
	switch policy {
	case "skip":
		return candidate, true
	case "rename":
		ext := path.Ext(filename)
		base := strings.TrimSuffix(filename, ext)
		for i := 1; i < 1000; i++ {
			alt := path.Join(remoteDir, fmt.Sprintf("%s (%d)%s", base, i, ext))
			if _, err := sc.Stat(alt); err != nil {
				return alt, false
			}
		}
	}
	return candidate, false
}

func resolveLocalConflict(localPath, policy string) (string, bool) {
	if _, err := os.Stat(localPath); err != nil {
		return localPath, false
	}
	switch policy {
	case "skip":
		return localPath, true
	case "rename":
		dir := filepath.Dir(localPath)
		name := filepath.Base(localPath)
		ext := filepath.Ext(name)
		base := strings.TrimSuffix(name, ext)
		for i := 1; i < 1000; i++ {
			alt := filepath.Join(dir, fmt.Sprintf("%s (%d)%s", base, i, ext))
			if _, err := os.Stat(alt); err != nil {
				return alt, false
			}
		}
	}
	return localPath, false
}

func (m *Manager) UploadFile(ctx context.Context, sessionID, localPath, remoteDir string, opts TransferOptions, onProgress ProgressCallback) (bool, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if ctx.Err() != nil {
		return false, ErrTransferCancelled
	}
	sc, err := m.get(sessionID)
	if err != nil {
		return false, err
	}
	src, err := os.Open(localPath)
	if err != nil {
		return false, fmt.Errorf("打开本地文件失败: %w", err)
	}
	defer src.Close()

	st, err := src.Stat()
	if err != nil {
		return false, err
	}
	filename := filepath.Base(localPath)
	remotePath, skipped := resolveRemoteConflict(sc, remoteDir, filename, opts.ConflictAction)
	if skipped {
		return true, nil
	}

	dst, err := sc.Create(remotePath)
	if err != nil {
		return false, fmt.Errorf("创建远程文件失败: %w", err)
	}

	if err := copyWithProgress(ctx, sessionID, path.Base(remotePath), "upload", dst, src, st.Size(), opts.BufferSizeKB, 1, 1, onProgress); err != nil {
		_ = dst.Close()
		if errors.Is(err, ErrTransferCancelled) {
			_ = sc.Remove(remotePath)
		}
		return false, err
	}
	if err := dst.Close(); err != nil {
		return false, err
	}
	if opts.PreserveMtime {
		_ = sc.Chtimes(remotePath, time.Now(), st.ModTime())
	}
	return false, nil
}

// UploadFolder recursively uploads a local directory into remoteDir/<folderName>.
func (m *Manager) UploadFolder(ctx context.Context, sessionID, localDir, remoteDir string, opts TransferOptions, onProgress ProgressCallback) (int, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	sc, err := m.get(sessionID)
	if err != nil {
		return 0, err
	}
	folderName := filepath.Base(localDir)
	targetRoot := path.Join(remoteDir, folderName)
	if err := sc.MkdirAll(targetRoot); err != nil {
		return 0, fmt.Errorf("创建远程目录失败 (%s): %w", targetRoot, err)
	}

	type fileJob struct {
		localPath  string
		remoteDir  string
		remoteName string
		size       int64
		modTime    time.Time
	}

	var jobs []fileJob
	var dirs []string
	var grandTotal int64

	walkErr := filepath.WalkDir(localDir, func(p string, d os.DirEntry, err error) error {
		if ctx.Err() != nil {
			return ErrTransferCancelled
		}
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(localDir, p)
		if err != nil {
			return err
		}
		if rel == "." {
			return nil
		}
		relSlash := filepath.ToSlash(rel)
		if d.IsDir() {
			dirs = append(dirs, path.Join(targetRoot, relSlash))
			return nil
		}
		info, ierr := d.Info()
		if ierr != nil {
			return ierr
		}
		if !info.Mode().IsRegular() {
			return nil
		}
		grandTotal += info.Size()
		jobs = append(jobs, fileJob{
			localPath:  p,
			remoteDir:  path.Join(targetRoot, path.Dir(relSlash)),
			remoteName: path.Base(relSlash),
			size:       info.Size(),
			modTime:    info.ModTime(),
		})
		return nil
	})
	if walkErr != nil {
		if errors.Is(walkErr, ErrTransferCancelled) {
			return 0, ErrTransferCancelled
		}
		return 0, fmt.Errorf("扫描本地文件夹失败: %w", walkErr)
	}

	for _, d := range dirs {
		if ctx.Err() != nil {
			return 0, ErrTransferCancelled
		}
		if err := sc.MkdirAll(d); err != nil {
			return 0, fmt.Errorf("创建远程子目录失败 (%s): %w", d, err)
		}
	}

	if len(jobs) == 0 {
		if onProgress != nil {
			onProgress(model.TransferProgress{
				SessionID: sessionID,
				Filename:  folderName + "/",
				Direction: "upload",
				Percent:   100,
				FileIndex: 0,
				FileCount: 0,
				Done:      true,
			})
		}
		return 0, nil
	}

	bufSize := opts.BufferSizeKB
	if bufSize <= 0 {
		bufSize = 64
	}
	buf := make([]byte, bufSize*1024)
	startedAt := time.Now()
	lastReportAt := time.Time{}
	var overallTransferred int64
	uploadedCount := 0

	emitCancel := func(idx int, name string) {
		if onProgress != nil {
			pct := 0.0
			if grandTotal > 0 {
				pct = float64(overallTransferred) * 100.0 / float64(grandTotal)
			}
			onProgress(model.TransferProgress{
				SessionID: sessionID, Filename: name, Direction: "upload",
				Transferred: overallTransferred, Total: grandTotal, Percent: pct,
				FileIndex: idx + 1, FileCount: len(jobs), Done: true, Cancelled: true,
			})
		}
	}

	for idx, job := range jobs {
		if ctx.Err() != nil {
			emitCancel(idx, folderName+"/"+job.remoteName)
			return uploadedCount, ErrTransferCancelled
		}
		remotePath, skipped := resolveRemoteConflict(sc, job.remoteDir, job.remoteName, opts.ConflictAction)
		if skipped {
			overallTransferred += job.size
			continue
		}

		src, err := os.Open(job.localPath)
		if err != nil {
			return uploadedCount, fmt.Errorf("打开本地文件失败: %w", err)
		}
		dst, err := sc.Create(remotePath)
		if err != nil {
			_ = src.Close()
			return uploadedCount, fmt.Errorf("创建远程文件失败 (%s): %w", remotePath, err)
		}

		for {
			if ctx.Err() != nil {
				_ = dst.Close()
				_ = src.Close()
				_ = sc.Remove(remotePath)
				emitCancel(idx, folderName+"/"+job.remoteName)
				return uploadedCount, ErrTransferCancelled
			}
			n, rerr := src.Read(buf)
			if n > 0 {
				if ctx.Err() != nil {
					_ = dst.Close()
					_ = src.Close()
					_ = sc.Remove(remotePath)
					emitCancel(idx, folderName+"/"+job.remoteName)
					return uploadedCount, ErrTransferCancelled
				}
				wn, werr := dst.Write(buf[:n])
				if werr != nil {
					_ = dst.Close()
					_ = src.Close()
					if onProgress != nil {
						onProgress(model.TransferProgress{
							SessionID: sessionID, Filename: job.remoteName, Direction: "upload",
							Transferred: overallTransferred, Total: grandTotal,
							FileIndex: idx + 1, FileCount: len(jobs),
							Done: true, Error: werr.Error(),
						})
					}
					return uploadedCount, werr
				}
				overallTransferred += int64(wn)
				now := time.Now()
				if onProgress != nil && (now.Sub(lastReportAt) >= 120*time.Millisecond || overallTransferred == grandTotal) {
					lastReportAt = now
					elapsed := now.Sub(startedAt).Seconds()
					speed := 0.0
					if elapsed > 0.01 {
						speed = float64(overallTransferred) / elapsed
					}
					pct := 100.0
					if grandTotal > 0 {
						pct = float64(overallTransferred) * 100.0 / float64(grandTotal)
					}
					onProgress(model.TransferProgress{
						SessionID: sessionID, Filename: folderName + "/" + job.remoteName, Direction: "upload",
						Transferred: overallTransferred, Total: grandTotal, Percent: pct,
						SpeedBps: speed, FileIndex: idx + 1, FileCount: len(jobs), Done: false,
					})
				}
			}
			if rerr == io.EOF {
				break
			}
			if rerr != nil {
				_ = dst.Close()
				_ = src.Close()
				return uploadedCount, rerr
			}
		}

		_ = dst.Close()
		_ = src.Close()
		if opts.PreserveMtime {
			_ = sc.Chtimes(remotePath, time.Now(), job.modTime)
		}
		uploadedCount++
	}

	if onProgress != nil {
		elapsed := time.Since(startedAt).Seconds()
		speed := 0.0
		if elapsed > 0.01 {
			speed = float64(overallTransferred) / elapsed
		}
		onProgress(model.TransferProgress{
			SessionID: sessionID, Filename: folderName + "/", Direction: "upload",
			Transferred: overallTransferred, Total: grandTotal, Percent: 100,
			SpeedBps: speed, FileIndex: len(jobs), FileCount: len(jobs), Done: true,
		})
	}
	return uploadedCount, nil
}

func (m *Manager) DownloadFile(ctx context.Context, sessionID, remotePath, localPath string, opts TransferOptions, onProgress ProgressCallback) (string, bool, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if ctx.Err() != nil {
		return "", false, ErrTransferCancelled
	}
	sc, err := m.get(sessionID)
	if err != nil {
		return "", false, err
	}
	src, err := sc.Open(remotePath)
	if err != nil {
		return "", false, fmt.Errorf("打开远程文件失败: %w", err)
	}
	defer src.Close()

	st, err := src.Stat()
	if err != nil {
		return "", false, err
	}

	targetPath, skipped := resolveLocalConflict(localPath, opts.ConflictAction)
	if skipped {
		return targetPath, true, nil
	}

	if err := os.MkdirAll(filepath.Dir(targetPath), 0o755); err != nil {
		return "", false, fmt.Errorf("创建本地目录失败: %w", err)
	}

	dst, err := os.Create(targetPath)
	if err != nil {
		return "", false, fmt.Errorf("创建本地文件失败: %w", err)
	}

	filename := filepath.Base(targetPath)
	if err := copyWithProgress(ctx, sessionID, filename, "download", dst, src, st.Size(), opts.BufferSizeKB, 1, 1, onProgress); err != nil {
		_ = dst.Close()
		if errors.Is(err, ErrTransferCancelled) {
			_ = os.Remove(targetPath)
		}
		return "", false, err
	}
	if err := dst.Close(); err != nil {
		return "", false, err
	}
	if opts.PreserveMtime {
		_ = os.Chtimes(targetPath, time.Now(), st.ModTime())
	}
	return targetPath, false, nil
}

// TransferBetweenSessions streams a file or recursive directory directly from
// srcSessionID to dstSessionID in memory without temporary disk storage.
func (m *Manager) TransferBetweenSessions(ctx context.Context, srcSessionID, srcPath, dstSessionID, dstDir string, opts TransferOptions, onProgress ProgressCallback) (int, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if ctx.Err() != nil {
		return 0, ErrTransferCancelled
	}
	srcClient, err := m.get(srcSessionID)
	if err != nil {
		return 0, fmt.Errorf("源服务器未连接: %w", err)
	}
	dstClient, err := m.get(dstSessionID)
	if err != nil {
		return 0, fmt.Errorf("目标服务器未连接: %w", err)
	}

	srcPath = path.Clean(srcPath)
	if strings.TrimSpace(dstDir) == "" {
		dstDir = "/"
	} else {
		dstDir = path.Clean(dstDir)
	}

	st, err := srcClient.Stat(srcPath)
	if err != nil {
		return 0, fmt.Errorf("读取源文件信息失败: %w", err)
	}

	baseName := path.Base(srcPath)

	// Single file direct stream
	if !st.IsDir() {
		conflictPolicy := opts.ConflictAction
		if srcSessionID == dstSessionID && path.Clean(path.Dir(srcPath)) == dstDir && conflictPolicy == "overwrite" {
			// Avoid truncating the source file while reading it on the same session
			conflictPolicy = "rename"
		}
		targetPath, skipped := resolveRemoteConflict(dstClient, dstDir, baseName, conflictPolicy)
		if skipped {
			if onProgress != nil {
				onProgress(model.TransferProgress{
					SessionID: dstSessionID,
					Filename:  baseName,
					Direction: "transfer",
					Percent:   100,
					FileIndex: 1,
					FileCount: 1,
					Done:      true,
				})
			}
			return 0, nil
		}

		srcFile, err := srcClient.Open(srcPath)
		if err != nil {
			return 0, fmt.Errorf("打开源文件失败: %w", err)
		}
		defer srcFile.Close()

		dstFile, err := dstClient.Create(targetPath)
		if err != nil {
			return 0, fmt.Errorf("创建目标文件失败: %w", err)
		}

		if err := copyWithProgress(ctx, dstSessionID, path.Base(targetPath), "transfer", dstFile, srcFile, st.Size(), opts.BufferSizeKB, 1, 1, onProgress); err != nil {
			_ = dstFile.Close()
			if errors.Is(err, ErrTransferCancelled) {
				_ = dstClient.Remove(targetPath)
			}
			return 0, err
		}
		if err := dstFile.Close(); err != nil {
			return 0, err
		}
		if opts.PreserveMtime {
			_ = dstClient.Chtimes(targetPath, time.Now(), st.ModTime())
		}
		return 1, nil
	}

	// Directory recursive direct stream
	if srcSessionID == dstSessionID && (dstDir == srcPath || strings.HasPrefix(dstDir, srcPath+"/")) {
		return 0, fmt.Errorf("不能将文件夹传输到其自身或子目录中")
	}

	targetRoot := path.Join(dstDir, baseName)
	if srcSessionID == dstSessionID && path.Clean(path.Dir(srcPath)) == dstDir {
		for i := 1; i < 1000; i++ {
			cand := path.Join(dstDir, fmt.Sprintf("%s (%d)", baseName, i))
			if _, serr := dstClient.Stat(cand); serr != nil {
				targetRoot = cand
				break
			}
		}
	}

	type remoteJob struct {
		srcPath string
		dstDir  string
		dstName string
		size    int64
		modTime time.Time
	}

	var dirs []string
	var jobs []remoteJob
	var grandTotal int64

	var walkRemote func(curSrc, curDst string) error
	walkRemote = func(curSrc, curDst string) error {
		if ctx.Err() != nil {
			return ErrTransferCancelled
		}
		entries, rerr := srcClient.ReadDir(curSrc)
		if rerr != nil {
			return rerr
		}
		for _, entry := range entries {
			if ctx.Err() != nil {
				return ErrTransferCancelled
			}
			name := entry.Name()
			childSrc := path.Join(curSrc, name)
			childDst := path.Join(curDst, name)
			if entry.Mode()&os.ModeSymlink != 0 {
				continue
			}
			if entry.IsDir() {
				dirs = append(dirs, childDst)
				if err := walkRemote(childSrc, childDst); err != nil {
					return err
				}
			} else if entry.Mode().IsRegular() {
				grandTotal += entry.Size()
				jobs = append(jobs, remoteJob{
					srcPath: childSrc,
					dstDir:  curDst,
					dstName: name,
					size:    entry.Size(),
					modTime: entry.ModTime(),
				})
			}
		}
		return nil
	}

	if err := walkRemote(srcPath, targetRoot); err != nil {
		if errors.Is(err, ErrTransferCancelled) {
			return 0, ErrTransferCancelled
		}
		return 0, fmt.Errorf("扫描源文件夹失败: %w", err)
	}

	if err := dstClient.MkdirAll(targetRoot); err != nil {
		return 0, fmt.Errorf("创建目标目录失败 (%s): %w", targetRoot, err)
	}
	for _, d := range dirs {
		if ctx.Err() != nil {
			return 0, ErrTransferCancelled
		}
		if err := dstClient.MkdirAll(d); err != nil {
			return 0, fmt.Errorf("创建目标子目录失败 (%s): %w", d, err)
		}
	}

	folderLabel := path.Base(targetRoot) + "/"
	if len(jobs) == 0 {
		if onProgress != nil {
			onProgress(model.TransferProgress{
				SessionID: dstSessionID,
				Filename:  folderLabel,
				Direction: "transfer",
				Percent:   100,
				FileIndex: 0,
				FileCount: 0,
				Done:      true,
			})
		}
		return 0, nil
	}

	bufSize := opts.BufferSizeKB
	if bufSize <= 0 {
		bufSize = 64
	}
	buf := make([]byte, bufSize*1024)
	startedAt := time.Now()
	lastReportAt := time.Time{}
	var overallTransferred int64
	transferredCount := 0

	emitCancel := func(idx int, name string) {
		if onProgress != nil {
			pct := 0.0
			if grandTotal > 0 {
				pct = float64(overallTransferred) * 100.0 / float64(grandTotal)
			}
			onProgress(model.TransferProgress{
				SessionID: dstSessionID, Filename: name, Direction: "transfer",
				Transferred: overallTransferred, Total: grandTotal, Percent: pct,
				FileIndex: idx + 1, FileCount: len(jobs), Done: true, Cancelled: true,
			})
		}
	}

	if onProgress != nil {
		onProgress(model.TransferProgress{
			SessionID:   dstSessionID,
			Filename:    folderLabel + jobs[0].dstName,
			Direction:   "transfer",
			Transferred: 0,
			Total:       grandTotal,
			Percent:     0,
			SpeedBps:    0,
			FileIndex:   1,
			FileCount:   len(jobs),
			Done:        false,
		})
	}

	for idx, job := range jobs {
		if ctx.Err() != nil {
			emitCancel(idx, folderLabel+job.dstName)
			return transferredCount, ErrTransferCancelled
		}
		targetPath, skipped := resolveRemoteConflict(dstClient, job.dstDir, job.dstName, opts.ConflictAction)
		if skipped {
			overallTransferred += job.size
			continue
		}

		srcFile, err := srcClient.Open(job.srcPath)
		if err != nil {
			return transferredCount, fmt.Errorf("打开源文件失败 (%s): %w", job.srcPath, err)
		}
		dstFile, err := dstClient.Create(targetPath)
		if err != nil {
			_ = srcFile.Close()
			return transferredCount, fmt.Errorf("创建目标文件失败 (%s): %w", targetPath, err)
		}

		for {
			if ctx.Err() != nil {
				_ = dstFile.Close()
				_ = srcFile.Close()
				_ = dstClient.Remove(targetPath)
				emitCancel(idx, folderLabel+job.dstName)
				return transferredCount, ErrTransferCancelled
			}
			n, rerr := srcFile.Read(buf)
			if n > 0 {
				if ctx.Err() != nil {
					_ = dstFile.Close()
					_ = srcFile.Close()
					_ = dstClient.Remove(targetPath)
					emitCancel(idx, folderLabel+job.dstName)
					return transferredCount, ErrTransferCancelled
				}
				wn, werr := dstFile.Write(buf[:n])
				if werr != nil {
					_ = dstFile.Close()
					_ = srcFile.Close()
					if onProgress != nil {
						onProgress(model.TransferProgress{
							SessionID: dstSessionID, Filename: job.dstName, Direction: "transfer",
							Transferred: overallTransferred, Total: grandTotal,
							FileIndex: idx + 1, FileCount: len(jobs),
							Done: true, Error: werr.Error(),
						})
					}
					return transferredCount, werr
				}
				overallTransferred += int64(wn)
				now := time.Now()
				if onProgress != nil && (now.Sub(lastReportAt) >= 120*time.Millisecond || overallTransferred == grandTotal) {
					lastReportAt = now
					elapsed := now.Sub(startedAt).Seconds()
					speed := 0.0
					if elapsed > 0.01 {
						speed = float64(overallTransferred) / elapsed
					}
					pct := 100.0
					if grandTotal > 0 {
						pct = float64(overallTransferred) * 100.0 / float64(grandTotal)
					}
					onProgress(model.TransferProgress{
						SessionID: dstSessionID, Filename: folderLabel + job.dstName, Direction: "transfer",
						Transferred: overallTransferred, Total: grandTotal, Percent: pct,
						SpeedBps: speed, FileIndex: idx + 1, FileCount: len(jobs), Done: false,
					})
				}
			}
			if rerr == io.EOF {
				break
			}
			if rerr != nil {
				_ = dstFile.Close()
				_ = srcFile.Close()
				return transferredCount, rerr
			}
		}

		_ = dstFile.Close()
		_ = srcFile.Close()
		if opts.PreserveMtime {
			_ = dstClient.Chtimes(targetPath, time.Now(), job.modTime)
		}
		transferredCount++
	}

	if onProgress != nil {
		elapsed := time.Since(startedAt).Seconds()
		speed := 0.0
		if elapsed > 0.01 {
			speed = float64(overallTransferred) / elapsed
		}
		onProgress(model.TransferProgress{
			SessionID: dstSessionID, Filename: folderLabel, Direction: "transfer",
			Transferred: overallTransferred, Total: grandTotal, Percent: 100,
			SpeedBps: speed, FileIndex: len(jobs), FileCount: len(jobs), Done: true,
		})
	}
	return transferredCount, nil
}

func copyWithProgress(ctx context.Context, sessionID, filename, direction string, dst io.Writer, src io.Reader, total int64, bufferKB, fileIdx, fileCount int, onProgress ProgressCallback) error {
	if bufferKB <= 0 {
		bufferKB = 64
	}
	buf := make([]byte, bufferKB*1024)
	var transferred int64
	startedAt := time.Now()
	lastReportAt := time.Time{}

	if onProgress != nil {
		onProgress(model.TransferProgress{
			SessionID: sessionID, Filename: filename, Direction: direction,
			Transferred: 0, Total: total, Percent: 0, SpeedBps: 0,
			FileIndex: fileIdx, FileCount: fileCount, Done: false,
		})
	}

	emitCancel := func() {
		if onProgress != nil {
			pct := 0.0
			if total > 0 {
				pct = float64(transferred) * 100.0 / float64(total)
			}
			onProgress(model.TransferProgress{
				SessionID: sessionID, Filename: filename, Direction: direction,
				Transferred: transferred, Total: total, Percent: pct,
				FileIndex: fileIdx, FileCount: fileCount, Done: true, Cancelled: true,
			})
		}
	}

	for {
		if ctx != nil && ctx.Err() != nil {
			emitCancel()
			return ErrTransferCancelled
		}
		n, rerr := src.Read(buf)
		if n > 0 {
			if ctx != nil && ctx.Err() != nil {
				emitCancel()
				return ErrTransferCancelled
			}
			wn, werr := dst.Write(buf[:n])
			if werr != nil {
				if onProgress != nil {
					onProgress(model.TransferProgress{
						SessionID: sessionID, Filename: filename, Direction: direction,
						Transferred: transferred, Total: total, Done: true, Error: werr.Error(),
					})
				}
				return werr
			}
			transferred += int64(wn)
			now := time.Now()
			if onProgress != nil && (now.Sub(lastReportAt) >= 120*time.Millisecond || transferred == total) {
				lastReportAt = now
				elapsed := now.Sub(startedAt).Seconds()
				speed := 0.0
				if elapsed > 0.01 {
					speed = float64(transferred) / elapsed
				}
				pct := 100.0
				if total > 0 {
					pct = float64(transferred) * 100.0 / float64(total)
				}
				onProgress(model.TransferProgress{
					SessionID: sessionID, Filename: filename, Direction: direction,
					Transferred: transferred, Total: total, Percent: pct, SpeedBps: speed,
					FileIndex: fileIdx, FileCount: fileCount, Done: false,
				})
			}
		}
		if rerr == io.EOF {
			break
		}
		if rerr != nil {
			if onProgress != nil {
				onProgress(model.TransferProgress{
					SessionID: sessionID, Filename: filename, Direction: direction,
					Transferred: transferred, Total: total, Done: true, Error: rerr.Error(),
				})
			}
			return rerr
		}
	}

	if onProgress != nil {
		elapsed := time.Since(startedAt).Seconds()
		speed := 0.0
		if elapsed > 0.01 {
			speed = float64(transferred) / elapsed
		}
		onProgress(model.TransferProgress{
			SessionID: sessionID, Filename: filename, Direction: direction,
			Transferred: transferred, Total: total, Percent: 100, SpeedBps: speed,
			FileIndex: fileIdx, FileCount: fileCount, Done: true,
		})
	}
	return nil
}

func (m *Manager) Close(sessionID string) error {
	m.CancelTransfer(sessionID)
	m.mu.Lock()
	sess, ok := m.sessions[sessionID]
	delete(m.sessions, sessionID)
	m.mu.Unlock()
	if !ok {
		return nil
	}
	err := sess.sftpClient.Close()
	if sess.ownedSSH != nil {
		_ = sess.ownedSSH.Close()
	}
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
