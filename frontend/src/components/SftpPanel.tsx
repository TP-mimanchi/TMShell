import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowRightLeft,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  Eye,
  EyeOff,
  File,
  FileArchive,
  FileCode,
  FileImage,
  FileJson,
  FilePlus,
  FileText,
  Folder,
  FolderPlus,
  FolderUp,
  Link2,
  RefreshCw,
  Terminal,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import {
  AppSettings,
  FileCategory,
  SFTPFileInfo,
  TransferProgress,
  getFileVisualStyle,
} from '../types'
import { api } from '../api'
import { ParticleDissolve } from './ParticleDissolve'

export interface SftpDragPayload {
  sourceSessionId: string
  sourceSide: 'left' | 'right'
  item: SFTPFileInfo
}

interface SftpPanelProps {
  sessionId: string
  initialPath: string
  settings?: AppSettings
  compact?: boolean
  syncPath?: string
  refreshToken?: number
  paneSide?: 'left' | 'right'
  peerLabel?: string
  peerConnected?: boolean
  onCwdChange?: (cwd: string) => void
  onTransferToPeer?: (item: SFTPFileInfo) => void
  onDragItemStart?: (item: SFTPFileInfo) => void
  onDragItemEnd?: () => void
  activeDrag?: SftpDragPayload | null
  onDropFromPeer?: (payload: SftpDragPayload, targetDir: string) => void
  onNotify?: (msg: string, type?: 'info' | 'error') => void
}

