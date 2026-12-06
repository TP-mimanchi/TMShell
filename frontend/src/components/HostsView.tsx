import React, { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Activity,
  ArrowUpDown,
  Download,
  Edit3,
  FolderOpen,
  Layers,
  LayoutGrid,
  List,
  Loader2,
  Plus,
  Search,
  Terminal,
  Trash2,
  X,
} from 'lucide-react'
import {
  COLOR_TAGS,
  ColorTag,
  HostConfig,
  HostGroup,
  HostPingResult,
} from '../types'
import { api } from '../api'
import {
  AllHostsMatrixIcon,
  GroupClusterIcon,
  HostRackIcon,
} from './PremiumIcons'
import { ParticleDissolve } from './ParticleDissolve'

interface HostsViewProps {
  groups: HostGroup[]
  hosts: HostConfig[]
  onConnectHost: (host: HostConfig) => void
  onConnectHostsBatch?: (hosts: HostConfig[]) => void
  onOpenSftpHost: (host: HostConfig) => void
  onOpenLocalTerminal: () => void
  onCreateHost: (defaultGroupId: string) => void
  onEditHost: (host: HostConfig) => void
  onDeleteHost: (host: HostConfig) => void
  onSaveGroup: (g: HostGroup) => Promise<void>
  onDeleteGroup: (g: HostGroup) => Promise<void>
  onOpenImport: () => void
}

