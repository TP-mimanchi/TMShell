export type ColorTag =
  | 'none'
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'blue'
  | 'purple'
  | 'gray'

export const MASKED_SECRET = '__TMSHELL_MASKED__'

export interface HostGroup {
  id: string
  name: string
  sortOrder: number
  createdAt: number
}

export interface HostConfig {
  id: string
  name: string
  groupId: string
  host: string
  port: number
  username: string
  authType: 'password' | 'privateKey'
  password?: string
  privateKeyPath?: string
  privateKeyContent?: string
  passphrase?: string
  colorTag: ColorTag
  keepAliveInterval: number
  createdAt: number
  updatedAt: number
  lastConnectedAt: number
}

export interface CommandSnippet {
  id: string
  title: string
  command: string
  category: string
  autoEnter: boolean
  sortOrder: number
  createdAt: number
}

export interface HostPingResult {
  hostId: string
  reachable: boolean
  latencyMs: number
  error?: string
}

export type TerminalThemeId =
  | 'cyber'
  | 'dark'
  | 'cream'
  | 'onedark'
  | 'solarized'
  | 'monokai'

export type PromptStyleId = 'hacker' | 'minimal' | 'native'
export type GlassEffectMode = 'all' | 'sidebar' | 'off'
export type RendererMode = 'auto' | 'webgl' | 'canvas' | 'dom'
export type SplitLayoutMode = 'single' | 'split-2' | 'grid-4'

export interface AppSettings {
  // Terminal appearance & interaction
  fontFamily: string
  fontSize: number
  lineHeight: number
  letterSpacing: number
  cursorStyle: 'block' | 'bar' | 'underline'
  cursorBlink: boolean
  theme: TerminalThemeId
  promptStyle: PromptStyleId
  promptIcon: string
  fileColorEnhanced: boolean
  glassEffect: GlassEffectMode
  sidebarOpacity: number
  mainOpacity: number
  terminalTranslucent: boolean
  rendererMode: RendererMode
  scrollback: number
  copyOnSelect: boolean
  rightClickPaste: boolean
  macOptionIsMeta: boolean
  bellStyle: 'none' | 'sound'

  // Shell & SSH defaults
  localShell: string
  localStartDir: string
  terminalType: 'xterm-256color' | 'xterm' | 'vt100' | 'screen-256color'
  defaultSshPort: number
  defaultSshUser: string
  connectTimeout: number
  keepAliveEnabled: boolean
  keepAliveInterval: number
  hostKeyPolicy: 'accept-new' | 'strict' | 'ignore'
  autoReconnect: boolean
  reconnectDelay: number

  // SFTP / File Transfer settings
  showHiddenFiles: boolean
  sftpDownloadDir: string
  sftpAskDownloadPath: boolean
  sftpConflictAction: 'overwrite' | 'skip' | 'rename'
  sftpFollowTerminal: boolean
  sftpSortBy: 'name' | 'size' | 'modTime'
  sftpSortOrder: 'asc' | 'desc'
  sftpPreserveMtime: boolean
  sftpBufferSizeKB: 32 | 64 | 128 | 256
}

export const DEFAULT_SETTINGS: AppSettings = {
  fontFamily: "'SF Mono', 'JetBrains Mono', Menlo, Monaco, Consolas, monospace",
  fontSize: 14,
  lineHeight: 1.25,
  letterSpacing: 0,
  cursorStyle: 'bar',
  cursorBlink: true,
  theme: 'cyber',
  promptStyle: 'hacker',
  promptIcon: 'series:statue',
  fileColorEnhanced: true,
  glassEffect: 'all',
  sidebarOpacity: 58,
  mainOpacity: 72,
  terminalTranslucent: true,
  rendererMode: 'auto',
  scrollback: 5000,
  copyOnSelect: false,
  rightClickPaste: true,
  macOptionIsMeta: true,
  bellStyle: 'none',

  localShell: '',
  localStartDir: '',
  terminalType: 'xterm-256color',
  defaultSshPort: 22,
  defaultSshUser: 'root',
  connectTimeout: 15,
  keepAliveEnabled: true,
  keepAliveInterval: 30,
  hostKeyPolicy: 'accept-new',
  autoReconnect: false,
  reconnectDelay: 5,

  showHiddenFiles: false,
  sftpDownloadDir: '',
  sftpAskDownloadPath: true,
  sftpConflictAction: 'overwrite',
  sftpFollowTerminal: true,
  sftpSortBy: 'name',
  sftpSortOrder: 'asc',
  sftpPreserveMtime: true,
  sftpBufferSizeKB: 128,
}