function formatSize(bytes: number): string {
  if (!bytes || bytes < 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let val = bytes / 1024
  let i = 0
  while (val >= 1024 && i < units.length - 1) {
    val /= 1024
    i++
  }
  return `${val.toFixed(1)} ${units[i]}`
}

function formatSpeed(bps: number): string {
  if (!bps || bps <= 0) return '计算中...'
  return `${formatSize(bps)}/s`
}

function formatTime(ms: number): string {
  if (!ms) return '--'
  const d = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function renderFileIcon(category: FileCategory, colorClass: string) {
  const cls = `w-4 h-4 shrink-0 ${colorClass}`
  switch (category) {
    case 'dir':
      return <Folder className={cls} />
    case 'symlink':
      return <Link2 className={cls} />
    case 'exec':
      return <Terminal className={cls} />
    case 'code':
      return <FileCode className={cls} />
    case 'config':
      return <FileJson className={cls} />
    case 'archive':
      return <FileArchive className={cls} />
    case 'media':
      return <FileImage className={cls} />
    case 'doc':
      return <FileText className={cls} />
    default:
      return <File className={cls} />
  }
}

type InputModalState = {
  kind: 'newFile' | 'newFolder' | 'rename'
  item?: SFTPFileInfo
  value: string
  dissolving: boolean
  submitting: boolean
  error: string
}

type DeleteModalState = {
  item: SFTPFileInfo
  dissolving: boolean
}

type ContextMenuState = {
  x: number
  y: number
  item: SFTPFileInfo | null
}

const DELETE_PALETTE = [
  '#FFFFFF',
  '#E4E4E7',
  '#FDA4AF',
  '#A1A1AA',
  '#71717A',
  '#3F3F46',
]

export const SftpPanel: React.FC<SftpPanelProps> = ({
  sessionId,
  initialPath,
  settings,
  compact = false,
  syncPath,
  refreshToken = 0,
  paneSide,
  peerLabel,
  peerConnected = false,
  onCwdChange,
  onTransferToPeer,
  onDragItemStart,
  onDragItemEnd,
  activeDrag = null,
  onDropFromPeer,
  onNotify,
}) => {
  const [cwd, setCwd] = useState(initialPath || '/')
  const [pathInput, setPathInput] = useState(initialPath || '/')
  const [entries, setEntries] = useState<SFTPFileInfo[]>([])
  const [showHidden, setShowHidden] = useState(settings?.showHiddenFiles ?? false)
  const [sortBy, setSortBy] = useState<'name' | 'size' | 'modTime'>(
    settings?.sftpSortBy ?? 'name',
  )
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>(
    settings?.sftpSortOrder ?? 'asc',
  )
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  // Drag-and-drop transfer state (dual-pane)
  const [isDropOver, setIsDropOver] = useState(false)
  const [dropFolderPath, setDropFolderPath] = useState<string | null>(null)
  const dragDepthRef = useRef(0)

  // Transfer popup state + sand dissolve animation
  const [progress, setProgress] = useState<TransferProgress | null>(null)
  const [progressDissolving, setProgressDissolving] = useState(false)
  const [cancellingTransfer, setCancellingTransfer] = useState(false)
  const progressTimerRef = useRef<number | null>(null)
  const cwdRef = useRef(cwd)
  cwdRef.current = cwd

  // Upload dropdown menu
  const [uploadMenuOpen, setUploadMenuOpen] = useState(false)

  // Custom context menu
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null)

  // Custom modals (replacing broken WKWebView window.prompt / window.confirm)
  const [inputModal, setInputModal] = useState<InputModalState | null>(null)
  const [deleteModal, setDeleteModal] = useState<DeleteModalState | null>(null)

  const colorEnabled = settings?.fileColorEnhanced ?? true
  const canAcceptDrop = Boolean(
    paneSide && activeDrag && activeDrag.sourceSide !== paneSide,
  )

  const showHiddenRef = useRef(showHidden)
  showHiddenRef.current = showHidden

  const loadDir = useCallback(
    async (targetPath: string, hidden = showHidden, silent = false) => {
      if (!silent) {
        setLoading(true)
        setError('')
      }
      try {
        const list = await api.listSFTPDir(sessionId, targetPath, hidden)
        setEntries(list || [])
        setCwd(targetPath)
        setPathInput(targetPath)
        onCwdChange?.(targetPath)
      } catch (err: any) {
        if (!silent) {
          setError(String(err?.message || err))
        }
      } finally {
        if (!silent) {
          setLoading(false)
        }
      }
    },
    [sessionId, showHidden, onCwdChange],
  )

  useEffect(() => {
    loadDir(initialPath || '/', showHidden)
  }, [sessionId, initialPath])

  useEffect(() => {
    if (refreshToken > 0) {
      loadDir(cwd, showHidden)
    }
  }, [refreshToken])

  useEffect(() => {
    if (!activeDrag) {
      dragDepthRef.current = 0
      setIsDropOver(false)
      setDropFolderPath(null)
    }
  }, [activeDrag])

  useEffect(() => {
    if (syncPath && syncPath !== cwd) {
      loadDir(syncPath, showHidden)
    }
  }, [syncPath])

  useEffect(() => {
    return api.onSFTPProgress((p) => {
      if (p.sessionId !== sessionId) return
      if (progressTimerRef.current !== null) {
        window.clearTimeout(progressTimerRef.current)
        progressTimerRef.current = null
      }
      setProgressDissolving(false)
      setProgress(p)
      if (p.done) {
        setCancellingTransfer(false)
        if (
          p.direction === 'delete' ||
          (p.cancelled && (p.direction === 'upload' || p.direction === 'transfer'))
        ) {
          loadDir(cwdRef.current, showHiddenRef.current, true)
        }
        progressTimerRef.current = window.setTimeout(
          () => {
            setProgressDissolving(true)
          },
          p.cancelled ? 600 : 900,
        )
      }
    })
  }, [sessionId, loadDir])

  const handleCancelTransfer = async () => {
    if (cancellingTransfer) return
    setCancellingTransfer(true)
    try {
      await api.sftpCancelTransfer(sessionId)
    } catch {
      setCancellingTransfer(false)
    }
  }

  useEffect(() => {
    return () => {
      if (progressTimerRef.current !== null) {
        window.clearTimeout(progressTimerRef.current)
      }
    }
  }, [])

  // Close context menu or delete modal on Escape
  useEffect(() => {
    if (!contextMenu && (!deleteModal || deleteModal.dissolving)) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (contextMenu) setContextMenu(null)
        if (deleteModal && !deleteModal.dissolving) {
          setDeleteModal((prev) => (prev ? { ...prev, dissolving: true } : null))
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [contextMenu, deleteModal])

  const sortedEntries = useMemo(() => {
    const arr = [...entries]
    const dir = sortOrder === 'asc' ? 1 : -1
    arr.sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1
      if (sortBy === 'size') return (a.size - b.size) * dir
      if (sortBy === 'modTime') return (a.modTime - b.modTime) * dir
      return a.name.toLowerCase().localeCompare(b.name.toLowerCase()) * dir
    })
    return arr
  }, [entries, sortBy, sortOrder])

  const toggleSort = (field: 'name' | 'size' | 'modTime') => {
    if (sortBy === field) {
      setSortOrder((o) => (o === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortBy(field)
      setSortOrder('asc')
    }
  }

  const goParent = () => {
    if (cwd === '/' || !cwd) return
    const parts = cwd.split('/').filter(Boolean)
    parts.pop()
    loadDir('/' + parts.join('/'))
  }

  const joinRemotePath = (dir: string, name: string) =>
    dir === '/' ? `/${name}` : `${dir.replace(/\/+$/, '')}/${name}`

  const handleUploadFiles = async () => {
    setUploadMenuOpen(false)
    try {
      const count = await api.sftpUploadWithDialog(sessionId, cwd)
      if (count > 0) {
        loadDir(cwd)
      }
    } catch (err: any) {
      onNotify?.(`上传文件失败：${String(err?.message || err)}`, 'error')
    }
  }

  const handleUploadFolder = async () => {
    setUploadMenuOpen(false)
    try {
      await api.sftpUploadFolderWithDialog(sessionId, cwd)
      loadDir(cwd)
    } catch (err: any) {
      const msg = String(err?.message || err)
      if (msg && msg !== 'undefined') {
        onNotify?.(`上传文件夹失败：${msg}`, 'error')
      }
    }
  }

  const handleDownload = async (item: SFTPFileInfo) => {
    if (item.isDir) return
    try {
      const saved = await api.sftpDownloadWithDialog(sessionId, item.path)
      if (saved?.startsWith('SKIPPED:')) {
        onNotify?.(`目标文件已存在，已按冲突策略跳过：${saved.slice(8)}`)
      }
    } catch (err: any) {
      onNotify?.(`下载失败：${String(err?.message || err)}`, 'error')
    }
  }

  const openNewFileModal = () => {
    setContextMenu(null)
    setInputModal({
      kind: 'newFile',
      value: '',
      dissolving: false,
      submitting: false,
      error: '',
    })
  }

  const openNewFolderModal = () => {
    setContextMenu(null)
    setInputModal({
      kind: 'newFolder',
      value: '',
      dissolving: false,
      submitting: false,
      error: '',
    })
  }

  const openRenameModal = (item: SFTPFileInfo) => {
    setContextMenu(null)
    setInputModal({
      kind: 'rename',
      item,
      value: item.name,
      dissolving: false,
      submitting: false,
      error: '',
    })
  }

  const openDeleteModal = (item: SFTPFileInfo) => {
    setContextMenu(null)
    setDeleteModal({
      item,
      dissolving: false,
    })
  }

  const handleInputModalSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!inputModal || inputModal.submitting || inputModal.dissolving) return
    const trimmed = inputModal.value.trim()
    if (!trimmed) {
      setInputModal((prev) => (prev ? { ...prev, error: '名称不能为空' } : null))
      return
    }
    if (trimmed.includes('/')) {
      setInputModal((prev) =>
        prev ? { ...prev, error: '名称中不能包含斜杠 /' } : null,
      )
      return
    }

    setInputModal((prev) => (prev ? { ...prev, submitting: true, error: '' } : null))
    try {
      if (inputModal.kind === 'newFile') {
        await api.sftpCreateFile(sessionId, joinRemotePath(cwd, trimmed))
      } else if (inputModal.kind === 'newFolder') {
        await api.sftpMkdir(sessionId, joinRemotePath(cwd, trimmed))
      } else if (inputModal.kind === 'rename' && inputModal.item) {
        if (trimmed !== inputModal.item.name) {
          const parentDir =
            inputModal.item.path.slice(
              0,
              inputModal.item.path.lastIndexOf('/'),
            ) || '/'
          await api.sftpRename(
            sessionId,
            inputModal.item.path,
            joinRemotePath(parentDir, trimmed),
          )
        }
      }
      await loadDir(cwd)
      setInputModal((prev) =>
        prev ? { ...prev, submitting: false, dissolving: true } : null,
      )
    } catch (err: any) {
      setInputModal((prev) =>
        prev
          ? { ...prev, submitting: false, error: String(err?.message || err) }
          : null,
      )
    }
  }

  const handleConfirmDelete = () => {
    if (!deleteModal || deleteModal.dissolving) return
    const targetItem = deleteModal.item

    // 1. Immediately dissolve confirmation dialog & unblock pointer events so user can keep working
    setDeleteModal((prev) => (prev ? { ...prev, dissolving: true } : null))

    // 2. Optimistically hide the item in current file list and show bottom floating progress bar
    setEntries((prev) => prev.filter((e) => e.path !== targetItem.path))
    if (progressTimerRef.current !== null) {
      window.clearTimeout(progressTimerRef.current)
      progressTimerRef.current = null
    }
    setCancellingTransfer(false)
    setProgressDissolving(false)
    setProgress({
      sessionId,
      filename:
        targetItem.isDir && !targetItem.isSymlink
          ? `${targetItem.name}/`
          : targetItem.name,
      direction: 'delete',
      transferred: 0,
      total: 0,
      percent: 0,
      speedBps: 0,
      done: false,
    })

    // 3. Execute cancellable deletion in background (progress streamed via sftp:progress)
    api
      .sftpDelete(sessionId, targetItem.path)
      .then(() => {
        loadDir(cwdRef.current, showHiddenRef.current, true)
      })
      .catch((err: any) => {
        const msg = String(err?.message || err)
        setProgress((cur) =>
          cur && cur.direction === 'delete' && !cur.done ? null : cur,
        )
        onNotify?.(`删除失败：${msg}`, 'error')
        loadDir(cwdRef.current, showHiddenRef.current, true)
      })
  }

  const handleCopyText = async (text: string, label: string) => {
    setContextMenu(null)
    try {
      await api.clipboardSetText(text)
      onNotify?.(`已复制${label}：${text}`)
    } catch {
      onNotify?.(`复制${label}失败`, 'error')
    }
  }

  const openContextMenu = (e: React.MouseEvent, item: SFTPFileInfo | null) => {
    e.preventDefault()
    e.stopPropagation()
    const menuW = paneSide ? 216 : 192
    const menuH = item ? (paneSide ? 290 : 245) : 140
    const x = Math.min(e.clientX, window.innerWidth - menuW - 10)
    const y = Math.min(e.clientY, window.innerHeight - menuH - 10)
    setContextMenu({ x: Math.max(8, x), y: Math.max(8, y), item })
  }

  const handlePaneDragEnter = (e: React.DragEvent) => {
    if (!canAcceptDrop) return
    e.preventDefault()
    dragDepthRef.current += 1
    setIsDropOver(true)
  }

  const handlePaneDragOver = (e: React.DragEvent) => {
    if (!canAcceptDrop) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
    if (!isDropOver) setIsDropOver(true)
  }

  const handlePaneDragLeave = (e: React.DragEvent) => {
    if (!canAcceptDrop) return
    e.preventDefault()
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
    if (dragDepthRef.current === 0) {
      setIsDropOver(false)
      setDropFolderPath(null)
    }
  }

  const handlePaneDrop = (e: React.DragEvent, targetDir = cwd) => {
    if (!canAcceptDrop || !activeDrag) return
    e.preventDefault()
    e.stopPropagation()
    dragDepthRef.current = 0
    setIsDropOver(false)
    setDropFolderPath(null)
    onDropFromPeer?.(activeDrag, targetDir)
  }

  const peerDirectionText = paneSide === 'left' ? '右侧' : '左侧'

  return (
    <div
      className="relative h-full flex flex-col bg-transparent text-zinc-200 select-none"
      onContextMenu={(e) => {
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      {/* Path & toolbar */}
      <div className="relative z-20 px-3 py-2 border-b border-white/[0.08] flex items-center gap-1.5">
        <button
          onClick={goParent}
          title="返回上级目录"
          className="p-1.5 rounded-md bg-white/[0.06] hover:bg-white/[0.12] text-zinc-300 transition-colors"
        >
          <ArrowUp className="w-3.5 h-3.5" />
        </button>
        <input
          type="text"
          value={pathInput}
          onChange={(e) => setPathInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') loadDir(pathInput.trim() || '/')
          }}
          className="flex-1 min-w-0 h-7 px-2.5 rounded-md bg-black/45 border border-white/[0.10] text-[12px] font-mono text-zinc-200 focus:outline-none focus:border-white/35"
        />
        <button
          onClick={() => loadDir(cwd)}
          title="刷新"
          className="p-1.5 rounded-md bg-white/[0.06] hover:bg-white/[0.12] text-zinc-300 transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
        <button
          onClick={() => {
            const next = !showHidden
            setShowHidden(next)
            loadDir(cwd, next)
          }}
          title={showHidden ? '隐藏点文件' : '显示隐藏文件'}
          className="p-1.5 rounded-md bg-white/[0.06] hover:bg-white/[0.12] text-zinc-300 transition-colors"
        >
          {showHidden ? (
            <Eye className="w-3.5 h-3.5" />
          ) : (
            <EyeOff className="w-3.5 h-3.5" />
          )}
        </button>
        <button
          onClick={openNewFileModal}
          title="新建文件"
          className="p-1.5 rounded-md bg-white/[0.06] hover:bg-white/[0.12] text-zinc-300 transition-colors"
        >
          <FilePlus className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={openNewFolderModal}
          title="新建文件夹"
          className="p-1.5 rounded-md bg-white/[0.06] hover:bg-white/[0.12] text-zinc-300 transition-colors"
        >
          <FolderPlus className="w-3.5 h-3.5" />
        </button>

        {/* Upload file / folder dropdown */}
        <div className="relative">
          <button
            onClick={() => setUploadMenuOpen((v) => !v)}
            title="上传文件或文件夹"
            className="px-2.5 h-7 rounded-md bg-white/[0.13] hover:bg-white/[0.21] border border-white/[0.16] text-white text-[12px] flex items-center gap-1 transition-colors"
          >
            <Upload className="w-3.5 h-3.5" />
            {!compact && <span>上传</span>}
          </button>

          {uploadMenuOpen && (
            <>
              <div
                className="fixed inset-0 z-30"
                onClick={() => setUploadMenuOpen(false)}
              />
              <div
                className="absolute right-0 top-8 z-40 w-36 py-1 rounded-xl border border-white/15 shadow-2xl"
                style={{
                  background: 'rgba(20, 20, 24, 0.30)',
                  backdropFilter: 'blur(32px) saturate(180%)',
                  WebkitBackdropFilter: 'blur(32px) saturate(180%)',
                  boxShadow:
                    '0 14px 36px rgba(0, 0, 0, 0.5), inset 0 1px 0 rgba(255, 255, 255, 0.14)',
                }}
              >
                <button
                  onClick={handleUploadFiles}
                  className="w-full px-3 py-1.5 text-left text-[12px] text-zinc-100 hover:bg-white/10 flex items-center gap-2 transition-colors"
                >
                  <Upload className="w-3.5 h-3.5 text-zinc-300" />
                  <span>上传文件</span>
                </button>
                <button
                  onClick={handleUploadFolder}
                  className="w-full px-3 py-1.5 text-left text-[12px] text-zinc-100 hover:bg-white/10 flex items-center gap-2 transition-colors"
                >
                  <FolderUp className="w-3.5 h-3.5 text-zinc-300" />
                  <span>上传文件夹</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Column sort header */}
      {!compact && (
        <div className="px-3 py-1.5 bg-white/[0.03] border-b border-white/[0.06] flex items-center gap-2.5 text-[11px] text-zinc-400">
          <button
            onClick={() => toggleSort('name')}
            className="flex-1 flex items-center gap-1 hover:text-white text-left"
          >
            <span>名称</span>
            <ArrowUpDown className="w-3 h-3 opacity-60" />
          </button>
          <button
            onClick={() => toggleSort('size')}
            className="w-16 flex items-center justify-end gap-1 hover:text-white"
          >
            <span>大小</span>
            <ArrowUpDown className="w-3 h-3 opacity-60" />
          </button>
          <button
            onClick={() => toggleSort('modTime')}
            className={`${paneSide ? 'hidden xl:flex' : 'flex'} w-32 items-center justify-end gap-1 hover:text-white`}
          >
            <span>修改时间</span>
            <ArrowUpDown className="w-3 h-3 opacity-60" />
          </button>
          {!paneSide && <span className="w-24 shrink-0 text-right">权限</span>}
          <span className={`${paneSide ? 'w-[104px]' : 'w-[84px]'} shrink-0 text-right`}>操作</span>
        </div>
      )}

      {error && (
        <div className="px-3 py-2 bg-red-500/15 text-red-300 text-[12px] border-b border-red-500/20">
          {error}
        </div>
      )}

      {/* File table (right-clicking empty space opens menu; supports drag-and-drop from opposite pane) */}
      <div
        className={`relative flex-1 overflow-y-auto transition-colors ${
          isDropOver ? 'bg-white/[0.04]' : ''
        }`}
        style={{ transform: 'translateZ(0)' }}
        onContextMenu={(e) => openContextMenu(e, null)}
        onDragEnter={handlePaneDragEnter}
        onDragOver={handlePaneDragOver}
        onDragLeave={handlePaneDragLeave}
        onDrop={(e) => handlePaneDrop(e, cwd)}
      >
        {isDropOver && activeDrag && (
          <div className="pointer-events-none sticky top-2 z-30 mx-2.5 mb-1">
            <div
              className="rounded-xl border border-dashed border-white/35 px-3 py-2 flex items-center justify-center gap-2 text-[12px] text-white"
              style={{
                background: 'rgba(20, 20, 24, 0.72)',
                backdropFilter: 'blur(20px) saturate(160%)',
                WebkitBackdropFilter: 'blur(20px) saturate(160%)',
                boxShadow: '0 10px 28px rgba(0, 0, 0, 0.45)',
              }}
            >
              <ArrowRightLeft className="w-3.5 h-3.5 text-zinc-200 shrink-0" />
              <span className="truncate">
                释放以传输{' '}
                <strong className="font-semibold text-white">
                  {activeDrag.item.name}
                </strong>{' '}
                到{' '}
                <span className="font-mono text-zinc-300">
                  {dropFolderPath || cwd}
                </span>
              </span>
            </div>
          </div>
        )}

        {sortedEntries.length === 0 && !loading ? (
          <div className="py-12 text-center text-zinc-500 text-[12.5px]">
            空目录（右键可新建文件或文件夹{paneSide && peerConnected ? '，或从对侧拖入文件' : ''}）
          </div>
        ) : (
          <div className="divide-y divide-white/[0.04]">
            {sortedEntries.map((item) => {
              const vis = colorEnabled
                ? getFileVisualStyle(
                    item.name,
                    item.isDir,
                    item.isSymlink,
                    item.mode,
                  )
                : {
                    category: item.isDir ? ('dir' as const) : ('other' as const),
                    iconColor: item.isDir ? 'text-blue-400' : 'text-zinc-400',
                    textColor: 'text-zinc-100',
                  }
              const isFolderDropTarget =
                canAcceptDrop && item.isDir && dropFolderPath === item.path
              return (
                <div
                  key={item.path}
                  draggable={Boolean(paneSide)}
                  onDragStart={(e) => {
                    if (!paneSide) return
                    e.dataTransfer.setData('text/plain', item.path)
                    e.dataTransfer.effectAllowed = 'copy'
                    onDragItemStart?.(item)
                  }}
                  onDragEnd={() => {
                    onDragItemEnd?.()
                  }}
                  onDragOver={(e) => {
                    if (!canAcceptDrop) return
                    e.preventDefault()
                    e.dataTransfer.dropEffect = 'copy'
                    if (item.isDir) {
                      if (dropFolderPath !== item.path) {
                        setDropFolderPath(item.path)
                      }
                    } else if (dropFolderPath !== null) {
                      setDropFolderPath(null)
                    }
                  }}
                  onDrop={(e) => {
                    if (!canAcceptDrop) return
                    if (item.isDir) {
                      handlePaneDrop(e, item.path)
                    } else {
                      handlePaneDrop(e, cwd)
                    }
                  }}
                  onContextMenu={(e) => openContextMenu(e, item)}
                  onDoubleClick={() => {
                    if (item.isDir) {
                      loadDir(item.path)
                    } else {
                      handleDownload(item)
                    }
                  }}
                  className={`group h-8 px-3 flex items-center gap-2.5 text-[12.5px] ${
                    paneSide ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
                  } ${
                    isFolderDropTarget
                      ? 'bg-white/[0.14] ring-1 ring-inset ring-white/35'
                      : 'hover:bg-white/[0.06]'
                  }`}
                >
                  {renderFileIcon(vis.category, vis.iconColor)}
                  <span className={`flex-1 min-w-0 truncate leading-none ${vis.textColor}`}>
                    {item.name}
                  </span>
                  {!compact && (
                    <>
                      <span className="w-16 shrink-0 text-right text-[11.5px] text-zinc-400 font-mono">
                        {item.isDir ? '--' : formatSize(item.size)}
                      </span>
                      <span
                        className={`${paneSide ? 'hidden xl:block' : 'block'} w-32 shrink-0 text-right text-[11px] text-zinc-500 font-mono`}
                      >
                        {formatTime(item.modTime)}
                      </span>
                      {!paneSide && (
                        <span className="w-24 shrink-0 text-right text-[11px] text-zinc-500 font-mono">
                          {item.mode}
                        </span>
                      )}
                    </>
                  )}
                  <div
                    className={`${paneSide ? 'w-[104px]' : 'w-[84px]'} h-6 shrink-0 flex items-center justify-end gap-0.5 invisible group-hover:visible`}
                  >
                    {paneSide && peerConnected && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          onTransferToPeer?.(item)
                        }}
                        title={`传输到${peerDirectionText}服务器${peerLabel ? ` (${peerLabel})` : ''}`}
                        className="w-6 h-6 rounded flex items-center justify-center shrink-0 hover:bg-white/15 text-zinc-200 hover:text-white"
                      >
                        {paneSide === 'left' ? (
                          <ArrowRight className="w-3.5 h-3.5" />
                        ) : (
                          <ArrowLeft className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}
                    {!item.isDir && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          handleDownload(item)
                        }}
                        title="下载到本地"
                        className="w-6 h-6 rounded flex items-center justify-center shrink-0 hover:bg-white/10 text-zinc-300"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        openRenameModal(item)
                      }}
                      title="重命名"
                      className="w-6 h-6 rounded flex items-center justify-center shrink-0 hover:bg-white/10 text-zinc-300"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        openDeleteModal(item)
                      }}
                      title="删除"
                      className="w-6 h-6 rounded flex items-center justify-center shrink-0 hover:bg-red-500/20 text-zinc-400 hover:text-red-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Custom SFTP Context Menu (macOS monochrome frosted glass) */}
      {contextMenu &&
        createPortal(
          <>
            <div
              className="fixed inset-0 z-[80]"
              onClick={() => setContextMenu(null)}
              onContextMenu={(e) => {
                e.preventDefault()
                setContextMenu(null)
              }}
            />
            <div
              className={`fixed z-[85] ${paneSide ? 'w-52' : 'w-44'} py-1.5 rounded-xl border border-white/15 text-[12.5px]`}
              style={{
                left: contextMenu.x,
                top: contextMenu.y,
                background: 'rgba(20, 20, 24, 0.30)',
                backdropFilter: 'blur(32px) saturate(180%)',
                WebkitBackdropFilter: 'blur(32px) saturate(180%)',
                boxShadow:
                  '0 18px 44px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.16)',
              }}
              onContextMenu={(e) => e.preventDefault()}
            >
              {paneSide && contextMenu.item && (
                <>
                  <button
                    disabled={!peerConnected}
                    onClick={() => {
                      const target = contextMenu.item!
                      setContextMenu(null)
                      if (peerConnected) {
                        onTransferToPeer?.(target)
                      }
                    }}
                    className={`w-full px-3 py-1.5 text-left flex items-center gap-2.5 transition-colors ${
                      peerConnected
                        ? 'text-white hover:bg-white/15 font-medium'
                        : 'text-zinc-500 cursor-not-allowed'
                    }`}
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      {peerConnected
                        ? `传输到${peerDirectionText}服务器`
                        : `传输到${peerDirectionText}（未连接）`}
                    </span>
                  </button>
                  <div className="my-1 border-t border-white/10" />
                </>
              )}

              <button
                onClick={openNewFileModal}
                className="w-full px-3 py-1.5 text-left text-zinc-100 hover:bg-white/10 flex items-center gap-2.5 transition-colors"
              >
                <FilePlus className="w-3.5 h-3.5 text-zinc-300" />
                <span>新建文件</span>
              </button>
              <button
                onClick={openNewFolderModal}
                className="w-full px-3 py-1.5 text-left text-zinc-100 hover:bg-white/10 flex items-center gap-2.5 transition-colors"
              >
                <FolderPlus className="w-3.5 h-3.5 text-zinc-300" />
                <span>新建文件夹</span>
              </button>

              <div className="my-1 border-t border-white/10" />

              <button
                onClick={() =>
                  handleCopyText(
                    contextMenu.item ? contextMenu.item.path : cwd,
                    '路径',
                  )
                }
                className="w-full px-3 py-1.5 text-left text-zinc-100 hover:bg-white/10 flex items-center gap-2.5 transition-colors"
              >
                <Copy className="w-3.5 h-3.5 text-zinc-400" />
                <span>复制路径</span>
              </button>

              {contextMenu.item && (
                <>
                  <button
                    onClick={() =>
                      handleCopyText(contextMenu.item!.name, '文件名称')
                    }
                    className="w-full px-3 py-1.5 text-left text-zinc-100 hover:bg-white/10 flex items-center gap-2.5 transition-colors"
                  >
                    <FileText className="w-3.5 h-3.5 text-zinc-400" />
                    <span>复制文件名称</span>
                  </button>
                  <button
                    onClick={() => openRenameModal(contextMenu.item!)}
                    className="w-full px-3 py-1.5 text-left text-zinc-100 hover:bg-white/10 flex items-center gap-2.5 transition-colors"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-zinc-400" />
                    <span>重命名</span>
                  </button>

                  <div className="my-1 border-t border-white/10" />

                  <button
                    onClick={() => openDeleteModal(contextMenu.item!)}
                    className="w-full px-3 py-1.5 text-left text-rose-400 hover:bg-rose-500/15 flex items-center gap-2.5 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>删除</span>
                  </button>
                </>
              )}
            </div>
          </>,
          document.body,
        )}

      {/* Compact Bottom Transfer Popup (constrained within SFTP panel width, macOS monochrome glass, half height, Sand Particle Dissolve) */}
      {progress && (
        <div
          className={`absolute bottom-2.5 left-2.5 right-2.5 z-40 pointer-events-auto ${
            compact || paneSide ? '' : 'max-w-[320px] left-auto'
          }`}
        >
          <ParticleDissolve
            dissolving={progressDissolving}
            onComplete={() => {
              setProgress(null)
              setProgressDissolving(false)
            }}
            durationMs={820}
          >
            <div
              className="rounded-xl border border-white/15 px-3 py-2 text-zinc-100"
              style={{
                background: 'rgba(20, 20, 24, 0.30)',
                backdropFilter: 'blur(32px) saturate(180%)',
                WebkitBackdropFilter: 'blur(32px) saturate(180%)',
                boxShadow:
                  '0 12px 32px rgba(0, 0, 0, 0.52), inset 0 1px 0 rgba(255, 255, 255, 0.16)',
              }}
            >
              {/* Row 1: Icon + Filename (+ folder count) + Speed + Cancel button */}
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  {progress.cancelled ? (
                    <X className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                  ) : progress.done && !progress.error ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-white shrink-0" />
                  ) : progress.direction === 'delete' ? (
                    <Trash2 className="w-3.5 h-3.5 text-rose-300 shrink-0" />
                  ) : progress.direction === 'transfer' ? (
                    <ArrowRightLeft className="w-3.5 h-3.5 text-zinc-200 shrink-0" />
                  ) : progress.direction === 'upload' ? (
                    <Upload className="w-3.5 h-3.5 text-zinc-200 shrink-0" />
                  ) : (
                    <Download className="w-3.5 h-3.5 text-zinc-200 shrink-0" />
                  )}
                  <span
                    className="text-[11.5px] text-zinc-100 font-mono truncate"
                    title={progress.filename}
                  >
                    {progress.filename}
                  </span>
                  {progress.fileCount && progress.fileCount > 1 && (
                    <span className="text-[10px] font-mono text-zinc-400 shrink-0">
                      ({progress.fileIndex}/{progress.fileCount})
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="font-mono text-[10.5px] text-zinc-300 tabular-nums">
                    {progress.cancelled
                      ? '已取消'
                      : progress.done && !progress.error
                        ? progress.direction === 'delete'
                          ? '已删除'
                          : '完成'
                        : cancellingTransfer
                          ? '取消中...'
                          : progress.direction === 'delete'
                            ? progress.total === 0
                              ? '扫描目录...'
                              : progress.speedBps > 0
                                ? `${Math.max(1, Math.round(progress.speedBps))} 项/s`
                                : '删除中...'
                            : formatSpeed(progress.speedBps)}
                  </span>
                  {!progress.done && (
                    <button
                      type="button"
                      disabled={cancellingTransfer}
                      onClick={handleCancelTransfer}
                      title={progress.direction === 'delete' ? '取消删除' : '取消传输'}
                      className="w-4 h-4 rounded-md bg-white/[0.09] hover:bg-rose-500/35 border border-white/[0.12] hover:border-rose-400/40 text-zinc-300 hover:text-white disabled:opacity-40 flex items-center justify-center transition-colors"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Row 2: Progress bar + Percentage on the right */}
              <div className="flex items-center gap-2">
                <div className="flex-1 h-[3.5px] rounded-full bg-white/15 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-150"
                    style={{
                      width: `${Math.min(100, Math.max(0, progress.percent))}%`,
                      background:
                        'linear-gradient(90deg, rgba(255,255,255,0.72) 0%, #FFFFFF 100%)',
                      boxShadow: '0 0 8px rgba(255, 255, 255, 0.45)',
                    }}
                  />
                </div>
                <span className="font-mono text-[10.5px] font-medium text-zinc-100 tabular-nums shrink-0 w-8 text-right">
                  {Math.min(100, Math.max(0, progress.percent)).toFixed(0)}%
                </span>
              </div>

              {progress.error && (
                <div className="mt-1 text-[10.5px] text-rose-300 truncate">
                  {progress.error}
                </div>
              )}
            </div>
          </ParticleDissolve>
        </div>
      )}

      {/* Custom Create File / Create Folder / Rename Modal (macOS monochrome frosted glass + Sand Particle Dissolve) */}
      {inputModal &&
        createPortal(
          <div
            className="fixed inset-0 z-[90] flex items-center justify-center p-4"
            style={{
              backgroundColor: inputModal.dissolving
                ? 'rgba(0, 0, 0, 0)'
                : 'rgba(0, 0, 0, 0.48)',
              pointerEvents: inputModal.dissolving ? 'none' : 'auto',
              transition: 'background-color 350ms ease',
            }}
            onContextMenu={(e) => e.preventDefault()}
          >
            <ParticleDissolve
              dissolving={inputModal.dissolving}
              onComplete={() => setInputModal(null)}
              durationMs={760}
              className="w-full max-w-[340px]"
            >
              <form
                onSubmit={handleInputModalSubmit}
                className="w-full rounded-2xl border border-white/15 p-4 text-zinc-100"
                style={{
                  background: 'rgba(20, 20, 24, 0.30)',
                  backdropFilter: 'blur(32px) saturate(180%)',
                  WebkitBackdropFilter: 'blur(32px) saturate(180%)',
                  boxShadow:
                    '0 24px 60px rgba(0, 0, 0, 0.58), inset 0 1px 0 rgba(255, 255, 255, 0.18)',
                }}
              >
                <h3 className="text-[14.5px] font-semibold text-white mb-1">
                  {inputModal.kind === 'newFile'
                    ? '新建文件'
                    : inputModal.kind === 'newFolder'
                      ? '新建文件夹'
                      : '重命名'}
                </h3>
                <p className="text-[11px] text-zinc-400 font-mono truncate mb-3">
                  {cwd}
                </p>

                {inputModal.error && (
                  <div className="mb-3 px-2.5 py-1.5 rounded-lg bg-rose-500/15 border border-rose-400/25 text-rose-200 text-[11.5px]">
                    {inputModal.error}
                  </div>
                )}

                <input
                  autoFocus
                  type="text"
                  value={inputModal.value}
                  onChange={(e) =>
                    setInputModal((prev) =>
                      prev ? { ...prev, value: e.target.value, error: '' } : null,
                    )
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setInputModal((prev) =>
                        prev ? { ...prev, dissolving: true } : null,
                      )
                    }
                  }}
                  placeholder={
                    inputModal.kind === 'newFile'
                      ? '输入文件名（如 app.conf）'
                      : inputModal.kind === 'newFolder'
                        ? '输入文件夹名称'
                        : '输入新名称'
                  }
                  className="w-full h-9 px-3 rounded-lg bg-black/45 border border-white/15 text-[12.5px] font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
                />

                <div className="mt-4 flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={inputModal.submitting}
                    onClick={() =>
                      setInputModal((prev) =>
                        prev ? { ...prev, dissolving: true } : null,
                      )
                    }
                    className="px-3.5 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] border border-white/10 text-zinc-200 text-[12px] transition-colors"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    disabled={inputModal.submitting}
                    className="px-4 py-1.5 rounded-lg bg-white hover:bg-zinc-200 disabled:opacity-50 text-zinc-950 text-[12px] font-semibold transition-colors"
                  >
                    {inputModal.submitting ? '处理中...' : '确定'}
                  </button>
                </div>
              </form>
            </ParticleDissolve>
          </div>,
          document.body,
        )}

      {/* Custom Delete Confirmation Modal (macOS monochrome frosted glass + Sand Particle Dissolve) */}
      {deleteModal &&
        createPortal(
          <div
            className="fixed inset-0 z-[90] flex items-center justify-center p-4"
            style={{
              backgroundColor: deleteModal.dissolving
                ? 'rgba(0, 0, 0, 0)'
                : 'rgba(0, 0, 0, 0.48)',
              pointerEvents: deleteModal.dissolving ? 'none' : 'auto',
              transition: 'background-color 350ms ease',
            }}
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !deleteModal.dissolving) {
                setDeleteModal((prev) =>
                  prev ? { ...prev, dissolving: true } : null,
                )
              }
            }}
            onContextMenu={(e) => e.preventDefault()}
          >
            <ParticleDissolve
              dissolving={deleteModal.dissolving}
              onComplete={() => setDeleteModal(null)}
              palette={DELETE_PALETTE}
              durationMs={420}
              className="w-full max-w-[340px]"
            >
              <div
                className="w-full rounded-2xl border border-white/15 p-4 text-zinc-100"
                style={{
                  background: 'rgba(20, 20, 24, 0.30)',
                  backdropFilter: 'blur(32px) saturate(180%)',
                  WebkitBackdropFilter: 'blur(32px) saturate(180%)',
                  boxShadow:
                    '0 24px 60px rgba(0, 0, 0, 0.58), inset 0 1px 0 rgba(255, 255, 255, 0.18)',
                }}
              >
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-xl bg-white/[0.08] border border-white/15 flex items-center justify-center shrink-0 text-zinc-200">
                    <AlertTriangle className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-[14.5px] font-semibold text-white">
                      确认删除
                      {deleteModal.item.isSymlink
                        ? '软链接'
                        : deleteModal.item.isDir
                          ? '文件夹'
                          : '文件'}
                      ？
                    </h3>
                    <p className="mt-1 text-[12px] text-zinc-300 break-all">
                      确定要永久删除{' '}
                      <span className="text-white font-semibold">
                        {deleteModal.item.name}
                      </span>{' '}
                      吗？
                    </p>
                    <p className="mt-1 text-[10.5px] text-zinc-500 font-mono break-all">
                      {deleteModal.item.path}
                    </p>
                    {deleteModal.item.isDir && !deleteModal.item.isSymlink && (
                      <p className="mt-1.5 text-[11px] text-zinc-400">
                        将在后台递归删除并在底部显示实时进度，可随时取消。
                      </p>
                    )}
                  </div>
                </div>

                <div className="mt-4 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setDeleteModal((prev) =>
                        prev ? { ...prev, dissolving: true } : null,
                      )
                    }
                    className="px-3.5 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] border border-white/10 text-zinc-200 text-[12px] transition-colors"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmDelete}
                    className="px-4 py-1.5 rounded-lg bg-rose-500/90 hover:bg-rose-500 text-white text-[12px] font-medium transition-colors"
                  >
                    确认删除
                  </button>
                </div>
              </div>
            </ParticleDissolve>
          </div>,
          document.body,
        )}
    </div>
  )
}
