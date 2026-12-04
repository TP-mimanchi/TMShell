import React, { useEffect, useState } from 'react'
import { Check, Download, X } from 'lucide-react'
import { HostGroup, ImportedHost } from '../types'
import { api } from '../api'
import { ParticleDissolve } from './ParticleDissolve'
import { HostRackIcon } from './PremiumIcons'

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
  const [dissolving, setDissolving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    api
      .previewSSHConfig()
      .then((list) => {
        if (cancelled) return
        const arr = list || []
        setItems(arr)
        const init: Record<number, boolean> = {}
        arr.forEach((_, idx) => {
          init[idx] = true
        })
        setSelected(init)
      })
      .catch((err) => {
        if (cancelled) return
        setError(`读取 ~/.ssh/config 失败：${String(err?.message || err)}`)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (dissolving || importing) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDissolving(true)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [dissolving, importing])

  const selectedList = items.filter((_, idx) => selected[idx])

  const handleImport = async () => {
    if (selectedList.length === 0 || importing || dissolving) return
    setImporting(true)
    setError('')
    try {
      const count = await api.importSSHHosts(selectedList, groupId)
      onImported(count)
      setImporting(false)
      setDissolving(true)
    } catch (err: any) {
      setImporting(false)
      setError(String(err?.message || err))
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{
        backgroundColor: dissolving ? 'rgba(0, 0, 0, 0)' : 'rgba(0, 0, 0, 0.52)',
        backdropFilter: dissolving ? 'none' : 'blur(4px)',
        WebkitBackdropFilter: dissolving ? 'none' : 'blur(4px)',
        transition: 'background-color 350ms ease',
      }}
    >
      <ParticleDissolve
        dissolving={dissolving}
        onComplete={onClose}
        durationMs={760}
        className="w-full max-w-lg"
      >
        <div
          className="w-full border border-white/[0.16] rounded-2xl overflow-hidden flex flex-col max-h-[80vh] text-zinc-100"
          style={{
            background: 'rgba(20, 20, 24, 0.30)',
            backdropFilter: 'blur(32px) saturate(180%)',
            WebkitBackdropFilter: 'blur(32px) saturate(180%)',
            boxShadow:
              '0 24px 60px rgba(0, 0, 0, 0.62), inset 0 1px 0 rgba(255, 255, 255, 0.16)',
          }}
        >
          <div className="px-5 py-3.5 border-b border-white/[0.10] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Download className="w-4 h-4 text-zinc-200" />
              <h3 className="text-[15px] font-semibold text-white">
                从 ~/.ssh/config 导入主机
              </h3>
            </div>
            <button
              type="button"
              disabled={importing}
              onClick={() => setDissolving(true)}
              className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-5 flex-1 overflow-y-auto space-y-3">
            {loading ? (
              <div className="py-10 text-center text-zinc-300 text-[13px]">
                正在扫描 ~/.ssh/config ...
              </div>
            ) : error ? (
              <div className="px-3 py-3 rounded-lg bg-rose-500/15 border border-rose-400/30 text-rose-200 text-[13px]">
                {error}
              </div>
            ) : items.length === 0 ? (
              <div className="py-10 text-center text-zinc-400 text-[13px]">
                未在 ~/.ssh/config 中发现可导入的 Host 条目
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[12.5px] text-zinc-300">
                    共发现 {items.length} 台主机，已选 {selectedList.length} 台
                  </span>
                  <select
                    value={groupId}
                    onChange={(e) => setGroupId(e.target.value)}
                    className="h-8 px-2.5 rounded-lg bg-black/45 border border-white/15 text-[12.5px] text-white focus:outline-none focus:border-white/45"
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
                            ? 'bg-[rgba(48,48,54,0.48)] border-white/25'
                            : 'bg-black/25 border-white/[0.08] opacity-60 hover:opacity-85'
                        }`}
                      >
                        <div
                          className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                            checked
                              ? 'bg-white border-white text-zinc-950'
                              : 'border-zinc-500'
                          }`}
                        >
                          {checked && <Check className="w-3 h-3 stroke-[2.5]" />}
                        </div>
                        <HostRackIcon className="w-7 h-7 shrink-0" />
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

          <div className="px-5 py-3.5 border-t border-white/[0.10] flex justify-end gap-2">
            <button
              type="button"
              disabled={importing}
              onClick={() => setDissolving(true)}
              className="px-4 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] border border-white/10 text-zinc-200 text-[13px] transition-colors"
            >
              取消
            </button>
            <button
              type="button"
              disabled={importing || selectedList.length === 0}
              onClick={handleImport}
              className="px-4 py-1.5 rounded-lg bg-white hover:bg-zinc-200 disabled:opacity-40 text-zinc-950 text-[13px] font-semibold transition-colors"
            >
              {importing ? '导入中...' : `导入 (${selectedList.length})`}
            </button>
          </div>
        </div>
      </ParticleDissolve>
    </div>
  )
}