export interface SFTPFileInfo {
  name: string
  path: string
  isDir: boolean
  size: number
  mode: string
  modTime: number
  isSymlink: boolean
}

export interface ImportedHost {
  name: string
  host: string
  port: number
  username: string
  privateKeyPath: string
}

export interface TransferProgress {
  sessionId: string
  filename: string
  direction: 'upload' | 'download' | 'transfer' | 'delete'
  transferred: number
  total: number
  percent: number
  speedBps: number
  fileIndex?: number
  fileCount?: number
  done: boolean
  cancelled?: boolean
  error?: string
}

export interface ServerMetrics {
  cpuPercent: number
  memUsedMB: number
  memTotalMB: number
  memPercent: number
  diskUsedGB: number
  diskTotalGB: number
  diskPercent: number
  diskMount: string
  latencyMs: number
  loadAvg?: string
}

export interface TerminalTab {
  id: string
  kind: 'ssh' | 'local'
  title: string
  subtitle: string
  hostId?: string
  status: 'connecting' | 'connected' | 'disconnected' | 'error'
  errorMessage?: string
}

export const COLOR_TAGS: { id: ColorTag; label: string; hex: string }[] = [
  { id: 'red', label: '红', hex: '#FF453A' },
  { id: 'orange', label: '橙', hex: '#FF9F0A' },
  { id: 'yellow', label: '黄', hex: '#FFD60A' },
  { id: 'green', label: '绿', hex: '#30D158' },
  { id: 'blue', label: '蓝', hex: '#0A84FF' },
  { id: 'purple', label: '紫', hex: '#BF5AF2' },
  { id: 'gray', label: '灰', hex: '#98989D' },
]

export const FONT_PRESETS: { label: string; value: string }[] = [
  {
    label: '系统推荐 (SF Mono / Menlo / Consolas)',
    value: "'SF Mono', 'JetBrains Mono', Menlo, Monaco, Consolas, monospace",
  },
  {
    label: 'JetBrains Mono',
    value: "'JetBrains Mono', Menlo, Consolas, monospace",
  },
  {
    label: 'Fira Code',
    value: "'Fira Code', Menlo, Consolas, monospace",
  },
  {
    label: 'Menlo (macOS Classic)',
    value: "Menlo, Monaco, 'Courier New', monospace",
  },
  {
    label: 'Cascadia Code (Windows Terminal)',
    value: "'Cascadia Code', Consolas, Menlo, monospace",
  },
]

export const TERMINAL_THEMES: Record<
  TerminalThemeId,
  { label: string; badge?: string; xterm: Record<string, string> }
