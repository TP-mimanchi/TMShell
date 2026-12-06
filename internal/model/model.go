package model

type HostGroup struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	SortOrder int    `json:"sortOrder"`
	CreatedAt int64  `json:"createdAt"`
}

type HostConfig struct {
	ID                string `json:"id"`
	Name              string `json:"name"`
	GroupID           string `json:"groupId"`
	Host              string `json:"host"`
	Port              int    `json:"port"`
	Username          string `json:"username"`
	AuthType          string `json:"authType"` // "password" | "privateKey"
	Password          string `json:"password,omitempty"`
	PrivateKeyPath    string `json:"privateKeyPath,omitempty"`
	PrivateKeyContent string `json:"privateKeyContent,omitempty"`
	Passphrase        string `json:"passphrase,omitempty"`
	ColorTag          string `json:"colorTag"` // "none" | "red" | "orange" | "yellow" | "green" | "blue" | "purple" | "gray"
	KeepAliveInterval int    `json:"keepAliveInterval"`
	CreatedAt         int64  `json:"createdAt"`
	UpdatedAt         int64  `json:"updatedAt"`
	LastConnectedAt   int64  `json:"lastConnectedAt"`
}

type CommandSnippet struct {
	ID        string `json:"id"`
	Title     string `json:"title"`
	Command   string `json:"command"`
	Category  string `json:"category"`
	AutoEnter bool   `json:"autoEnter"`
	SortOrder int    `json:"sortOrder"`
	CreatedAt int64  `json:"createdAt"`
}

type HostPingResult struct {
	HostID    string `json:"hostId"`
	Reachable bool   `json:"reachable"`
	LatencyMs int64  `json:"latencyMs"`
	Error     string `json:"error,omitempty"`
}

type AppSettings struct {
	// Terminal appearance & interaction
	FontFamily          string  `json:"fontFamily"`
	FontSize            int     `json:"fontSize"`
	LineHeight          float64 `json:"lineHeight"`
	LetterSpacing       int     `json:"letterSpacing"`
	CursorStyle         string  `json:"cursorStyle"` // "block" | "bar" | "underline"
	CursorBlink         bool    `json:"cursorBlink"`
	Theme               string  `json:"theme"`        // "cyber" | "dark" | "cream" | "onedark" | "solarized" | "monokai"
	PromptStyle         string  `json:"promptStyle"`  // "hacker" | "minimal" | "native"
	PromptIcon          string  `json:"promptIcon"`   // "default" | "series:statue" | "statue-1..3" | "series:eye" | "eye-1..3" | "series:mask" | "mask-1..3"
	FileColorEnhanced   bool    `json:"fileColorEnhanced"`
	GlassEffect         string  `json:"glassEffect"`         // kept for backward compatibility
	SidebarOpacity      int     `json:"sidebarOpacity"`      // 20..100
	MainOpacity         int     `json:"mainOpacity"`         // 20..100
	TerminalTranslucent bool    `json:"terminalTranslucent"` // true | false
	RendererMode        string  `json:"rendererMode"`        // "auto" | "webgl" | "canvas" | "dom"
	Scrollback          int     `json:"scrollback"`
	CopyOnSelect        bool    `json:"copyOnSelect"`
	RightClickPaste     bool    `json:"rightClickPaste"`
	MacOptionIsMeta     bool    `json:"macOptionIsMeta"`
	BellStyle           string  `json:"bellStyle"` // "none" | "sound"

	// Shell & SSH defaults
	LocalShell        string `json:"localShell"`        // "" = auto
	LocalStartDir     string `json:"localStartDir"`     // "" = user home
	TerminalType      string `json:"terminalType"`      // "xterm-256color" | "xterm" | "vt100" | "screen-256color"
	DefaultSshPort    int    `json:"defaultSshPort"`    // 22
	DefaultSshUser    string `json:"defaultSshUser"`    // "root"
	ConnectTimeout    int    `json:"connectTimeout"`    // 15
	KeepAliveEnabled  bool   `json:"keepAliveEnabled"`  // true
	KeepAliveInterval int    `json:"keepAliveInterval"` // 30
	HostKeyPolicy     string `json:"hostKeyPolicy"`     // "accept-new" | "strict" | "ignore"
	AutoReconnect     bool   `json:"autoReconnect"`     // false
	ReconnectDelay    int    `json:"reconnectDelay"`    // 5

	// SFTP / File Transfer settings
	ShowHiddenFiles     bool   `json:"showHiddenFiles"`     // false
	SftpDownloadDir     string `json:"sftpDownloadDir"`     // "" = ask or ~/Downloads
	SftpAskDownloadPath bool   `json:"sftpAskDownloadPath"` // true
	SftpConflictAction  string `json:"sftpConflictAction"`  // "overwrite" | "skip" | "rename"
	SftpFollowTerminal  bool   `json:"sftpFollowTerminal"`  // true
	SftpSortBy          string `json:"sftpSortBy"`          // "name" | "size" | "modTime"
	SftpSortOrder       string `json:"sftpSortOrder"`       // "asc" | "desc"
	SftpPreserveMtime   bool   `json:"sftpPreserveMtime"`   // true
	SftpBufferSizeKB    int    `json:"sftpBufferSizeKB"`    // 64
}

