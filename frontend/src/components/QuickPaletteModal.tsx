import React, { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Code2,
  CornerDownLeft,
  FolderOpen,
  Plus,
  Search,
  Server,
  Settings,
  Terminal,
} from 'lucide-react'
import { CommandSnippet, HostConfig, TerminalTab } from '../types'

interface QuickPaletteModalProps {
  open: boolean
  tabs: TerminalTab[]
  hosts: HostConfig[]
  snippets: CommandSnippet[]
  activeTabId: string | null
  onClose: () => void
  onSelectTab: (tabId: string) => void
  onConnectHost: (host: HostConfig) => void
  onOpenLocalTerminal: () => void
  onNavigateSection: (section: 'hosts' | 'sftp' | 'settings') => void
  onRunSnippetOnActive: (cmd: string, autoEnter: boolean) => void
}

interface PaletteItem {
  id: string
  group: string
  title: string
  subtitle: string
  badge?: string
  badgeColor?: string
  icon: React.ReactNode
  action: () => void
}

export const QuickPaletteModal: React.FC<QuickPaletteModalProps> = ({
  open,
  tabs,
  hosts,
  snippets,
  activeTabId,
  onClose,
  onSelectTab,
  onConnectHost,
  onOpenLocalTerminal,
  onNavigateSection,
  onRunSnippetOnActive,
}) => {
  const [query, setQuery] = useState('')
  const [selectedIdx, setSelectedIdx] = useState(0)

  useEffect(() => {
    if (open) {
      setQuery('')
      setSelectedIdx(0)
    }
  }, [open])

  const allItems = useMemo<PaletteItem[]>(() => {
    const items: PaletteItem[] = []

    // 1. Open terminal tabs (instant jump when 10+ tabs are open)
    tabs.forEach((t, idx) => {
      items.push({
        id: `tab:${t.id}`,
        group: '已打开会话',
        title: t.title,
        subtitle: t.subtitle,
        badge:
          t.id === activeTabId
            ? '当前会话'
            : idx < 9
              ? `⌘${idx + 1}`
              : t.status === 'connected'
                ? '在线'
                : '断开',
        badgeColor:
          t.id === activeTabId
            ? 'text-[#00F5A0] bg-[#00F5A0]/15'
            : 'text-zinc-300 bg-white/[0.08]',
        icon:
          t.kind === 'local' ? (
            <Terminal className="w-4 h-4 text-emerald-400" />
          ) : (
            <Server className="w-4 h-4 text-sky-400" />
          ),
        action: () => onSelectTab(t.id),
      })
    })

    // 2. Saved SSH hosts (connect new tab)
    hosts.forEach((h) => {
      items.push({
        id: `host:${h.id}`,
        group: '新建 SSH 连接',
        title: h.name,
        subtitle: `${h.username}@${h.host}:${h.port}`,
        badge: '连接 SSH',
        badgeColor: 'text-sky-300 bg-sky-500/15',
        icon: <Plus className="w-4 h-4 text-zinc-300" />,
        action: () => onConnectHost(h),
      })
    })

    // 3. Snippets (if an active terminal is open)
    if (activeTabId) {
      snippets.forEach((sn) => {
        items.push({
          id: `snip:${sn.id}`,
          group: '发送快捷命令',
          title: sn.title,
          subtitle: sn.command,
          badge: sn.category,
          badgeColor: 'text-purple-300 bg-purple-500/15',
          icon: <Code2 className="w-4 h-4 text-purple-400" />,
          action: () => onRunSnippetOnActive(sn.command, sn.autoEnter),
        })
      })
    }

    // 4. Quick actions
    items.push(
      {
        id: 'act:local',
        group: '快捷操作',
        title: '新建本地终端',
        subtitle: '打开本机交互式 Shell 标签页',
        badge: '⌘T',
        badgeColor: 'text-zinc-400 bg-white/[0.06]',
        icon: <Terminal className="w-4 h-4 text-zinc-200" />,
        action: () => onOpenLocalTerminal(),
      },
      {
        id: 'act:hosts',
        group: '快捷操作',
        title: '前往主机管理',
        subtitle: '管理分组、筛选与批量导入 SSH 主机',
        icon: <Server className="w-4 h-4 text-zinc-200" />,
        action: () => onNavigateSection('hosts'),
      },
      {
        id: 'act:sftp',
        group: '快捷操作',
        title: '前往双栏 SFTP 互传',
        subtitle: '左右双服务器文件管理与流式互传',
        icon: <FolderOpen className="w-4 h-4 text-zinc-200" />,
        action: () => onNavigateSection('sftp'),
      },
      {
        id: 'act:settings',
        group: '快捷操作',
        title: '前往应用设置',
        subtitle: '调整终端 WebGL 渲染、毛玻璃与配色',
        icon: <Settings className="w-4 h-4 text-zinc-200" />,
        action: () => onNavigateSection('settings'),
      },
    )

    return items
  }, [
    tabs,
    hosts,
    snippets,
    activeTabId,
    onSelectTab,
    onConnectHost,
    onOpenLocalTerminal,
    onNavigateSection,
    onRunSnippetOnActive,
  ])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return allItems
    return allItems.filter(
      (it) =>
        it.title.toLowerCase().includes(q) ||
        it.subtitle.toLowerCase().includes(q) ||
        it.group.toLowerCase().includes(q),
    )
  }, [allItems, query])

  useEffect(() => {
    setSelectedIdx(0)
  }, [query])

  if (!open) return null

  const executeItem = (item?: PaletteItem) => {
    if (!item) return
    onClose()
    item.action()
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-start justify-center pt-[13vh] px-4"
      style={{
        backgroundColor: 'rgba(0, 0, 0, 0.52)',
        backdropFilter: 'blur(6px)',
        WebkitBackdropFilter: 'blur(6px)',
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="w-full max-w-[540px] rounded-2xl border border-white/[0.18] overflow-hidden text-zinc-100"
        style={{
          background: 'rgba(18, 20, 26, 0.94)',
          backdropFilter: 'blur(36px) saturate(180%)',
          WebkitBackdropFilter: 'blur(36px) saturate(180%)',
          boxShadow:
            '0 28px 70px rgba(0, 0, 0, 0.72), inset 0 1px 0 rgba(255, 255, 255, 0.16)',
        }}
      >
        <div className="h-12 px-4 border-b border-white/[0.09] flex items-center gap-3">
          <Search className="w-4 h-4 text-[#00F5A0] shrink-0" />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault()
                onClose()
              } else if (e.key === 'ArrowDown') {
                e.preventDefault()
                setSelectedIdx((i) =>
                  filtered.length > 0 ? (i + 1) % filtered.length : 0,
                )
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setSelectedIdx((i) =>
                  filtered.length > 0
                    ? (i - 1 + filtered.length) % filtered.length
                    : 0,
                )
              } else if (e.key === 'Enter') {
                e.preventDefault()
                executeItem(filtered[selectedIdx])
              }
            }}
            placeholder="跳转已打开标签页、快速连接 SSH 主机、执行命令片段..."
            className="flex-1 bg-transparent text-[13.5px] text-white placeholder:text-zinc-500 focus:outline-none"
          />
          <kbd className="px-1.5 py-0.5 rounded bg-white/[0.08] border border-white/10 text-[10.5px] font-mono text-zinc-400">
            ESC
          </kbd>
        </div>

        <div className="max-h-[360px] overflow-y-auto p-2 space-y-0.5">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-[12.5px] text-zinc-500">
              没有匹配到会话、主机或命令片段
            </div>
          ) : (
            filtered.map((item, idx) => {
              const active = idx === selectedIdx
              const prevGroup = idx > 0 ? filtered[idx - 1].group : ''
              return (
                <React.Fragment key={item.id}>
                  {item.group !== prevGroup && (
                    <div className="px-2.5 pt-2 pb-1 text-[10.5px] font-semibold tracking-wider text-zinc-500 uppercase">
                      {item.group}
                    </div>
                  )}
                  <button
                    type="button"
                    onMouseEnter={() => setSelectedIdx(idx)}
                    onClick={() => executeItem(item)}
                    className={`w-full px-3 py-2 rounded-xl flex items-center gap-3 text-left transition-colors ${
                      active ? 'bg-white/[0.12] text-white' : 'text-zinc-300'
                    }`}
                  >
                    <div className="w-7 h-7 rounded-lg bg-white/[0.06] border border-white/[0.08] flex items-center justify-center shrink-0">
                      {item.icon}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-medium truncate">
                        {item.title}
                      </div>
                      <div className="text-[11px] font-mono text-zinc-400 truncate">
                        {item.subtitle}
                      </div>
                    </div>
                    {item.badge && (
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10.5px] font-medium shrink-0 ${
                          item.badgeColor || 'bg-white/10 text-zinc-300'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                    {active && (
                      <CornerDownLeft className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                    )}
                  </button>
                </React.Fragment>
              )
            })
          )}
        </div>

        <div className="px-4 py-2 border-t border-white/[0.08] bg-black/30 flex items-center justify-between text-[11px] text-zinc-500">
          <span>↑↓ 选择 · Enter 立即执行</span>
          <span>共 {tabs.length} 个活动会话 · {hosts.length} 台主机</span>
        </div>
      </div>
    </div>,
    document.body,
  )
}
