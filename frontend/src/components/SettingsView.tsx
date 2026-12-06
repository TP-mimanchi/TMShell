import React, { useEffect, useState } from 'react'
import {
  Check,
  Download,
  Folder,
  FolderOpen,
  HardDrive,
  RotateCcw,
  Settings,
  ShieldAlert,
  Terminal,
  Trash2,
} from 'lucide-react'
import {
  AppSettings,
  FONT_PRESETS,
  PromptStyleId,
  TERMINAL_THEMES,
  TerminalThemeId,
} from '../types'
import {
  PROMPT_ICON_SERIES,
  getPromptIconLabel,
  resolvePromptIcon,
} from '../promptIcons'
import { api } from '../api'
import { ConfirmDialogOptions } from './ConfirmModal'

interface SettingsViewProps {
  settings: AppSettings
  saveState?: 'idle' | 'saving' | 'saved'
  onChange: (next: AppSettings) => void
  onReset: () => Promise<void>
  onConfirm: (dialog: ConfirmDialogOptions) => void
  onNotify: (msg: string, type?: 'info' | 'error') => void
}

type SettingsTab = 'terminal' | 'shell' | 'sftp' | 'data'

const Toggle: React.FC<{
  checked: boolean
  onChange: (v: boolean) => void
  label: string
  description?: string
}> = ({ checked, onChange, label, description }) => (
  <div className="flex items-center justify-between gap-4 py-1.5">
    <div className="min-w-0">
      <div className="text-[13px] text-zinc-100">{label}</div>
      {description && (
        <div className="text-[11.5px] text-zinc-500 mt-0.5">{description}</div>
      )}
    </div>
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className={`relative w-10 rounded-full transition-colors shrink-0 ${
        checked ? 'bg-[#30D158]' : 'bg-white/15'
      }`}
      style={{ height: 22 }}
    >
      <span
        className={`absolute top-0.5 left-0.5 w-[18px] h-[18px] rounded-full bg-white shadow transition-transform ${
          checked ? 'translate-x-[18px]' : 'translate-x-0'
        }`}
      />
    </button>
  </div>
)

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  saveState = 'idle',
  onChange,
  onReset,
  onConfirm,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTab>('terminal')
  const [configDir, setConfigDir] = useState('')
  const [knownHostsPath, setKnownHostsPath] = useState('')
  const [platform, setPlatform] = useState<string>('darwin')

  const form = settings

  const updateForm = (patch: Partial<AppSettings>) => {
    onChange({ ...settings, ...patch })
  }

  useEffect(() => {
    api.getConfigDir().then(setConfigDir).catch(() => {})
    api.getKnownHostsPath().then(setKnownHostsPath).catch(() => {})
    api.getPlatform().then(setPlatform).catch(() => {})
  }, [])

  const handlePickDir = async (
    title: string,
    field: 'localStartDir' | 'sftpDownloadDir',
  ) => {
    try {
      const dir = await api.selectDirectoryDialog(title)
      if (dir) {
        updateForm({ [field]: dir } as Partial<AppSettings>)
      }
    } catch {
      // cancelled
    }
  }

  const handleExport = async () => {
    try {
      const path = await api.exportConfigWithDialog()
      if (path) onNotify(`配置已导出至 ${path}`)
    } catch (err: any) {
      onNotify(`导出失败：${String(err?.message || err)}`, 'error')
    }
  }

  const handleClearKnownHosts = () => {
    onConfirm({
      title: '确认清空主机指纹？',
      description: '确定清空所有已记录的 SSH 主机指纹吗？下次连接时将重新信任新指纹。',
      confirmLabel: '确认清空',
      danger: true,
      onConfirm: async () => {
        await api.clearKnownHosts()
        onNotify('已清空 known_hosts 主机指纹记录')
      },
    })
  }

  const handleReset = () => {
    onConfirm({
      title: '确认恢复默认设置？',
      description: '确定将全部设置恢复为默认值吗？（主机和分组数据不会受影响）',
      confirmLabel: '恢复默认',
      danger: true,
      onConfirm: async () => {
        await onReset()
        onNotify('已恢复默认设置')
      },
    })
  }

  const tabs: { id: SettingsTab; label: string; icon: React.ReactNode }[] = [
    {
      id: 'terminal',
      label: '终端外观',
      icon: <Terminal className="w-3.5 h-3.5" />,
    },
    {
      id: 'shell',
      label: 'Shell 与 SSH',
      icon: <Settings className="w-3.5 h-3.5" />,
    },
    {
      id: 'sftp',
      label: '文件传输 (SFTP)',
      icon: <FolderOpen className="w-3.5 h-3.5" />,
    },
    {
      id: 'data',
      label: '数据与安全',
      icon: <HardDrive className="w-3.5 h-3.5" />,
    },
  ]

  const shellPresets =
    platform === 'windows'
      ? [
          { label: '自动检测 (PowerShell 优先)', value: '' },
          { label: 'Windows PowerShell (powershell.exe)', value: 'powershell.exe' },
          { label: 'PowerShell 7 (pwsh.exe)', value: 'pwsh.exe' },
          { label: '命令提示符 (cmd.exe)', value: 'cmd.exe' },
        ]
      : [
          { label: '自动检测 (系统 $SHELL)', value: '' },
          { label: 'Zsh (/bin/zsh)', value: '/bin/zsh' },
          { label: 'Bash (/bin/bash)', value: '/bin/bash' },
          { label: 'POSIX sh (/bin/sh)', value: '/bin/sh' },
        ]

  const isPresetFont = FONT_PRESETS.some((p) => p.value === form.fontFamily)

  return (
    <div className="h-full flex flex-col bg-transparent text-zinc-100">
      {/* Header + category tabs */}
      <div className="px-6 pt-5 pb-3 border-b border-white/[0.08] shrink-0">
        <div className="max-w-3xl mx-auto flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Settings className="w-5 h-5 text-blue-400" />
              <h2 className="text-[18px] font-semibold">应用设置</h2>
            </div>
            <div className="flex items-center gap-2.5">
              {saveState === 'saving' && (
                <span className="text-[11.5px] text-zinc-400">正在保存...</span>
              )}
              {saveState === 'saved' && (
                <span className="text-[11.5px] text-[#00F5A0] inline-flex items-center gap-1">
                  <Check className="w-3.5 h-3.5" />
                  已自动保存
                </span>
              )}
              <button
                type="button"
                onClick={handleReset}
                className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-400 hover:text-zinc-100 text-[12px] flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>恢复默认</span>
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto">
            {tabs.map((t) => {
              const active = activeTab === t.id
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`px-3.5 py-1.5 rounded-lg text-[12.5px] font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#1668B2] text-white'
                      : 'bg-[#14151A] text-zinc-400 hover:text-zinc-100 hover:bg-[#1E2028]'
                  }`}
                >
                  {t.icon}
                  <span>{t.label}</span>
                </button>
              )
            })}
          </div>
        </div>
      </div>

      {/* Scrollable settings body (auto-save on every change) */}
      <div className="flex-1 overflow-y-auto px-6 py-5">
        <div className="max-w-3xl mx-auto space-y-5 pb-8">
          {/* TAB 1: Terminal Appearance & Interaction */}
          {activeTab === 'terminal' && (
            <>
              {/* 1. Live macOS Hacker Terminal Preview */}
              {(() => {
                const pvTheme =
                  TERMINAL_THEMES[form.theme]?.xterm ||
                  TERMINAL_THEMES.cyber.xterm
                const isLight = form.theme === 'cream'
                const colorOn = form.fileColorEnhanced
                const pvIcon = resolvePromptIcon(form.promptIcon, 0)
                const mutedColor = isLight ? '#6B7280' : '#6E7681'
                const railColor = isLight ? '#9CA3AF' : '#586069'

                const renderPvBadge = () =>
                  pvIcon ? (
                    <img
                      src={pvIcon.src}
                      alt={pvIcon.name}
                      className="inline-block align-middle mr-2"
                      style={{
                        width: pvIcon.wide ? '26px' : '21px',
                        height: pvIcon.wide ? '16px' : '21px',
                        objectFit: 'contain',
                        filter: `drop-shadow(0 0 4px ${pvIcon.glow})`,
                      }}
                    />
                  ) : (
                    <span style={{ color: pvTheme.cyan }}>⌘ </span>
                  )

                const fileColors = isLight
                  ? {
                      dir: '#1D4ED8',
                      exec: '#047857',
                      code: '#059669',
                      config: '#B45309',
                      archive: '#BE123C',
                      media: '#7E22CE',
                      doc: '#0E7490',
                      log: '#6B7280',
                    }
                  : {
                      dir: '#60A5FA',
                      exec: '#00F5A0',
                      code: '#34D399',
                      config: '#FBBF24',
                      archive: '#FB7185',
                      media: '#C084FC',
                      doc: '#7DD3FC',
                      log: '#7D8590',
                    }

                return (
                  <section className="rounded-2xl overflow-hidden border border-white/15 shadow-2xl">
                    <div className="h-8 px-3.5 bg-[#151821] border-b border-white/[0.08] flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-[#FF5F56]" />
                        <span className="w-2.5 h-2.5 rounded-full bg-[#FFBD2E]" />
                        <span className="w-2.5 h-2.5 rounded-full bg-[#27C93F]" />
                      </div>
                      <span className="text-[11px] font-mono text-zinc-400">
                        TMShell · 实时效果预览 (
                        {TERMINAL_THEMES[form.theme]?.label} ·{' '}
                        {getPromptIconLabel(form.promptIcon)})
                      </span>
                      <span className="text-[10.5px] text-zinc-500">
                        {form.fontSize}px
                      </span>
                    </div>
                    <div
                      className="p-4 space-y-2 overflow-x-auto"
                      style={{
                        backgroundColor: pvTheme.background,
                        color: pvTheme.foreground,
                        fontFamily: form.fontFamily,
                        fontSize: `${Math.min(18, Math.max(12, form.fontSize))}px`,
                        lineHeight: form.lineHeight,
                        letterSpacing: `${form.letterSpacing}px`,
                      }}
                    >
                      {form.promptStyle === 'hacker' ? (
                        <div>
                          <div className="flex items-center flex-wrap">
                            <span style={{ color: railColor }}>╭─ </span>
                            {renderPvBadge()}
                            <span
                              className="font-semibold"
                              style={{ color: pvTheme.green }}
                            >
                              tp@macbook
                            </span>
                            <span style={{ color: mutedColor }}>&nbsp;in&nbsp;</span>
                            <span
                              className="font-semibold"
                              style={{ color: pvTheme.blue }}
                            >
                              ~/workspace/TMShell
                            </span>
                            <span style={{ color: mutedColor }}>&nbsp;·&nbsp;</span>
                            <span style={{ color: pvTheme.magenta }}>⎇ main</span>
                          </div>
                          <div>
                            <span style={{ color: railColor }}>╰─</span>
                            <span
                              className="font-bold"
                              style={{
                                color: pvTheme.brightGreen || pvTheme.green,
                              }}
                            >
                              ❯{' '}
                            </span>
                            <span>ls -la</span>
                          </div>
                        </div>
                      ) : form.promptStyle === 'minimal' ? (
                        <div className="flex items-center flex-wrap">
                          {renderPvBadge()}
                          <span
                            className="font-semibold"
                            style={{ color: pvTheme.green }}
                          >
                            tp@macbook
                          </span>
                          <span>&nbsp;</span>
                          <span
                            className="font-semibold"
                            style={{ color: pvTheme.blue }}
                          >
                            ~/workspace/TMShell
                          </span>
                          <span>&nbsp;</span>
                          <span style={{ color: pvTheme.magenta }}>⎇ main</span>
                          <span>&nbsp;</span>
                          <span
                            className="font-bold"
                            style={{
                              color: pvTheme.brightGreen || pvTheme.green,
                            }}
                          >
                            ❯&nbsp;
                          </span>
                          <span>ls -la</span>
                        </div>
                      ) : (
                        <div>
                          <span style={{ color: pvTheme.green }}>tp@macbook</span>:
                          <span style={{ color: pvTheme.blue }}>~/TMShell</span>$
                          ls -la
                        </div>
                      )}

                      <div className="flex flex-wrap gap-x-5 gap-y-1 pt-0.5 text-[0.94em]">
                        <span
                          className={colorOn ? 'font-semibold' : ''}
                          style={{
                            color: colorOn ? fileColors.dir : pvTheme.foreground,
                          }}
                        >
                          src/
                        </span>
                        <span
                          className={colorOn ? 'font-semibold' : ''}
                          style={{
                            color: colorOn ? fileColors.exec : pvTheme.foreground,
                          }}
                        >
                          deploy.sh*
                        </span>
                        <span
                          style={{
                            color: colorOn ? fileColors.code : pvTheme.foreground,
                          }}
                        >
                          main.go
                        </span>
                        <span
                          style={{
                            color: colorOn ? fileColors.config : pvTheme.foreground,
                          }}
                        >
                          config.yaml
                        </span>
                        <span
                          className={colorOn ? 'font-semibold' : ''}
                          style={{
                            color: colorOn
                              ? fileColors.archive
                              : pvTheme.foreground,
                          }}
                        >
                          backup.tar.gz
                        </span>
                        <span
                          style={{
                            color: colorOn ? fileColors.media : pvTheme.foreground,
                          }}
                        >
                          logo.png
                        </span>
                        <span
                          style={{
                            color: colorOn ? fileColors.doc : pvTheme.foreground,
                          }}
                        >
                          README.md
                        </span>
                        <span
                          style={{
                            color: colorOn ? fileColors.log : pvTheme.foreground,
                          }}
                        >
                          server.log
                        </span>
                      </div>
                    </div>
                  </section>
                )
              })()}

              {/* 2. 配色与字体 (Moved above Prompt & File Colors) */}
              <section className="p-5 rounded-2xl tms-card border border-white/10 space-y-4">
                <h3 className="text-[14px] font-semibold text-white">配色与字体</h3>

                <div>
                  <label className="block text-[12px] text-zinc-400 mb-2">
                    终端配色主题
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {(Object.keys(TERMINAL_THEMES) as TerminalThemeId[]).map(
                      (key) => {
                        const t = TERMINAL_THEMES[key]
                        const active = form.theme === key
                        return (
                          <button
                            type="button"
                            key={key}
                            onClick={() => updateForm({ theme: key })}
                            className={`p-2.5 rounded-xl border text-left transition-all ${
                              active
                                ? 'border-[#00F5A0] bg-white/[0.06]'
                                : 'border-white/10 bg-black/40 hover:border-white/25'
                            }`}
                          >
                            <div
                              className="h-7 rounded-md mb-2 border border-white/10 flex items-center px-2 gap-1.5 font-mono text-[10px]"
                              style={{
                                backgroundColor: t.xterm.background,
                                color: t.xterm.foreground,
                              }}
                            >
                              <span style={{ color: t.xterm.cyan }}>⌘</span>
                              <span style={{ color: t.xterm.green }}>❯</span>
                              <span style={{ color: t.xterm.blue }}>src/</span>
                              <span style={{ color: t.xterm.yellow }}>cfg</span>
                            </div>
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-[12px] font-medium text-zinc-200 truncate">
                                {t.label}
                              </span>
                              {t.badge && (
                                <span className="px-1.5 py-0.5 rounded bg-[#00F5A0]/15 text-[#00F5A0] text-[10px] font-medium shrink-0">
                                  {t.badge}
                                </span>
                              )}
                            </div>
                          </button>
                        )
                      },
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[12px] text-zinc-400 mb-1">
                      常用字体预设
                    </label>
                    <select
                      value={isPresetFont ? form.fontFamily : '__custom__'}
                      onChange={(e) => {
                        if (e.target.value !== '__custom__') {
                          updateForm({ fontFamily: e.target.value })
                        }
                      }}
                      className="w-full h-9 px-2.5 rounded-lg bg-black/70 border border-white/15 text-[13px] text-white"
                    >
                      {FONT_PRESETS.map((p) => (
                        <option key={p.value} value={p.value}>
                          {p.label}
                        </option>
                      ))}
                      {!isPresetFont && (
                        <option value="__custom__">自定义字体</option>
                      )}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[12px] text-zinc-400 mb-1">
                      自定义 Font Family
                    </label>
                    <input
                      type="text"
                      value={form.fontFamily}
                      onChange={(e) =>
                        updateForm({ fontFamily: e.target.value })
                      }
                      className="w-full h-9 px-3 rounded-lg bg-black/70 border border-white/15 text-[12.5px] font-mono text-white focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[12px] text-zinc-400 mb-1">
                      字号 (px)
                    </label>
                    <input
                      type="number"
                      min={10}
                      max={28}
                      value={form.fontSize}
                      onChange={(e) =>
                        updateForm({
                          fontSize: parseInt(e.target.value, 10) || 14,
                        })
                      }
                      className="w-full h-9 px-3 rounded-lg bg-black/70 border border-white/15 text-[13px] text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] text-zinc-400 mb-1">
                      行高
                    </label>
                    <input
                      type="number"
                      step="0.05"
                      min={1.0}
                      max={2.0}
                      value={form.lineHeight}
                      onChange={(e) =>
                        updateForm({
                          lineHeight: parseFloat(e.target.value) || 1.25,
                        })
                      }
                      className="w-full h-9 px-3 rounded-lg bg-black/70 border border-white/15 text-[13px] text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] text-zinc-400 mb-1">
                      字间距 (px)
                    </label>
                    <input
                      type="number"
                      min={-2}
                      max={6}
                      value={form.letterSpacing}
                      onChange={(e) =>
                        updateForm({
                          letterSpacing: parseInt(e.target.value, 10) || 0,
                        })
                      }
                      className="w-full h-9 px-3 rounded-lg bg-black/70 border border-white/15 text-[13px] text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] text-zinc-400 mb-1">
                      光标样式
                    </label>
                    <select
                      value={form.cursorStyle}
                      onChange={(e) =>
                        updateForm({
                          cursorStyle: e.target
                            .value as AppSettings['cursorStyle'],
                        })
                      }
                      className="w-full h-9 px-2.5 rounded-lg bg-black/70 border border-white/15 text-[13px] text-white"
                    >
                      <option value="block">块状 (Block)</option>
                      <option value="bar">竖线 (Bar)</option>
                      <option value="underline">下划线 (Underline)</option>
                    </select>
                  </div>
                </div>
              </section>

              {/* 3. 极客提示符与文件配色 */}
              <section className="p-5 rounded-2xl tms-card border border-white/10 space-y-4">
                <h3 className="text-[14px] font-semibold text-white">
                  极客提示符与文件配色
                </h3>

                <div>
                  <label className="block text-[12px] text-zinc-400 mb-2">
                    命令行提示符样式（新建终端 / SSH 会话生效）
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {(
                      [
                        {
                          id: 'hacker',
                          name: 'macOS 极客双行',
                          preview: '╭─ ⌘ user@host · ⎇ main\n╰─❯',
                          desc: '带 Git 分支与退出状态变色',
                        },
                        {
                          id: 'minimal',
                          name: 'macOS 极简单行',
                          preview: '⌘ user@host ~/dir ❯',
                          desc: '紧凑单行 ❯ 极客符号',
                        },
                        {
                          id: 'native',
                          name: '系统原生提示符',
                          preview: 'user@host:~$',
                          desc: '保留服务器原有 PS1 / $',
                        },
                      ] as {
                        id: PromptStyleId
                        name: string
                        preview: string
                        desc: string
                      }[]
                    ).map((opt) => {
                      const active = form.promptStyle === opt.id
                      return (
                        <button
                          type="button"
                          key={opt.id}
                          onClick={() => updateForm({ promptStyle: opt.id })}
                          className={`p-3 rounded-xl border text-left transition-all ${
                            active
                              ? 'border-[#00F5A0] bg-[#00F5A0]/[0.06]'
                              : 'border-white/10 bg-black/40 hover:border-white/25'
                          }`}
                        >
                          <div className="text-[12.5px] font-medium text-zinc-100">
                            {opt.name}
                          </div>
                          <div className="mt-1.5 px-2 py-1.5 rounded-md bg-[#0B0E14] font-mono text-[10.5px] text-[#34D399] whitespace-pre-line leading-snug border border-white/5">
                            {opt.preview}
                          </div>
                          <div className="mt-1.5 text-[11px] text-zinc-500">
                            {opt.desc}
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* Prompt Prefix Icon Series Picker */}
                <div className="pt-3 border-t border-white/[0.06] space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[13px] font-medium text-zinc-100">
                        命令提示符首位图标
                      </div>
                      <div className="text-[11.5px] text-zinc-500 mt-0.5">
                        支持选择整个系列（每条命令自动轮换 3 款图标）或单独锁定某一款，实时生效
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => updateForm({ promptIcon: 'default' })}
                      className={`px-3 py-1.5 rounded-lg border text-[12px] shrink-0 transition-all ${
                        form.promptIcon === 'default'
                          ? 'border-[#00F5A0] bg-[#00F5A0]/15 text-[#00F5A0] font-medium'
                          : 'border-white/10 bg-black/40 text-zinc-300 hover:border-white/25'
                      }`}
                    >
                      默认 ⌘ 符号
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {PROMPT_ICON_SERIES.map((series) => {
                      const isSeriesActive =
                        form.promptIcon === series.seriesValue
                      const hasChildActive = series.items.some(
                        (it) => form.promptIcon === it.id,
                      )
                      return (
                        <div
                          key={series.id}
                          className={`p-3 rounded-xl border transition-all space-y-2.5 ${
                            isSeriesActive
                              ? 'border-[#00F5A0] bg-[#00F5A0]/[0.06]'
                              : hasChildActive
                                ? 'border-white/30 bg-white/[0.03]'
                                : 'border-white/10 bg-black/40'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-[12.5px] font-semibold text-zinc-100 truncate">
                                {series.name}
                              </div>
                              <div className="text-[10.5px] text-zinc-500 truncate">
                                {series.subtitle}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                updateForm({ promptIcon: series.seriesValue })
                              }
                              className={`px-2 py-1 rounded-md text-[10.5px] font-medium shrink-0 transition-colors ${
                                isSeriesActive
                                  ? 'bg-[#00F5A0] text-black'
                                  : 'bg-white/10 text-zinc-200 hover:bg-white/20'
                              }`}
                            >
                              {isSeriesActive ? '已选轮换' : '全系列'}
                            </button>
                          </div>

                          <div className="grid grid-cols-3 gap-1.5">
                            {series.items.map((item) => {
                              const activeItem = form.promptIcon === item.id
                              return (
                                <button
                                  type="button"
                                  key={item.id}
                                  onClick={() =>
                                    updateForm({ promptIcon: item.id })
                                  }
                                  title={item.name}
                                  className={`group flex flex-col items-center justify-center p-2 rounded-lg border transition-all ${
                                    activeItem
                                      ? 'border-[#00F5A0] bg-[#00F5A0]/15 shadow-[0_0_12px_rgba(0,245,160,0.18)]'
                                      : 'border-white/10 bg-[#0B0E14]/80 hover:border-white/30'
                                  }`}
                                >
                                  <img
                                    src={item.src}
                                    alt={item.name}
                                    className="h-10 w-10 object-contain group-hover:scale-110 transition-transform"
                                    style={{
                                      filter: `drop-shadow(0 0 4px ${item.glow})`,
                                    }}
                                  />
                                  <span
                                    className={`mt-1 text-[10px] truncate max-w-full ${
                                      activeItem
                                        ? 'text-[#00F5A0] font-medium'
                                        : 'text-zinc-400'
                                    }`}
                                  >
                                    {item.name}
                                  </span>
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>

                <div className="pt-1 border-t border-white/[0.06]">
                  <Toggle
                    checked={form.fileColorEnhanced}
                    onChange={(v) => updateForm({ fileColorEnhanced: v })}
                    label="启用文件类型人眼视觉配色（终端 ls + SFTP）"
                    description="为目录(天蓝)、可执行(薄荷绿)、源码(翡翠)、配置(暖琥珀)、压缩包(珊瑚红)、媒体(浅紫)、文档(冰蓝)、日志(柔灰)自动适配低疲劳高辨识度配色"
                  />
                </div>
              </section>

              {/* 4. 窗口背景 (Direct opacity sliders, no 3-card selector or save hint) */}
              <section className="p-5 rounded-2xl tms-card border border-white/10 space-y-4">
                <h3 className="text-[14px] font-semibold text-white">窗口背景</h3>

                <div className="space-y-3.5">
                  <div>
                    <div className="flex items-center justify-between text-[12px] mb-1.5">
                      <span className="text-zinc-300">主页面不透明度</span>
                      <span className="font-mono text-[#00F5A0]">
                        {form.mainOpacity}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={20}
                      max={100}
                      step={1}
                      value={form.mainOpacity}
                      onChange={(e) =>
                        updateForm({
                          mainOpacity: parseInt(e.target.value, 10),
                        })
                      }
                      className="w-full accent-[#00F5A0] cursor-pointer"
                    />
                  </div>

                  <div className="pt-1 border-t border-white/[0.06]">
                    <Toggle
                      checked={form.terminalTranslucent}
                      onChange={(v) => updateForm({ terminalTranslucent: v })}
                      label="终端区域同步半透明毛玻璃"
                      description="开启后 SSH 与本地终端背景也按主页面不透明度透出桌面毛玻璃；关闭则终端保持纯色高对比"
                    />
                  </div>
                </div>
              </section>

              {/* 5. 终端交互与缓冲 */}
              <section className="p-5 rounded-2xl tms-card border border-white/10 space-y-3">
                <h3 className="text-[14px] font-semibold text-white">
                  终端交互与缓冲
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pb-2">
                  <div>
                    <label className="block text-[12px] text-zinc-400 mb-1">
                      终端渲染加速引擎
                    </label>
                    <select
                      value={form.rendererMode || 'auto'}
                      onChange={(e) =>
                        updateForm({
                          rendererMode: e.target
                            .value as AppSettings['rendererMode'],
                        })
                      }
                      className="w-full h-9 px-2.5 rounded-lg bg-black/70 border border-white/15 text-[13px] text-white"
                    >
                      <option value="auto">
                        智能 WebGL2 池（活跃加速·后台零显存）
                      </option>
                      <option value="webgl">WebGL2 硬件加速</option>
                      <option value="canvas">Canvas 2D 渲染</option>
                      <option value="dom">DOM 兼容模式</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[12px] text-zinc-400 mb-1">
                      历史回滚缓冲区 (行)
                    </label>
                    <select
                      value={form.scrollback}
                      onChange={(e) =>
                        updateForm({
                          scrollback: parseInt(e.target.value, 10) || 5000,
                        })
                      }
                      className="w-full h-9 px-2.5 rounded-lg bg-black/70 border border-white/15 text-[13px] text-white"
                    >
                      <option value={1000}>1,000 行（多开极致省内存）</option>
                      <option value={2000}>2,000 行</option>
                      <option value={5000}>5,000 行（默认推荐）</option>
                      <option value={10000}>10,000 行</option>
                      <option value={30000}>30,000 行</option>
                      <option value={50000}>50,000 行</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[12px] text-zinc-400 mb-1">
                      终端响铃提示
                    </label>
                    <select
                      value={form.bellStyle}
                      onChange={(e) =>
                        updateForm({
                          bellStyle: e.target.value as AppSettings['bellStyle'],
                        })
                      }
                      className="w-full h-9 px-2.5 rounded-lg bg-black/70 border border-white/15 text-[13px] text-white"
                    >
                      <option value="none">静音（关闭响铃）</option>
                      <option value="sound">提示音</option>
                    </select>
                  </div>
                </div>

                <div className="divide-y divide-white/[0.06]">
                  <Toggle
                    checked={form.cursorBlink}
                    onChange={(v) => updateForm({ cursorBlink: v })}
                    label="光标闪烁"
                    description="终端获得焦点时让光标周期性闪烁"
                  />
                  <Toggle
                    checked={form.copyOnSelect}
                    onChange={(v) => updateForm({ copyOnSelect: v })}
                    label="选中文本自动复制"
                    description="鼠标拖选终端内容后自动写入剪贴板"
                  />
                  <Toggle
                    checked={form.rightClickPaste}
                    onChange={(v) => updateForm({ rightClickPaste: v })}
                    label="右键快速粘贴"
                    description="在终端窗口内点击鼠标右键直接粘贴剪贴板文本"
                  />
                  <Toggle
                    checked={form.macOptionIsMeta}
                    onChange={(v) => updateForm({ macOptionIsMeta: v })}
                    label="Option 键作为 Meta 键 (macOS)"
                    description="支持终端内的 Alt+B / Alt+F / Alt+D 等快捷键"
                  />
                </div>
              </section>
            </>
          )}

          {/* TAB 2: Shell & SSH */}
          {activeTab === 'shell' && (
            <>
              <section className="p-5 rounded-2xl tms-card border border-white/10 space-y-4">
                <h3 className="text-[14px] font-semibold text-white">
                  本地终端 (Local Shell)
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[12px] text-zinc-400 mb-1">
                      本地 Shell 预设
                    </label>
                    <select
                      value={
                        shellPresets.some((p) => p.value === form.localShell)
                          ? form.localShell
                          : '__custom__'
                      }
                      onChange={(e) => {
                        if (e.target.value !== '__custom__') {
                          updateForm({ localShell: e.target.value })
                        }
                      }}
                      className="w-full h-9 px-2.5 rounded-lg bg-black/70 border border-white/15 text-[13px] text-white"
                    >
                      {shellPresets.map((p) => (
                        <option key={p.value} value={p.value}>
                          {p.label}
                        </option>
                      ))}
                      {!shellPresets.some((p) => p.value === form.localShell) && (
                        <option value="__custom__">自定义路径</option>
                      )}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[12px] text-zinc-400 mb-1">
                      自定义 Shell 路径（留空自动检测）
                    </label>
                    <input
                      type="text"
                      value={form.localShell}
                      onChange={(e) =>
                        updateForm({ localShell: e.target.value })
                      }
                      placeholder={
                        platform === 'windows' ? 'powershell.exe' : '/bin/zsh'
                      }
                      className="w-full h-9 px-3 rounded-lg bg-black/70 border border-white/15 text-[13px] font-mono text-white focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[12px] text-zinc-400 mb-1">
                    本地终端默认启动目录（留空使用用户主目录 ~）
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={form.localStartDir}
                      onChange={(e) =>
                        updateForm({ localStartDir: e.target.value })
                      }
                      placeholder="~"
                      className="flex-1 h-9 px-3 rounded-lg bg-black/70 border border-white/15 text-[13px] font-mono text-white focus:outline-none focus:border-blue-500"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        handlePickDir('选择本地终端默认工作目录', 'localStartDir')
                      }
                      className="px-3 h-9 rounded-lg bg-white/10 hover:bg-white/15 text-zinc-200 text-[12.5px] flex items-center gap-1.5"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>选择</span>
                    </button>
                  </div>
                </div>
              </section>

              <section className="p-5 rounded-2xl tms-card border border-white/10 space-y-4">
                <h3 className="text-[14px] font-semibold text-white">
                  SSH 连接默认参数
                </h3>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[12px] text-zinc-400 mb-1">
                      终端类型 (TERM)
                    </label>
                    <select
                      value={form.terminalType}
                      onChange={(e) =>
                        updateForm({
                          terminalType: e.target
                            .value as AppSettings['terminalType'],
                        })
                      }
                      className="w-full h-9 px-2.5 rounded-lg bg-black/70 border border-white/15 text-[12.5px] font-mono text-white"
                    >
                      <option value="xterm-256color">xterm-256color</option>
                      <option value="xterm">xterm</option>
                      <option value="screen-256color">screen-256color</option>
                      <option value="vt100">vt100</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[12px] text-zinc-400 mb-1">
                      默认端口
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={65535}
                      value={form.defaultSshPort}
                      onChange={(e) =>
                        updateForm({
                          defaultSshPort: parseInt(e.target.value, 10) || 22,
                        })
                      }
                      className="w-full h-9 px-3 rounded-lg bg-black/70 border border-white/15 text-[13px] font-mono text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] text-zinc-400 mb-1">
                      默认用户名
                    </label>
                    <input
                      type="text"
                      value={form.defaultSshUser}
                      onChange={(e) =>
                        updateForm({ defaultSshUser: e.target.value })
                      }
                      className="w-full h-9 px-3 rounded-lg bg-black/70 border border-white/15 text-[13px] font-mono text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] text-zinc-400 mb-1">
                      连接超时 (秒)
                    </label>
                    <input
                      type="number"
                      min={3}
                      max={180}
                      value={form.connectTimeout}
                      onChange={(e) =>
                        updateForm({
                          connectTimeout: parseInt(e.target.value, 10) || 15,
                        })
                      }
                      className="w-full h-9 px-3 rounded-lg bg-black/70 border border-white/15 text-[13px] text-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[12px] text-zinc-400 mb-1">
                    主机密钥指纹校验策略 (HostKey)
                  </label>
                  <select
                    value={form.hostKeyPolicy}
                    onChange={(e) =>
                      updateForm({
                        hostKeyPolicy: e.target
                          .value as AppSettings['hostKeyPolicy'],
                      })
                    }
                    className="w-full h-9 px-2.5 rounded-lg bg-black/70 border border-white/15 text-[13px] text-white"
                  >
                    <option value="accept-new">
                      首次自动信任并记录（accept-new / TOFU，推荐）
                    </option>
                    <option value="strict">
                      严格校验（仅允许 known_hosts 中已记录主机）
                    </option>
                    <option value="ignore">
                      跳过指纹校验（适合频繁重装的内网测试环境）
                    </option>
                  </select>
                </div>

                <div className="divide-y divide-white/[0.06] pt-1">
                  <div className="pb-2">
                    <Toggle
                      checked={form.keepAliveEnabled}
                      onChange={(v) => updateForm({ keepAliveEnabled: v })}
                      label="启用 SSH KeepAlive 心跳保活"
                      description="定期发送心跳包防止防火墙或 NAT 断开空闲连接"
                    />
                    {form.keepAliveEnabled && (
                      <div className="mt-2 flex items-center gap-3 pl-1">
                        <span className="text-[12px] text-zinc-400">
                          心跳间隔
                        </span>
                        <input
                          type="number"
                          min={5}
                          max={600}
                          value={form.keepAliveInterval}
                          onChange={(e) =>
                            updateForm({
                              keepAliveInterval:
                                parseInt(e.target.value, 10) || 30,
                            })
                          }
                          className="w-24 h-8 px-2.5 rounded-lg bg-black/70 border border-white/15 text-[12.5px] text-white"
                        />
                        <span className="text-[12px] text-zinc-500">秒</span>
                      </div>
                    )}
                  </div>

                  <div className="pt-2">
                    <Toggle
                      checked={form.autoReconnect}
                      onChange={(v) => updateForm({ autoReconnect: v })}
                      label="断线自动重连"
                      description="SSH 会话意外中断时自动按设定延迟尝试重新连接"
                    />
                    {form.autoReconnect && (
                      <div className="mt-2 flex items-center gap-3 pl-1">
                        <span className="text-[12px] text-zinc-400">
                          重连等待
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={60}
                          value={form.reconnectDelay}
                          onChange={(e) =>
                            updateForm({
                              reconnectDelay: parseInt(e.target.value, 10) || 5,
                            })
                          }
                          className="w-24 h-8 px-2.5 rounded-lg bg-black/70 border border-white/15 text-[12.5px] text-white"
                        />
                        <span className="text-[12px] text-zinc-500">秒</span>
                      </div>
                    )}
                  </div>
                </div>
              </section>
            </>
          )}

          {/* TAB 3: File Transfer (SFTP) */}
          {activeTab === 'sftp' && (
            <>
              <section className="p-5 rounded-2xl tms-card border border-white/10 space-y-4">
                <h3 className="text-[14px] font-semibold text-white">
                  下载与传输策略
                </h3>

                <div>
                  <label className="block text-[12px] text-zinc-400 mb-1">
                    默认本地下载目录（留空则按系统默认位置）
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={form.sftpDownloadDir}
                      onChange={(e) =>
                        updateForm({ sftpDownloadDir: e.target.value })
                      }
                      placeholder="~/Downloads"
                      className="flex-1 h-9 px-3 rounded-lg bg-black/70 border border-white/15 text-[13px] font-mono text-white focus:outline-none focus:border-blue-500"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        handlePickDir('选择默认 SFTP 下载目录', 'sftpDownloadDir')
                      }
                      className="px-3 h-9 rounded-lg bg-white/10 hover:bg-white/15 text-zinc-200 text-[12.5px] flex items-center gap-1.5"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>选择</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[12px] text-zinc-400 mb-1">
                      同名文件冲突处理
                    </label>
                    <select
                      value={form.sftpConflictAction}
                      onChange={(e) =>
                        updateForm({
                          sftpConflictAction: e.target
                            .value as AppSettings['sftpConflictAction'],
                        })
                      }
                      className="w-full h-9 px-2.5 rounded-lg bg-black/70 border border-white/15 text-[13px] text-white"
                    >
                      <option value="overwrite">直接覆盖同名文件</option>
                      <option value="rename">自动重命名（如 file (1).txt）</option>
                      <option value="skip">跳过已存在的文件</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[12px] text-zinc-400 mb-1">
                      传输缓冲区大小
                    </label>
                    <select
                      value={form.sftpBufferSizeKB}
                      onChange={(e) =>
                        updateForm({
                          sftpBufferSizeKB: parseInt(
                            e.target.value,
                            10,
                          ) as AppSettings['sftpBufferSizeKB'],
                        })
                      }
                      className="w-full h-9 px-2.5 rounded-lg bg-black/70 border border-white/15 text-[13px] text-white"
                    >
                      <option value={32}>32 KB（低带宽稳定）</option>
                      <option value={64}>64 KB（默认平衡）</option>
                      <option value={128}>128 KB（局域网加速）</option>
                      <option value={256}>256 KB（大文件高速）</option>
                    </select>
                  </div>
                </div>

                <div className="divide-y divide-white/[0.06]">
                  <Toggle
                    checked={form.sftpAskDownloadPath}
                    onChange={(v) => updateForm({ sftpAskDownloadPath: v })}
                    label="下载前每次询问保存路径"
                    description="关闭且设置了默认下载目录时，点击下载将直接保存至默认目录"
                  />
                  <Toggle
                    checked={form.sftpPreserveMtime}
                    onChange={(v) => updateForm({ sftpPreserveMtime: v })}
                    label="保留文件修改时间 (mtime)"
                    description="上传与下载完成后自动同步原始文件的最后修改时间戳"
                  />
                </div>
              </section>

              <section className="p-5 rounded-2xl tms-card border border-white/10 space-y-4">
                <h3 className="text-[14px] font-semibold text-white">
                  目录浏览与联动
                </h3>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[12px] text-zinc-400 mb-1">
                      默认排序字段
                    </label>
                    <select
                      value={form.sftpSortBy}
                      onChange={(e) =>
                        updateForm({
                          sftpSortBy: e.target
                            .value as AppSettings['sftpSortBy'],
                        })
                      }
                      className="w-full h-9 px-2.5 rounded-lg bg-black/70 border border-white/15 text-[13px] text-white"
                    >
                      <option value="name">按名称</option>
                      <option value="size">按文件大小</option>
                      <option value="modTime">按修改时间</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[12px] text-zinc-400 mb-1">
                      排序方向
                    </label>
                    <select
                      value={form.sftpSortOrder}
                      onChange={(e) =>
                        updateForm({
                          sftpSortOrder: e.target
                            .value as AppSettings['sftpSortOrder'],
                        })
                      }
                      className="w-full h-9 px-2.5 rounded-lg bg-black/70 border border-white/15 text-[13px] text-white"
                    >
                      <option value="asc">升序 (A → Z / 旧 → 新)</option>
                      <option value="desc">降序 (Z → A / 新 → 旧)</option>
                    </select>
                  </div>
                </div>

                <div className="divide-y divide-white/[0.06]">
                  <Toggle
                    checked={form.showHiddenFiles}
                    onChange={(v) => updateForm({ showHiddenFiles: v })}
                    label="默认显示隐藏文件"
                    description="打开 SFTP 目录时默认展示以 . 开头的隐藏文件与目录"
                  />
                  <Toggle
                    checked={form.sftpFollowTerminal}
                    onChange={(v) => updateForm({ sftpFollowTerminal: v })}
                    label="SFTP 侧边栏跟随终端目录 (OSC 7)"
                    description="当远程 Shell 上报当前路径时，自动同步终端右侧 SFTP 面板目录"
                  />
                </div>
              </section>
            </>
          )}

          {/* TAB 4: Data & Security */}
          {activeTab === 'data' && (
            <>
              <section className="p-5 rounded-2xl tms-card border border-white/10 space-y-3">
                <h3 className="text-[14px] font-semibold text-white">
                  数据存储与备份
                </h3>
                <div>
                  <div className="text-[12px] text-zinc-400 mb-1">
                    本地配置目录
                  </div>
                  <div className="flex items-center gap-2 text-[12px] text-zinc-300 font-mono bg-black/60 px-3 py-2 rounded-lg border border-white/5">
                    <Folder className="w-3.5 h-3.5 shrink-0 text-zinc-500" />
                    <span className="truncate">
                      {configDir || '本地应用配置目录'}
                    </span>
                  </div>
                </div>
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={handleExport}
                    className="px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-zinc-200 text-[12.5px] inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>导出主机与设置 JSON（不含密码明文）</span>
                  </button>
                </div>
              </section>

              <section className="p-5 rounded-2xl tms-card border border-white/10 space-y-3">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-amber-400" />
                  <h3 className="text-[14px] font-semibold text-white">
                    已知主机指纹 (known_hosts)
                  </h3>
                </div>
                <div className="text-[12px] text-zinc-400">
                  如果远端服务器重装系统导致 SSH 提示「主机指纹已变更」，可清空本地指纹缓存后重新连接。
                </div>
                <div className="text-[11.5px] text-zinc-400 font-mono bg-black/60 px-3 py-2 rounded-lg border border-white/5 truncate">
                  {knownHostsPath || 'known_hosts'}
                </div>
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={handleClearKnownHosts}
                    className="px-3.5 py-2 rounded-lg bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-300 text-[12.5px] inline-flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>清空 known_hosts 指纹记录</span>
                  </button>
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
