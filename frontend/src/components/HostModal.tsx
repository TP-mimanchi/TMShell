import React, { useState } from 'react'
import { FolderOpen, KeyRound, Lock, X } from 'lucide-react'
import { COLOR_TAGS, ColorTag, HostConfig, HostGroup } from '../types'
import { api } from '../api'

interface HostModalProps {
  initial?: Partial<HostConfig>
  groups: HostGroup[]
  mode: 'create' | 'edit' | 'quick'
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
  const [password, setPassword] = useState(initial?.password ?? '')
  const [privateKeyPath, setPrivateKeyPath] = useState(
    initial?.privateKeyPath ?? '',
  )
  const [passphrase, setPassphrase] = useState(initial?.passphrase ?? '')
  const [colorTag, setColorTag] = useState<ColorTag>(
    initial?.colorTag ?? 'none',
  )
  const [keepAliveInterval, setKeepAliveInterval] = useState(
    String(initial?.keepAliveInterval ?? 30),
  )
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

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
    if (!host.trim()) {
      setError('请输入主机 IP 或域名')
      return
    }
    setSubmitting(true)
    setError('')
    try {
      const cfg: HostConfig = {
        id: initial?.id ?? '',
        name: name.trim() || host.trim(),
        groupId,
        host: host.trim(),
        port: parseInt(port, 10) || 22,
        username: username.trim() || 'root',
        authType,
        password: authType === 'password' ? password : '',
        privateKeyPath: authType === 'privateKey' ? privateKeyPath.trim() : '',
        passphrase: authType === 'privateKey' ? passphrase : '',
        colorTag,
        keepAliveInterval: parseInt(keepAliveInterval, 10) || 30,
        createdAt: initial?.createdAt ?? 0,
        updatedAt: initial?.updatedAt ?? 0,
        lastConnectedAt: initial?.lastConnectedAt ?? 0,
      }
      await onSave(cfg)
      onClose()
    } catch (err: any) {
      setError(String(err?.message || err))
    } finally {
      setSubmitting(false)
    }
  }

  const title =
    mode === 'quick'
      ? '快速 SSH 连接'
      : mode === 'edit'
        ? '编辑 SSH 主机'
        : '新建 SSH 主机'

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-[#16161A] border border-white/15 rounded-2xl shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between">
          <h3 className="text-[15px] font-semibold text-white">{title}</h3>
          <button
            onClick={onClose}
            className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
          {error && (
            <div className="px-3 py-2 rounded-lg bg-red-500/15 border border-red-500/30 text-red-300 text-[12.5px]">
              {error}
            </div>
          )}

          {mode !== 'quick' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[12px] text-zinc-400 mb-1">
                  名称 / 备注
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="例如：65-L20"
                  className="w-full h-9 px-3 rounded-lg bg-black/70 border border-white/15 text-[13px] text-white focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block text-[12px] text-zinc-400 mb-1">
                  所属分组
                </label>
                <select
                  value={groupId}
                  onChange={(e) => setGroupId(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg bg-black/70 border border-white/15 text-[13px] text-white focus:outline-none focus:border-blue-500"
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
          )}

          <div className="grid grid-cols-4 gap-3">
            <div className="col-span-3">
              <label className="block text-[12px] text-zinc-400 mb-1">
                主机地址 (IP / 域名) *
              </label>
              <input
                autoFocus
                type="text"
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="192.168.1.100"
                className="w-full h-9 px-3 rounded-lg bg-black/70 border border-white/15 text-[13px] text-white font-mono focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block text-[12px] text-zinc-400 mb-1">端口</label>
              <input
                type="number"
                value={port}
                onChange={(e) => setPort(e.target.value)}
                className="w-full h-9 px-3 rounded-lg bg-black/70 border border-white/15 text-[13px] text-white font-mono focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] text-zinc-400 mb-1">
                用户名
              </label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="root"
                className="w-full h-9 px-3 rounded-lg bg-black/70 border border-white/15 text-[13px] text-white font-mono focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block text-[12px] text-zinc-400 mb-1">
                保活心跳 (秒)
              </label>
              <input
                type="number"
                value={keepAliveInterval}
                onChange={(e) => setKeepAliveInterval(e.target.value)}
                className="w-full h-9 px-3 rounded-lg bg-black/70 border border-white/15 text-[13px] text-white font-mono focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          {/* Auth type selector */}
          <div>
            <label className="block text-[12px] text-zinc-400 mb-1.5">
              认证方式
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setAuthType('password')}
                className={`h-9 rounded-lg border text-[13px] flex items-center justify-center gap-2 transition-colors ${
                  authType === 'password'
                    ? 'bg-[#1668B2]/25 border-[#1668B2] text-white'
                    : 'bg-black/50 border-white/10 text-zinc-400 hover:text-zinc-200'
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
                    ? 'bg-[#1668B2]/25 border-[#1668B2] text-white'
                    : 'bg-black/50 border-white/10 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>私钥认证</span>
              </button>
            </div>
          </div>

          {authType === 'password' ? (
            <div>
              <label className="block text-[12px] text-zinc-400 mb-1">
                密码
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="输入登录密码（本地 AES-256-GCM 加密存储）"
                className="w-full h-9 px-3 rounded-lg bg-black/70 border border-white/15 text-[13px] text-white focus:outline-none focus:border-blue-500"
              />
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <label className="block text-[12px] text-zinc-400 mb-1">
                  私钥文件路径
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={privateKeyPath}
                    onChange={(e) => setPrivateKeyPath(e.target.value)}
                    placeholder="~/.ssh/id_ed25519"
                    className="flex-1 h-9 px-3 rounded-lg bg-black/70 border border-white/15 text-[13px] text-white font-mono focus:outline-none focus:border-blue-500"
                  />
                  <button
                    type="button"
                    onClick={handlePickKey}
                    className="px-3 h-9 rounded-lg bg-white/10 hover:bg-white/15 text-zinc-200 text-[12.5px] flex items-center gap-1.5"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>选择</span>
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-[12px] text-zinc-400 mb-1">
                  私钥口令 (Passphrase，可选)
                </label>
                <input
                  type="password"
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                  placeholder="如私钥未加密可留空"
                  className="w-full h-9 px-3 rounded-lg bg-black/70 border border-white/15 text-[13px] text-white focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>
          )}

          {mode !== 'quick' && (
            <div>
              <label className="block text-[12px] text-zinc-400 mb-2">
                颜色标签
              </label>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setColorTag('none')}
                  className={`px-2 py-0.5 rounded text-[11.5px] border ${
                    colorTag === 'none'
                      ? 'border-white text-white bg-white/10'
                      : 'border-white/15 text-zinc-400'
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
                        ? 'scale-125 ring-2 ring-white ring-offset-2 ring-offset-[#16161A]'
                        : 'opacity-80 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: t.hex }}
                  />
                ))}
              </div>
            </div>
          )}

          <div className="pt-2 flex justify-end gap-2 border-t border-white/10">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-300 text-[13px]"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-1.5 rounded-lg bg-[#1668B2] hover:bg-[#1B7BD1] disabled:opacity-50 text-white text-[13px] font-medium"
            >
              {submitting
                ? '处理中...'
                : mode === 'quick'
                  ? '立即连接'
                  : '保存'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
