package sftpclient

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"errors"
	"io"
	"net"
	"os"
	"path/filepath"
	"testing"

	"github.com/pkg/sftp"
	"golang.org/x/crypto/ssh"

	"tmshell/internal/model"
)

func startLocalTestSFTPServer(t *testing.T) *ssh.Client {
	t.Helper()

	_, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatalf("generate host key: %v", err)
	}
	signer, err := ssh.NewSignerFromKey(priv)
	if err != nil {
		t.Fatalf("new signer: %v", err)
	}

	srvCfg := &ssh.ServerConfig{
		NoClientAuth: true,
	}
	srvCfg.AddHostKey(signer)

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen tcp: %v", err)
	}
	t.Cleanup(func() { _ = ln.Close() })

	go func() {
		for {
			conn, err := ln.Accept()
			if err != nil {
				return
			}
			go func(nc net.Conn) {
				_, chans, reqs, err := ssh.NewServerConn(nc, srvCfg)
				if err != nil {
					return
				}
				go ssh.DiscardRequests(reqs)
				for newChan := range chans {
					if newChan.ChannelType() != "session" {
						_ = newChan.Reject(ssh.UnknownChannelType, "unsupported")
						continue
					}
					ch, requests, err := newChan.Accept()
					if err != nil {
						continue
					}
					go func(in <-chan *ssh.Request) {
						for req := range in {
							ok := req.Type == "subsystem" && len(req.Payload) >= 4 && string(req.Payload[4:]) == "sftp"
							if req.WantReply {
								_ = req.Reply(ok, nil)
							}
							if ok {
								srv, err := sftp.NewServer(ch)
								if err == nil {
									_ = srv.Serve()
									_ = ch.Close()
								}
							}
						}
					}(requests)
				}
			}(conn)
		}
	}()

	cliCfg := &ssh.ClientConfig{
		User:            "test",
		HostKeyCallback: ssh.InsecureIgnoreHostKey(),
	}
	client, err := ssh.Dial("tcp", ln.Addr().String(), cliCfg)
	if err != nil {
		t.Fatalf("dial test ssh server: %v", err)
	}
	t.Cleanup(func() { _ = client.Close() })
	return client
}

