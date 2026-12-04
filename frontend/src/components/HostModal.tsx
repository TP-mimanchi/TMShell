import React, { useEffect, useState } from 'react'
import { FolderOpen, KeyRound, Lock, X } from 'lucide-react'
import {
  COLOR_TAGS,
  ColorTag,
  HostConfig,
  HostGroup,
  MASKED_SECRET,
} from '../types'
import { api } from '../api'
import { ParticleDissolve } from './ParticleDissolve'

interface HostModalProps {
  initial?: Partial<HostConfig>
  groups: HostGroup[]
  mode: 'create' | 'edit'
  onClose: () => void
  onSave: (h: HostConfig) => Promise<void>
}

export const HostModal: React.FC<HostModalProps> = ({
  initial,
  groups,
  mode,
  onClose,
  onSave,
}) => {
  const [name, setName] = useState(initial?.name ?? '')
  const [groupId, setGroupId] = useState(initial?.groupId ?? '')
  const [host, setHost] = useState(initial?.host ?? '')
  const [port, setPort] = useState(String(initial?.port ?? 22))
  const [username, setUsername] = useState(initial?.username ?? 'root')
  const [authType, setAuthType] = useState<'password' | 'privateKey'>(
    initial?.authType ?? 'password',
  )

  const [hasSavedPassword, setHasSavedPassword] = useState(
    Boolean(initial?.password),
  )
  const [password, setPassword] = useState(
    initial?.password && initial.password !== MASKED_SECRET
      ? initial.password
      : '',
  )

  const [privateKeyPath, setPrivateKeyPath] = useState(
    initial?.privateKeyPath ?? '',
  )
  const [hasSavedPassphrase, setHasSavedPassphrase] = useState(
    Boolean(initial?.passphrase),
  )
  const [passphrase, setPassphrase] = useState(
    initial?.passphrase && initial.passphrase !== MASKED_SECRET
      ? initial.passphrase
      : '',
  )

  const [colorTag, setColorTag] = useState<ColorTag>(
    initial?.colorTag ?? 'none',
  )
  const [keepAliveInterval, setKeepAliveInterval] = useState(
    String(initial?.keepAliveInterval ?? 30),
  )
  const [submitting, setSubmitting] = useState(false)
  const [dissolving, setDissolving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (dissolving || submitting) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDissolving(true)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [dissolving, submitting])

  const handlePickKey = async () => {
    try {
      const path = await api.selectPrivateKeyFile()
      if (path) setPrivateKeyPath(path)
    } catch {
      // ignore cancelled dialog
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submitting || dissolving) return
    if (!host.trim()) {
      setError('请输入主机 IP 或域名')
      return
    }
    setSubmitting(true)
    setError('')
    try {
      const resolvedPassword =
        authType === 'password'
          ? password !== ''
            ? password
            : hasSavedPassword
              ? MASKED_SECRET
              : ''
          : ''

      const resolvedPassphrase =
        authType === 'privateKey'
          ? passphrase !== ''
            ? passphrase
            : hasSavedPassphrase
              ? MASKED_SECRET
              : ''
          : ''

      const cfg: HostConfig = {
        id: initial?.id ?? '',
        name: name.trim() || host.trim(),
        groupId,
        host: host.trim(),
        port: parseInt(port, 10) || 22,
        username: username.trim() || 'root',
        authType,
        password: resolvedPassword,
        privateKeyPath: authType === 'privateKey' ? privateKeyPath.trim() : '',
        passphrase: resolvedPassphrase,
        colorTag,
        keepAliveInterval: parseInt(keepAliveInterval, 10) || 30,
        createdAt: initial?.createdAt ?? 0,
        updatedAt: initial?.updatedAt ?? 0,
        lastConnectedAt: initial?.lastConnectedAt ?? 0,
      }
      await onSave(cfg)
      setSubmitting(false)
      setDissolving(true)
    } catch (err: any) {
      setSubmitting(false)
      setError(String(err?.message || err))
    }
  }

  const title = mode === 'edit' ? '编辑 SSH 主机' : '新建 SSH 主机'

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
          className="w-full border border-white/[0.16] rounded-2xl overflow-hidden text-zinc-100"
          style={{
            background: 'rgba(20, 20, 24, 0.30)',
            backdropFilter: 'blur(32px) saturate(180%)',
            WebkitBackdropFilter: 'blur(32px) saturate(180%)',
            boxShadow:
              '0 24px 60px rgba(0, 0, 0, 0.62), inset 0 1px 0 rgba(255, 255, 255, 0.16)',
          }}
        >
          <div className="px-5 py-3.5 border-b border-white/[0.10] flex items-center justify-between">
            <h3 className="text-[15px] font-semibold text-white">{title}</h3>
            <button
              type="button"
              disabled={submitting}
              onClick={() => setDissolving(true)}
              className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form
            onSubmit={handleSubmit}
            className="p-5 space-y-4 max-h-[80vh] overflow-y-auto"
          >
            {error && (
              <div className="px-3 py-2 rounded-lg bg-rose-500/15 border border-rose-400/30 text-rose-200 text-[12.5px]">
                {error}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[12px] text-zinc-300 mb-1">
                  名称 / 备注
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="例如：Prod-01"
                  className="w-full h-9 px-3 rounded-lg bg-black/45 border border-white/15 text-[13px] text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
                />
              </div>
              <div>
                <label className="block text-[12px] text-zinc-300 mb-1">
                  所属分组
                </label>
                <select
                  value={groupId}
                  onChange={(e) => setGroupId(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg bg-black/45 border border-white/15 text-[13px] text-white focus:outline-none focus:border-white/45"
                >
                  <option value="">未分组</option>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-4 gap-3">
              <div className="col-span-3">
                <label className="block text-[12px] text-zinc-300 mb-1">
                  主机地址 (IP / 域名) *
                </label>
                <input
                  autoFocus
                  type="text"
                  value={host}
                  onChange={(e) => setHost(e.target.value)}
                  placeholder="192.168.1.100"
                  className="w-full h-9 px-3 rounded-lg bg-black/45 border border-white/15 text-[13px] text-white font-mono placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
                />
              </div>
              <div>
                <label className="block text-[12px] text-zinc-300 mb-1">
                  端口
                </label>
                <input
                  type="number"
                  min={1}
                  max={65535}
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg bg-black/45 border border-white/15 text-[13px] text-white font-mono focus:outline-none focus:border-white/45"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[12px] text-zinc-300 mb-1">
                  用户名
                </label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="root"
                  className="w-full h-9 px-3 rounded-lg bg-black/45 border border-white/15 text-[13px] text-white font-mono placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
                />
              </div>
              <div>
                <label className="block text-[12px] text-zinc-300 mb-1">
                  保活心跳 (秒)
                </label>
                <input
                  type="number"
                  min={5}
                  max={600}
                  value={keepAliveInterval}
                  onChange={(e) => setKeepAliveInterval(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg bg-black/45 border border-white/15 text-[13px] text-white font-mono focus:outline-none focus:border-white/45"
                />
              </div>
            </div>

            {/* Auth type selector */}
            <div>
              <label className="block text-[12px] text-zinc-300 mb-1.5">
                认证方式
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setAuthType('password')}
                  className={`h-9 rounded-lg border text-[13px] flex items-center justify-center gap-2 transition-colors ${
                    authType === 'password'
                      ? 'bg-white/[0.16] border-white/40 text-white font-medium'
                      : 'bg-black/35 border-white/10 text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.06]'
                  }`}
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>密码认证</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAuthType('privateKey')}
                  className={`h-9 rounded-lg border text-[13px] flex items-center justify-center gap-2 transition-colors ${
                    authType === 'privateKey'
                      ? 'bg-white/[0.16] border-white/40 text-white font-medium'
                      : 'bg-black/35 border-white/10 text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.06]'
                  }`}
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>私钥认证</span>
                </button>
              </div>
            </div>

            {authType === 'password' ? (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[12px] text-zinc-300">密码</label>
                  {hasSavedPassword && password === '' && (
                    <button
                      type="button"
                      onClick={() => setHasSavedPassword(false)}
                      className="text-[11px] text-zinc-400 hover:text-rose-300 transition-colors"
                    >
                      清空已保存密码
                    </button>
                  )}
                </div>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={
                    hasSavedPassword
                      ? '已保存加密密码（留空保持不变，输入新密码则覆盖）'
                      : '输入登录密码（本地 AES-256-GCM 加密存储）'
                  }
                  className="w-full h-9 px-3 rounded-lg bg-black/45 border border-white/15 text-[13px] text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
                />
              </div>
            ) : (
              <div className="space-y-3">
                <div>
                  <label className="block text-[12px] text-zinc-300 mb-1">
                    私钥文件路径
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={privateKeyPath}
                      onChange={(e) => setPrivateKeyPath(e.target.value)}
                      placeholder="~/.ssh/id_ed25519"
                      className="flex-1 h-9 px-3 rounded-lg bg-black/45 border border-white/15 text-[13px] text-white font-mono placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
                    />
                    <button
                      type="button"
                      onClick={handlePickKey}
                      className="px-3 h-9 rounded-lg bg-white/[0.09] hover:bg-white/[0.16] border border-white/15 text-zinc-200 text-[12.5px] flex items-center gap-1.5 transition-colors"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>选择</span>
                    </button>
                  </div>
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[12px] text-zinc-300">
                      私钥口令 (Passphrase，可选)
                    </label>
                    {hasSavedPassphrase && passphrase === '' && (
                      <button
                        type="button"
                        onClick={() => setHasSavedPassphrase(false)}
                        className="text-[11px] text-zinc-400 hover:text-rose-300 transition-colors"
                      >
                        清空已保存口令
                      </button>
                    )}
                  </div>
                  <input
                    type="password"
                    value={passphrase}
                    onChange={(e) => setPassphrase(e.target.value)}
                    placeholder={
                      hasSavedPassphrase
                        ? '已保存加密口令（留空保持不变，输入新口令则覆盖）'
                        : '如私钥未加密可留空'
                    }
                    className="w-full h-9 px-3 rounded-lg bg-black/45 border border-white/15 text-[13px] text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/45"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-[12px] text-zinc-300 mb-2">
                颜色标签
              </label>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setColorTag('none')}
                  className={`px-2 py-0.5 rounded text-[11.5px] border transition-colors ${
                    colorTag === 'none'
                      ? 'border-white text-white bg-white/15'
                      : 'border-white/15 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  无
                </button>
                {COLOR_TAGS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setColorTag(t.id)}
                    className={`w-5 h-5 rounded-full transition-transform ${
                      colorTag === t.id
                        ? 'scale-125 ring-2 ring-white ring-offset-2 ring-offset-black'
                        : 'opacity-80 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: t.hex }}
                  />
                ))}
              </div>
            </div>

            <div className="pt-2 flex justify-end gap-2 border-t border-white/[0.10]">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setDissolving(true)}
                className="px-4 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] border border-white/10 text-zinc-200 text-[13px] transition-colors"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-1.5 rounded-lg bg-white hover:bg-zinc-200 disabled:opacity-50 text-zinc-950 text-[13px] font-semibold transition-colors"
              >
                {submitting ? '处理中...' : '保存'}
              </button>
            </div>
          </form>
        </div>
      </ParticleDissolve>
    </div>
  )
}
