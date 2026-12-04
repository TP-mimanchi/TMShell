import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowRightLeft,
  Check,
  Loader2,
  Plug,
  PlugZap,
  Server,
} from 'lucide-react'
import { AppSettings, HostConfig, SFTPFileInfo } from '../types'
import { api } from '../api'
import { SftpDragPayload, SftpPanel } from './SftpPanel'
import { HostRackIcon } from './PremiumIcons'

interface SftpPageProps {
  hosts: HostConfig[]
  settings: AppSettings
  initialHostId?: string
  onNotify: (msg: string, type?: 'info' | 'error') => void
}

type PaneSide = 'left' | 'right'

interface PaneState {
  selectedHostId: string
  connectedHostId: string | null
  sessionId: string | null
  initialPath: string
  cwd: string
  connecting: boolean
  error: string
  refreshToken: number
}

function makeInitialPane(defaultHostId: string): PaneState {
  return {
    selectedHostId: defaultHostId,
    connectedHostId: null,
    sessionId: null,
    initialPath: '/',
    cwd: '/',
    connecting: false,
    error: '',
    refreshToken: 0,
  }
}

export const SftpPage: React.FC<SftpPageProps> = ({
  hosts,
  settings,
  initialHostId,
  onNotify,
}) => {
  const [leftPane, setLeftPane] = useState<PaneState>(() =>
    makeInitialPane(initialHostId || hosts[0]?.id || ''),
  )
  const [rightPane, setRightPane] = useState<PaneState>(() =>
    makeInitialPane(hosts[1]?.id || hosts[0]?.id || ''),
  )
  const [activeDrag, setActiveDrag] = useState<SftpDragPayload | null>(null)

  const sessionsRef = useRef<{ left: string | null; right: string | null }>({
    left: null,
    right: null,
  })
  const connectSeqRef = useRef<{ left: number; right: number }>({
    left: 0,
    right: 0,
  })
  const unmountedRef = useRef(false)
  const panesRef = useRef<{ left: PaneState; right: PaneState }>({
    left: leftPane,
    right: rightPane,
  })
  panesRef.current = { left: leftPane, right: rightPane }

  // Keep default selections valid if hosts load asynchronously
  useEffect(() => {
    if (hosts.length === 0) return
    setLeftPane((prev) =>
      prev.selectedHostId ? prev : { ...prev, selectedHostId: hosts[0].id },
    )
    setRightPane((prev) =>
      prev.selectedHostId
        ? prev
        : { ...prev, selectedHostId: hosts[1]?.id || hosts[0].id },
    )
  }, [hosts])

  // Close both SFTP sessions cleanly when leaving SftpPage (and invalidate any in-flight dials)
  useEffect(() => {
    unmountedRef.current = false
    return () => {
      unmountedRef.current = true
      connectSeqRef.current.left += 1
      connectSeqRef.current.right += 1
      if (sessionsRef.current.left) {
        api.closeSFTP(sessionsRef.current.left).catch(() => {})
        sessionsRef.current.left = null
      }
      if (sessionsRef.current.right) {
        api.closeSFTP(sessionsRef.current.right).catch(() => {})
        sessionsRef.current.right = null
      }
    }
  }, [])

  const updatePane = useCallback(
    (side: PaneSide, updater: (prev: PaneState) => PaneState) => {
      if (side === 'left') {
        setLeftPane(updater)
      } else {
        setRightPane(updater)
      }
    },
    [],
  )

  const connectPane = useCallback(
    async (side: PaneSide, hostId: string) => {
      if (!hostId) return
      const reqSeq = ++connectSeqRef.current[side]
      updatePane(side, (prev) => ({
        ...prev,
        selectedHostId: hostId,
        connecting: true,
        error: '',
      }))
      try {
        const oldSession = sessionsRef.current[side]
        if (oldSession) {
          sessionsRef.current[side] = null
          await api.closeSFTP(oldSession).catch(() => {})
        }
        if (unmountedRef.current || connectSeqRef.current[side] !== reqSeq) {
          return
        }
        const nextId = `sftp_${side}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
        const wd = await api.openStandaloneSFTP(nextId, hostId)
        if (unmountedRef.current || connectSeqRef.current[side] !== reqSeq) {
          // Unmounted or superseded while SSH/SFTP handshake was in flight: close immediately
          api.closeSFTP(nextId).catch(() => {})
          return
        }
        const resolvedWd = wd || '/'
        sessionsRef.current[side] = nextId
        updatePane(side, (prev) => ({
          ...prev,
          selectedHostId: hostId,
          connectedHostId: hostId,
          sessionId: nextId,
          initialPath: resolvedWd,
          cwd: resolvedWd,
          connecting: false,
          error: '',
        }))
      } catch (err: any) {
        if (unmountedRef.current || connectSeqRef.current[side] !== reqSeq) {
          return
        }
        const msg = String(err?.message || err)
        updatePane(side, (prev) => ({
          ...prev,
          connecting: false,
          error: msg,
        }))
        onNotify(`SFTP 连接失败：${msg}`, 'error')
      }
    },
    [onNotify, updatePane],
  )

  const disconnectPane = useCallback(
    async (side: PaneSide) => {
      connectSeqRef.current[side] += 1
      const oldSession = sessionsRef.current[side]
      sessionsRef.current[side] = null
      if (oldSession) {
        await api.closeSFTP(oldSession).catch(() => {})
      }
      if (unmountedRef.current) return
      updatePane(side, (prev) => ({
        ...prev,
        connecting: false,
        connectedHostId: null,
        sessionId: null,
        error: '',
      }))
    },
    [updatePane],
  )

  // Auto-connect left pane when navigated from a host's SFTP button
  useEffect(() => {
    if (initialHostId) {
      connectPane('left', initialHostId)
    }
  }, [initialHostId, connectPane])

  const executeCrossPaneTransfer = useCallback(
    async (
      srcSide: PaneSide,
      srcSessionId: string,
      item: SFTPFileInfo,
      explicitTargetDir?: string,
    ) => {
      const dstSide: PaneSide = srcSide === 'left' ? 'right' : 'left'
      const dstPane = panesRef.current[dstSide]
      if (!dstPane.sessionId) {
        onNotify(
          `请先在${dstSide === 'left' ? '左侧' : '右侧'}卡片连接目标服务器`,
          'error',
        )
        return
      }
      const targetDir = explicitTargetDir || dstPane.cwd || '/'
      try {
        await api.sftpTransferBetween(
          srcSessionId,
          item.path,
          dstPane.sessionId,
          targetDir,
        )
        updatePane(dstSide, (prev) => ({
          ...prev,
          refreshToken: prev.refreshToken + 1,
        }))
      } catch (err: any) {
        onNotify(`服务器互传失败：${String(err?.message || err)}`, 'error')
      }
    },
    [onNotify, updatePane],
  )

  const getHostById = (id: string | null) =>
    id ? hosts.find((h) => h.id === id) || null : null

  const renderPaneCard = (side: PaneSide) => {
    const pane = side === 'left' ? leftPane : rightPane
    const peerPane = side === 'left' ? rightPane : leftPane
    const connectedHost = getHostById(pane.connectedHostId)
    const peerHost = getHostById(peerPane.connectedHostId)
    const sideTitle = side === 'left' ? '左侧服务器' : '右侧服务器'

    return (
      <section
        key={side}
        className="min-h-0 min-w-0 rounded-2xl border border-white/[0.12] flex flex-col overflow-hidden transition-all"
        style={{
          background: 'rgba(20, 20, 24, 0.28)',
          backdropFilter: 'blur(26px) saturate(165%)',
          WebkitBackdropFilter: 'blur(26px) saturate(165%)',
          boxShadow:
            '0 16px 40px rgba(0, 0, 0, 0.34), inset 0 1px 0 rgba(255, 255, 255, 0.10)',
        }}
      >
        {/* Card Header */}
        <div className="h-11 px-3.5 border-b border-white/[0.08] flex items-center justify-between gap-2.5 shrink-0 bg-white/[0.02]">
          <div className="flex items-center gap-2.5 min-w-0">
            {pane.sessionId ? (
              <>
                <HostRackIcon className="w-6 h-6 shrink-0" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#30D158] shrink-0" />
                    <span className="text-[13px] font-medium text-white truncate">
                      {connectedHost?.name || sideTitle}
                    </span>
                  </div>
                  {connectedHost && (
                    <div className="text-[10.5px] text-zinc-400 font-mono truncate leading-tight">
                      {connectedHost.username}@{connectedHost.host}:
                      {connectedHost.port}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="flex items-center gap-2 text-[12.5px] text-zinc-300">
                <span className="w-1.5 h-1.5 rounded-full bg-zinc-500 shrink-0" />
                <span className="font-medium">{sideTitle}</span>
                <span className="text-[11px] text-zinc-500">未连接</span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {pane.sessionId && (
              <button
                type="button"
                onClick={() => disconnectPane(side)}
                title="断开当前服务器并重新选择"
                className="h-7 px-2.5 rounded-lg bg-white/[0.07] hover:bg-rose-500/20 border border-white/[0.10] hover:border-rose-400/30 text-zinc-300 hover:text-rose-200 text-[11.5px] flex items-center gap-1.5 transition-colors"
              >
                <PlugZap className="w-3.5 h-3.5" />
                <span>断开</span>
              </button>
            )}
          </div>
        </div>

        {/* Card Body */}
        <div className="flex-1 min-h-0 relative">
          {pane.sessionId ? (
            <SftpPanel
              sessionId={pane.sessionId}
              initialPath={pane.initialPath}
              settings={settings}
              paneSide={side}
              peerConnected={Boolean(peerPane.sessionId)}
              peerLabel={peerHost?.name}
              refreshToken={pane.refreshToken}
              onCwdChange={(nextCwd) =>
                updatePane(side, (prev) =>
                  prev.cwd === nextCwd ? prev : { ...prev, cwd: nextCwd },
                )
              }
              onTransferToPeer={(item) => {
                if (pane.sessionId) {
                  executeCrossPaneTransfer(side, pane.sessionId, item)
                }
              }}
              onDragItemStart={(item) => {
                if (pane.sessionId) {
                  setActiveDrag({
                    sourceSessionId: pane.sessionId,
                    sourceSide: side,
                    item,
                  })
                }
              }}
              onDragItemEnd={() => setActiveDrag(null)}
              activeDrag={activeDrag}
              onDropFromPeer={(payload, targetDir) => {
                setActiveDrag(null)
                executeCrossPaneTransfer(
                  payload.sourceSide,
                  payload.sourceSessionId,
                  payload.item,
                  targetDir,
                )
              }}
              onNotify={onNotify}
            />
          ) : (
            /* Centered Monochrome Frosted Glass Server Selector Card */
            <div className="h-full w-full flex items-center justify-center p-5">
              <div
                className="w-full max-w-[340px] rounded-2xl border border-white/[0.14] p-4 flex flex-col gap-3.5"
                style={{
                  background: 'rgba(24, 24, 30, 0.34)',
                  backdropFilter: 'blur(32px) saturate(180%)',
                  WebkitBackdropFilter: 'blur(32px) saturate(180%)',
                  boxShadow:
                    '0 20px 50px rgba(0, 0, 0, 0.44), inset 0 1px 0 rgba(255, 255, 255, 0.14)',
                }}
              >
                <div className="flex items-center gap-3">
                  <HostRackIcon className="w-9 h-9 shrink-0 drop-shadow-[0_4px_10px_rgba(0,0,0,0.45)]" />
                  <div className="min-w-0">
                    <h3 className="text-[14px] font-semibold text-white">
                      选择{sideTitle}
                    </h3>
                    <p className="text-[11px] text-zinc-400 mt-0.5 flex items-center gap-1">
                      <ArrowRightLeft className="w-3 h-3 shrink-0" />
                      <span>支持右键 / 拖拽双端互传与本地上传</span>
                    </p>
                  </div>
                </div>

                {hosts.length === 0 ? (
                  <div className="py-6 px-3 rounded-xl bg-black/25 border border-white/[0.06] text-center text-[12px] text-zinc-400 flex flex-col items-center gap-2">
                    <Server className="w-6 h-6 text-zinc-500" />
                    <span>暂无主机，请先在「主机」页面添加 SSH 服务器</span>
                  </div>
                ) : (
                  <div className="max-h-[220px] overflow-y-auto space-y-1 pr-0.5">
                    {hosts.map((h) => {
                      const selected = pane.selectedHostId === h.id
                      return (
                        <button
                          key={h.id}
                          type="button"
                          onClick={() =>
                            updatePane(side, (prev) => ({
                              ...prev,
                              selectedHostId: h.id,
                              error: '',
                            }))
                          }
                          onDoubleClick={() => connectPane(side, h.id)}
                          className={`w-full px-2.5 py-2 rounded-xl flex items-center gap-2.5 text-left transition-colors ${
                            selected
                              ? 'bg-[rgba(48,48,54,0.52)] text-white'
                              : 'bg-transparent hover:bg-[rgba(48,48,54,0.26)] text-zinc-300 hover:text-white'
                          }`}
                        >
                          <HostRackIcon className="w-7 h-7 shrink-0" />
                          <div className="min-w-0 flex-1">
                            <div className="text-[12.5px] font-medium truncate">
                              {h.name}
                            </div>
                            <div className="text-[10.5px] text-zinc-400 font-mono truncate">
                              {h.username}@{h.host}:{h.port}
                            </div>
                          </div>
                          {selected && (
                            <Check className="w-3.5 h-3.5 text-white/90 shrink-0" />
                          )}
                        </button>
                      )
                    })}
                  </div>
                )}

                {pane.error && (
                  <div className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 border border-rose-400/25 text-rose-200 text-[11.5px] break-words">
                    {pane.error}
                  </div>
                )}

                <button
                  type="button"
                  disabled={!pane.selectedHostId || pane.connecting}
                  onClick={() => connectPane(side, pane.selectedHostId)}
                  className="w-full h-9 rounded-xl bg-white hover:bg-zinc-200 disabled:opacity-40 text-zinc-950 text-[12.5px] font-semibold flex items-center justify-center gap-1.5 transition-colors"
                >
                  {pane.connecting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>正在建立 SFTP 连接...</span>
                    </>
                  ) : (
                    <>
                      <Plug className="w-3.5 h-3.5" />
                      <span>连接 SFTP</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      </section>
    )
  }

  return (
    <div className="h-full w-full p-3.5 grid grid-cols-2 gap-3.5 bg-transparent text-zinc-100 overflow-hidden">
      {renderPaneCard('left')}
      {renderPaneCard('right')}
    </div>
  )
}
