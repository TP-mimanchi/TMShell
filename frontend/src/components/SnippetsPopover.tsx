import React, { useMemo, useState } from 'react'
import {
  Code2,
  CornerDownLeft,
  Play,
  Plus,
  Radio,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { CommandSnippet } from '../types'

interface SnippetsPopoverProps {
  snippets: CommandSnippet[]
  broadcastActive: boolean
  onRunSnippet: (command: string, autoEnter: boolean) => void
  onSaveSnippet: (sn: CommandSnippet) => Promise<void>
  onDeleteSnippet: (id: string) => Promise<void>
}

export const SnippetsPopover: React.FC<SnippetsPopoverProps> = ({
  snippets,
  broadcastActive,
  onRunSnippet,
  onSaveSnippet,
  onDeleteSnippet,
}) => {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState('常用')
  const [command, setCommand] = useState('')
  const [autoEnter, setAutoEnter] = useState(true)
  const [saving, setSaving] = useState(false)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return snippets
    return snippets.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.command.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q),
    )
  }, [snippets, query])

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim() || !command.trim() || saving) return
    setSaving(true)
    try {
      await onSaveSnippet({
        id: '',
        title: title.trim(),
        category: category.trim() || '常用',
        command: command.trim(),
        autoEnter,
        sortOrder: snippets.length,
        createdAt: 0,
      })
      setTitle('')
      setCommand('')
      setCreating(false)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="快捷命令片段库"
        className={`p-1 rounded hover:bg-white/10 transition-colors ${
          open ? 'text-[#00F5A0] bg-white/10' : 'text-zinc-400 hover:text-white'
        }`}
      >
        <Code2 className="w-3.5 h-3.5" />
      </button>

      {open && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => {
              setOpen(false)
              setCreating(false)
            }}
          />
          <div
            className="absolute right-0 top-8 z-50 w-80 rounded-xl border border-white/15 shadow-2xl overflow-hidden text-zinc-100"
            style={{
              background: 'rgba(18, 20, 27, 0.96)',
              backdropFilter: 'blur(28px) saturate(180%)',
              WebkitBackdropFilter: 'blur(28px) saturate(180%)',
            }}
          >
            <div className="px-3 py-2 border-b border-white/[0.08] flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <Code2 className="w-3.5 h-3.5 text-[#00F5A0] shrink-0" />
                <span className="text-[12px] font-semibold text-white">
                  快捷命令片段
                </span>
                {broadcastActive && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-medium flex items-center gap-1">
                    <Radio className="w-2.5 h-2.5" />
                    广播中
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setCreating((v) => !v)}
                className="px-2 py-0.5 rounded-md bg-white/10 hover:bg-white/15 text-[11px] text-zinc-200 flex items-center gap-1 transition-colors"
              >
                {creating ? (
                  <>
                    <X className="w-3 h-3" />
                    <span>返回</span>
                  </>
                ) : (
                  <>
                    <Plus className="w-3 h-3" />
                    <span>新建</span>
                  </>
                )}
              </button>
            </div>

            {creating ? (
              <form onSubmit={handleCreate} className="p-3 space-y-2.5">
                <div className="grid grid-cols-3 gap-2">
                  <input
                    autoFocus
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="命令名称（如 查看GPU）"
                    className="col-span-2 h-8 px-2.5 rounded-lg bg-black/50 border border-white/15 text-[12px] text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/40"
                  />
                  <input
                    type="text"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    placeholder="分类"
                    className="h-8 px-2 rounded-lg bg-black/50 border border-white/15 text-[12px] text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/40"
                  />
                </div>
                <textarea
                  rows={3}
                  value={command}
                  onChange={(e) => setCommand(e.target.value)}
                  placeholder="输入 Shell 命令，例如 nvidia-smi -l 1"
                  className="w-full p-2.5 rounded-lg bg-black/50 border border-white/15 text-[12px] font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/40 resize-none"
                />
                <div className="flex items-center justify-between pt-0.5">
                  <label className="flex items-center gap-1.5 text-[11.5px] text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoEnter}
                      onChange={(e) => setAutoEnter(e.target.checked)}
                      className="accent-[#00F5A0]"
                    />
                    <span>点击后自动回车执行</span>
                  </label>
                  <button
                    type="submit"
                    disabled={saving || !title.trim() || !command.trim()}
                    className="px-3 py-1 rounded-lg bg-white text-zinc-950 hover:bg-zinc-200 disabled:opacity-40 text-[11.5px] font-semibold"
                  >
                    {saving ? '保存中...' : '保存片段'}
                  </button>
                </div>
              </form>
            ) : (
              <>
                <div className="px-2.5 pt-2 pb-1.5">
                  <div className="h-7 px-2 rounded-lg bg-black/45 border border-white/10 flex items-center gap-1.5">
                    <Search className="w-3 h-3 text-zinc-500 shrink-0" />
                    <input
                      autoFocus
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="搜索命令名称或内容..."
                      className="flex-1 bg-transparent text-[11.5px] text-white placeholder:text-zinc-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="max-h-64 overflow-y-auto px-2 pb-2 space-y-1">
                  {filtered.length === 0 ? (
                    <div className="py-6 text-center text-[11.5px] text-zinc-500">
                      未找到匹配的快捷命令
                    </div>
                  ) : (
                    filtered.map((sn) => (
                      <div
                        key={sn.id}
                        onClick={() => {
                          onRunSnippet(sn.command, sn.autoEnter)
                          setOpen(false)
                        }}
                        className="group px-2.5 py-2 rounded-lg bg-white/[0.03] hover:bg-white/[0.09] border border-white/[0.05] hover:border-white/[0.14] cursor-pointer transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-[12px] font-medium text-zinc-100 truncate">
                              {sn.title}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-white/[0.07] text-[9.5px] text-zinc-400 shrink-0">
                              {sn.category}
                            </span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                onRunSnippet(sn.command, false)
                                setOpen(false)
                              }}
                              title="仅填入命令行（不自动回车）"
                              className="p-1 rounded hover:bg-white/15 text-zinc-400 hover:text-white opacity-0 group-hover:opacity-100 transition-opacity"
                            >
                              <CornerDownLeft className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                onDeleteSnippet(sn.id)
                              }}
                              title="删除片段"
                              className="p-1 rounded hover:bg-rose-500/20 text-zinc-500 hover:text-rose-400 opacity-0 group-hover:opacity-100 transition-opacity"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                            <Play className="w-3 h-3 text-[#00F5A0] opacity-75 group-hover:opacity-100" />
                          </div>
                        </div>
                        <div className="mt-1 text-[10.5px] font-mono text-zinc-400 truncate">
                          {sn.command}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </>
            )}
          </div>
        </>
      )}
    </div>
  )
}
