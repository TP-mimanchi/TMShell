import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  Check,
  FolderOpen,
  LayoutGrid,
  Plus,
  Server,
  Settings,
  Terminal,
  X,
} from 'lucide-react'
import {
  AppSettings,
  DEFAULT_SETTINGS,
  HostConfig,
  HostGroup,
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

export default function App() {
  const [activeNav, setActiveNav] = useState<NavSection>('hosts')
  const [activeTabId, setActiveTabId] = useState<string | null>(null)
  const [navMenuOpen, setNavMenuOpen] = useState(false)
  const [sftpTargetHostId, setSftpTargetHostId] = useState<string | undefined>()

  const [groups, setGroups] = useState<HostGroup[]>([])
  const [hosts, setHosts] = useState<HostConfig[]>([])
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS)
  const [tabs, setTabs] = useState<TerminalTab[]>([])
  const [autoSaveState, setAutoSaveState] = useState<'idle' | 'saving' | 'saved'>('idle')
  const saveTimerRef = useRef<number | null>(null)
  const navMenuRef = useRef<HTMLDivElement>(null)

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
    setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev))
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
    mode: 'create' | 'edit' | 'quick'
    initial?: Partial<HostConfig>
  }>({ open: false, mode: 'create' })
  const [importModalOpen, setImportModalOpen] = useState(false)
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogOptions | null>(null)

  const reloadData = useCallback(async () => {
    try {
      const [g, h, s] = await Promise.all([
        api.listGroups(),
        api.listHosts(),
        api.getSettings(),
      ])
      setGroups(g || [])
      setHosts(h || [])
      if (s) setSettings({ ...DEFAULT_SETTINGS, ...s })
    } catch (err) {
      console.error('Failed to load TMShell data:', err)
    }
  }, [])

  useEffect(() => {
    reloadData()
  }, [reloadData])

  const openSSHTab = (host: HostConfig) => {
    const id = `ssh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    const tab: TerminalTab = {
      id,
      kind: 'ssh',
      title: host.name || host.host,
      subtitle: `${host.username}@${host.host}:${host.port}`,
      hostId: host.id || undefined,
      quickConfig: host.id ? undefined : host,
      status: 'connecting',
    }
    setTabs((prev) => [...prev, tab])
    setActiveTabId(id)
  }

  const openLocalTerminalTab = () => {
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
  }

  const closeTab = (tabId: string) => {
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
  }

  const handleSaveHost = async (cfg: HostConfig) => {
    if (hostModal.mode === 'quick') {
      openSSHTab(cfg)
      return
    }
    await api.saveHost(cfg)
    await reloadData()
    notify(hostModal.mode === 'edit' ? '主机配置已更新' : '已添加新主机')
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

  const handleTabStatus = useCallback(
    (tabId: string, status: TerminalTab['status'], errorMessage?: string) => {
      setTabs((prev) =>
        prev.map((t) => (t.id === tabId ? { ...t, status, errorMessage } : t)),
      )
    },
    [],
  )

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
      {/* Full-width Main Area (Sidebar removed) */}
      <div
        className={`flex-1 min-w-0 min-h-0 flex flex-col ${
          activeTabId !== null ? 'bg-transparent' : 'tms-main'
        }`}
      >
        {/* Top draggable titlebar: macOS traffic lights space + 4-squares nav menu + session tabs */}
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

            {/* 95% Opacity Monochrome Frosted Glass Navigation Card */}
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
                  <span className="font-mono">v1.0.0</span>
                </div>
              </div>
            )}
          </div>

          <div className="w-px h-4 bg-white/[0.10] shrink-0" />

          {/* Session tabs or active page title */}
          <div className="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto">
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
                  const isActive = activeTabId === tab.id
                  return (
                    <div
                      key={tab.id}
                      onClick={() => setActiveTabId(tab.id)}
                      className={`wails-no-drag group h-7 px-2.5 rounded-lg flex items-center gap-2 text-[12px] cursor-pointer max-w-[190px] transition-colors shrink-0 ${
                        isActive
                          ? 'bg-white/[0.12] text-white border border-white/[0.16]'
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
                        className="p-0.5 rounded hover:bg-white/15 text-zinc-400 hover:text-white opacity-70 group-hover:opacity-100"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  )
                })}
                <button
                  onClick={openLocalTerminalTab}
                  title="新建本地终端"
                  className="wails-no-drag h-7 w-7 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white flex items-center justify-center shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Workspace content */}
        <div className="flex-1 min-h-0 relative overflow-hidden">
          {activeTabId === null && activeNav === 'hosts' && (
            <HostsView
              groups={groups}
              hosts={hosts}
              onConnectHost={openSSHTab}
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

          {/* Keep all open terminals alive in the DOM so switching tabs never drops sessions */}
          {tabs.map((tab) => (
            <TerminalView
              key={tab.id}
              tab={tab}
              active={activeTabId === tab.id}
              settings={settings}
              onUpdateSettings={updateSettingsAutoSave}
              onStatusChange={handleTabStatus}
              onNotify={notify}
            />
          ))}
        </div>
      </div>

      {/* Host Create / Edit / Quick Connect Modal */}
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
          onImported={(count) => {
            reloadData()
            notify(`成功导入 ${count} 台 SSH 主机`)
          }}
        />
      )}

      {/* Custom macOS Glass Confirmation Modal (replaces WKWebView-blocked window.confirm) */}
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