type SFTPFileInfo struct {
	Name      string `json:"name"`
	Path      string `json:"path"`
	IsDir     bool   `json:"isDir"`
	Size      int64  `json:"size"`
	Mode      string `json:"mode"`
	ModTime   int64  `json:"modTime"`
	IsSymlink bool   `json:"isSymlink"`
}

type ImportedHost struct {
	Name           string `json:"name"`
	Host           string `json:"host"`
	Port           int    `json:"port"`
	Username       string `json:"username"`
	PrivateKeyPath string `json:"privateKeyPath"`
}

type TransferProgress struct {
	SessionID   string  `json:"sessionId"`
	Filename    string  `json:"filename"`
	Direction   string  `json:"direction"` // "upload" | "download" | "transfer" | "delete"
	Transferred int64   `json:"transferred"`
	Total       int64   `json:"total"`
	Percent     float64 `json:"percent"`
	SpeedBps    float64 `json:"speedBps"`
	FileIndex   int     `json:"fileIndex,omitempty"`
	FileCount   int     `json:"fileCount,omitempty"`
	Done        bool    `json:"done"`
	Cancelled   bool    `json:"cancelled,omitempty"`
	Error       string  `json:"error,omitempty"`
}

type ServerMetrics struct {
	CPUPercent  float64 `json:"cpuPercent"`
	MemUsedMB   float64 `json:"memUsedMB"`
	MemTotalMB  float64 `json:"memTotalMB"`
	MemPercent  float64 `json:"memPercent"`
	DiskUsedGB  float64 `json:"diskUsedGB"`
	DiskTotalGB float64 `json:"diskTotalGB"`
	DiskPercent float64 `json:"diskPercent"`
	DiskMount   string  `json:"diskMount"`
	LatencyMs   int64   `json:"latencyMs"`
	LoadAvg     string  `json:"loadAvg,omitempty"`
}

func DefaultSnippets() []CommandSnippet {
	return []CommandSnippet{
		{
			ID:        "snip_sys_top",
			Title:     "CPU / 内存占用前 15 进程",
			Command:   "ps aux --sort=-%cpu 2>/dev/null | head -n 16 || ps aux -r | head -n 16",
			Category:  "系统监控",
			AutoEnter: true,
			SortOrder: 0,
		},
		{
			ID:        "snip_net_ports",
			Title:     "查看监听端口与服务进程",
			Command:   "ss -tulnp 2>/dev/null || netstat -tulnp 2>/dev/null || lsof -iTCP -sTCP:LISTEN -P -n",
			Category:  "网络排查",
			AutoEnter: true,
			SortOrder: 1,
		},
		{
			ID:        "snip_disk_usage",
			Title:     "当前目录大文件与子目录排行",
			Command:   "du -sh ./* ./.* 2>/dev/null | sort -hr | head -n 20",
			Category:  "磁盘清理",
			AutoEnter: true,
			SortOrder: 2,
		},
		{
			ID:        "snip_docker_ps",
			Title:     "Docker 运行容器状态概览",
			Command:   `docker ps --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}\t{{.Image}}"`,
			Category:  "容器运维",
			AutoEnter: true,
			SortOrder: 3,
		},
		{
			ID:        "snip_gpu_smi",
			Title:     "NVIDIA GPU 显存与算力监控",
			Command:   "nvidia-smi",
			Category:  "AI / GPU",
			AutoEnter: true,
			SortOrder: 4,
		},
		{
			ID:        "snip_sys_logs",
			Title:     "查看系统最新错误日志",
			Command:   "journalctl -p err..alert -n 50 --no-pager 2>/dev/null || tail -n 50 /var/log/syslog 2>/dev/null",
			Category:  "日志诊断",
			AutoEnter: true,
			SortOrder: 5,
		},
	}
}

func DefaultSettings() AppSettings {
	return AppSettings{
		FontFamily:          "'SF Mono', 'JetBrains Mono', Menlo, Monaco, Consolas, monospace",
		FontSize:            14,
		LineHeight:          1.25,
		LetterSpacing:       0,
		CursorStyle:         "bar",
		CursorBlink:         true,
		Theme:               "cyber",
		PromptStyle:         "hacker",
		PromptIcon:          "series:statue",
		FileColorEnhanced:   true,
		GlassEffect:         "all",
		SidebarOpacity:      58,
		MainOpacity:         72,
		TerminalTranslucent: true,
		RendererMode:        "auto",
		Scrollback:          5000,
		CopyOnSelect:        false,
		RightClickPaste:     true,
		MacOptionIsMeta:     true,
		BellStyle:           "none",

		LocalShell:        "",
		LocalStartDir:     "",
		TerminalType:      "xterm-256color",
		DefaultSshPort:    22,
		DefaultSshUser:    "root",
		ConnectTimeout:    15,
		KeepAliveEnabled:  true,
		KeepAliveInterval: 30,
		HostKeyPolicy:     "accept-new",
		AutoReconnect:     false,
		ReconnectDelay:    5,

		ShowHiddenFiles:     false,
		SftpDownloadDir:     "",
		SftpAskDownloadPath: true,
		SftpConflictAction:  "overwrite",
		SftpFollowTerminal:  true,
		SftpSortBy:          "name",
		SftpSortOrder:       "asc",
		SftpPreserveMtime:   true,
		SftpBufferSizeKB:    128,
	}
}
