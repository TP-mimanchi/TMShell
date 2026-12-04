# TMShell

**TMShell** 是一款轻量级、高性能的跨平台桌面端 SSH / SFTP / 本地终端客户端，基于 **Go + Wails v2 + React + TypeScript + xterm.js** 构建，**优先适配 macOS 原生暗色毛玻璃视觉体验，同时完整兼容 Windows**。

---

## 下载与安装（GitHub Releases）

直接前往 [Releases 页面](https://github.com/TP-mimanchi/TMShell/releases) 下载对应平台安装包：
- **macOS（Apple Silicon & Intel 通用版）**：下载 `TMShell-v*-macOS-universal.dmg`，双击后将 `TMShell.app` 拖入 `Applications` 文件夹即可。
- **Windows（x64）**：下载 `TMShell-v*-Windows-amd64.zip`，解压后双击 `TMShell.exe` 运行。

> **macOS 首次打开提示处理**：本开源免费版本未购买 Apple Developer 签名证书。若首次打开提示「无法验证开发者」或「已损坏，无法打开」，请打开终端执行一次以下命令放行即可：
> ```bash
> xattr -cr /Applications/TMShell.app
> ```

---

## 核心特性

### 1. 主机与分组管理
- **分组与双栏视图**：支持自定义分组、名称正/倒序排序、分组删除时保留主机不误删；主机区支持列表与网格双视图切换。
- **7 色标签与即时搜索**：支持按主机名/IP/用户名实时检索，支持 7 种颜色标签一键过滤。
- **快速连接**：在顶部搜索框直接输入 `user@host:port` 按回车或点击发送按钮，即可快速发起临时 SSH 连接。
- **`~/.ssh/config` 一键导入**：自动解析本机 `~/.ssh/config`（macOS / Windows 均支持），支持勾选预览并批量导入到指定分组。

### 2. 高性能 SSH 与本地终端
- **纯 Go SSH2 引擎**：基于 `golang.org/x/crypto/ssh`，支持密码认证、OpenSSH 私钥认证（含 Passphrase 解密）及 `keyboard-interactive`。
- **多标签与会话保活**：支持同时打开多个 SSH 与本地终端标签页，切换页面不中断会话；内置 `keepalive@openssh.com` 心跳保活与断线一键重连。
- **跨平台本地终端（Local PTY）**：
  - **macOS / Linux**：基于 `creack/pty` 启动用户登录 Shell（默认 `/bin/zsh`）。
  - **Windows**：基于 `conpty` 启动 PowerShell / CMD。
- **增强终端体验**：基于 `xterm.js`，支持窗口尺寸实时同步（`FitAddon`）、终端内查找（`Cmd/Ctrl+F`）、URL 自动识别点击、清屏以及 4 套内置暗色配色主题（经典暗黑 / Dracula / One Dark / Tokyo Night）。

### 3. SFTP 文件管理
- **双入口模式**：支持在 SSH 终端右侧一键展开 **SFTP 侧边栏**（复用当前 SSH 连接，无需二次认证），也支持通过左侧「SFTP」页面建立独立连接。
- **OSC 7 目录跟随**：终端侧边栏 SFTP 监听终端 OSC 7 转义序列，自动同步当前远程工作目录。
- **完整文件操作**：支持目录浏览、显示/隐藏点文件、上传（支持多选与进度条）、下载、新建文件夹、重命名与递归删除。

### 4. 安全与配置存储
- **凭据加密落盘**：主机密码与私钥口令使用 **AES-256-GCM** 加密后保存在本地配置目录中，不以明文落盘。
- **主机指纹校验（TOFU）**：自动维护独立的 `known_hosts` 文件，首次连接记录指纹，指纹变更时主动拦截并提示风险。
- **安全导出**：支持导出不含密码明文的 JSON 配置文件用于备份。

---

## 技术栈

| 模块 | 技术 / 开源库 | 说明 |
| --- | --- | --- |
| 桌面框架 | [Wails v2](https://github.com/wailsapp/wails) | 原生 macOS WKWebView（支持毛玻璃与透明标题栏）/ Windows WebView2，产物体积小（~9 MB） |
| 后端语言 | Go 1.26+ | 单一原生二进制，goroutine 高并发流式传输 |
| SSH2 协议 | `golang.org/x/crypto/ssh` | Go 官方纯 Go SSH2 客户端实现 |
| SFTP 协议 | [pkg/sftp](https://github.com/pkg/sftp) | 纯 Go SFTP 客户端实现 |
| 本地 PTY | [creack/pty](https://github.com/creack/pty) / [conpty](https://github.com/UserExistsError/conpty) | 通过 Go build tags 实现 macOS/Linux 与 Windows 跨平台本地终端 |
| 前端界面 | React 18 + TypeScript + Vite + Tailwind CSS | 暗色 macOS 风格 UI |
| 终端渲染 | [@xterm/xterm](https://github.com/xtermjs/xterm.js) | 搭配 `addon-fit`、`addon-search`、`addon-web-links` |

---

## 项目结构

```text
TMShell/
├── main.go                      # Wails 应用入口（macOS 毛玻璃/标题栏、Windows 主题配置）
├── app.go                       # Wails 前后端绑定接口（主机/分组/SSH/SFTP/PTY/设置）
├── wails.json                   # Wails 构建配置
├── go.mod / go.sum
├── internal/
│   ├── model/                   # 数据模型（HostGroup, HostConfig, AppSettings, SFTPFileInfo）
│   ├── store/                   # 本地 JSON 存储 + AES-256-GCM 凭据加密（含单元测试）
│   ├── sshclient/               # SSH 会话管理、TOFU 指纹校验、KeepAlive 心跳
│   ├── sftpclient/              # SFTP 会话管理与文件传输进度回调
│   ├── localpty/                # 跨平台本地终端（pty_unix.go + pty_windows.go）
│   └── importer/                # ~/.ssh/config 解析器（含单元测试）
└── frontend/                    # React + TypeScript + xterm.js 前端工程
    └── src/
        ├── App.tsx              # 主框架与多标签会话管理
        ├── api.ts               # Wails RPC 与事件监听封装
        ├── types.ts             # 类型定义与内置终端配色主题
        └── components/          # Sidebar, HostsView, HostModal, ImportModal, TerminalView, SftpPanel, SftpPage, SettingsView
```

---

## 快速开始

### 环境依赖
- **Go** `1.26+`
- **Node.js** `20+` 与 **pnpm**
- **Wails CLI v2**：
  ```bash
  go install github.com/wailsapp/wails/v2/cmd/wails@latest
  ```

### 安装前端依赖
```bash
cd frontend
pnpm install
```

### 本地开发模式（热重载）
```bash
wails dev
```

### 运行单元测试
```bash
go test -v ./internal/...
```

---

## 构建打包

### macOS（Apple Silicon / Intel）
```bash
# 先构建前端产物
cd frontend && pnpm run build && cd ..

# 打包当前架构（darwin/arm64）
wails build -s -skipbindings

# 或打包通用二进制（Apple Silicon + Intel）
wails build -s -skipbindings -platform darwin/universal
# 打包 macOS .dmg 安装包
chmod +x scripts/package-dmg.sh
./scripts/package-dmg.sh build/bin/TMShell.app v1.0.0 macOS-arm64
```
构建产物位于 `build/bin/TMShell.app` 与 `build/bin/TMShell-v1.0.0-macOS-arm64.dmg`。

### 自动发布新版本（GitHub Actions）
推送形如 `v*` 的标签即可自动触发 GitHub Actions 同时构建 macOS Universal `.dmg` 与 Windows `amd64` `.zip` 并发布到 GitHub Releases：
```bash
git tag v1.0.0
git push origin v1.0.0
```

### Windows（amd64）
在 Windows 环境下（需安装 WebView2 Runtime）：
```bash
wails build -platform windows/amd64
```
在 macOS 上验证 Windows 交叉编译：
```bash
GOOS=windows GOARCH=amd64 go build -o TMShell.exe .
```

---

## 本地数据存储位置

应用配置、加密密钥与主机指纹文件均保存在系统标准配置目录下：
- **macOS**：`~/Library/Application Support/TMShell/`
- **Windows**：`%APPDATA%\TMShell\`

目录内包含：
- `data.json`：分组、主机配置（密码/私钥口令已 AES-256-GCM 加密）与偏好设置
- `.key`：本地加密密钥（权限 `0600`）
- `known_hosts`：SSH 主机指纹记录文件

---

## License

MIT