> = {
  cyber: {
    label: 'macOS 极客暗黑',
    badge: '推荐',
    xterm: {
      background: '#0B0E14',
      foreground: '#E6EDF3',
      cursor: '#00F5A0',
      cursorAccent: '#0B0E14',
      selectionBackground: 'rgba(0, 245, 160, 0.22)',
      black: '#161B22',
      red: '#FB7185',
      green: '#34D399',
      yellow: '#FBBF24',
      blue: '#60A5FA',
      magenta: '#C084FC',
      cyan: '#38BDF8',
      white: '#E6EDF3',
      brightBlack: '#6E7681',
      brightRed: '#FDA4AF',
      brightGreen: '#00F5A0',
      brightYellow: '#FDE047',
      brightBlue: '#93C5FD',
      brightMagenta: '#D8B4FE',
      brightCyan: '#67E8F9',
      brightWhite: '#FFFFFF',
    },
  },
  dark: {
    label: '经典纯黑',
    xterm: {
      background: '#09090B',
      foreground: '#E5E7EB',
      cursor: '#30D158',
      cursorAccent: '#09090B',
      selectionBackground: 'rgba(10, 132, 255, 0.32)',
      black: '#1C1C1E',
      red: '#FF6B6B',
      green: '#30D158',
      yellow: '#FFD60A',
      blue: '#4DA3FF',
      magenta: '#C77DFF',
      cyan: '#5CE1E6',
      white: '#E5E5EA',
      brightBlack: '#636366',
      brightRed: '#FF8585',
      brightGreen: '#4CD964',
      brightYellow: '#FFE066',
      brightBlue: '#74B9FF',
      brightMagenta: '#DA8FFF',
      brightCyan: '#70E4FF',
      brightWhite: '#FFFFFF',
    },
  },
  cream: {
    label: '经典奶白',
    xterm: {
      background: '#F6F2EA',
      foreground: '#24292F',
      cursor: '#0F766E',
      cursorAccent: '#F6F2EA',
      selectionBackground: 'rgba(15, 118, 110, 0.18)',
      black: '#24292F',
      red: '#BE123C',
      green: '#047857',
      yellow: '#B45309',
      blue: '#1D4ED8',
      magenta: '#7E22CE',
      cyan: '#0E7490',
      white: '#EAE4D7',
      brightBlack: '#6B7280',
      brightRed: '#E11D48',
      brightGreen: '#059669',
      brightYellow: '#D97706',
      brightBlue: '#2563EB',
      brightMagenta: '#9333EA',
      brightCyan: '#0891B2',
      brightWhite: '#FFFFFF',
    },
  },
  onedark: {
    label: 'One Dark',
    xterm: {
      background: '#1E2127',
      foreground: '#ABB2BF',
      cursor: '#528BFF',
      cursorAccent: '#1E2127',
      selectionBackground: '#3E4451',
      black: '#282C34',
      red: '#E06C75',
      green: '#98C379',
      yellow: '#E5C07B',
      blue: '#61AFEF',
      magenta: '#C678DD',
      cyan: '#56B6C2',
      white: '#DCDFE4',
      brightBlack: '#5C6370',
      brightRed: '#F07178',
      brightGreen: '#B5E890',
      brightYellow: '#FFD580',
      brightBlue: '#7CC4FA',
      brightMagenta: '#DE9CF0',
      brightCyan: '#6FD4DF',
      brightWhite: '#FFFFFF',
    },
  },
  solarized: {
    label: 'Solarized Dark',
    xterm: {
      background: '#002B36',
      foreground: '#93A1A1',
      cursor: '#2AA198',
      cursorAccent: '#002B36',
      selectionBackground: '#073642',
      black: '#073642',
      red: '#DC322F',
      green: '#859900',
      yellow: '#B58900',
      blue: '#268BD2',
      magenta: '#D33682',
      cyan: '#2AA198',
      white: '#EEE8D5',
      brightBlack: '#586E75',
      brightRed: '#CB4B16',
      brightGreen: '#93A1A1',
      brightYellow: '#B58900',
      brightBlue: '#839496',
      brightMagenta: '#6C71C4',
      brightCyan: '#93A1A1',
      brightWhite: '#FDF6E3',
    },
  },
  monokai: {
    label: 'Monokai Pro',
    xterm: {
      background: '#1E1D21',
      foreground: '#FCFCFA',
      cursor: '#A9DC76',
      cursorAccent: '#1E1D21',
      selectionBackground: '#49483E',
      black: '#2D2A2E',
      red: '#FF6188',
      green: '#A9DC76',
      yellow: '#FFD866',
      blue: '#78DCE8',
      magenta: '#AB9DF2',
      cyan: '#78DCE8',
      white: '#FCFCFA',
      brightBlack: '#727072',
      brightRed: '#FF7A9C',
      brightGreen: '#BBE68C',
      brightYellow: '#FFE28A',
      brightBlue: '#93E4EE',
      brightMagenta: '#BFB3F7',
      brightCyan: '#93E4EE',
      brightWhite: '#FFFFFF',
    },
  },
}

