import React, { useEffect, useState } from 'react'
import { Check, Download, Server, X } from 'lucide-react'
import { HostGroup, ImportedHost } from '../types'
import { api } from '../api'

interface ImportModalProps {
  groups: HostGroup[]
  onClose: () => void
  onImported: (count: number) => void
}

export const ImportModal: React.FC<ImportModalProps> = ({
  groups,
  onClose,
  onImported,
}) => {
  const [items, setItems] = useState<ImportedHost[]>([])
  const [selected, setSelected] = useState<Record<number, boolean>>({})
  const [groupId, setGroupId] = useState('')
  const [loading, setLoading] = useState(true)
  const [importing, setImporting] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    api
      .previewSSHConfig()
      .then((list) => {
        const arr = list || []
        setItems(arr)
        const init: Record<number, boolean> = {}
        arr.forEach((_, idx) => {
          init[idx] = true
        })
        setSelected(init)
      })
      .catch((err) => {
        setError(`读取 ~/.ssh/config 失败：${String(err?.message || err)}`)
      })
      .finally(() => setLoading(false))
  }, [])

  const selectedList = items.filter((_, idx) => selected[idx])

  const handleImport = async () => {
    if (selectedList.length === 0) return
    setImporting(true)
    try {
      const count = await api.importSSHHosts(selectedList, groupId)
      onImported(count)
      onClose()
    } catch (err: any) {
      setError(String(err?.message || err))
    } finally {
      setImporting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-[#16161A] border border-white/15 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[80vh]">
        <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Download className="w-4 h-4 text-blue-400" />
            <h3 className="text-[15px] font-semibold text-white">
              从 ~/.ssh/config 导入主机
            </h3>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 flex-1 overflow-y-auto space-y-3">
          {loading ? (
            <div className="py-10 text-center text-zinc-400 text-[13px]">
              正在扫描 ~/.ssh/config ...
            </div>
          ) : error ? (
            <div className="px-3 py-3 rounded-lg bg-red-500/15 border border-red-500/30 text-red-300 text-[13px]">
              {error}
            </div>
          ) : items.length === 0 ? (
            <div className="py-10 text-center text-zinc-400 text-[13px]">
              未在 ~/.ssh/config 中发现可导入的 Host 条目
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[12.5px] text-zinc-400">
                  共发现 {items.length} 台主机，已选 {selectedList.length} 台
                </span>
                <select
                  value={groupId}
                  onChange={(e) => setGroupId(e.target.value)}
                  className="h-8 px-2.5 rounded-lg bg-black/70 border border-white/15 text-[12.5px] text-white"
                >
                  <option value="">导入到：未分组</option>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      导入到：{g.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                {items.map((it, idx) => {
                  const checked = !!selected[idx]
                  return (
                    <div
                      key={`${it.name}-${idx}`}
                      onClick={() =>
                        setSelected((prev) => ({ ...prev, [idx]: !prev[idx] }))
                      }
                      className={`px-3 py-2 rounded-xl border flex items-center gap-3 cursor-pointer transition-colors ${
                        checked
                          ? 'bg-[#12161E] border-blue-500/50'
                          : 'bg-black/40 border-white/10 opacity-60'
                      }`}
                    >
                      <div
                        className={`w-4 h-4 rounded flex items-center justify-center border ${
                          checked
                            ? 'bg-[#1668B2] border-[#1668B2] text-white'
                            : 'border-zinc-500'
                        }`}
                      >
                        {checked && <Check className="w-3 h-3" />}
                      </div>
                      <Server className="w-4 h-4 text-blue-400 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] font-medium text-white truncate">
                          {it.name}
                        </div>
                        <div className="text-[11.5px] text-zinc-400 font-mono truncate">
                          {it.username}@{it.host}:{it.port}
                          {it.privateKeyPath ? ` · 密钥` : ''}
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-white/10 flex justify-end gap-2">
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-300 text-[13px]"
          >
            取消
          </button>
          <button
            disabled={importing || selectedList.length === 0}
            onClick={handleImport}
            className="px-4 py-1.5 rounded-lg bg-[#1668B2] hover:bg-[#1B7BD1] disabled:opacity-40 text-white text-[13px] font-medium"
          >
            {importing ? '导入中...' : `导入 (${selectedList.length})`}
          </button>
        </div>
      </div>
    </div>
  )
}
