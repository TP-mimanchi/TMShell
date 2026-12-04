import React, { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle } from 'lucide-react'
import { ParticleDissolve } from './ParticleDissolve'

export interface ConfirmDialogOptions {
  title: string
  description: React.ReactNode
  detail?: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
  onConfirm: () => Promise<void> | void
}

interface ConfirmModalProps {
  dialog: ConfirmDialogOptions | null
  onClosed: () => void
}

const CONFIRM_PALETTE = [
  '#FFFFFF',
  '#F4F4F5',
  '#D4D4D8',
  '#A1A1AA',
  '#71717A',
  '#52525B',
]

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  dialog,
  onClosed,
}) => {
  const [submitting, setSubmitting] = useState(false)
  const [dissolving, setDissolving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setSubmitting(false)
    setDissolving(false)
    setError(null)
  }, [dialog])

  useEffect(() => {
    if (!dialog || dissolving || submitting) return
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDissolving(true)
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [dialog, dissolving, submitting])

  if (!dialog) return null

  const handleConfirm = async () => {
    setSubmitting(true)
    setError(null)
    try {
      await dialog.onConfirm()
      setDissolving(true)
    } catch (err: any) {
      setSubmitting(false)
      setError(String(err?.message || err))
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center p-4"
      style={{
        backgroundColor: dissolving ? 'rgba(0, 0, 0, 0)' : 'rgba(0, 0, 0, 0.48)',
        transition: 'background-color 350ms ease',
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <ParticleDissolve
        dissolving={dissolving}
        onComplete={onClosed}
        palette={CONFIRM_PALETTE}
        durationMs={760}
        className="w-full max-w-[350px]"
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
                {dialog.title}
              </h3>
              <div className="mt-1 text-[12px] text-zinc-300 leading-relaxed break-words">
                {dialog.description}
              </div>
              {dialog.detail && (
                <p className="mt-1.5 text-[11px] text-zinc-400 font-mono break-all">
                  {dialog.detail}
                </p>
              )}
            </div>
          </div>

          {error && (
            <div className="mt-3 px-2.5 py-1.5 rounded-lg bg-rose-500/15 border border-rose-400/25 text-rose-200 text-[11.5px]">
              操作失败：{error}
            </div>
          )}

          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => setDissolving(true)}
              className="px-3.5 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] border border-white/10 text-zinc-200 text-[12px] transition-colors"
            >
              {dialog.cancelLabel || '取消'}
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={handleConfirm}
              className={`px-4 py-1.5 rounded-lg disabled:opacity-50 text-[12px] font-medium transition-colors ${
                dialog.danger !== false
                  ? 'bg-rose-500/90 hover:bg-rose-500 text-white'
                  : 'bg-white hover:bg-zinc-200 text-zinc-950'
              }`}
            >
              {submitting ? '处理中...' : dialog.confirmLabel || '确认删除'}
            </button>
          </div>
        </div>
      </ParticleDissolve>
    </div>,
    document.body,
  )
}
