import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Check,
  Columns2,
  Copy,
  FolderOpen,
  Grid2x2,
  LayoutGrid,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Server,
  Settings,
  Square,
  Terminal,
  Trash2,
  X,
} from 'lucide-react'
import {
  AppSettings,
  CommandSnippet,
  DEFAULT_SETTINGS,
  HostConfig,
  HostGroup,
  SplitLayoutMode,
  TerminalTab,
} from './types'
import { api } from './api'
import { HostsView } from './components/HostsView'
import { HostModal } from './components/HostModal'
import { ImportModal } from './components/ImportModal'
import { TerminalView } from './components/TerminalView'
import { SftpPage } from './components/SftpPage'
import { SettingsView } from './components/SettingsView'
import { ConfirmDialogOptions, ConfirmModal } from './components/ConfirmModal'
import { QuickPaletteModal } from './components/QuickPaletteModal'

export type NavSection = 'hosts' | 'sftp' | 'settings'

const NAV_ITEMS: { id: NavSection; label: string; desc: string; icon: React.ReactNode }[] = [
  {
    id: 'hosts',
    label: '主机',
    desc: 'SSH 主机与分组',
    icon: <Server className="w-4 h-4" />,
  },
  {
    id: 'sftp',
    label: 'SFTP',
    desc: '远程文件传输管理',
    icon: <FolderOpen className="w-4 h-4" />,
  },
  {
    id: 'settings',
    label: '设置',
    desc: '外观、终端与偏好',
    icon: <Settings className="w-4 h-4" />,
  },
]

function maxPanesForLayout(mode: SplitLayoutMode): number {
  if (mode === 'split-2') return 2
  if (mode === 'grid-4') return 4
  return 1
}

