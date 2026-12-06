import React, { memo, useCallback, useEffect, useRef, useState } from 'react'
import { IDecoration, IMarker, Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { SearchAddon } from '@xterm/addon-search'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { WebglAddon } from '@xterm/addon-webgl'
import { CanvasAddon } from '@xterm/addon-canvas'
import {
  Activity,
  Check,
  Cpu,
  FolderOpen,
  HardDrive,
  MemoryStick,
  Palette,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import {
  AppSettings,
  CommandSnippet,
  RendererMode,
  ServerMetrics,
  TERMINAL_THEMES,
  TerminalTab,
  TerminalThemeId,
  hexToRgba,
} from '../types'
import { PROMPT_ICON_SERIES, resolvePromptIcon } from '../promptIcons'
import { api } from '../api'
import { SftpPanel } from './SftpPanel'
import { SnippetsPopover } from './SnippetsPopover'

interface PromptDecorationEntry {
  deco: IDecoration
  marker: IMarker
  x: number
  index: number
  el: HTMLElement | null
}

// Lightweight DOM badge without CSS `filter: drop-shadow(...)` so WebKit never
// allocates offscreen GPU compositing bitmaps per prompt line across 10+ tabs.
function renderPromptIconInto(
  el: HTMLElement,
  promptIcon: string | undefined,
  promptIndex: number,
  fontSize: number,
  cyanHex: string,
) {
  el.style.pointerEvents = 'none'
  el.style.overflow = 'visible'
  el.innerHTML = ''

  const wrap = document.createElement('div')
  wrap.style.width = '100%'
  wrap.style.height = '100%'
  wrap.style.display = 'flex'
  wrap.style.alignItems = 'center'
  wrap.style.justifyContent = 'flex-start'
  wrap.style.overflow = 'visible'
  wrap.style.pointerEvents = 'none'

  const item = resolvePromptIcon(promptIcon, promptIndex)
  if (!item) {
    const span = document.createElement('span')
    span.textContent = '⌘'
    span.style.color = cyanHex
    span.style.fontSize = `${fontSize}px`
    span.style.lineHeight = '1'
    span.style.fontWeight = '600'
    wrap.appendChild(span)
    el.appendChild(wrap)
    return
  }

  const img = document.createElement('img')
  img.src = item.src
  img.alt = item.name
  img.decoding = 'async'
  img.draggable = false
  if (item.wide) {
    img.style.width = `${Math.round(fontSize * 1.95)}px`
    img.style.height = `${Math.round(fontSize * 1.25)}px`
  } else {
    img.style.width = `${Math.round(fontSize * 1.55)}px`
    img.style.height = `${Math.round(fontSize * 1.55)}px`
  }
  img.style.objectFit = 'contain'
  img.style.flexShrink = '0'
  img.style.userSelect = 'none'
  wrap.appendChild(img)
  el.appendChild(wrap)
}

export interface TerminalViewProps {
  tab: TerminalTab
  visible: boolean
  focused: boolean
  splitMode?: boolean
  reconnectToken?: number
  broadcastActive?: boolean
  snippets: CommandSnippet[]
  settings: AppSettings
  onFocusPane: (tabId: string) => void
  onConnIdChange: (tabId: string, connId: string) => void
  onBroadcastInput?: (sourceConnId: string, data: string) => void
  onSaveSnippet: (sn: CommandSnippet) => Promise<void>
  onDeleteSnippet: (id: string) => Promise<void>
  onUpdateSettings: (next: AppSettings) => void
  onStatusChange: (
    tabId: string,
    status: TerminalTab['status'],
    errorMessage?: string,
  ) => void
  onNotify: (msg: string, type?: 'info' | 'error') => void
}

let sharedBellAudioCtx: AudioContext | null = null

function playTerminalBellTone() {
  try {
    if (!sharedBellAudioCtx || sharedBellAudioCtx.state === 'closed') {
      sharedBellAudioCtx = new AudioContext()
    }
    const ctx = sharedBellAudioCtx
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {})
    }
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.value = 880
    gain.gain.value = 0.05
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.onended = () => {
      osc.disconnect()
      gain.disconnect()
    }
    osc.start()
    osc.stop(ctx.currentTime + 0.08)
  } catch {
    // ignore audio unavailability
  }
}

// Keep decoration count lean (64 recent prompts) so xterm's per-frame marker walk stays O(1)
const MAX_PROMPT_DECORATIONS = 64
const MAX_IN_FLIGHT_WRITES = 2
const MAX_PENDING_BYTES = 1536 * 1024 // 1.5 MB OOM shield per tab
const KEEP_TAIL_BYTES = 512 * 1024

function decodeBase64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64)
  const len = bin.length
  const bytes = new Uint8Array(len)
  for (let i = 0; i < len; i++) {
    bytes[i] = bin.charCodeAt(i)
  }
  return bytes
}

function mergeByteChunks(chunks: Uint8Array[], totalLen: number): Uint8Array {
  if (chunks.length === 1) return chunks[0]
  const out = new Uint8Array(totalLen)
  let offset = 0
  for (let i = 0; i < chunks.length; i++) {
    out.set(chunks[i], offset)
    offset += chunks[i].length
  }
  return out
}