export type FileCategory =
  | 'dir'
  | 'symlink'
  | 'exec'
  | 'code'
  | 'config'
  | 'archive'
  | 'media'
  | 'doc'
  | 'log'
  | 'other'

export interface FileVisualStyle {
  category: FileCategory
  iconColor: string
  textColor: string
}

const CODE_EXTS = new Set([
  'go', 'rs', 'py', 'ts', 'tsx', 'js', 'jsx', 'c', 'h', 'cpp', 'hpp',
  'java', 'rb', 'php', 'swift', 'kt', 'lua', 'css', 'scss', 'html', 'vue', 'svelte',
])
const EXEC_EXTS = new Set(['sh', 'bash', 'zsh', 'bat', 'ps1', 'command', 'bin', 'exe'])
const CONFIG_EXTS = new Set([
  'json', 'yaml', 'yml', 'toml', 'ini', 'conf', 'cfg', 'env', 'xml', 'sql', 'plist', 'mod',
])
const ARCHIVE_EXTS = new Set([
  'tar', 'tgz', 'gz', 'bz2', 'xz', 'zst', 'zip', '7z', 'rar', 'deb', 'rpm', 'dmg', 'pkg',
])
const MEDIA_EXTS = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'ico', 'bmp', 'mp4', 'mov', 'mkv', 'mp3', 'wav', 'flac',
])
const DOC_EXTS = new Set(['md', 'markdown', 'txt', 'rst', 'pdf', 'doc', 'docx', 'csv', 'tsv'])
const LOG_EXTS = new Set(['log', 'lock', 'bak', 'tmp', 'swp', 'pid', 'sum'])

export function getFileVisualStyle(
  name: string,
  isDir: boolean,
  isSymlink = false,
  mode = '',
): FileVisualStyle {
  if (isDir) {
    return { category: 'dir', iconColor: 'text-[#60A5FA]', textColor: 'text-[#93C5FD] font-medium' }
  }
  if (isSymlink) {
    return { category: 'symlink', iconColor: 'text-[#38BDF8]', textColor: 'text-[#67E8F9]' }
  }
  const lower = name.toLowerCase()
  const dot = lower.lastIndexOf('.')
  const ext = dot > 0 ? lower.slice(dot + 1) : ''

  if (EXEC_EXTS.has(ext) || (mode && mode.includes('x'))) {
    return { category: 'exec', iconColor: 'text-[#00F5A0]', textColor: 'text-[#34D399]' }
  }
  if (ARCHIVE_EXTS.has(ext)) {
    return { category: 'archive', iconColor: 'text-[#FB7185]', textColor: 'text-[#FDA4AF]' }
  }
  if (CODE_EXTS.has(ext)) {
    return { category: 'code', iconColor: 'text-[#34D399]', textColor: 'text-[#A7F3D0]' }
  }
  if (CONFIG_EXTS.has(ext) || lower.startsWith('.env')) {
    return { category: 'config', iconColor: 'text-[#FBBF24]', textColor: 'text-[#FDE68A]' }
  }
  if (MEDIA_EXTS.has(ext)) {
    return { category: 'media', iconColor: 'text-[#C084FC]', textColor: 'text-[#E9D5FF]' }
  }
  if (DOC_EXTS.has(ext)) {
    return { category: 'doc', iconColor: 'text-[#7DD3FC]', textColor: 'text-[#BAE6FD]' }
  }
  if (LOG_EXTS.has(ext) || lower.startsWith('.')) {
    return { category: 'log', iconColor: 'text-zinc-500', textColor: 'text-zinc-400' }
  }
  return { category: 'other', iconColor: 'text-zinc-400', textColor: 'text-zinc-100' }
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '').trim()
  if (clean.length !== 6) return hex
  const r = parseInt(clean.slice(0, 2), 16)
  const g = parseInt(clean.slice(2, 4), 16)
  const b = parseInt(clean.slice(4, 6), 16)
  const a = Math.max(0, Math.min(1, alpha))
  return `rgba(${r}, ${g}, ${b}, ${a.toFixed(2)})`
}