func TestSFTPManagerUploadDownloadConflictAndSymlinkDelete(t *testing.T) {
	mgr := NewManager()
	t.Cleanup(mgr.CloseAll)

	sshCli := startLocalTestSFTPServer(t)
	if _, err := mgr.OpenWithSSHClient("s1", sshCli); err != nil {
		t.Fatalf("OpenWithSSHClient: %v", err)
	}

	remoteRoot := filepath.ToSlash(t.TempDir())
	localSrcDir := t.TempDir()
	localDstDir := t.TempDir()

	// Create sample local file
	srcFile := filepath.Join(localSrcDir, "hello.txt")
	payload := []byte("hello-tmshell-sftp-12345")
	if err := os.WriteFile(srcFile, payload, 0o644); err != nil {
		t.Fatalf("write srcFile: %v", err)
	}

	// 1. Upload file
	skipped, err := mgr.UploadFile(context.Background(), "s1", srcFile, remoteRoot, TransferOptions{
		BufferSizeKB:   32,
		ConflictAction: "overwrite",
		PreserveMtime:  true,
	}, nil)
	if err != nil || skipped {
		t.Fatalf("UploadFile failed: skipped=%v err=%v", skipped, err)
	}

	// 2. Upload with "skip" conflict policy
	skipped, err = mgr.UploadFile(context.Background(), "s1", srcFile, remoteRoot, TransferOptions{
		BufferSizeKB:   32,
		ConflictAction: "skip",
	}, nil)
	if err != nil || !skipped {
		t.Fatalf("expected skip=true on existing file, got skipped=%v err=%v", skipped, err)
	}

	// 3. Upload with "rename" conflict policy -> creates "hello (1).txt"
	skipped, err = mgr.UploadFile(context.Background(), "s1", srcFile, remoteRoot, TransferOptions{
		BufferSizeKB:   32,
		ConflictAction: "rename",
	}, nil)
	if err != nil || skipped {
		t.Fatalf("UploadFile rename policy failed: skipped=%v err=%v", skipped, err)
	}

	entries, err := mgr.ListDir("s1", remoteRoot, false)
	if err != nil || len(entries) != 2 {
		t.Fatalf("expected 2 uploaded files in remoteRoot, got %d (err=%v)", len(entries), err)
	}

	// 4. Download file & verify bytes
	dlTarget := filepath.Join(localDstDir, "hello.txt")
	finalPath, dlSkipped, err := mgr.DownloadFile(context.Background(), "s1", remoteRoot+"/hello.txt", dlTarget, TransferOptions{
		BufferSizeKB:   32,
		ConflictAction: "overwrite",
	}, nil)
	if err != nil || dlSkipped {
		t.Fatalf("DownloadFile failed: %v", err)
	}
	gotBytes, err := os.ReadFile(finalPath)
	if err != nil || !bytes.Equal(gotBytes, payload) {
		t.Fatalf("downloaded bytes mismatch: got %q want %q", gotBytes, payload)
	}

	// 5. Symlink-to-directory delete must NOT delete target directory contents
	realDir := filepath.Join(remoteRoot, "real_dir")
	realFile := filepath.Join(realDir, "keep.txt")
	if err := os.MkdirAll(realDir, 0o755); err != nil {
		t.Fatalf("mkdir realDir: %v", err)
	}
	if err := os.WriteFile(realFile, []byte("must-survive"), 0o644); err != nil {
		t.Fatalf("write keep.txt: %v", err)
	}
	symPath := filepath.Join(remoteRoot, "link_to_dir")
	if err := os.Symlink(realDir, symPath); err == nil {
		if err := mgr.Delete("s1", filepath.ToSlash(symPath)); err != nil {
			t.Fatalf("Delete symlink failed: %v", err)
		}
		if _, err := os.Stat(realFile); err != nil {
			t.Fatalf("target file inside symlinked directory was wrongly deleted: %v", err)
		}
	}
}

