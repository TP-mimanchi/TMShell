<div align="center">

<img src="build/appicon.png" width="112" height="112" alt="TMShell Logo" />

# TMShell

**极简 · 极速 · 原生毛玻璃质感的跨平台 SSH / 双栏 SFTP / 本地终端客户端**

*Lightweight cross-platform SSH, dual-pane SFTP & local terminal client built with Go + Wails v2 + React*

<p>
  <a href="https://github.com/TP-mimanchi/TMShell/releases">
    <img src="https://img.shields.io/github/v/release/TP-mimanchi/TMShell?style=flat-square&color=111115&labelColor=27272a&label=Release" alt="Release" />
  </a>
  <a href="https://github.com/TP-mimanchi/TMShell/stargazers">
    <img src="https://img.shields.io/github/stars/TP-mimanchi/TMShell?style=flat-square&color=111115&labelColor=27272a&label=Stars" alt="Stars" />
  </a>
  <a href="https://github.com/TP-mimanchi/TMShell/releases">
    <img src="https://img.shields.io/github/downloads/TP-mimanchi/TMShell/total?style=flat-square&color=111115&labelColor=27272a&label=Downloads" alt="Downloads" />
  </a>
  <img src="https://img.shields.io/badge/macOS-Universal_(M%20%26%20Intel)-111115?style=flat-square&logo=apple&logoColor=white" alt="macOS Universal" />
  <img src="https://img.shields.io/badge/Windows-x64-111115?style=flat-square&logo=windows11&logoColor=white" alt="Windows x64" />
  <img src="https://img.shields.io/badge/Go-1.26+-111115?style=flat-square&logo=go&logoColor=00ADD8" alt="Go 1.26+" />
  <img src="https://img.shields.io/badge/Wails-v2-111115?style=flat-square&labelColor=27272a" alt="Wails v2" />
  <img src="https://img.shields.io/badge/License-MIT-111115?style=flat-square&labelColor=27272a" alt="License MIT" />
</p>

<p>
  <a href="#-一核心特性">核心特性</a> &nbsp;·&nbsp;
  <a href="#-二安装与使用步骤">安装与使用</a> &nbsp;·&nbsp;
  <a href="#-三技术架构">技术架构</a> &nbsp;·&nbsp;
  <a href="#️-四本地开发与构建">本地开发</a> &nbsp;·&nbsp;
  <a href="#-五安全与数据存储">安全存储</a> &nbsp;·&nbsp;
  <a href="https://github.com/TP-mimanchi/TMShell/releases"><b>立即下载</b></a>
</p>

</div>

---

## ✨ 一、核心特性

- 🖥️ **主机与分组管理** — 全宽极简布局 + 左上角悬浮毛玻璃导航；支持即时搜索、并发 TCP 延迟测速、一键批量连接、分组管理、7 色标签筛选与 `~/.ssh/config` 导入。
- ⚡ **零延迟多开 SSH & 本地终端** — 纯 Go SSH2 多路复用连接池 + WebGL2 动态显存池渲染（活跃窗格硬件加速、后台标签零 GPU 显存）+ 0ms 交互快径微批流引擎，轻松流畅运行 10–30+ 并发 SSH 页面且极省内存。
- 🧩 **同屏分屏 · 命令广播 · 快捷片段** — 支持 **单屏 / 左右双分屏 / 四宫格同屏** 无损切换、多机同步广播输入、内置可定制 DevOps 快捷命令库与 `⌘K` 全局快速跳转面板。
- 📊 **顶部实时资源与延迟监控** — 终端顶栏实时展示 SSH 隧道 **RTT 毫秒延迟** 及服务器 **磁盘 / 内存 / CPU / 负载** 占用，一眼掌控运行状态。
- 🎨 **高度个性化视觉** — 6 套终端配色（含经典奶白）、窗口毛玻璃透明度实时调节，以及 **紫色雕塑 / 魔眼 / 武士面具** 三大提示符首位图标系列。
- 🔄 **双栏 SFTP 服务器互传** — 左右双卡片独立选服，支持 **鼠标拖拽 / 右键** 内存流式直传文件与文件夹，传输可随时一键取消。
- 📂 **终端内 SFTP 侧边栏** — 复用当前 SSH 连接一键展开，支持 OSC 7 自动跟随终端目录，内置新建、上传、重命名、删除与粒子沙湮灭动效。
- 🔐 **本地加密与安全交互** — 凭据 **AES-256-GCM** 加密存储且前后端脱敏，支持 `known_hosts` 指纹校验、Bracketed Paste 安全粘贴与外链协议白名单。
- 💾 **配置即时生效** — 所有偏好设置修改后自动保存并实时同步，支持脱敏 JSON 配置备份导出。

