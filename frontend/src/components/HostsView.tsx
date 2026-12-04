import React, { useEffect, useMemo, useState } from 'react'
import {
  ArrowUpDown,
  Download,
  Edit3,
  FolderOpen,
  LayoutGrid,
  List,
  Plus,
  Terminal,
  Trash2,
} from 'lucide-react'
import { COLOR_TAGS, ColorTag, HostConfig, HostGroup } from '../types'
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
  const [groupSortAsc, setGroupSortAsc] = useState(true)
  const [hostSortAsc, setHostSortAsc] = useState(true)
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list')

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

  const filteredHosts = useMemo(() => {
    const arr = hosts.filter((h) => {
      if (selectedGroupId !== 'all' && h.groupId !== selectedGroupId) {
        return false
      }
      if (selectedColor && h.colorTag !== selectedColor) {
        return false
      }
      return true
    })
    arr.sort((a, b) =>
      hostSortAsc
        ? a.name.localeCompare(b.name)
        : b.name.localeCompare(a.name),
    )
    return arr
  }, [hosts, selectedGroupId, selectedColor, hostSortAsc])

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

  return (
    <div className="h-full flex flex-col bg-transparent text-zinc-100">
      {/* Action toolbar + 7 color tag filter dots */}
      <div className="px-4 pt-3.5 pb-3 flex items-center justify-between gap-3 border-b border-white/[0.06]">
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

        {/* 7 Color tag filter dots */}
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
            {/* All hosts virtual group (borderless, 30% dark-gray selected state) */}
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
              const count = hosts.filter((h) => h.groupId === g.id).length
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
          <div className="flex items-center justify-between mb-3">
            <span className="text-[13px] font-semibold text-zinc-200">
              主机 ({filteredHosts.length})
            </span>
            <div className="flex items-center gap-1.5">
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
                  : '当前筛选条件下没有匹配的主机'}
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
                        <span className="px-1.5 py-0.5 rounded-md bg-white/[0.09] border border-white/[0.14] text-[10px] font-semibold text-zinc-200 tracking-wider leading-none">
                          SSH
                        </span>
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

      {/* Group Create/Rename Modal (30% opacity monochrome frosted glass + ParticleDissolve) */}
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
