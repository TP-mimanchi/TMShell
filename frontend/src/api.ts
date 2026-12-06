import type {
  AppSettings,
  CommandSnippet,
  HostConfig,
  HostGroup,
  HostPingResult,
  ImportedHost,
  SFTPFileInfo,
  ServerMetrics,
  TransferProgress,
} from './types'

interface WailsAppBindings {
  ListGroups(): Promise<HostGroup[]>
  SaveGroup(g: HostGroup): Promise<HostGroup>
  DeleteGroup(id: string): Promise<void>

  ListHosts(): Promise<HostConfig[]>
  SaveHost(h: HostConfig): Promise<HostConfig>
  DeleteHost(id: string): Promise<void>
  PingHost(hostId: string): Promise<HostPingResult>
  PingHosts(hostIds: string[]): Promise<HostPingResult[]>

  ListSnippets(): Promise<CommandSnippet[]>
  SaveSnippet(sn: CommandSnippet): Promise<CommandSnippet>
  DeleteSnippet(id: string): Promise<void>

  PreviewSSHConfig(): Promise<ImportedHost[]>
  ImportSSHHosts(items: ImportedHost[], groupId: string): Promise<number>

  SetActiveSessions(sessionIds: string[]): Promise<void>
  BroadcastTerminalInput(sessionIds: string[], data: string): Promise<void>

  StartLocalTerminal(sessionId: string, cols: number, rows: number): Promise<void>
  WriteLocalTerminal(sessionId: string, data: string): Promise<void>
  ResizeLocalTerminal(sessionId: string, cols: number, rows: number): Promise<void>
  CloseLocalTerminal(sessionId: string): Promise<void>

  ConnectSSH(sessionId: string, hostId: string, cols: number, rows: number): Promise<void>
  WriteSSH(sessionId: string, data: string): Promise<void>
  ResizeSSH(sessionId: string, cols: number, rows: number): Promise<void>
  CloseSSH(sessionId: string): Promise<void>
  GetSSHMetrics(sessionId: string): Promise<ServerMetrics>
  GetLocalMetrics(sessionId: string): Promise<ServerMetrics>

  OpenSFTPForTerminal(sessionId: string): Promise<string>
  OpenStandaloneSFTP(sessionId: string, hostId: string): Promise<string>
  CloseSFTP(sessionId: string): Promise<void>
  ListSFTPDir(sessionId: string, remotePath: string, showHidden: boolean): Promise<SFTPFileInfo[]>
  SFTPMkdir(sessionId: string, remotePath: string): Promise<void>
  SFTPCreateFile(sessionId: string, remotePath: string): Promise<void>
  SFTPRename(sessionId: string, oldPath: string, newPath: string): Promise<void>
  SFTPDelete(sessionId: string, remotePath: string): Promise<void>
  SFTPUploadWithDialog(sessionId: string, remoteDir: string): Promise<number>
  SFTPUploadFolderWithDialog(sessionId: string, remoteDir: string): Promise<number>
  SFTPDownloadWithDialog(sessionId: string, remotePath: string): Promise<string>
  SFTPTransferBetween(
    srcSessionId: string,
    srcPath: string,
    dstSessionId: string,
    dstDir: string,
  ): Promise<number>
  SFTPCancelTransfer(sessionId: string): Promise<boolean>

  SelectPrivateKeyFile(): Promise<string>
  SelectDirectoryDialog(title: string): Promise<string>
  GetSettings(): Promise<AppSettings>
  SaveSettings(s: AppSettings): Promise<AppSettings>
  ResetSettings(): Promise<AppSettings>
  GetConfigDir(): Promise<string>
  GetKnownHostsPath(): Promise<string>
  ClearKnownHosts(): Promise<void>
  GetPlatform(): Promise<string>
  ExportConfigWithDialog(): Promise<string>
}