---

## 🚀 二、安装与使用步骤

### 1. 下载与安装

前往 [**GitHub Releases 页面**](https://github.com/TP-mimanchi/TMShell/releases) 下载对应平台安装包：

| 平台 | 架构支持 | 安装包 | 安装方式 |
| :--- | :--- | :--- | :--- |
| **macOS** | Apple Silicon (M 系列) & Intel 通用 | `TMShell-v*-macOS-universal.dmg` | 双击镜像，将 `TMShell.app` 拖入 `Applications` 即可 |
| **Windows** | Windows 10 / 11 (x64) | `TMShell-v*-Windows-amd64.zip` | 解压后双击 `TMShell.exe` 运行（依赖系统 WebView2） |

> [!TIP]
> **macOS 首次打开提示处理**：本免费开源版本未购买 Apple Developer 签名证书。若首次打开提示「无法验证开发者」或「已损坏，无法打开」，拖入「应用程序」后在系统终端执行一次以下命令即可正常启动：
> ```bash
> xattr -cr /Applications/TMShell.app
> ```

### 2. 快速上手

1. **添加或导入主机**
   - 在 **主机** 页面点击 **`+ 新建 SSH`** 填写服务器信息（支持密码与私钥认证），或点击 **`导入`** 自动扫描并批量导入 `~/.ssh/config`。
   - 可在左侧创建自定义分组，或点击右上角 7 色圆点按颜色标签筛选主机。
2. **连接 SSH 与本地终端**
   - **双击主机** 立即打开 SSH 会话标签页；点击 **`本地终端`** 或标签栏右侧 **`+`** 开启本机终端。
   - 顶栏实时展示 **磁盘 / 内存 / CPU** 监控；点击右上角 **✨ / 🎨** 图标可随时切换提示符首位图标、终端配色与毛玻璃透明度；按 `Cmd/Ctrl + F` 可在终端内检索输出。
3. **双栏 SFTP 服务器互传**
   - 点击窗口左上角 **四矩形导航图标 → `SFTP`**，在左右两张卡片分别连接服务器。
   - **拖拽互传**：直接按住一侧文件或文件夹拖入对侧卡片（拖到空白区传至当前目录，拖到对侧文件夹行上则直接传至该子目录）。
   - **右键互传与管理**：右键菜单支持「传输到左侧/右侧服务器」、新建文件/文件夹、复制路径/名称、重命名、删除；传输中点击底部进度卡片右上角 **`×`** 可随时取消并自动清理残留文件。
4. **终端内 SFTP 侧边栏**
   - 在 SSH 终端右上角点击 **`SFTP`** 一键展开侧边栏（复用当前连接 + OSC 7 自动跟随 `cd` 路径）。
5. **个性化设置**
   - 点击左上角 **四矩形导航图标 → `设置`**，可配置终端外观、提示符样式、SSH 保活、指纹策略与 SFTP 冲突处理，**所有修改自动保存并即时生效**。

---

## 🧱 三、技术架构

<p>
  <img src="https://img.shields.io/badge/Go-00ADD8?style=flat-square&logo=go&logoColor=white" alt="Go" />
  <img src="https://img.shields.io/badge/Wails_v2-DF0000?style=flat-square&logo=go&logoColor=white" alt="Wails" />
  <img src="https://img.shields.io/badge/React_18-20232A?style=flat-square&logo=react&logoColor=61DAFB" alt="React" />
  <img src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS" />
  <img src="https://img.shields.io/badge/Vite-646CFF?style=flat-square&logo=vite&logoColor=white" alt="Vite" />
  <img src="https://img.shields.io/badge/xterm.js-000000?style=flat-square&logo=gnubash&logoColor=white" alt="xterm.js" />
</p>

| 层级 | 核心技术 | 说明 |
| :--- | :--- | :--- |
| **桌面容器** | Wails v2 | 原生 macOS WKWebView（透明标题栏 + 毛玻璃）/ Windows WebView2，产物体积轻至 ~11 MB |
| **SSH / SFTP** | `golang.org/x/crypto/ssh` · `pkg/sftp` | 纯 Go 高并发流式传输，双服务器内存直传不落地临时文件 |
| **本地终端** | `creack/pty` · `conpty` | 通过 Go build tags 实现 macOS/Linux 与 Windows 原生 PTY |
| **前端界面** | React 18 · TypeScript · Tailwind · xterm.js | Canvas 2D 粒子沙湮灭动效、OSC 7 / OSC 777 扩展与自适应毛玻璃主题 |

<details>
<summary><b>📁 查看项目目录结构</b></summary>

```text
TMShell/
├── main.go                          # Wails 应用入口（macOS 毛玻璃/标题栏、Windows Acrylic）
├── app.go                           # Go <-> Frontend RPC 绑定接口
├── dock_icon_darwin.go / _other.go  # macOS 开发/正式模式程序坞图标运行时注入
├── scripts/package-dmg.sh           # macOS Universal .dmg 一键打包与 plutil/iconutil 校验脚本
├── .github/workflows/release.yml    # GitHub Actions 双端自动构建与 Release 发布工作流
├── internal/
│   ├── model/                       # 数据模型与默认配置
│   ├── store/                       # 本地 JSON 存储 + AES-256-GCM 加密与 IPC 脱敏
│   ├── sshclient/                   # SSH2 会话管理、TOFU/Strict 指纹校验、KeepAlive
│   ├── sftpclient/                  # SFTP 文件操作、双端流式直传与实时取消
│   ├── localpty/                    # 跨平台本地 PTY（pty_unix.go / pty_windows.go）
│   ├── metrics/                     # Linux / macOS / Windows 磁盘、内存、CPU 指标采集
│   ├── shellstyle/                  # 极客提示符、人眼友好文件配色与 OSC 7/777 注入
│   └── importer/                    # ~/.ssh/config 解析器
└── frontend/                        # React + TypeScript + Vite + xterm.js 前端工程
```

</details>

---

## 🛠️ 四、本地开发与构建

### 环境依赖
- **Go** `1.26+` · **Node.js** `20+` · **pnpm** `11+`
- **Wails CLI v2**：`go install github.com/wailsapp/wails/v2/cmd/wails@latest`

```bash
# 1. 安装前端依赖
cd frontend && npm install && cd ..

# 2. 启动本地热重载开发模式
wails dev

# 3. 运行全量 Go 竞态单元测试
go test -race -v ./internal/...
```

### 打包与自动发布

```bash
# 构建前端
cd frontend && pnpm run build && cd ..

# 打包 macOS Universal 通用版并生成 .dmg 镜像
wails build -platform darwin/universal -s -skipbindings -clean
./scripts/package-dmg.sh build/bin/TMShell.app v1.1.0 macOS-universal

# 推送 v* 标签自动触发 GitHub Actions 构建 macOS + Windows 并发布 Release
git tag v1.1.0 && git push origin v1.1.0
```

---

## 🔐 五、安全与数据存储

| 系统 | 本地配置目录 | 文件说明 |
| :--- | :--- | :--- |
| **macOS** | `~/Library/Application Support/TMShell/` | `data.json`：分组、主机配置（密码/口令已 AES-256-GCM 加密）与设置 |
| **Windows** | `%APPDATA%\TMShell\` | `.key`：本地 256-bit 加密密钥（`0600`） · `known_hosts`：SSH 主机指纹 |

---

<div align="center">

如果 **TMShell** 对你的日常开发与运维有帮助，欢迎点一颗 ⭐ **Star** 支持项目持续迭代！

[![License: MIT](https://img.shields.io/badge/License-MIT-27272a?style=flat-square)](https://github.com/TP-mimanchi/TMShell/blob/main/LICENSE)

</div>