export default function App() {
  const [activeNav, setActiveNav] = useState<NavSection>('hosts')
  const [activeTabId, setActiveTabId] = useState<string | null>(null)
  const [splitLayout, setSplitLayout] = useState<SplitLayoutMode>('single')
  const [paneSlots, setPaneSlots] = useState<string[]>([])
  const [broadcastMode, setBroadcastMode] = useState(false)
  const [quickPaletteOpen, setQuickPaletteOpen] = useState(false)
  const [navMenuOpen, setNavMenuOpen] = useState(false)
  const [sftpTargetHostId, setSftpTargetHostId] = useState<string | undefined>()

  const [groups, setGroups] = useState<HostGroup[]>([])
  const [hosts, setHosts] = useState<HostConfig[]>([])
  const [snippets, setSnippets] = useState<CommandSnippet[]>([])
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS)
  const [tabs, setTabs] = useState<TerminalTab[]>([])
  const [reconnectTokens, setReconnectTokens] = useState<Record<string, number>>({})
  const [tabContextMenu, setTabContextMenu] = useState<{
    x: number
    y: number
    tab: TerminalTab
  } | null>(null)

  const [autoSaveState, setAutoSaveState] = useState<'idle' | 'saving' | 'saved'>('idle')
  const saveTimerRef = useRef<number | null>(null)
  const toastTimerRef = useRef<number | null>(null)
  const navMenuRef = useRef<HTMLDivElement>(null)

  // Map tabId -> live backend connId
  const connIdMapRef = useRef<Record<string, string>>({})
  const [connMapVersion, setConnMapVersion] = useState(0)

  // Close floating nav popover on outside click or Escape
  useEffect(() => {
    if (!navMenuOpen) return
    const handleMouseDown = (e: MouseEvent) => {
      if (navMenuRef.current && !navMenuRef.current.contains(e.target as Node)) {
        setNavMenuOpen(false)
      }
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setNavMenuOpen(false)
    }
    window.addEventListener('mousedown', handleMouseDown)
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('mousedown', handleMouseDown)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [navMenuOpen])

  // Toast notification
  const [toast, setToast] = useState<{
    msg: string
    type: 'info' | 'error'
  } | null>(null)

  const notify = useCallback((msg: string, type: 'info' | 'error' = 'info') => {
    setToast({ msg, type })
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current)
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null)
      toastTimerRef.current = null
    }, 3200)
  }, [])

  const updateSettingsAutoSave = useCallback(
    (next: AppSettings) => {
      setSettings(next)
      setAutoSaveState('saving')
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current)
      }
      saveTimerRef.current = window.setTimeout(async () => {
        try {
          await api.saveSettings(next)
          setAutoSaveState('saved')
        } catch (err: any) {
          setAutoSaveState('idle')
          notify(`自动保存设置失败：${String(err?.message || err)}`, 'error')
        }
      }, 160)
    },
    [notify],
  )

  // Sync frosted glass CSS variables directly from mainOpacity (20%..100%)
  useEffect(() => {
    const root = document.documentElement.style
    const mainPct = Math.max(20, Math.min(100, settings.mainOpacity ?? 72))
    const mainAlpha = mainPct / 100

    if (mainPct >= 100) {
      root.setProperty('--tms-main-bg', 'rgb(0, 0, 0)')
      root.setProperty('--tms-topbar-bg', 'rgb(9, 9, 11)')
      root.setProperty('--tms-main-blur', 'none')
      root.setProperty('--tms-card-bg', 'rgba(19, 20, 24, 0.98)')
    } else {
      root.setProperty('--tms-main-bg', `rgba(10, 12, 18, ${mainAlpha.toFixed(2)})`)
      root.setProperty(
        '--tms-topbar-bg',
        `rgba(12, 15, 22, ${Math.min(0.95, mainAlpha + 0.08).toFixed(2)})`,
      )
      root.setProperty('--tms-main-blur', 'blur(24px) saturate(150%)')
      root.setProperty(
        '--tms-card-bg',
        `rgba(19, 22, 30, ${Math.min(0.92, mainAlpha + 0.06).toFixed(2)})`,
      )
    }
  }, [settings.mainOpacity])

  // Modals
  const [hostModal, setHostModal] = useState<{
    open: boolean
    mode: 'create' | 'edit'
    initial?: Partial<HostConfig>
  }>({ open: false, mode: 'create' })
  const [importModalOpen, setImportModalOpen] = useState(false)
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogOptions | null>(null)

  const reloadData = useCallback(async () => {
    try {
      const [g, h, s, sn] = await Promise.all([
        api.listGroups(),
        api.listHosts(),
        api.getSettings(),
        api.listSnippets().catch(() => []),
      ])
      setGroups(g || [])
      setHosts(h || [])
      setSnippets(sn || [])
      if (s) setSettings({ ...DEFAULT_SETTINGS, ...s })
    } catch (err) {
      console.error('Failed to load TMShell data:', err)
    }
  }, [])

  useEffect(() => {
    reloadData()
  }, [reloadData])

  // Keep split-pane slots valid whenever tabs or layout change
  useEffect(() => {
    if (tabs.length < 2 && splitLayout !== 'single') {
      setSplitLayout('single')
      return
    }
    if (tabs.length < 2 && broadcastMode) {
      setBroadcastMode(false)
    }
    const maxPanes = maxPanesForLayout(splitLayout)
    if (maxPanes <= 1) return

    setPaneSlots((prev) => {
      const validSet = new Set(tabs.map((t) => t.id))
      const kept = prev.filter((id) => validSet.has(id))
      if (activeTabId && validSet.has(activeTabId) && !kept.includes(activeTabId)) {
        if (kept.length >= maxPanes) {
          kept[kept.length - 1] = activeTabId
        } else {
          kept.push(activeTabId)
        }
      }
      for (const t of tabs) {
        if (kept.length >= maxPanes) break
        if (!kept.includes(t.id)) {
          kept.push(t.id)
        }
      }
      return kept.slice(0, maxPanes)
    })
  }, [tabs, splitLayout, activeTabId, broadcastMode])

  // Compute exact set of visible terminal tab IDs
  const visibleTabIds = useMemo<string[]>(() => {
    if (activeTabId === null) return []
    const maxPanes = maxPanesForLayout(splitLayout)
    if (maxPanes === 1 || tabs.length <= 1) {
      return [activeTabId]
    }
    const validSet = new Set(tabs.map((t) => t.id))
    const out = paneSlots.filter((id) => validSet.has(id)).slice(0, maxPanes)
    if (!out.includes(activeTabId) && validSet.has(activeTabId)) {
      if (out.length >= maxPanes) {
        out[out.length - 1] = activeTabId
      } else {
        out.push(activeTabId)
      }
    }
    for (const t of tabs) {
      if (out.length >= maxPanes) break
      if (!out.includes(t.id)) out.push(t.id)
    }
    return out
  }, [activeTabId, splitLayout, paneSlots, tabs])

  const visibleTabSet = useMemo(() => new Set(visibleTabIds), [visibleTabIds])

  // Sync visible session IDs to Go's adaptive stream coalescer so visible panes get 0ms
  // interactive echo while 10+ background tabs coalesce IPC updates at 80ms!
  useEffect(() => {
    const activeConnIds = visibleTabIds
      .map((tid) => connIdMapRef.current[tid])
      .filter(Boolean)
    api.setActiveSessions(activeConnIds).catch(() => {})
  }, [visibleTabIds, connMapVersion])

  const handleConnIdChange = useCallback((tabId: string, connId: string) => {
    if (!connId) {
      delete connIdMapRef.current[tabId]
    } else {
      connIdMapRef.current[tabId] = connId
    }
    setConnMapVersion((v) => v + 1)
  }, [])

  // Select a tab from the top bar or quick palette (updates focused slot in split mode)
  const selectTab = useCallback(
    (tabId: string) => {
      setPaneSlots((prev) => {
        const maxPanes = maxPanesForLayout(splitLayout)
        if (maxPanes <= 1 || prev.includes(tabId)) return prev
        const next = [...prev]
        const replaceIdx = activeTabId ? next.indexOf(activeTabId) : -1
        if (replaceIdx >= 0) {
          next[replaceIdx] = tabId
        } else if (next.length < maxPanes) {
          next.push(tabId)
        } else {
          next[next.length - 1] = tabId
        }
        return next
      })
      setActiveTabId(tabId)
    },
    [splitLayout, activeTabId],
  )

  const handleFocusPane = useCallback((tabId: string) => {
    setActiveTabId(tabId)
  }, [])

  const openSSHTab = useCallback((host: HostConfig) => {
    const id = `ssh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    const tab: TerminalTab = {
      id,
      kind: 'ssh',
      title: host.name || host.host,
      subtitle: `${host.username}@${host.host}:${host.port}`,
      hostId: host.id || undefined,
      status: 'connecting',
    }
    setTabs((prev) => [...prev, tab])
    setActiveTabId(id)
  }, [])

  const openSSHTabsBatch = useCallback(
    (batchHosts: HostConfig[]) => {
      if (batchHosts.length === 0) return
      const now = Date.now()
      const created: TerminalTab[] = batchHosts.map((host, idx) => ({
        id: `ssh_${now + idx}_${Math.random().toString(36).slice(2, 6)}`,
        kind: 'ssh',
        title: host.name || host.host,
        subtitle: `${host.username}@${host.host}:${host.port}`,
        hostId: host.id || undefined,
        status: 'connecting',
      }))
      setTabs((prev) => [...prev, ...created])
      setActiveTabId(created[0].id)
      notify(`已并发开启 ${created.length} 个 SSH 终端标签页`)
    },
    [notify],
  )

  const openLocalTerminalTab = useCallback(() => {
    const id = `local_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    const tab: TerminalTab = {
      id,
      kind: 'local',
      title: '本地终端',
      subtitle: settings.localShell || 'Local Shell',
      status: 'connecting',
    }
    setTabs((prev) => [...prev, tab])
    setActiveTabId(id)
  }, [settings.localShell])

  const closeTab = useCallback(
    (tabId: string) => {
      delete connIdMapRef.current[tabId]
      setTabs((prev) => {
        const idx = prev.findIndex((t) => t.id === tabId)
        const next = prev.filter((t) => t.id !== tabId)
        if (activeTabId === tabId) {
          if (next.length > 0) {
            setActiveTabId(next[Math.max(0, idx - 1)].id)
          } else {
            setActiveTabId(null)
          }
        }
        return next
      })
    },
    [activeTabId],
  )

  const duplicateTab = useCallback(
    (tab: TerminalTab) => {
      if (tab.kind === 'local') {
        openLocalTerminalTab()
        return
      }
      const host = hosts.find((h) => h.id === tab.hostId)
      if (host) {
        openSSHTab(host)
      }
    },
    [hosts, openLocalTerminalTab, openSSHTab],
  )

  const triggerReconnectTab = useCallback((tabId: string) => {
    setReconnectTokens((prev) => ({
      ...prev,
      [tabId]: (prev[tabId] || 0) + 1,
    }))
  }, [])

  // Broadcast target calculation:
  // In Split-2 / Grid-4 mode -> broadcasts to all visible panes;
  // In Single mode -> broadcasts to all connected terminal tabs!
  const broadcastTargets = useMemo(() => {
    if (!broadcastMode) return []
    const candidates =
      splitLayout !== 'single' && visibleTabIds.length > 1
        ? tabs.filter((t) => visibleTabSet.has(t.id) && t.status === 'connected')
        : tabs.filter((t) => t.status === 'connected')
    return candidates
  }, [broadcastMode, splitLayout, visibleTabIds.length, visibleTabSet, tabs])

  const broadcastTargetsRef = useRef<TerminalTab[]>([])
  broadcastTargetsRef.current = broadcastTargets

  const handleBroadcastInput = useCallback(
    (sourceConnId: string, data: string) => {
      const targetIds = broadcastTargetsRef.current
        .map((t) => connIdMapRef.current[t.id])
        .filter((id): id is string => Boolean(id))
      if (!targetIds.includes(sourceConnId) && sourceConnId) {
        targetIds.unshift(sourceConnId)
      }
      if (targetIds.length > 0) {
        api.broadcastTerminalInput(targetIds, data).catch(() => {})
      }
    },
    [],
  )

  const handleRunSnippetOnActive = useCallback(
    (cmd: string, autoEnter: boolean) => {
      if (!activeTabId) return
      const connId = connIdMapRef.current[activeTabId]
      if (!connId) return
      const payload = autoEnter ? `${cmd}\r` : cmd
      if (broadcastMode) {
        handleBroadcastInput(connId, payload)
      } else if (connId.startsWith('local_')) {
        api.writeLocalTerminal(connId, payload).catch(() => {})
      } else {
        api.writeSSH(connId, payload).catch(() => {})
      }
    },
    [activeTabId, broadcastMode, handleBroadcastInput],
  )

  // Global Pro Keyboard Shortcuts: Cmd+K, Cmd+T, Cmd+W, Cmd+1..9, Cmd+Shift+[ / ]
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey
      if (!mod) return

      const key = e.key.toLowerCase()
      if (key === 'k') {
        e.preventDefault()
        setQuickPaletteOpen((v) => !v)
        return
      }
      if (key === 't' && !e.shiftKey && !e.altKey) {
        e.preventDefault()
        openLocalTerminalTab()
        return
      }
      if (key === 'w' && !e.shiftKey && !e.altKey && activeTabId) {
        e.preventDefault()
        closeTab(activeTabId)
        return
      }
      if (e.shiftKey && (e.key === '[' || e.key === '{') && tabs.length > 1) {
        e.preventDefault()
        const curIdx = tabs.findIndex((t) => t.id === activeTabId)
        const prevIdx = curIdx <= 0 ? tabs.length - 1 : curIdx - 1
        selectTab(tabs[prevIdx].id)
        return
      }
      if (e.shiftKey && (e.key === ']' || e.key === '}') && tabs.length > 1) {
        e.preventDefault()
        const curIdx = tabs.findIndex((t) => t.id === activeTabId)
        const nextIdx = curIdx < 0 || curIdx >= tabs.length - 1 ? 0 : curIdx + 1
        selectTab(tabs[nextIdx].id)
        return
      }
      if (!e.shiftKey && !e.altKey && e.key >= '1' && e.key <= '9') {
        const idx = parseInt(e.key, 10) - 1
        if (idx >= 0 && idx < tabs.length) {
          e.preventDefault()
          selectTab(tabs[idx].id)
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [activeTabId, tabs, openLocalTerminalTab, closeTab, selectTab])

  const handleSaveHost = async (cfg: HostConfig) => {
    await api.saveHost(cfg)
    await reloadData()
  }

  const handleDeleteHost = (host: HostConfig) => {
    setConfirmDialog({
      title: '确认删除主机？',
      description: (
        <>
          确定要删除主机 <span className="text-white font-semibold">{host.name}</span> 吗？删除后将无法恢复。
        </>
      ),
      detail: `${host.username}@${host.host}:${host.port}`,
      confirmLabel: '确认删除',
      danger: true,
      onConfirm: async () => {
        await api.deleteHost(host.id)
        await reloadData()
      },
    })
  }

  const handleSaveGroup = async (g: HostGroup) => {
    await api.saveGroup(g)
    await reloadData()
  }

  const handleDeleteGroup = async (g: HostGroup) => {
    setConfirmDialog({
      title: '确认删除分组？',
      description: (
        <>
          确定要删除分组 <span className="text-white font-semibold">{g.name}</span> 吗？（分组内的主机不会被删除）
        </>
      ),
      confirmLabel: '确认删除',
      danger: true,
      onConfirm: async () => {
        await api.deleteGroup(g.id)
        await reloadData()
      },
    })
  }

  const handleSaveSnippet = useCallback(async (sn: CommandSnippet) => {
    await api.saveSnippet(sn)
    const list = await api.listSnippets().catch(() => [])
    setSnippets(list || [])
  }, [])

  const handleDeleteSnippet = useCallback(async (id: string) => {
    await api.deleteSnippet(id)
    const list = await api.listSnippets().catch(() => [])
    setSnippets(list || [])
  }, [])

  const handleTabStatus = useCallback(
    (tabId: string, status: TerminalTab['status'], errorMessage?: string) => {
      setTabs((prev) =>
        prev.map((t) =>
          t.id === tabId &&
          (t.status !== status || t.errorMessage !== errorMessage)
            ? { ...t, status, errorMessage }
            : t,
        ),
      )
    },
    [],
  )

  const terminalGridClass = useMemo(() => {
    if (activeTabId === null) return 'hidden'
    if (splitLayout === 'split-2' && visibleTabIds.length >= 2) {
      return 'h-full w-full p-1.5 grid grid-cols-2 gap-1.5'
    }
    if (splitLayout === 'grid-4' && visibleTabIds.length >= 2) {
      return 'h-full w-full p-1.5 grid grid-cols-2 grid-rows-2 gap-1.5'
    }
    return 'h-full w-full'
  }, [activeTabId, splitLayout, visibleTabIds.length])

  const isMultiPaneActive =
    activeTabId !== null && splitLayout !== 'single' && visibleTabIds.length >= 2

  return (
    <div
      className="h-screen w-screen flex flex-col overflow-hidden bg-transparent text-zinc-100"
      onContextMenu={(e) => {
        const tag = (e.target as HTMLElement)?.tagName
        if (tag !== 'INPUT' && tag !== 'TEXTAREA') {
          e.preventDefault()
        }
      }}
    >
      {/* Full-width Main Area */}
      <div
        className={`flex-1 min-w-0 min-h-0 flex flex-col ${
          activeTabId !== null ? 'bg-transparent' : 'tms-main'
        }`}
      >
        {/* Top draggable titlebar */}
        <div className="relative z-40 wails-drag h-11 pl-[78px] pr-3 tms-topbar border-b border-white/[0.07] flex items-center gap-2 shrink-0">
          {/* Top-left 4-squares navigation menu trigger */}
          <div ref={navMenuRef} className="relative shrink-0 wails-no-drag">
            <button
              type="button"
              onClick={() => setNavMenuOpen((v) => !v)}
              title="导航菜单"
              className={`h-7 w-7 rounded-lg flex items-center justify-center transition-all ${
                navMenuOpen
                  ? 'bg-white/[0.16] text-white border border-white/[0.18]'
                  : 'text-zinc-300 hover:text-white hover:bg-white/[0.09] border border-transparent'
              }`}
            >
              <LayoutGrid className="w-4 h-4" />
            </button>

            {navMenuOpen && (
              <div
                className="absolute left-0 top-[calc(100%+8px)] w-52 rounded-2xl p-1.5 border border-white/[0.16] z-50"
                style={{
                  background: 'rgba(20, 20, 24, 0.95)',
                  backdropFilter: 'blur(32px) saturate(180%)',
                  WebkitBackdropFilter: 'blur(32px) saturate(180%)',
                  boxShadow:
                    '0 20px 50px rgba(0, 0, 0, 0.62), inset 0 1px 0 rgba(255, 255, 255, 0.16)',
                }}
              >
                <div className="space-y-0.5">
                  {NAV_ITEMS.map((item) => {
                    const active = activeTabId === null && activeNav === item.id
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setActiveNav(item.id)
                          setActiveTabId(null)
                          setNavMenuOpen(false)
                        }}
                        className={`w-full px-2.5 py-2 rounded-xl flex items-center gap-2.5 text-left transition-all ${
                          active
                            ? 'bg-white/[0.14] text-white'
                            : 'text-zinc-200/85 hover:bg-white/[0.08] hover:text-white'
                        }`}
                      >
                        <span
                          className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border ${
                            active
                              ? 'bg-white/[0.14] border-white/[0.22] text-white'
                              : 'bg-white/[0.05] border-white/[0.09] text-zinc-300'
                          }`}
                        >
                          {item.icon}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="text-[13px] font-medium leading-tight">
                            {item.label}
                          </div>
                          <div className="text-[10.5px] text-zinc-400 truncate mt-0.5">
                            {item.desc}
                          </div>
                        </div>
                        {active && (
                          <Check className="w-3.5 h-3.5 text-white/90 shrink-0" />
                        )}
                      </button>
                    )
                  })}
                </div>

                <div className="mt-1.5 pt-1.5 px-2.5 pb-0.5 border-t border-white/[0.09] flex items-center justify-between text-[10.5px] text-zinc-400/85">
                  <span className="font-medium tracking-wide text-zinc-300/85">
                    TMShell
                  </span>
                  <span className="font-mono">v1.1.0</span>
                </div>
              </div>
            )}
          </div>

          <div className="w-px h-4 bg-white/[0.10] shrink-0" />

          {/* Session tabs or active page title */}
          <div className="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {tabs.length === 0 ? (
              <span className="text-[12.5px] font-medium text-zinc-400 pl-0.5 truncate">
                {activeNav === 'hosts'
                  ? '主机管理'
                  : activeNav === 'sftp'
                    ? 'SFTP 文件传输'
                    : '应用设置'}
              </span>
            ) : (
              <>
                {tabs.map((tab) => {
                  const isFocused = activeTabId === tab.id
                  const isInSplit = isMultiPaneActive && visibleTabSet.has(tab.id)
                  return (
                    <div
                      key={tab.id}
                      onClick={() => selectTab(tab.id)}
                      onAuxClick={(e) => {
                        if (e.button === 1) {
                          e.preventDefault()
                          closeTab(tab.id)
                        }
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        setTabContextMenu({
                          x: Math.min(e.clientX, window.innerWidth - 188),
                          y: Math.min(e.clientY, window.innerHeight - 180),
                          tab,
                        })
                      }}
                      title={`${tab.title} — ${tab.subtitle}\n中键关闭 · 右键更多操作`}
                      className={`wails-no-drag group h-7 px-2.5 rounded-lg flex items-center gap-1.5 text-[12px] cursor-pointer max-w-[180px] transition-colors shrink-0 ${
                        isFocused
                          ? 'bg-white/[0.13] text-white border border-white/[0.18]'
                          : isInSplit
                            ? 'bg-[#00F5A0]/[0.08] text-zinc-100 border border-[#00F5A0]/25'
                            : 'bg-white/[0.03] text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-200 border border-transparent'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          tab.status === 'connected'
                            ? 'bg-[#30D158]'
                            : tab.status === 'connecting'
                              ? 'bg-amber-400'
                              : 'bg-red-500'
                        }`}
                      />
                      {tab.kind === 'local' ? (
                        <Terminal className="w-3 h-3 shrink-0 text-zinc-400" />
                      ) : (
                        <Server className="w-3 h-3 shrink-0 text-zinc-300" />
                      )}
                      <span className="truncate">{tab.title}</span>
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          closeTab(tab.id)
                        }}
                        className="p-0.5 rounded hover:bg-white/15 text-zinc-400 hover:text-white opacity-65 group-hover:opacity-100"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  )
                })}
                <button
                  onClick={openLocalTerminalTab}
                  title="新建本地终端 (⌘T)"
                  className="wails-no-drag h-7 w-7 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white flex items-center justify-center shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>

          {/* Right Pro Controls: Split Layout, Multi-Tab Broadcast, Quick Palette (Cmd+K) */}
          <div className="wails-no-drag flex items-center gap-1.5 shrink-0">
            {activeTabId !== null && tabs.length >= 2 && (
              <>
                {/* Broadcast Input Toggle */}
                <button
                  type="button"
                  onClick={() => setBroadcastMode((v) => !v)}
                  title={
                    broadcastMode
                      ? '关闭多终端同步广播输入'
                      : isMultiPaneActive
                        ? '开启分屏同步广播输入（一次输入同步发送到当前分屏所有终端）'
                        : `开启全标签同步广播输入（一次输入同步发送到全部 ${tabs.filter((t) => t.status === 'connected').length} 台在线终端）`
                  }
                  className={`h-7 px-2 rounded-lg border text-[11.5px] flex items-center gap-1.5 transition-all ${
                    broadcastMode
                      ? 'bg-amber-500/20 border-amber-400/40 text-amber-200 font-medium shadow-[0_0_12px_rgba(251,191,36,0.2)]'
                      : 'bg-white/[0.04] hover:bg-white/[0.09] border-white/[0.08] text-zinc-300'
                  }`}
                >
                  <Radio
                    className={`w-3.5 h-3.5 ${
                      broadcastMode ? 'text-amber-300 animate-pulse' : 'text-zinc-400'
                    }`}
                  />
                  <span className="hidden md:inline">
                    {broadcastMode
                      ? `广播 (${broadcastTargets.length})`
                      : '广播'}
                  </span>
                </button>

                {/* Split View Switcher: Single / Dual / Quad */}
                <div className="h-7 p-0.5 rounded-lg bg-white/[0.04] border border-white/[0.08] flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => setSplitLayout('single')}
                    title="单屏视图"
                    className={`h-6 w-6 rounded-md flex items-center justify-center transition-colors ${
                      splitLayout === 'single'
                        ? 'bg-white/[0.15] text-white'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    <Square className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setSplitLayout('split-2')}
                    title="左右双分屏同看"
                    className={`h-6 w-6 rounded-md flex items-center justify-center transition-colors ${
                      splitLayout === 'split-2'
                        ? 'bg-white/[0.15] text-white'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    <Columns2 className="w-3.5 h-3.5" />
                  </button>
                  {tabs.length >= 3 && (
                    <button
                      type="button"
                      onClick={() => setSplitLayout('grid-4')}
                      title="四宫格同屏监控"
                      className={`h-6 w-6 rounded-md flex items-center justify-center transition-colors ${
                        splitLayout === 'grid-4'
                          ? 'bg-white/[0.15] text-white'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      <Grid2x2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </>
            )}

            {/* Global Quick Switcher (Cmd/Ctrl + K) */}
            <button
              type="button"
              onClick={() => setQuickPaletteOpen(true)}
              title="全局快速跳转与命令面板 (⌘K)"
              className="h-7 px-2 rounded-lg bg-white/[0.04] hover:bg-white/[0.10] border border-white/[0.08] text-zinc-300 hover:text-white text-[11.5px] flex items-center gap-1.5 transition-colors"
            >
              <Search className="w-3.5 h-3.5 text-zinc-400" />
              <span className="hidden lg:inline text-zinc-400 font-mono text-[10.5px]">
                ⌘K
              </span>
            </button>
          </div>
        </div>

        {/* Workspace content */}
        <div className="flex-1 min-h-0 relative overflow-hidden">
          {activeTabId === null && activeNav === 'hosts' && (
            <HostsView
              groups={groups}
              hosts={hosts}
              onConnectHost={openSSHTab}
              onConnectHostsBatch={openSSHTabsBatch}
              onOpenSftpHost={(host) => {
                setSftpTargetHostId(host.id)
                setActiveNav('sftp')
                setActiveTabId(null)
              }}
              onOpenLocalTerminal={openLocalTerminalTab}
              onCreateHost={(defaultGroupId) =>
                setHostModal({
                  open: true,
                  mode: 'create',
                  initial: {
                    groupId: defaultGroupId,
                    port: settings.defaultSshPort,
                    username: settings.defaultSshUser,
                    keepAliveInterval: settings.keepAliveInterval,
                  },
                })
              }
              onEditHost={(host) =>
                setHostModal({ open: true, mode: 'edit', initial: host })
              }
              onDeleteHost={handleDeleteHost}
              onSaveGroup={handleSaveGroup}
              onDeleteGroup={handleDeleteGroup}
              onOpenImport={() => setImportModalOpen(true)}
            />
          )}

          {activeTabId === null && activeNav === 'sftp' && (
            <SftpPage
              hosts={hosts}
              settings={settings}
              initialHostId={sftpTargetHostId}
              onNotify={notify}
            />
          )}

          {activeTabId === null && activeNav === 'settings' && (
            <SettingsView
              settings={settings}
              saveState={autoSaveState}
              onChange={updateSettingsAutoSave}
              onReset={async () => {
                if (saveTimerRef.current !== null) {
                  window.clearTimeout(saveTimerRef.current)
                }
                const reset = await api.resetSettings()
                setSettings({ ...DEFAULT_SETTINGS, ...reset })
                setAutoSaveState('saved')
              }}
              onConfirm={setConfirmDialog}
              onNotify={notify}
            />
          )}

          {/* Single stable parent container for ALL terminals:
              Switching between Single, Split-2, and Grid-4 only toggles CSS Grid classes
              so React NEVER unmounts or reparents live SSH sessions! */}
          <div className={terminalGridClass}>
            {tabs.map((tab) => (
              <TerminalView
                key={tab.id}
                tab={tab}
                visible={visibleTabSet.has(tab.id)}
                focused={activeTabId === tab.id}
                splitMode={isMultiPaneActive}
                reconnectToken={reconnectTokens[tab.id] || 0}
                broadcastActive={broadcastMode}
                snippets={snippets}
                settings={settings}
                onFocusPane={handleFocusPane}
                onConnIdChange={handleConnIdChange}
                onBroadcastInput={handleBroadcastInput}
                onSaveSnippet={handleSaveSnippet}
                onDeleteSnippet={handleDeleteSnippet}
                onUpdateSettings={updateSettingsAutoSave}
                onStatusChange={handleTabStatus}
                onNotify={notify}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Tab Right-Click Context Menu */}
      {tabContextMenu &&
        createPortal(
          <>
            <div
              className="fixed inset-0 z-[80]"
              onClick={() => setTabContextMenu(null)}
              onContextMenu={(e) => {
                e.preventDefault()
                setTabContextMenu(null)
              }}
            />
            <div
              className="fixed z-[85] w-44 py-1.5 rounded-xl border border-white/15 text-[12px] text-zinc-100"
              style={{
                left: Math.max(8, tabContextMenu.x),
                top: Math.max(8, tabContextMenu.y),
                background: 'rgba(20, 20, 26, 0.95)',
                backdropFilter: 'blur(30px) saturate(180%)',
                WebkitBackdropFilter: 'blur(30px) saturate(180%)',
                boxShadow: '0 18px 44px rgba(0, 0, 0, 0.6)',
              }}
            >
              <button
                type="button"
                onClick={() => {
                  const target = tabContextMenu.tab
                  setTabContextMenu(null)
                  duplicateTab(target)
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-white/10 flex items-center gap-2"
              >
                <Copy className="w-3.5 h-3.5 text-zinc-400" />
                <span>复制此会话标签</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = tabContextMenu.tab
                  setTabContextMenu(null)
                  triggerReconnectTab(target.id)
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-white/10 flex items-center gap-2"
              >
                <RefreshCw className="w-3.5 h-3.5 text-zinc-400" />
                <span>重新连接</span>
              </button>
              <div className="my-1 border-t border-white/10" />
              <button
                type="button"
                onClick={() => {
                  const targetId = tabContextMenu.tab.id
                  setTabContextMenu(null)
                  closeTab(targetId)
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-white/10 flex items-center gap-2"
              >
                <X className="w-3.5 h-3.5 text-zinc-400" />
                <span>关闭当前标签</span>
              </button>
              {tabs.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    const keepId = tabContextMenu.tab.id
                    setTabContextMenu(null)
                    tabs.forEach((t) => {
                      if (t.id !== keepId) delete connIdMapRef.current[t.id]
                    })
                    setTabs((prev) => prev.filter((t) => t.id === keepId))
                    setActiveTabId(keepId)
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-white/10 flex items-center gap-2"
                >
                  <Trash2 className="w-3.5 h-3.5 text-zinc-400" />
                  <span>关闭其他标签</span>
                </button>
              )}
              {tabs.some(
                (t) => t.status === 'disconnected' || t.status === 'error',
              ) && (
                <button
                  type="button"
                  onClick={() => {
                    setTabContextMenu(null)
                    setTabs((prev) => {
                      const alive = prev.filter(
                        (t) =>
                          t.status !== 'disconnected' && t.status !== 'error',
                      )
                      prev.forEach((t) => {
                        if (
                          t.status === 'disconnected' ||
                          t.status === 'error'
                        ) {
                          delete connIdMapRef.current[t.id]
                        }
                      })
                      if (
                        activeTabId &&
                        !alive.some((t) => t.id === activeTabId)
                      ) {
                        setActiveTabId(alive[0]?.id ?? null)
                      }
                      return alive
                    })
                  }}
                  className="w-full px-3 py-1.5 text-left text-rose-300 hover:bg-rose-500/15 flex items-center gap-2"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>关闭已断开标签</span>
                </button>
              )}
            </div>
          </>,
          document.body,
        )}

      {/* Cmd/Ctrl + K Global Quick Switcher */}
      <QuickPaletteModal
        open={quickPaletteOpen}
        tabs={tabs}
        hosts={hosts}
        snippets={snippets}
        activeTabId={activeTabId}
        onClose={() => setQuickPaletteOpen(false)}
        onSelectTab={selectTab}
        onConnectHost={openSSHTab}
        onOpenLocalTerminal={openLocalTerminalTab}
        onNavigateSection={(sec) => {
          setActiveNav(sec)
          setActiveTabId(null)
        }}
        onRunSnippetOnActive={handleRunSnippetOnActive}
      />

      {/* Host Create / Edit Modal */}
      {hostModal.open && (
        <HostModal
          mode={hostModal.mode}
          initial={hostModal.initial}
          groups={groups}
          onClose={() => setHostModal({ open: false, mode: 'create' })}
          onSave={handleSaveHost}
        />
      )}

      {/* ~/.ssh/config Import Modal */}
      {importModalOpen && (
        <ImportModal
          groups={groups}
          onClose={() => setImportModalOpen(false)}
          onImported={() => {
            reloadData()
          }}
        />
      )}

      {/* Custom macOS Glass Confirmation Modal */}
      <ConfirmModal
        dialog={confirmDialog}
        onClosed={() => setConfirmDialog(null)}
      />

      {/* Toast */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl border shadow-2xl text-[13px] ${
            toast.type === 'error'
              ? 'bg-red-950/90 border-red-500/40 text-red-200'
              : 'border-white/15 text-zinc-100'
          }`}
          style={
            toast.type === 'error'
              ? undefined
              : {
                  background: 'rgba(20, 20, 24, 0.30)',
                  backdropFilter: 'blur(32px) saturate(180%)',
                  WebkitBackdropFilter: 'blur(32px) saturate(180%)',
                }
          }
        >
          {toast.msg}
        </div>
      )}
    </div>
  )
}