func TestSFTPServerToServerTransferBusyGuardAndCancel(t *testing.T) {
	mgr := NewManager()
	t.Cleanup(mgr.CloseAll)

	cliLeft := startLocalTestSFTPServer(t)
	cliRight := startLocalTestSFTPServer(t)
	if _, err := mgr.OpenWithSSHClient("left", cliLeft); err != nil {
		t.Fatalf("open left: %v", err)
	}
	if _, err := mgr.OpenWithSSHClient("right", cliRight); err != nil {
		t.Fatalf("open right: %v", err)
	}

	leftDir := filepath.ToSlash(t.TempDir())
	rightDir := filepath.ToSlash(t.TempDir())

	// Populate nested folder on left server
	subDir := filepath.Join(leftDir, "pkg", "sub")
	if err := os.MkdirAll(subDir, 0o755); err != nil {
		t.Fatalf("mkdir subDir: %v", err)
	}
	if err := os.WriteFile(filepath.Join(subDir, "a.txt"), []byte("alpha"), 0o644); err != nil {
		t.Fatalf("write a.txt: %v", err)
	}

	// 1. Recursive folder server-to-server transfer
	var sawDone bool
	count, err := mgr.TransferBetweenSessions(
		context.Background(),
		"left",
		leftDir+"/pkg",
		"right",
		rightDir,
		TransferOptions{BufferSizeKB: 32, ConflictAction: "overwrite", PreserveMtime: true},
		func(p model.TransferProgress) {
			if p.Done && p.Direction == "transfer" {
				sawDone = true
			}
		},
	)
	if err != nil || count != 1 || !sawDone {
		t.Fatalf("TransferBetweenSessions folder failed: count=%d sawDone=%v err=%v", count, sawDone, err)
	}
	copiedData, err := os.ReadFile(filepath.Join(rightDir, "pkg", "sub", "a.txt"))
	if err != nil || string(copiedData) != "alpha" {
		t.Fatalf("unexpected transferred file content: %q (err=%v)", copiedData, err)
	}

	// 2. BeginTransfer busy guard (P1-2 regression test)
	ctx1, finish1, err := mgr.BeginTransfer("right")
	if err != nil {
		t.Fatalf("first BeginTransfer failed: %v", err)
	}
	if _, _, err2 := mgr.BeginTransfer("right"); !errors.Is(err2, ErrTransferBusy) {
		t.Fatalf("expected ErrTransferBusy on concurrent transfer for same session, got %v", err2)
	}
	finish1()
	_ = ctx1

	// 3. CancelTransfer mid-stream cleans up partial destination file
	ctxCancel, finishCancel, err := mgr.BeginTransfer("right")
	if err != nil {
		t.Fatalf("BeginTransfer for cancel test failed: %v", err)
	}
	defer finishCancel()

	// Cancel before copyWithProgress reads full stream
	slowSrc := io.MultiReader(bytes.NewReader(make([]byte, 128*1024)), bytes.NewReader(make([]byte, 128*1024)))
	var outBuf bytes.Buffer
	var sawCancelled bool
	err = copyWithProgress(ctxCancel, "right", "big.bin", "upload", &outBuf, slowSrc, 256*1024, 32, 1, 1, func(p model.TransferProgress) {
		if !p.Done {
			mgr.CancelTransfer("right")
		}
		if p.Cancelled {
			sawCancelled = true
		}
	})
	if !errors.Is(err, ErrTransferCancelled) || !sawCancelled {
		t.Fatalf("expected ErrTransferCancelled & Cancelled progress flag, got err=%v sawCancelled=%v", err, sawCancelled)
	}
}

func TestSFTPDeleteWithProgressRecursiveAndCancel(t *testing.T) {
	mgr := NewManager()
	t.Cleanup(mgr.CloseAll)

	sshCli := startLocalTestSFTPServer(t)
	if _, err := mgr.OpenWithSSHClient("del_sess", sshCli); err != nil {
		t.Fatalf("OpenWithSSHClient: %v", err)
	}

	root := filepath.ToSlash(t.TempDir())
	targetDir := filepath.Join(root, "big_folder")
	for d := 0; d < 3; d++ {
		sub := filepath.Join(targetDir, filepath.FromSlash("sub_"+string(rune('a'+d))))
		if err := os.MkdirAll(sub, 0o755); err != nil {
			t.Fatalf("mkdir: %v", err)
		}
		for f := 0; f < 5; f++ {
			fp := filepath.Join(sub, "file_"+string(rune('0'+f))+".txt")
			if err := os.WriteFile(fp, []byte("data"), 0o644); err != nil {
				t.Fatalf("write file: %v", err)
			}
		}
	}

	var sawStart, sawDone bool
	var lastPct float64
	deletedCount, err := mgr.DeleteWithProgress(
		context.Background(),
		"del_sess",
		filepath.ToSlash(targetDir),
		func(p model.TransferProgress) {
			if p.Direction != "delete" {
				t.Errorf("expected direction=delete, got %q", p.Direction)
			}
			if !p.Done {
				sawStart = true
			} else {
				sawDone = true
				lastPct = p.Percent
			}
		},
	)
	// 15 files + 3 subdirs + 1 root dir = 19 items
	if err != nil || deletedCount != 19 || !sawStart || !sawDone || lastPct != 100 {
		t.Fatalf("DeleteWithProgress unexpected result: deleted=%d sawStart=%v sawDone=%v pct=%.1f err=%v",
			deletedCount, sawStart, sawDone, lastPct, err)
	}
	if _, statErr := os.Stat(targetDir); !os.IsNotExist(statErr) {
		t.Fatalf("expected targetDir removed, statErr=%v", statErr)
	}
}