export const HostsView: React.FC<HostsViewProps> = ({
  groups,
  hosts,
  onConnectHost,
  onConnectHostsBatch,
  onOpenSftpHost,
  onOpenLocalTerminal,
  onCreateHost,
  onEditHost,
  onDeleteHost,
  onSaveGroup,
  onDeleteGroup,
  onOpenImport,
}) => {
  const [selectedGroupId, setSelectedGroupId] = useState<string>('all')
  const [selectedColor, setSelectedColor] = useState<ColorTag | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [groupSortAsc, setGroupSortAsc] = useState(true)
  const [hostSortAsc, setHostSortAsc] = useState(true)
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list')

  // TCP Ping Latency states
  const [pingMap, setPingMap] = useState<Record<string, HostPingResult>>({})
  const [pingingAll, setPingingAll] = useState(false)
  const [pingingIds, setPingingIds] = useState<Record<string, boolean>>({})

  // Inline new/rename group modal state
  const [groupModalOpen, setGroupModalOpen] = useState(false)
  const [groupModalDissolving, setGroupModalDissolving] = useState(false)
  const [editingGroup, setEditingGroup] = useState<HostGroup | null>(null)
  const [groupNameInput, setGroupNameInput] = useState('')

  useEffect(() => {
    if (!groupModalOpen || groupModalDissolving) return
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setGroupModalDissolving(true)
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [groupModalOpen, groupModalDissolving])

  useEffect(() => {
    if (
      selectedGroupId !== 'all' &&
      !groups.some((g) => g.id === selectedGroupId)
    ) {
      setSelectedGroupId('all')
    }
  }, [groups, selectedGroupId])

  const sortedGroups = useMemo(() => {
    const arr = [...groups]
    arr.sort((a, b) =>
      groupSortAsc
        ? a.name.localeCompare(b.name)
        : b.name.localeCompare(a.name),
    )
    return arr
  }, [groups, groupSortAsc])

  const groupCounts = useMemo(() => {
    const map: Record<string, number> = {}
    for (const h of hosts) {
      if (h.groupId) {
        map[h.groupId] = (map[h.groupId] || 0) + 1
      }
    }
    return map
  }, [hosts])

  const filteredHosts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    const arr = hosts.filter((h) => {
      if (selectedGroupId !== 'all' && h.groupId !== selectedGroupId) {
        return false
      }
      if (selectedColor && h.colorTag !== selectedColor) {
        return false
      }
      if (q) {
        const hay = `${h.name} ${h.host} ${h.username} ${h.port}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
    arr.sort((a, b) =>
      hostSortAsc
        ? a.name.localeCompare(b.name)
        : b.name.localeCompare(a.name),
    )
    return arr
  }, [hosts, selectedGroupId, selectedColor, searchQuery, hostSortAsc])

  const handlePingSingle = useCallback(async (hostId: string) => {
    setPingingIds((prev) => ({ ...prev, [hostId]: true }))
    try {
      const res = await api.pingHost(hostId)
      setPingMap((prev) => ({ ...prev, [hostId]: res }))
    } catch {
      // ignore
    } finally {
      setPingingIds((prev) => ({ ...prev, [hostId]: false }))
    }
  }, [])

  const handlePingFiltered = useCallback(async () => {
    if (pingingAll || filteredHosts.length === 0) return
    setPingingAll(true)
    try {
      const ids = filteredHosts.map((h) => h.id)
      const results = await api.pingHosts(ids)
      const next: Record<string, HostPingResult> = {}
      for (const r of results || []) {
        next[r.hostId] = r
      }
      setPingMap((prev) => ({ ...prev, ...next }))
    } catch {
      // ignore
    } finally {
      setPingingAll(false)
    }
  }, [pingingAll, filteredHosts])

  const handleGroupSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (groupModalDissolving) return
    const name = groupNameInput.trim()
    if (!name) return
    await onSaveGroup({
      id: editingGroup?.id ?? '',
      name,
      sortOrder: editingGroup?.sortOrder ?? groups.length,
      createdAt: editingGroup?.createdAt ?? 0,
    })
    setGroupModalDissolving(true)
  }

  const getTagHex = (tag: ColorTag) =>
    COLOR_TAGS.find((c) => c.id === tag)?.hex ?? ''

  const renderPingBadge = (h: HostConfig) => {
    const busy = pingingAll || pingingIds[h.id]
    const info = pingMap[h.id]
    if (busy) {
      return (
        <span className="px-1.5 py-0.5 rounded-md bg-white/[0.06] border border-white/10 text-[10px] text-zinc-400 flex items-center gap-1 shrink-0">
          <Loader2 className="w-2.5 h-2.5 animate-spin" />
          <span>测速</span>
        </span>
      )
    }
    if (!info) return null
    if (!info.reachable) {
      return (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            handlePingSingle(h.id)
          }}
          title={`连接超时 (${info.error || '不可达'})，点击重测`}
          className="px-1.5 py-0.5 rounded-md bg-rose-500/15 border border-rose-400/25 text-[10px] font-mono text-rose-300 shrink-0"
        >
          离线
        </button>
      )
    }
    const cls =
      info.latencyMs < 60
        ? 'bg-[#00F5A0]/12 border-[#00F5A0]/25 text-[#00F5A0]'
        : info.latencyMs < 160
          ? 'bg-amber-500/15 border-amber-400/25 text-amber-300'
          : 'bg-rose-500/15 border-rose-400/25 text-rose-300'
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          handlePingSingle(h.id)
        }}
        title={`TCP 握手延迟 ${info.latencyMs} ms（点击重新测速）`}
        className={`px-1.5 py-0.5 rounded-md border text-[10px] font-mono leading-none shrink-0 ${cls}`}
      >
        {info.latencyMs}ms
      </button>
    )
  }

  return (
    <div className="h-full flex flex-col bg-transparent text-zinc-100">
      {/* Action toolbar + Search + 7 color tag filter dots */}
      <div className="px-4 pt-3.5 pb-3 flex items-center justify-between gap-3 border-b border-white/[0.06] flex-wrap">
        <div className="flex items-center gap-2">
          <button
            onClick={onOpenImport}
            className="h-8 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.10] text-[12.5px] text-zinc-200 flex items-center gap-1.5 transition-colors"
          >
            <Download className="w-3.5 h-3.5 text-zinc-400" />
            <span>导入</span>
          </button>
          <button
            onClick={onOpenLocalTerminal}
            className="h-8 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.10] text-[12.5px] text-zinc-200 flex items-center gap-1.5 transition-colors"
          >
            <Terminal className="w-3.5 h-3.5 text-zinc-400" />
            <span>本地终端</span>
          </button>
          <button
            onClick={() =>
              onCreateHost(selectedGroupId === 'all' ? '' : selectedGroupId)
            }
            className="h-8 px-3 rounded-lg bg-white/[0.11] hover:bg-white/[0.18] border border-white/[0.16] text-[12.5px] text-white font-medium flex items-center gap-1.5 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>新建 SSH</span>
          </button>
        </div>

        {/* Instant Search + Color tag filter dots */}
        <div className="flex items-center gap-3">
          <div className="h-8 w-52 sm:w-60 px-2.5 rounded-lg bg-black/35 border border-white/[0.10] focus-within:border-white/30 flex items-center gap-1.5 transition-colors">
            <Search className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜索名称 / IP / 用户名..."
              className="flex-1 min-w-0 bg-transparent text-[12px] text-white placeholder:text-zinc-500 focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="text-zinc-400 hover:text-white"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {selectedColor && (
              <button
                onClick={() => setSelectedColor(null)}
                className="text-[11px] text-zinc-300 hover:text-white px-2 py-0.5 rounded-md bg-white/[0.08] hover:bg-white/[0.14] transition-colors mr-1"
              >
                全部
              </button>
            )}
            {COLOR_TAGS.map((tag) => {
              const active = selectedColor === tag.id
              return (
                <button
                  key={tag.id}
                  onClick={() => setSelectedColor(active ? null : tag.id)}
                  title={`按${tag.label}色标签筛选`}
                  className={`w-3.5 h-3.5 rounded-full transition-transform ${
                    active
                      ? 'scale-125 ring-2 ring-white ring-offset-2 ring-offset-black'
                      : 'opacity-85 hover:opacity-100 hover:scale-110'
                  }`}
                  style={{ backgroundColor: tag.hex }}
                />
              )
            })}
          </div>
        </div>
      </div>

      {/* Main split content: Groups (left) + Hosts (right) */}
      <div className="flex-1 min-h-0 flex">
        {/* Groups Column */}
        <div className="w-[238px] shrink-0 border-r border-white/[0.07] flex flex-col px-3.5 py-3">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[13px] font-semibold text-zinc-200">
              分组 ({groups.length})
            </span>
            <div className="flex items-center gap-1">
              <button
                onClick={() => setGroupSortAsc((v) => !v)}
                title="排序分组"
                className="w-7 h-7 rounded-md bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.10] flex items-center justify-center text-zinc-300 transition-colors"
              >
                <ArrowUpDown className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => {
                  setEditingGroup(null)
                  setGroupNameInput('')
                  setGroupModalOpen(true)
                }}
                title="新建分组"
                className="w-7 h-7 rounded-md bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.10] flex items-center justify-center text-zinc-300 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto space-y-1.5 pr-0.5">
            <button
              onClick={() => setSelectedGroupId('all')}
              className={`w-full px-3 py-2.5 rounded-xl flex items-center gap-3 text-left transition-colors ${
                selectedGroupId === 'all'
                  ? 'bg-[rgba(48,48,54,0.30)] text-white backdrop-blur-md'
                  : 'bg-transparent hover:bg-[rgba(48,48,54,0.18)] text-zinc-300 hover:text-white'
              }`}
            >
              <AllHostsMatrixIcon
                active={selectedGroupId === 'all'}
                className="w-8 h-8 shrink-0 drop-shadow-[0_2px_6px_rgba(0,0,0,0.45)]"
              />
              <div className="min-w-0 flex-1">
                <div className="text-[13.5px] font-medium truncate">
                  全部主机
                </div>
              </div>
              <span className="text-[11px] text-zinc-400 font-mono">
                {hosts.length}
              </span>
            </button>

            {sortedGroups.map((g) => {
              const active = selectedGroupId === g.id
              const count = groupCounts[g.id] || 0
              return (
                <div
                  key={g.id}
                  onClick={() => setSelectedGroupId(g.id)}
                  className={`group w-full px-3 py-2.5 rounded-xl flex items-center gap-3 cursor-pointer transition-colors ${
                    active
                      ? 'bg-[rgba(48,48,54,0.30)] text-white backdrop-blur-md'
                      : 'bg-transparent hover:bg-[rgba(48,48,54,0.18)] text-zinc-300 hover:text-white'
                  }`}
                >
                  <GroupClusterIcon
                    active={active}
                    className="w-8 h-8 shrink-0 drop-shadow-[0_2px_6px_rgba(0,0,0,0.45)]"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-medium truncate">
                      {g.name}
                    </div>
                  </div>
                  <span className="text-[11px] text-zinc-400 font-mono group-hover:hidden">
                    {count}
                  </span>
                  <div className="hidden group-hover:flex items-center gap-1">
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        setEditingGroup(g)
                        setGroupNameInput(g.name)
                        setGroupModalOpen(true)
                      }}
                      title="重命名"
                      className="p-1 rounded hover:bg-white/10 text-zinc-400 hover:text-white"
                    >
                      <Edit3 className="w-3 h-3" />
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        onDeleteGroup(g)
                      }}
                      title="删除分组"
                      className="p-1 rounded hover:bg-red-500/20 text-zinc-400 hover:text-red-400"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {/* Hosts Column */}
        <div className="flex-1 min-w-0 flex flex-col px-5 py-3">
          <div className="flex items-center justify-between mb-3 gap-2">
            <span className="text-[13px] font-semibold text-zinc-200">
              主机 ({filteredHosts.length})
            </span>
            <div className="flex items-center gap-1.5">
              {filteredHosts.length >= 2 &&
                filteredHosts.length <= 24 &&
                onConnectHostsBatch && (
                  <button
                    onClick={() => onConnectHostsBatch(filteredHosts)}
                    title={`一键并发打开当前列表全部 ${filteredHosts.length} 台 SSH 会话`}
                    className="h-7 px-2.5 rounded-md bg-white/[0.06] hover:bg-white/[0.13] border border-white/[0.10] text-[11.5px] text-zinc-200 flex items-center gap-1.5 transition-colors"
                  >
                    <Layers className="w-3.5 h-3.5 text-sky-400" />
                    <span>批量连接 ({filteredHosts.length})</span>
                  </button>
                )}
              {filteredHosts.length > 0 && (
                <button
                  onClick={handlePingFiltered}
                  disabled={pingingAll}
                  title="并发检测当前列表全部主机的 TCP 延迟"
                  className="h-7 px-2.5 rounded-md bg-white/[0.06] hover:bg-white/[0.13] border border-white/[0.10] disabled:opacity-50 text-[11.5px] text-zinc-200 flex items-center gap-1.5 transition-colors"
                >
                  {pingingAll ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00F5A0]" />
                  ) : (
                    <Activity className="w-3.5 h-3.5 text-[#00F5A0]" />
                  )}
                  <span>测速</span>
                </button>
              )}
              <button
                onClick={() => setHostSortAsc((v) => !v)}
                title="排序主机"
                className="w-7 h-7 rounded-md bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.10] flex items-center justify-center text-zinc-300 transition-colors"
              >
                <ArrowUpDown className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() =>
                  setViewMode((v) => (v === 'list' ? 'grid' : 'list'))
                }
                title={viewMode === 'list' ? '切换网格视图' : '切换列表视图'}
                className="w-7 h-7 rounded-md bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.10] flex items-center justify-center text-zinc-300 transition-colors"
              >
                {viewMode === 'list' ? (
                  <LayoutGrid className="w-3.5 h-3.5" />
                ) : (
                  <List className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>

          {filteredHosts.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-zinc-500 gap-3">
              <HostRackIcon className="w-12 h-12 opacity-80 drop-shadow-[0_6px_16px_rgba(0,0,0,0.45)]" />
              <p className="text-[13px] text-zinc-400">
                {hosts.length === 0
                  ? '暂无主机，点击「新建 SSH」或「导入」快速开始'
                  : '当前筛选或搜索条件下没有匹配的主机'}
              </p>
              <div className="flex items-center gap-2">
                <button
                  onClick={() =>
                    onCreateHost(selectedGroupId === 'all' ? '' : selectedGroupId)
                  }
                  className="px-3.5 py-1.5 rounded-lg bg-white/[0.14] hover:bg-white/[0.22] border border-white/[0.18] text-white text-[12.5px] font-medium transition-colors"
                >
                  + 新建 SSH 主机
                </button>
                <button
                  onClick={onOpenImport}
                  className="px-3.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-zinc-200 text-[12.5px] transition-colors"
                >
                  导入 ~/.ssh/config
                </button>
              </div>
            </div>
          ) : (
            <div
              className={
                viewMode === 'grid'
                  ? 'grid grid-cols-2 xl:grid-cols-3 gap-2.5 overflow-y-auto pr-1 pb-4'
                  : 'flex flex-col gap-1.5 overflow-y-auto pr-1 pb-4'
              }
            >
              {filteredHosts.map((h) => {
                const tagHex = getTagHex(h.colorTag)
                return (
                  <div
                    key={h.id}
                    onDoubleClick={() => onConnectHost(h)}
                    className="group px-3 py-2.5 rounded-xl bg-transparent hover:bg-[rgba(48,48,54,0.26)] border border-transparent hover:border-white/[0.08] flex items-center gap-3.5 cursor-pointer transition-all"
                  >
                    <div className="relative w-10 h-10 shrink-0">
                      <HostRackIcon className="w-10 h-10 drop-shadow-[0_4px_10px_rgba(0,0,0,0.5)] group-hover:scale-[1.03] transition-transform" />
                      {tagHex && (
                        <span
                          className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-black/80"
                          style={{ backgroundColor: tagHex }}
                        />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-[14px] font-medium text-zinc-100 truncate">
                          {h.name}
                        </span>
                        <span className="px-1.5 py-0.5 rounded-md bg-white/[0.09] border border-white/[0.14] text-[10px] font-semibold text-zinc-200 tracking-wider leading-none shrink-0">
                          SSH
                        </span>
                        {renderPingBadge(h)}
                      </div>
                      <div className="text-[12px] text-zinc-400 truncate mt-0.5 font-mono">
                        {h.username}@{h.host}:{h.port}
                      </div>
                    </div>

                    {/* Hover quick actions */}
                    <div className="invisible group-hover:visible shrink-0 flex items-center gap-1">
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          onConnectHost(h)
                        }}
                        title="连接终端"
                        className="px-2.5 py-1 rounded-md bg-white/[0.14] hover:bg-white/[0.24] border border-white/[0.16] text-white text-[12px] font-medium transition-colors"
                      >
                        连接
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          onOpenSftpHost(h)
                        }}
                        title="打开 SFTP"
                        className="p-1.5 rounded-md hover:bg-white/10 text-zinc-400 hover:text-white"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          onEditHost(h)
                        }}
                        title="编辑主机"
                        className="p-1.5 rounded-md hover:bg-white/10 text-zinc-400 hover:text-white"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          onDeleteHost(h)
                        }}
                        title="删除主机"
                        className="p-1.5 rounded-md hover:bg-red-500/20 text-zinc-400 hover:text-red-400"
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
      </div>

      {/* Group Create/Rename Modal */}
      {groupModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{
            backgroundColor: groupModalDissolving
              ? 'rgba(0, 0, 0, 0)'
              : 'rgba(0, 0, 0, 0.52)',
            backdropFilter: groupModalDissolving ? 'none' : 'blur(4px)',
            WebkitBackdropFilter: groupModalDissolving ? 'none' : 'blur(4px)',
            transition: 'background-color 350ms ease',
          }}
        >
          <ParticleDissolve
            dissolving={groupModalDissolving}
            onComplete={() => {
              setGroupModalOpen(false)
              setGroupModalDissolving(false)
              setEditingGroup(null)
              setGroupNameInput('')
            }}
            durationMs={760}
            className="w-full max-w-sm"
          >
            <form
              onSubmit={handleGroupSubmit}
              className="w-full border border-white/[0.16] rounded-2xl p-5"
              style={{
                background: 'rgba(20, 20, 24, 0.30)',
                backdropFilter: 'blur(32px) saturate(180%)',
                WebkitBackdropFilter: 'blur(32px) saturate(180%)',
                boxShadow:
                  '0 24px 60px rgba(0, 0, 0, 0.65), inset 0 1px 0 rgba(255, 255, 255, 0.16)',
              }}
            >
              <h3 className="text-[15px] font-semibold text-white mb-4">
                {editingGroup ? '重命名分组' : '新建分组'}
              </h3>
              <input
                autoFocus
                type="text"
                value={groupNameInput}
                onChange={(e) => setGroupNameInput(e.target.value)}
                placeholder="请输入分组名称（如 生产环境 / ahu）"
                className="w-full h-9 px-3 rounded-lg bg-black/45 border border-white/15 text-[13px] text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/40"
              />
              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setGroupModalDissolving(true)}
                  className="px-3.5 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-zinc-200 text-[13px] transition-colors"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-white text-black hover:bg-zinc-200 text-[13px] font-medium transition-colors"
                >
                  保存
                </button>
              </div>
            </form>
          </ParticleDissolve>
        </div>
      )}
    </div>
  )
}
