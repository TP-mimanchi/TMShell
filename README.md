# TMShell

**TMShell** 是一款轻量级、高性能的跨平台桌面端 SSH / SFTP / 本地终端客户端，基于 **Go + Wails v2 + React + TypeScript + xterm.js** 构建，**优先适配 macOS 原生暗色毛玻璃视觉体验，同时完整兼容 Windows**。

---

## 一、核心特性

### 1. 主机与分组管理
- **极简全宽布局与悬浮导航**：去除固定侧边栏，点击左上角四矩形图标弹出黑白毛玻璃导航卡片，快速在 **主机 / SFTP / 设置** 之间切换。
- **分组与双视图管理**：左侧支持自定义分组、排序与无边框 30% 灰黑毛玻璃选中态（删除分组时自动保留主机）；主机区支持列表与网格双视图切换及 7 色标签一键筛选。
- **`~/.ssh/config` 一键导入**：自动解析本机 `~/.ssh/config`（macOS / Windows 均支持），支持勾选预览并批量导入到指定分组。

### 2. 高性能 SSH 与本地终端
- **纯 Go SSH2 引擎**：基于 `golang.org/x/crypto/ssh`，支持密码认证、OpenSSH 私钥认证（含 Passphrase 解密）、`keyboard-interactive` 与保活心跳。
- **实时资源监控顶栏**：终端顶部实时展示当前主机的 **磁盘（已用/总共）**、**内存（已用/总共）** 与 **CPU 利用率**，并支持快捷切换终端配色主题、背景透明度与命令提示符首位图标。
- **极客提示符与个性化图标**：内置 3 大提示符首位图标系列（紫色雕塑 / 魔眼 / 武士面具，支持系列自动轮换或单选锁定）、6 套终端配色主题（含经典奶白主题）与低疲劳文件配色。
- **跨平台本地终端（Local PTY）**：macOS / Linux 基于 `creack/pty`（支持 `zsh`/`bash`），Windows 基于 `conpty`（支持 PowerShell / CMD）。
- **增强交互安全**：基于 `xterm.js`，支持 `Cmd/Ctrl+F` 终端查找、右键 Bracketed Paste 安全粘贴与外链协议白名单打开。

### 3. 双栏 SFTP 文件管理与服务器互传
- **独立双卡片互传工作区**：SFTP 页面分为左右两张独立毛玻璃卡片，可分别连接不同服务器，支持 **右键选择互传** 与 **鼠标直接拖拽传输**（支持拖入当前目录或指定子文件夹），由 Go 后端在内存中流式直传（支持单文件与文件夹递归）。
- **终端右侧 SFTP 抽屉**：SSH 终端右侧可一键展开 SFTP 侧边栏（复用当前连接 + OSC 7 自动跟随终端目录）。
- **完整文件管理与取消控制**：支持上传文件/文件夹、下载、新建文件/文件夹、重命名、递归删除（自定义黑白毛玻璃弹窗 + 粒子沙湮灭动效），以及所有上传/下载/互传任务的实时速度显示与一键取消。

### 4. 安全与配置存储
- **凭据加密与 IPC 脱敏**：主机密码与私钥口令使用 **AES-256-GCM** 加密落盘，前后端通信全程脱敏不暴露明文凭据。
- **主机指纹校验（TOFU / Strict）**：维护独立 `known_hosts` 文件，默认首次信任并在指纹变更或文件异常时主动拦截。
- **自动保存与安全导出**：所有设置项修改即自动保存生效，并支持导出不含密码明文的 JSON 配置备份。

---

## 二、安装与使用步骤

### 1. 下载与安装

前往 [GitHub Releases 页面](https://github.com/TP-mimanchi/TMShell/releases) 下载对应系统的最新版本安装包：

#### macOS（Apple Silicon M 系列 & Intel 通用）
1. 下载 `TMShell-v*-macOS-universal.dmg`。
2. 双击打开 `.dmg` 镜像，将 **`TMShell.app`** 拖入右侧 **`Applications`（应用程序）** 文件夹。
3. **首次打开放行**：由于开源免费版本未购买 Apple Developer 签名证书，若首次双击提示「无法验证开发者」或「已损坏，无法打开」，打开系统「终端」执行一次以下命令即可正常启动：
   ```bash
   xattr -cr /Applications/TMShell.app
   ```

#### Windows（x64）
1. 下载 `TMShell-v*-Windows-amd64.zip`（需系统内置或已安装 Microsoft Edge WebView2 Runtime）。
2. 解压压缩包到任意目录，双击 **`TMShell.exe`** 即可直接运行。

---

### 2. 添加或导入 SSH 主机
1. 启动 TMShell 后默认进入 **主机** 页面。
2. **手动添加**：点击工具栏 **`+ 新建 SSH`**，填写名称、IP/域名、端口、用户名以及密码或私钥路径后保存。
3. **批量导入**：点击 **`导入`**，软件会自动扫描本机 `~/.ssh/config`，勾选需要的主机与目标分组即可一键导入。
4. **分组与筛选**：可在左侧点击 **`+`** 新建分组，或点击右上角 7 色圆点按颜色标签快速筛选主机。

---

### 3. 连接 SSH 与本地终端
1. **打开 SSH 终端**：在主机列表中**双击任意主机**（或悬停点击「连接」），即可新建会话标签页进入终端；点击工具栏 **`本地终端`** 或顶部标签栏右侧 **`+`** 可随时开启本机终端。
2. **查看监控与快捷美化**：连接成功后，终端顶部栏会实时显示服务器 **磁盘 / 内存 / CPU** 状态；点击顶栏右侧的 **✨ 图标** 与 **🎨 调色板** 可实时切换提示符首位图标、终端主题与毛玻璃透明度。
3. **终端内 SFTP 侧边栏**：点击终端右上角 **`SFTP`** 按钮即可展开当前服务器的右侧文件面板，并自动跟随终端 `cd` 切换目录。
4. **常用快捷键**：`Cmd+F`（Windows 为 `Ctrl+F`）可在终端内检索输出；在「设置」开启右键粘贴后，右键可直接安全粘贴剪贴板内容。

---

### 4. 双栏 SFTP 文件互传与管理
1. 点击窗口左上角 **四矩形导航图标**，在弹出的毛玻璃菜单中选择 **`SFTP`**。
2. 在**左侧卡片**和**右侧卡片**中分别选择目标服务器（单击选中后点「连接 SFTP」，或直接双击服务器行快速连接）。
3. **双服务器互传**：
   - **拖拽传输**：直接按住一侧的任意文件或文件夹，拖放到对侧卡片的空白区（传至当前目录）或对侧某个文件夹行上（传至该子目录）。
   - **右键传输**：右键点击任意文件或文件夹，选择「传输到右侧服务器 / 传输到左侧服务器」，或点击悬停行右侧的箭头图标。
4. **上传 / 新建 / 删除 / 取消**：
   - 点击卡片工具栏的 **新建文件 / 新建文件夹 / 上传（文件或文件夹）** 按钮，或在列表任意处右键呼出操作菜单。
   - 传输过程中卡片底部会显示实时速度与百分比进度条，点击右上角 **`×`** 可立即取消传输并自动清理未完成的残留文件。

---

### 5. 个性化设置
1. 点击左上角 **四矩形导航图标 → 设置**，可按「终端外观 / Shell 与 SSH / 文件传输 (SFTP) / 数据与安全」四类自定义全部选项。
2. 所有设置项更改后会**自动保存并实时同步生效**，无需手动点击保存按钮。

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