const TerminalViewInner: React.FC<TerminalViewProps> = ({
  tab,
  visible,
  focused,
  splitMode = false,
  reconnectToken = 0,
  broadcastActive = false,
  snippets,
  settings,
  onFocusPane,
  onConnIdChange,
  onBroadcastInput,
  onSaveSnippet,
  onDeleteSnippet,
  onUpdateSettings,
  onStatusChange,
  onNotify,
}) => {
  const containerRef = useRef<HTMLDivElement>(null)
  const termRef = useRef<Terminal | null>(null)
  const fitRef = useRef<FitAddon | null>(null)
  const searchRef = useRef<SearchAddon | null>(null)
  const webglRef = useRef<WebglAddon | null>(null)
  const canvasRef = useRef<CanvasAddon | null>(null)
  const activeRendererKindRef = useRef<'none' | 'webgl' | 'canvas'>('none')

  const settingsRef = useRef<AppSettings>(settings)
  const prevSettingsRef = useRef<AppSettings>(settings)
  const visibleRef = useRef<boolean>(visible)
  const broadcastRef = useRef<boolean>(broadcastActive)
  const onBroadcastRef = useRef(onBroadcastInput)
  const onConnIdChangeRef = useRef(onConnIdChange)

  const connIdRef = useRef<string>('')
  const connSeqRef = useRef<number>(0)
  const reconnectTimerRef = useRef<number | null>(null)
  const unmountedRef = useRef<boolean>(false)
  const decorationsRef = useRef<PromptDecorationEntry[]>([])
  const promptIconSeqRef = useRef<number>(0)
  const lastDimsRef = useRef<{ cols: number; rows: number }>({ cols: 0, rows: 0 })

  // Output write flow-control & background tab coalescing state
  const pendingChunksRef = useRef<Uint8Array[]>([])
  const pendingBytesRef = useRef<number>(0)
  const inFlightWritesRef = useRef<number>(0)
  const flushRafRef = useRef<number | null>(null)
  const bgFlushTimerRef = useRef<number | null>(null)

  settingsRef.current = settings
  visibleRef.current = visible
  broadcastRef.current = broadcastActive
  onBroadcastRef.current = onBroadcastInput
  onConnIdChangeRef.current = onConnIdChange

  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [themeMenuOpen, setThemeMenuOpen] = useState(false)
  const [iconMenuOpen, setIconMenuOpen] = useState(false)
  const [sftpOpen, setSftpOpen] = useState(false)
  const [sftpSessionId, setSftpSessionId] = useState<string>('')
  const [sftpReadyPath, setSftpReadyPath] = useState<string | null>(null)
  const [sftpLoading, setSftpLoading] = useState(false)
  const [oscPath, setOscPath] = useState<string | undefined>(undefined)
  const [metrics, setMetrics] = useState<ServerMetrics | null>(null)

  const currentThemeObj =
    TERMINAL_THEMES[settings.theme] || TERMINAL_THEMES.cyber

  const isTranslucent = (s: AppSettings) =>
    Boolean(s.terminalTranslucent && (s.mainOpacity ?? 72) < 100)

  const resolveTerminalTheme = (s: AppSettings) => {
    const base =
      TERMINAL_THEMES[s.theme]?.xterm || TERMINAL_THEMES.cyber.xterm
    if (isTranslucent(s)) {
      return {
        ...base,
        background: 'rgba(0, 0, 0, 0)',
      }
    }
    return base
  }

  const mainOpacity = settings.mainOpacity ?? 72
  const resolvedContainerBg =
    settings.terminalTranslucent && mainOpacity < 100
      ? hexToRgba(currentThemeObj.xterm.background, mainOpacity / 100)
      : currentThemeObj.xterm.background

  // Active-only GPU Renderer Lifecycle:
  // Attaches WebGL (or Canvas fallback) ONLY when the tab is visible on screen,
  // and disposes GPU resources immediately when hidden so 10-30+ tabs use near-zero GPU RAM!
  const syncRenderer = useCallback(
    (term: Terminal | null, isVis: boolean, mode: RendererMode) => {
      if (!term || !isVis || mode === 'dom') {
        if (webglRef.current) {
          try {
            webglRef.current.dispose()
          } catch {
            // ignore
          }
          webglRef.current = null
        }
        if (canvasRef.current) {
          try {
            canvasRef.current.dispose()
          } catch {
            // ignore
          }
          canvasRef.current = null
        }
        activeRendererKindRef.current = 'none'
        return
      }

      const wantWebgl = mode === 'auto' || mode === 'webgl'
      if (wantWebgl) {
        if (activeRendererKindRef.current === 'webgl' && webglRef.current) {
          return
        }
        if (canvasRef.current) {
          try {
            canvasRef.current.dispose()
          } catch {
            // ignore
          }
          canvasRef.current = null
        }
        try {
          const wgl = new WebglAddon()
          wgl.onContextLoss(() => {
            try {
              wgl.dispose()
            } catch {
              // ignore
            }
            if (webglRef.current === wgl) {
              webglRef.current = null
              activeRendererKindRef.current = 'none'
              // Automatically recover with Canvas2D renderer on context eviction
              if (visibleRef.current && termRef.current) {
                try {
                  const cv = new CanvasAddon()
                  termRef.current.loadAddon(cv)
                  canvasRef.current = cv
                  activeRendererKindRef.current = 'canvas'
                } catch {
                  // fallback to DOM
                }
              }
            }
          })
          term.loadAddon(wgl)
          webglRef.current = wgl
          activeRendererKindRef.current = 'webgl'
          return
        } catch {
          // WebGL2 unavailable -> gracefully fall through to CanvasAddon
          webglRef.current = null
          activeRendererKindRef.current = 'none'
        }
      }

      if (activeRendererKindRef.current === 'canvas' && canvasRef.current) {
        return
      }
      if (webglRef.current) {
        try {
          webglRef.current.dispose()
        } catch {
          // ignore
        }
        webglRef.current = null
      }
      try {
        const cv = new CanvasAddon()
        term.loadAddon(cv)
        canvasRef.current = cv
        activeRendererKindRef.current = 'canvas'
      } catch {
        activeRendererKindRef.current = 'none'
      }
    },
    [],
  )

  const flushPendingWrites = useCallback(() => {
    if (flushRafRef.current !== null) {
      window.cancelAnimationFrame(flushRafRef.current)
      flushRafRef.current = null
    }
    if (bgFlushTimerRef.current !== null) {
      window.clearTimeout(bgFlushTimerRef.current)
      bgFlushTimerRef.current = null
    }
    const term = termRef.current
    if (!term || pendingBytesRef.current === 0) return
    if (inFlightWritesRef.current >= MAX_IN_FLIGHT_WRITES) return

    const merged = mergeByteChunks(
      pendingChunksRef.current,
      pendingBytesRef.current,
    )
    pendingChunksRef.current = []
    pendingBytesRef.current = 0
    inFlightWritesRef.current += 1

    term.write(merged, () => {
      inFlightWritesRef.current = Math.max(0, inFlightWritesRef.current - 1)
      if (pendingBytesRef.current > 0 && !unmountedRef.current) {
        if (visibleRef.current) {
          if (flushRafRef.current === null) {
            flushRafRef.current = window.requestAnimationFrame(flushPendingWrites)
          }
        } else if (bgFlushTimerRef.current === null) {
          bgFlushTimerRef.current = window.setTimeout(flushPendingWrites, 220)
        }
      }
    })
  }, [])

  const enqueueOutputBytes = useCallback(
    (bytes: Uint8Array) => {
      const term = termRef.current
      if (!term || bytes.length === 0) return

      // 0ms Interactive Fast-Path: Visible terminal, empty queue, small echo -> write immediately!
      if (
        visibleRef.current &&
        pendingBytesRef.current === 0 &&
        inFlightWritesRef.current === 0 &&
        bytes.length <= 4096
      ) {
        inFlightWritesRef.current += 1
        term.write(bytes, () => {
          inFlightWritesRef.current = Math.max(0, inFlightWritesRef.current - 1)
          if (pendingBytesRef.current > 0 && !unmountedRef.current) {
            flushPendingWrites()
          }
        })
        return
      }

      pendingChunksRef.current.push(bytes)
      pendingBytesRef.current += bytes.length

      // Memory backpressure shield against runaway output (`yes` / `cat huge.bin`)
      if (pendingBytesRef.current > MAX_PENDING_BYTES) {
        const merged = mergeByteChunks(
          pendingChunksRef.current,
          pendingBytesRef.current,
        )
        const tail = merged.slice(merged.length - KEEP_TAIL_BYTES)
        pendingChunksRef.current = [tail]
        pendingBytesRef.current = tail.length
      }

      if (inFlightWritesRef.current >= MAX_IN_FLIGHT_WRITES) {
        return
      }

      if (visibleRef.current) {
        if (flushRafRef.current === null) {
          flushRafRef.current = window.requestAnimationFrame(flushPendingWrites)
        }
      } else {
        if (pendingBytesRef.current >= 128 * 1024) {
          flushPendingWrites()
        } else if (bgFlushTimerRef.current === null) {
          bgFlushTimerRef.current = window.setTimeout(flushPendingWrites, 250)
        }
      }
    },
    [flushPendingWrites],
  )

  const syncPtyDimensions = useCallback(
    (force = false) => {
      const term = termRef.current
      const fit = fitRef.current
      const container = containerRef.current
      if (!term || !fit || !container || !visibleRef.current) return
      if (container.clientWidth < 24 || container.clientHeight < 24) return
      try {
        fit.fit()
        const cols = term.cols
        const rows = term.rows
        const id = connIdRef.current
        if (!id || cols <= 0 || rows <= 0) return
        if (
          !force &&
          lastDimsRef.current.cols === cols &&
          lastDimsRef.current.rows === rows
        ) {
          return
        }
        lastDimsRef.current = { cols, rows }
        if (tab.kind === 'local') {
          api.resizeLocalTerminal(id, cols, rows).catch(() => {})
        } else {
          api.resizeSSH(id, cols, rows).catch(() => {})
        }
      } catch {
        // ignore layout race
      }
    },
    [tab.kind],
  )

  const clearReconnectTimer = () => {
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current)
      reconnectTimerRef.current = null
    }
  }

  const startConnection = useCallback(
    async (
      term: Terminal,
      fit: FitAddon,
      isCancelled: () => boolean,
    ) => {
      clearReconnectTimer()

      const prevId = connIdRef.current
      if (prevId) {
        if (tab.kind === 'local') {
          api.closeLocalTerminal(prevId).catch(() => {})
        } else {
          api.closeSSH(prevId).catch(() => {})
        }
      }

      const connId = `${tab.id}_c${++connSeqRef.current}_${Date.now()}`
      connIdRef.current = connId
      lastDimsRef.current = { cols: 0, rows: 0 }
      onConnIdChangeRef.current(tab.id, connId)

      setSftpReadyPath(null)
      setSftpSessionId('')
      setSftpOpen(false)

      const offData = api.onTerminalData(connId, (b64) => {
        if (isCancelled() || connIdRef.current !== connId || !b64) return
        enqueueOutputBytes(decodeBase64ToBytes(b64))
      })

      const offExit = api.onTerminalExit(connId, (errMsg) => {
        if (isCancelled() || connIdRef.current !== connId) return
        flushPendingWrites()
        if (errMsg) {
          term.writeln(`\r\n\x1b[38;5;221m⌘ TMShell │ 会话已断开: ${errMsg}\x1b[0m`)
        } else {
          term.writeln(`\r\n\x1b[38;5;242m⌘ TMShell │ 会话已结束\x1b[0m`)
        }
        onStatusChange(tab.id, 'disconnected', errMsg)

        const curSettings = settingsRef.current
        if (tab.kind === 'ssh' && curSettings.autoReconnect && !unmountedRef.current) {
          const delay = Math.max(1, curSettings.reconnectDelay || 5)
          term.writeln(`\x1b[38;5;81m⌘ TMShell │ 将在 ${delay} 秒后自动重连...\x1b[0m`)
          clearReconnectTimer()
          reconnectTimerRef.current = window.setTimeout(() => {
            if (!unmountedRef.current && termRef.current && fitRef.current) {
              startConnection(termRef.current, fitRef.current, () => unmountedRef.current)
            }
          }, delay * 1000)
        }
      })

      if (visibleRef.current) {
        try {
          fit.fit()
        } catch {
          // ignore
        }
      }
      const cols = term.cols > 0 ? term.cols : 100
      const rows = term.rows > 0 ? term.rows : 28

      onStatusChange(tab.id, 'connecting')
      if (tab.kind === 'ssh') {
        term.writeln(
          `\x1b[38;5;81m⌘ TMShell\x1b[0m \x1b[38;5;242m│ 正在建立加密隧道\x1b[0m \x1b[38;5;75m${tab.subtitle}\x1b[0m \x1b[38;5;242m...\x1b[0m`,
        )
      }

      try {
        if (tab.kind === 'local') {
          await api.startLocalTerminal(connId, cols, rows)
        } else if (tab.hostId) {
          await api.connectSSH(connId, tab.hostId, cols, rows)
        }

        if (isCancelled() || connIdRef.current !== connId) {
          offData()
          offExit()
          if (tab.kind === 'local') {
            api.closeLocalTerminal(connId).catch(() => {})
          } else {
            api.closeSSH(connId).catch(() => {})
          }
          return
        }

        lastDimsRef.current = { cols, rows }
        onStatusChange(tab.id, 'connected')
        syncPtyDimensions(false)
        if (visibleRef.current) {
          term.focus()
        }
      } catch (err: any) {
        offData()
        offExit()
        if (isCancelled() || connIdRef.current !== connId) return
        const msg = String(err?.message || err)
        term.writeln(`\r\n\x1b[38;5;204m✘ 连接失败: ${msg}\x1b[0m`)
        onStatusChange(tab.id, 'error', msg)
      }

      return () => {
        offData()
        offExit()
      }
    },
    [
      tab.id,
      tab.kind,
      tab.hostId,
      tab.subtitle,
      onStatusChange,
      enqueueOutputBytes,
      flushPendingWrites,
      syncPtyDimensions,
    ],
  )

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    unmountedRef.current = false
    let disposed = false
    let cleanupEvents: (() => void) | undefined
    let resizeRaf: number | null = null

    const s = settingsRef.current
    const translucent = isTranslucent(s)
    const themeObj = resolveTerminalTheme(s)

    const term = new Terminal({
      allowProposedApi: true,
      allowTransparency: translucent,
      fontFamily: s.fontFamily,
      fontSize: s.fontSize,
      lineHeight: s.lineHeight,
      letterSpacing: s.letterSpacing ?? 0,
      cursorStyle: s.cursorStyle,
      cursorBlink: s.cursorBlink ?? true,
      macOptionIsMeta: s.macOptionIsMeta ?? true,
      scrollback: s.scrollback || 5000,
      fastScrollModifier: 'alt',
      fastScrollSensitivity: 5,
      theme: themeObj,
    })

    const fit = new FitAddon()
    const search = new SearchAddon()
    const links = new WebLinksAddon((_event, uri) => {
      api.openExternalURL(uri)
    })

    term.loadAddon(fit)
    term.loadAddon(search)
    term.loadAddon(links)

    term.parser.registerOscHandler(7, (data) => {
      try {
        const url = new URL(data)
        if (url.pathname) {
          const decoded = decodeURIComponent(url.pathname)
          setOscPath((prev) => (prev === decoded ? prev : decoded))
        }
      } catch {
        // ignore
      }
      return false
    })

    // OSC 777;TMS_ICON — anchor custom icon at prompt start (capped at 64 entries)
    term.parser.registerOscHandler(777, (data) => {
      if (data !== 'TMS_ICON') return false
      try {
        const marker = term.registerMarker(0)
        if (!marker) return true
        const col = term.buffer.active.cursorX

        decorationsRef.current = decorationsRef.current.filter((d) => {
          if (d.marker.line === marker.line && d.x === col) {
            d.deco.dispose()
            d.marker.dispose()
            return false
          }
          return true
        })

        const deco = term.registerDecoration({
          marker,
          anchor: 'left',
          x: col,
          width: 3,
          height: 1,
          layer: 'top',
        })
        if (!deco) {
          marker.dispose()
          return true
        }

        const entry: PromptDecorationEntry = {
          deco,
          marker,
          x: col,
          index: promptIconSeqRef.current++,
          el: null,
        }
        decorationsRef.current.push(entry)
        while (decorationsRef.current.length > MAX_PROMPT_DECORATIONS) {
          const oldest = decorationsRef.current.shift()
          if (oldest) {
            oldest.deco.dispose()
            oldest.marker.dispose()
          }
        }

        deco.onRender((el) => {
          entry.el = el
          const cur = settingsRef.current
          const cyan =
            TERMINAL_THEMES[cur.theme]?.xterm.cyan ||
            TERMINAL_THEMES.cyber.xterm.cyan
          renderPromptIconInto(el, cur.promptIcon, entry.index, cur.fontSize, cyan)
        })

        deco.onDispose(() => {
          decorationsRef.current = decorationsRef.current.filter(
            (d) => d.deco !== deco,
          )
        })
      } catch {
        // ignore
      }
      return true
    })

    const bellDisposable = term.onBell(() => {
      if (settingsRef.current.bellStyle === 'sound') {
        playTerminalBellTone()
      }
    })

    const selectionDisposable = term.onSelectionChange(() => {
      if (!settingsRef.current.copyOnSelect) return
      const text = term.getSelection()
      if (text) {
        api.clipboardSetText(text).catch(() => {})
      }
    })

    term.open(container)
    termRef.current = term
    fitRef.current = fit
    searchRef.current = search

    syncRenderer(term, visibleRef.current, s.rendererMode || 'auto')

    const dataDisposable = term.onData((data) => {
      const id = connIdRef.current
      if (!id) return
      if (broadcastRef.current && onBroadcastRef.current) {
        onBroadcastRef.current(id, data)
        return
      }
      if (tab.kind === 'local') {
        api.writeLocalTerminal(id, data).catch(() => {})
      } else {
        api.writeSSH(id, data).catch(() => {})
      }
    })

    // Coalesce ResizeObserver callbacks per animation frame and skip hidden tabs
    const ro = new ResizeObserver(() => {
      if (disposed || !visibleRef.current) return
      if (resizeRaf !== null) return
      resizeRaf = window.requestAnimationFrame(() => {
        resizeRaf = null
        if (!disposed && visibleRef.current) {
          syncPtyDimensions(false)
        }
      })
    })
    ro.observe(container)

    const rafId = window.requestAnimationFrame(() => {
      if (disposed) return
      if (visibleRef.current) {
        try {
          fit.fit()
        } catch {
          // ignore
        }
      }
      startConnection(term, fit, () => disposed).then((off) => {
        if (disposed) {
          off?.()
        } else {
          cleanupEvents = off
        }
      })
    })

    return () => {
      disposed = true
      unmountedRef.current = true
      window.cancelAnimationFrame(rafId)
      if (resizeRaf !== null) window.cancelAnimationFrame(resizeRaf)
      if (flushRafRef.current !== null) {
        window.cancelAnimationFrame(flushRafRef.current)
        flushRafRef.current = null
      }
      if (bgFlushTimerRef.current !== null) {
        window.clearTimeout(bgFlushTimerRef.current)
        bgFlushTimerRef.current = null
      }
      pendingChunksRef.current = []
      pendingBytesRef.current = 0
      clearReconnectTimer()
      ro.disconnect()
      dataDisposable.dispose()
      bellDisposable.dispose()
      selectionDisposable.dispose()
      cleanupEvents?.()

      const id = connIdRef.current
      connIdRef.current = ''
      onConnIdChangeRef.current(tab.id, '')
      if (id) {
        if (tab.kind === 'local') {
          api.closeLocalTerminal(id).catch(() => {})
        } else {
          api.closeSSH(id).catch(() => {})
        }
      }

      for (const d of decorationsRef.current) {
        d.deco.dispose()
        d.marker.dispose()
      }
      decorationsRef.current = []

      syncRenderer(null, false, 'dom')
      term.dispose()
      termRef.current = null
      fitRef.current = null
      searchRef.current = null
    }
  }, [tab.id, tab.kind, startConnection, syncPtyDimensions, syncRenderer])

  // Selective live settings diffing: never triggers layout reflow on 10+ hidden tabs!
  useEffect(() => {
    const term = termRef.current
    const prev = prevSettingsRef.current
    prevSettingsRef.current = settings
    if (!term) return

    const fontChanged =
      prev.fontFamily !== settings.fontFamily ||
      prev.fontSize !== settings.fontSize ||
      prev.lineHeight !== settings.lineHeight ||
      prev.letterSpacing !== settings.letterSpacing

    if (fontChanged) {
      term.options.fontFamily = settings.fontFamily
      term.options.fontSize = settings.fontSize
      term.options.lineHeight = settings.lineHeight
      term.options.letterSpacing = settings.letterSpacing ?? 0
    }

    if (prev.cursorStyle !== settings.cursorStyle) {
      term.options.cursorStyle = settings.cursorStyle
    }
    if (prev.cursorBlink !== settings.cursorBlink) {
      term.options.cursorBlink = settings.cursorBlink ?? true
    }
    if (prev.macOptionIsMeta !== settings.macOptionIsMeta) {
      term.options.macOptionIsMeta = settings.macOptionIsMeta ?? true
    }
    if (prev.scrollback !== settings.scrollback) {
      term.options.scrollback = settings.scrollback || 5000
    }

    const prevTrans = isTranslucent(prev)
    const nextTrans = isTranslucent(settings)
    if (prevTrans !== nextTrans) {
      term.options.allowTransparency = nextTrans
    }
    if (
      prev.theme !== settings.theme ||
      prevTrans !== nextTrans
    ) {
      term.options.theme = resolveTerminalTheme(settings)
    }

    if (prev.rendererMode !== settings.rendererMode) {
      syncRenderer(term, visible, settings.rendererMode || 'auto')
    }

    if (
      prev.promptIcon !== settings.promptIcon ||
      prev.fontSize !== settings.fontSize ||
      prev.theme !== settings.theme
    ) {
      const cyan =
        TERMINAL_THEMES[settings.theme]?.xterm.cyan ||
        TERMINAL_THEMES.cyber.xterm.cyan
      for (const d of decorationsRef.current) {
        if (d.el) {
          renderPromptIconInto(
            d.el,
            settings.promptIcon,
            d.index,
            settings.fontSize,
            cyan,
          )
        }
      }
    }

    if (fontChanged && visible) {
      syncPtyDimensions(false)
    }
  }, [settings, visible, syncPtyDimensions, syncRenderer])

  // Manage GPU renderer attachment/detachment & buffered output flush when visibility changes
  useEffect(() => {
    const term = termRef.current
    syncRenderer(term, visible, settingsRef.current.rendererMode || 'auto')
    if (!visible) return

    flushPendingWrites()
    const raf = window.requestAnimationFrame(() => {
      syncPtyDimensions(false)
      if (focused) {
        termRef.current?.focus()
      }
    })
    return () => window.cancelAnimationFrame(raf)
  }, [visible, focused, sftpOpen, splitMode, flushPendingWrites, syncPtyDimensions, syncRenderer])

  // Support external reconnect trigger (e.g. tab context menu -> Reconnect)
  const prevReconnectTokenRef = useRef(reconnectToken)
  useEffect(() => {
    if (reconnectToken > prevReconnectTokenRef.current) {
      prevReconnectTokenRef.current = reconnectToken
      if (termRef.current && fitRef.current) {
        termRef.current.writeln('\r\n\x1b[38;5;81m⌘ TMShell │ 正在重新连接...\x1b[0m')
        startConnection(termRef.current, fitRef.current, () => unmountedRef.current)
      }
    }
  }, [reconnectToken, startConnection])

  useEffect(() => {
    if (!visible || !focused) return
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        setSearchOpen((v) => !v)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [visible, focused])

  const sendTextOrCommand = useCallback((text: string, autoEnter: boolean) => {
    const id = connIdRef.current
    if (!id || !text) return
    const payload = autoEnter ? `${text}\r` : text
    if (broadcastRef.current && onBroadcastRef.current) {
      onBroadcastRef.current(id, payload)
    } else if (tab.kind === 'local') {
      api.writeLocalTerminal(id, payload).catch(() => {})
    } else {
      api.writeSSH(id, payload).catch(() => {})
    }
    termRef.current?.focus()
  }, [tab.kind])

  const handleContextMenu = async (e: React.MouseEvent) => {
    if (!settings.rightClickPaste) return
    e.preventDefault()
    try {
      const text = await api.clipboardGetText()
      if (!text || !connIdRef.current || !termRef.current) return
      termRef.current.paste(text)
      termRef.current.focus()
    } catch {
      // ignore
    }
  }

  const handleToggleSftp = async () => {
    if (sftpOpen) {
      setSftpOpen(false)
      return
    }
    const id = connIdRef.current
    if (!id) return
    if (sftpReadyPath && sftpSessionId === id) {
      setSftpOpen(true)
      return
    }
    setSftpLoading(true)
    try {
      const wd = await api.openSFTPForTerminal(id)
      setSftpSessionId(id)
      setSftpReadyPath(wd || '/')
      setSftpOpen(true)
    } catch (err: any) {
      onNotify(`打开 SFTP 侧边栏失败：${String(err?.message || err)}`, 'error')
    } finally {
      setSftpLoading(false)
    }
  }

  const handleReconnect = () => {
    if (!termRef.current || !fitRef.current) return
    termRef.current.writeln('\r\n\x1b[38;5;81m⌘ TMShell │ 正在重新连接...\x1b[0m')
    startConnection(termRef.current, fitRef.current, () => unmountedRef.current)
  }

  // Poll live server/local metrics ONLY while visible & connected (4s interval, deduplicated by host on backend)
  useEffect(() => {
    if (!visible || tab.status !== 'connected') return
    let stopped = false
    let inFlight = false

    const poll = async () => {
      if (stopped || inFlight || document.hidden) return
      const id = connIdRef.current
      if (!id) return
      inFlight = true
      try {
        const res =
          tab.kind === 'ssh'
            ? await api.getSSHMetrics(id)
            : await api.getLocalMetrics(id)
        if (
          !stopped &&
          res &&
          (res.diskTotalGB > 0 || res.memTotalMB > 0 || res.latencyMs > 0)
        ) {
          setMetrics(res)
        }
      } catch {
        // ignore transient poll failures
      } finally {
        inFlight = false
      }
    }

    poll()
    const timer = window.setInterval(poll, 4000)
    return () => {
      stopped = true
      window.clearInterval(timer)
    }
  }, [visible, tab.status, tab.kind])

  const formatGB = (gb: number) => {
    if (gb >= 1024) return `${(gb / 1024).toFixed(1)}T`
    return gb >= 100 ? `${Math.round(gb)}G` : `${gb.toFixed(1)}G`
  }

  const formatMB = (mb: number) => {
    if (mb >= 1024) {
      const gb = mb / 1024
      return gb >= 100 ? `${Math.round(gb)}G` : `${gb.toFixed(1)}G`
    }
    return `${Math.round(mb)}M`
  }

  const metricBarColor = (pct: number, normalColor: string) => {
    if (pct >= 85) return '#FB7185'
    if (pct >= 70) return '#FBBF24'
    return normalColor
  }

  const latencyBadgeStyle = (ms: number) => {
    if (ms <= 0) return null
    if (ms < 60) {
      return {
        cls: 'text-[#00F5A0] bg-[#00F5A0]/12 border-[#00F5A0]/25',
        dot: '#00F5A0',
      }
    }
    if (ms < 160) {
      return {
        cls: 'text-amber-300 bg-amber-500/15 border-amber-400/25',
        dot: '#FBBF24',
      }
    }
    return {
      cls: 'text-rose-300 bg-rose-500/15 border-rose-400/25',
      dot: '#FB7185',
    }
  }

  const diskPct = metrics ? Math.min(100, Math.max(0, metrics.diskPercent)) : 0
  const memPct = metrics ? Math.min(100, Math.max(0, metrics.memPercent)) : 0
  const cpuPct = metrics ? Math.min(100, Math.max(0, metrics.cpuPercent)) : 0
  const diskColor = metricBarColor(diskPct, '#38BDF8')
  const memColor = metricBarColor(memPct, '#C084FC')
  const cpuColor = metricBarColor(cpuPct, '#00F5A0')
  const rttStyle = metrics ? latencyBadgeStyle(metrics.latencyMs) : null

  return (
    <div
      onMouseDown={() => {
        if (!focused) onFocusPane(tab.id)
      }}
      className={`h-full w-full flex flex-col ${visible ? '' : 'hidden'} ${
        splitMode
          ? focused
            ? 'ring-1 ring-inset ring-[#00F5A0]/45 rounded-xl overflow-hidden'
            : 'ring-1 ring-inset ring-white/[0.08] rounded-xl overflow-hidden opacity-95'
          : ''
      }`}
      style={{ backgroundColor: resolvedContainerBg }}
    >
      {/* Sleek macOS-style terminal status & telemetry bar */}
      <div className="relative z-30 h-[38px] px-3 bg-[#10131A]/90 border-b border-white/[0.07] flex items-center justify-between gap-3 text-[12px] text-zinc-400 shrink-0">
        {/* Left: account & IP:port + live SSH RTT latency pill */}
        <div className="flex items-center gap-2 min-w-0 shrink">
          {splitMode && (
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                focused ? 'bg-[#00F5A0]' : 'bg-zinc-600'
              }`}
            />
          )}
          <span
            className="text-zinc-200 font-mono text-[11.5px] truncate"
            title={`${tab.title} (${tab.subtitle})`}
          >
            {splitMode ? tab.title : tab.subtitle}
          </span>
          {tab.kind === 'ssh' && rttStyle && metrics && metrics.latencyMs > 0 && (
            <span
              title={`SSH 实时加密隧道往返延迟 (RTT): ${metrics.latencyMs} ms`}
              className={`px-1.5 py-0.5 rounded-md border font-mono text-[10px] leading-none flex items-center gap-1 shrink-0 ${rttStyle.cls}`}
            >
              <Activity className="w-2.5 h-2.5" />
              <span>{metrics.latencyMs}ms</span>
            </span>
          )}
        </div>

        {/* Center: Disk / Memory / CPU telemetry monitors (auto-compacts in split view) */}
        <div
          className={`items-center shrink-0 ${
            splitMode ? 'hidden xl:flex gap-3.5' : 'hidden sm:flex gap-5'
          }`}
        >
          {/* Disk */}
          <div
            title={
              metrics
                ? `磁盘 (${metrics.diskMount || '/'}): 已用 ${metrics.diskUsedGB.toFixed(1)} GB / 共 ${metrics.diskTotalGB.toFixed(1)} GB (${diskPct.toFixed(1)}%)`
                : '磁盘监控采集...'
            }
            className={`${splitMode ? 'w-[106px]' : 'w-[136px]'} flex flex-col gap-1`}
          >
            <div className="flex items-center justify-between gap-1 leading-none">
              <div className="flex items-center gap-1 text-[10.5px] text-zinc-300 shrink-0">
                <HardDrive className="w-3 h-3" style={{ color: diskColor }} />
                <span>磁盘</span>
              </div>
              <span className="font-mono text-[10.5px] text-zinc-200 tabular-nums truncate">
                {metrics && metrics.diskTotalGB > 0
                  ? `${formatGB(metrics.diskUsedGB)}/${formatGB(metrics.diskTotalGB)}`
                  : '--'}
              </span>
            </div>
            <div className="h-[3px] w-full rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${diskPct}%`,
                  backgroundColor: diskColor,
                }}
              />
            </div>
          </div>

          {/* Memory */}
          <div
            title={
              metrics
                ? `内存: 已用 ${formatMB(metrics.memUsedMB)} / 共 ${formatMB(metrics.memTotalMB)} (${memPct.toFixed(1)}%)`
                : '内存监控采集...'
            }
            className={`${splitMode ? 'w-[106px]' : 'w-[136px]'} flex flex-col gap-1`}
          >
            <div className="flex items-center justify-between gap-1 leading-none">
              <div className="flex items-center gap-1 text-[10.5px] text-zinc-300 shrink-0">
                <MemoryStick className="w-3 h-3" style={{ color: memColor }} />
                <span>内存</span>
              </div>
              <span className="font-mono text-[10.5px] text-zinc-200 tabular-nums truncate">
                {metrics && metrics.memTotalMB > 0
                  ? `${formatMB(metrics.memUsedMB)}/${formatMB(metrics.memTotalMB)}`
                  : '--'}
              </span>
            </div>
            <div className="h-[3px] w-full rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${memPct}%`,
                  backgroundColor: memColor,
                }}
              />
            </div>
          </div>

          {/* CPU */}
          <div
            title={
              metrics
                ? `CPU 利用率: ${cpuPct.toFixed(1)}%${metrics.loadAvg ? ` · 负载 (1/5/15m): ${metrics.loadAvg}` : ''}`
                : 'CPU 监控采集...'
            }
            className={`${splitMode ? 'w-[86px]' : 'w-[106px]'} flex flex-col gap-1`}
          >
            <div className="flex items-center justify-between gap-1 leading-none">
              <div className="flex items-center gap-1 text-[10.5px] text-zinc-300 shrink-0">
                <Cpu className="w-3 h-3" style={{ color: cpuColor }} />
                <span>CPU</span>
              </div>
              <span className="font-mono text-[10.5px] text-zinc-200 tabular-nums">
                {metrics ? `${cpuPct.toFixed(1)}%` : '--'}
              </span>
            </div>
            <div className="h-[3px] w-full rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${cpuPct}%`,
                  backgroundColor: cpuColor,
                }}
              />
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0 relative">
          {searchOpen && (
            <div className="flex items-center bg-black/80 border border-white/15 rounded-md px-2 h-6 mr-1">
              <input
                autoFocus
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value)
                  searchRef.current?.findNext(e.target.value)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    if (e.shiftKey) {
                      searchRef.current?.findPrevious(searchQuery)
                    } else {
                      searchRef.current?.findNext(searchQuery)
                    }
                  } else if (e.key === 'Escape') {
                    setSearchOpen(false)
                  }
                }}
                placeholder="查找..."
                className="w-28 bg-transparent text-[11.5px] text-white focus:outline-none"
              />
              <button
                onClick={() => setSearchOpen(false)}
                className="text-zinc-400 hover:text-white ml-1"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}

          {/* Command Snippets Quick Launcher */}
          <SnippetsPopover
            snippets={snippets}
            broadcastActive={broadcastActive}
            onRunSnippet={sendTextOrCommand}
            onSaveSnippet={onSaveSnippet}
            onDeleteSnippet={onDeleteSnippet}
          />

          {/* Quick Prompt Icon Switcher */}
          <div className="relative">
            <button
              onClick={() => {
                setIconMenuOpen((v) => !v)
                setThemeMenuOpen(false)
              }}
              title="快速切换提示符图标"
              className={`p-1 rounded hover:bg-white/10 transition-colors ${
                iconMenuOpen
                  ? 'text-[#00F5A0] bg-white/10'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
            </button>

            {iconMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setIconMenuOpen(false)}
                />
                <div className="absolute right-0 top-8 z-50 w-72 p-2.5 rounded-xl bg-[#151821]/95 backdrop-blur-xl border border-white/15 shadow-2xl space-y-2.5">
                  <div className="px-1 pt-0.5 text-[11px] font-medium text-zinc-300 flex items-center justify-between">
                    <span>提示符首位图标</span>
                    <button
                      onClick={() => {
                        onUpdateSettings({ ...settings, promptIcon: 'default' })
                        setIconMenuOpen(false)
                      }}
                      className={`px-2 py-0.5 rounded text-[10.5px] transition-colors ${
                        settings.promptIcon === 'default'
                          ? 'bg-[#00F5A0]/20 text-[#00F5A0] font-medium'
                          : 'bg-white/5 text-zinc-300 hover:bg-white/10'
                      }`}
                    >
                      默认 ⌘
                    </button>
                  </div>

                  {PROMPT_ICON_SERIES.map((series) => {
                    const seriesSelected =
                      settings.promptIcon === series.seriesValue
                    return (
                      <div
                        key={series.id}
                        className="p-2 rounded-lg bg-black/45 border border-white/[0.08] space-y-1.5"
                      >
                        <button
                          onClick={() => {
                            onUpdateSettings({
                              ...settings,
                              promptIcon: series.seriesValue,
                            })
                            setIconMenuOpen(false)
                          }}
                          className="w-full flex items-center justify-between text-[11.5px] hover:text-white"
                        >
                          <span
                            className={
                              seriesSelected
                                ? 'text-[#00F5A0] font-semibold'
                                : 'text-zinc-200 font-medium'
                            }
                          >
                            {series.name}
                          </span>
                          <span
                            className={`text-[10px] px-1.5 py-0.5 rounded ${
                              seriesSelected
                                ? 'bg-[#00F5A0]/20 text-[#00F5A0]'
                                : 'bg-white/5 text-zinc-400'
                            }`}
                          >
                            {seriesSelected ? '轮换中' : '全系列轮换'}
                          </span>
                        </button>
                        <div className="grid grid-cols-3 gap-1.5">
                          {series.items.map((item) => {
                            const activeItem = settings.promptIcon === item.id
                            return (
                              <button
                                key={item.id}
                                onClick={() => {
                                  onUpdateSettings({
                                    ...settings,
                                    promptIcon: item.id,
                                  })
                                  setIconMenuOpen(false)
                                }}
                                title={item.name}
                                className={`flex flex-col items-center justify-center py-1.5 px-1 rounded-lg border transition-all ${
                                  activeItem
                                    ? 'border-[#00F5A0] bg-[#00F5A0]/15'
                                    : 'border-white/10 bg-black/50 hover:border-white/30'
                                }`}
                              >
                                <img
                                  src={item.src}
                                  alt={item.name}
                                  className="h-7 w-7 object-contain"
                                />
                                <span
                                  className={`mt-1 text-[9.5px] truncate max-w-full ${
                                    activeItem ? 'text-[#00F5A0]' : 'text-zinc-400'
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
              </>
            )}
          </div>

          {/* Quick Theme & Opacity Switcher */}
          <div className="relative">
            <button
              onClick={() => {
                setThemeMenuOpen((v) => !v)
                setIconMenuOpen(false)
              }}
              title="快速切换终端主题与背景透明度"
              className={`p-1 rounded hover:bg-white/10 transition-colors ${
                themeMenuOpen ? 'text-[#00F5A0] bg-white/10' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Palette className="w-3.5 h-3.5" />
            </button>

            {themeMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setThemeMenuOpen(false)}
                />
                <div className="absolute right-0 top-8 z-50 w-56 p-2 rounded-xl bg-[#151821]/95 backdrop-blur-xl border border-white/15 shadow-2xl space-y-2">
                  <div className="px-1.5 pt-0.5 text-[11px] font-medium text-zinc-300">
                    终端配色主题
                  </div>
                  <div className="space-y-0.5">
                    {(Object.keys(TERMINAL_THEMES) as TerminalThemeId[]).map((id) => {
                      const t = TERMINAL_THEMES[id]
                      const selected = settings.theme === id
                      return (
                        <button
                          key={id}
                          onClick={() => {
                            onUpdateSettings({ ...settings, theme: id })
                          }}
                          className={`w-full px-2 py-1.5 rounded-lg flex items-center justify-between text-[12px] transition-colors text-left ${
                            selected
                              ? 'bg-[#00F5A0]/12 text-[#00F5A0]'
                              : 'hover:bg-white/10 text-zinc-200'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-3.5 h-3.5 rounded-full border border-white/25 shrink-0"
                              style={{ backgroundColor: t.xterm.background }}
                            />
                            <span className={selected ? 'font-medium' : ''}>
                              {t.label}
                            </span>
                          </div>
                          {selected && <Check className="w-3.5 h-3.5 text-[#00F5A0]" />}
                        </button>
                      )
                    })}
                  </div>

                  <div className="pt-2 border-t border-white/10 px-1.5 space-y-2">
                    <div>
                      <div className="flex items-center justify-between text-[11px] mb-1">
                        <span className="text-zinc-400">主页面不透明度</span>
                        <span className="font-mono text-[#00F5A0]">
                          {settings.mainOpacity}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={20}
                        max={100}
                        step={1}
                        value={settings.mainOpacity}
                        onChange={(e) =>
                          onUpdateSettings({
                            ...settings,
                            mainOpacity: parseInt(e.target.value, 10),
                          })
                        }
                        className="w-full accent-[#00F5A0] cursor-pointer"
                      />
                    </div>
                    <label className="flex items-center justify-between text-[11px] text-zinc-300 cursor-pointer pb-0.5">
                      <span>终端同步毛玻璃</span>
                      <input
                        type="checkbox"
                        checked={settings.terminalTranslucent}
                        onChange={(e) =>
                          onUpdateSettings({
                            ...settings,
                            terminalTranslucent: e.target.checked,
                          })
                        }
                        className="accent-[#00F5A0] cursor-pointer"
                      />
                    </label>
                  </div>
                </div>
              </>
            )}
          </div>

          <button
            onClick={() => setSearchOpen((v) => !v)}
            title="终端内查找 (⌘F)"
            className="p-1 rounded hover:bg-white/10 text-zinc-400 hover:text-white"
          >
            <Search className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={() => termRef.current?.clear()}
            title="清屏"
            className="p-1 rounded hover:bg-white/10 text-zinc-400 hover:text-white"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>

          {tab.kind === 'ssh' && (
            <button
              onClick={handleToggleSftp}
              disabled={sftpLoading || tab.status !== 'connected'}
              title="切换 SFTP 侧边栏"
              className={`px-2 py-0.5 rounded flex items-center gap-1 text-[11.5px] transition-colors ${
                sftpOpen
                  ? 'bg-[#1668B2] text-white'
                  : 'bg-white/5 hover:bg-white/10 text-zinc-300 disabled:opacity-40'
              }`}
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>{sftpLoading ? '...' : 'SFTP'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Main terminal + optional SFTP side drawer */}
      <div className="flex-1 min-h-0 flex relative overflow-hidden">
        <div
          className="flex-1 min-w-0 min-h-0 h-full relative overflow-hidden"
          onContextMenu={handleContextMenu}
          style={{ backgroundColor: 'transparent' }}
        >
          <div ref={containerRef} className="absolute inset-0" />

          {(tab.status === 'disconnected' || tab.status === 'error') && (
            <div className="absolute bottom-4 right-4 z-10 flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#141720]/95 backdrop-blur-md border border-white/15 shadow-xl">
              <span className="text-[12.5px] text-zinc-300">
                {tab.status === 'error' ? '连接异常' : '会话已断开'}
              </span>
              <button
                onClick={handleReconnect}
                className="px-2.5 py-1 rounded-lg bg-[#1668B2] hover:bg-[#1B7BD1] text-white text-[12px] font-medium flex items-center gap-1"
              >
                <RefreshCw className="w-3 h-3" />
                <span>重新连接</span>
              </button>
            </div>
          )}
        </div>

        {tab.kind === 'ssh' && sftpOpen && sftpReadyPath && sftpSessionId && (
          <div className="w-[260px] sm:w-[300px] xl:w-[330px] max-w-[44%] shrink-0 border-l border-white/10 h-full">
            <SftpPanel
              sessionId={sftpSessionId}
              initialPath={sftpReadyPath}
              syncPath={settings.sftpFollowTerminal ? oscPath : undefined}
              settings={settings}
              compact
              onNotify={onNotify}
            />
          </div>
        )}
      </div>
    </div>
  )
}

export const TerminalView = memo(TerminalViewInner)