interface WailsRuntime {
  EventsOnMultiple(
    eventName: string,
    callback: (...data: any[]) => void,
    maxCallbacks: number,
  ): () => void
  EventsOff(eventName: string, ...additionalEventNames: string[]): void
  ClipboardGetText(): Promise<string>
  ClipboardSetText(text: string): Promise<boolean>
  BrowserOpenURL?(url: string): void
}

declare global {
  interface Window {
    go?: {
      main?: {
        App?: WailsAppBindings
      }
    }
    runtime?: WailsRuntime
  }
}

function getApp(): WailsAppBindings {
  const app = window.go?.main?.App
  if (!app) {
    throw new Error('Wails runtime not initialized')
  }
  return app
}

function subscribeEvent(
  eventName: string,
  callback: (...data: any[]) => void,
  exclusive = false,
): () => void {
  if (!window.runtime || typeof window.runtime.EventsOnMultiple !== 'function') {
    return () => {}
  }
  const off = window.runtime.EventsOnMultiple(eventName, callback, -1)
  return () => {
    try {
      off?.()
      // For per-session unique events (terminal:data:<id>, terminal:exit:<id>),
      // also purge the event key from Wails' internal JS Map to prevent long-lived memory leaks.
      if (exclusive && typeof window.runtime?.EventsOff === 'function') {
        window.runtime.EventsOff(eventName)
      }
    } catch {
      // ignore
    }
  }
}

export const api = {
  listGroups: () => getApp().ListGroups(),
  saveGroup: (g: HostGroup) => getApp().SaveGroup(g),
  deleteGroup: (id: string) => getApp().DeleteGroup(id),

  listHosts: () => getApp().ListHosts(),
  saveHost: (h: HostConfig) => getApp().SaveHost(h),
  deleteHost: (id: string) => getApp().DeleteHost(id),
  pingHost: (hostId: string) => getApp().PingHost(hostId),
  pingHosts: (hostIds: string[]) => getApp().PingHosts(hostIds),

  listSnippets: () => getApp().ListSnippets(),
  saveSnippet: (sn: CommandSnippet) => getApp().SaveSnippet(sn),
  deleteSnippet: (id: string) => getApp().DeleteSnippet(id),

  previewSSHConfig: () => getApp().PreviewSSHConfig(),
  importSSHHosts: (items: ImportedHost[], groupId: string) =>
    getApp().ImportSSHHosts(items, groupId),

  setActiveSessions: (sessionIds: string[]) =>
    getApp().SetActiveSessions ? getApp().SetActiveSessions(sessionIds) : Promise.resolve(),
  broadcastTerminalInput: (sessionIds: string[], data: string) =>
    getApp().BroadcastTerminalInput(sessionIds, data),

  startLocalTerminal: (sessionId: string, cols: number, rows: number) =>
    getApp().StartLocalTerminal(sessionId, cols, rows),
  writeLocalTerminal: (sessionId: string, data: string) =>
    getApp().WriteLocalTerminal(sessionId, data),
  resizeLocalTerminal: (sessionId: string, cols: number, rows: number) =>
    getApp().ResizeLocalTerminal(sessionId, cols, rows),
  closeLocalTerminal: (sessionId: string) => getApp().CloseLocalTerminal(sessionId),

  connectSSH: (sessionId: string, hostId: string, cols: number, rows: number) =>
    getApp().ConnectSSH(sessionId, hostId, cols, rows),
  writeSSH: (sessionId: string, data: string) => getApp().WriteSSH(sessionId, data),
  resizeSSH: (sessionId: string, cols: number, rows: number) =>
    getApp().ResizeSSH(sessionId, cols, rows),
  closeSSH: (sessionId: string) => getApp().CloseSSH(sessionId),
  getSSHMetrics: (sessionId: string) => getApp().GetSSHMetrics(sessionId),
  getLocalMetrics: (sessionId: string) => getApp().GetLocalMetrics(sessionId),

  openSFTPForTerminal: (sessionId: string) => getApp().OpenSFTPForTerminal(sessionId),
  openStandaloneSFTP: (sessionId: string, hostId: string) =>
    getApp().OpenStandaloneSFTP(sessionId, hostId),
  closeSFTP: (sessionId: string) => getApp().CloseSFTP(sessionId),
  listSFTPDir: (sessionId: string, remotePath: string, showHidden: boolean) =>
    getApp().ListSFTPDir(sessionId, remotePath, showHidden),
  sftpMkdir: (sessionId: string, remotePath: string) =>
    getApp().SFTPMkdir(sessionId, remotePath),
  sftpCreateFile: (sessionId: string, remotePath: string) =>
    getApp().SFTPCreateFile(sessionId, remotePath),
  sftpRename: (sessionId: string, oldPath: string, newPath: string) =>
    getApp().SFTPRename(sessionId, oldPath, newPath),
  sftpDelete: (sessionId: string, remotePath: string) =>
    getApp().SFTPDelete(sessionId, remotePath),
  sftpUploadWithDialog: (sessionId: string, remoteDir: string) =>
    getApp().SFTPUploadWithDialog(sessionId, remoteDir),
  sftpUploadFolderWithDialog: (sessionId: string, remoteDir: string) =>
    getApp().SFTPUploadFolderWithDialog(sessionId, remoteDir),
  sftpDownloadWithDialog: (sessionId: string, remotePath: string) =>
    getApp().SFTPDownloadWithDialog(sessionId, remotePath),
  sftpTransferBetween: (
    srcSessionId: string,
    srcPath: string,
    dstSessionId: string,
    dstDir: string,
  ) => getApp().SFTPTransferBetween(srcSessionId, srcPath, dstSessionId, dstDir),
  sftpCancelTransfer: (sessionId: string) => getApp().SFTPCancelTransfer(sessionId),

  selectPrivateKeyFile: () => getApp().SelectPrivateKeyFile(),
  selectDirectoryDialog: (title: string) => getApp().SelectDirectoryDialog(title),
  getSettings: () => getApp().GetSettings(),
  saveSettings: (s: AppSettings) => getApp().SaveSettings(s),
  resetSettings: () => getApp().ResetSettings(),
  getConfigDir: () => getApp().GetConfigDir(),
  getKnownHostsPath: () => getApp().GetKnownHostsPath(),
  clearKnownHosts: () => getApp().ClearKnownHosts(),
  getPlatform: () => getApp().GetPlatform(),
  exportConfigWithDialog: () => getApp().ExportConfigWithDialog(),

  clipboardGetText: async (): Promise<string> => {
    if (window.runtime?.ClipboardGetText) {
      return window.runtime.ClipboardGetText()
    }
    return navigator.clipboard?.readText ? navigator.clipboard.readText() : ''
  },
  clipboardSetText: async (text: string): Promise<void> => {
    if (window.runtime?.ClipboardSetText) {
      await window.runtime.ClipboardSetText(text)
      return
    }
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
    }
  },
  openExternalURL: (rawUrl: string): void => {
    try {
      const parsed = new URL(rawUrl)
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return
      }
      const safeHref = parsed.toString()
      if (window.runtime?.BrowserOpenURL) {
        window.runtime.BrowserOpenURL(safeHref)
        return
      }
      window.open(safeHref, '_blank', 'noopener,noreferrer')
    } catch {
      // ignore malformed URLs
    }
  },

  onTerminalData: (sessionId: string, cb: (b64: string) => void): (() => void) =>
    subscribeEvent(`terminal:data:${sessionId}`, cb, true),
  onTerminalExit: (sessionId: string, cb: (errMsg: string) => void): (() => void) =>
    subscribeEvent(`terminal:exit:${sessionId}`, cb, true),
  onSFTPProgress: (cb: (p: TransferProgress) => void): (() => void) =>
    subscribeEvent('sftp:progress', cb, false),
}
