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

type AppSettings struct {
	// Terminal appearance & interaction
	FontFamily      string  `json:"fontFamily"`
	FontSize        int     `json:"fontSize"`
	LineHeight      float64 `json:"lineHeight"`
	LetterSpacing   int     `json:"letterSpacing"`
	CursorStyle     string  `json:"cursorStyle"` // "block" | "bar" | "underline"
	CursorBlink     bool    `json:"cursorBlink"`
	Theme               string  `json:"theme"`       // "cyber" | "dark" | "cream" | "onedark" | "solarized" | "monokai"
	PromptStyle         string  `json:"promptStyle"` // "hacker" | "minimal" | "native"
	PromptIcon          string  `json:"promptIcon"`  // "default" | "series:statue" | "statue-1..3" | "series:eye" | "eye-1..3" | "series:mask" | "mask-1..3"
	FileColorEnhanced   bool    `json:"fileColorEnhanced"`
	GlassEffect         string  `json:"glassEffect"`         // kept for backward compatibility
	SidebarOpacity      int     `json:"sidebarOpacity"`      // 20..100
	MainOpacity         int     `json:"mainOpacity"`         // 20..100
	TerminalTranslucent bool    `json:"terminalTranslucent"` // true | false
	Scrollback          int     `json:"scrollback"`
	CopyOnSelect    bool    `json:"copyOnSelect"`
	RightClickPaste bool    `json:"rightClickPaste"`
	MacOptionIsMeta bool    `json:"macOptionIsMeta"`
	BellStyle       string  `json:"bellStyle"` // "none" | "sound"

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
	Direction   string  `json:"direction"` // "upload" | "download" | "transfer"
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
}

func DefaultSettings() AppSettings {
	return AppSettings{
		FontFamily:      "'SF Mono', 'JetBrains Mono', Menlo, Monaco, Consolas, monospace",
		FontSize:        14,
		LineHeight:      1.25,
		LetterSpacing:   0,
		CursorStyle:       "bar",
		CursorBlink:       true,
		Theme:               "cyber",
		PromptStyle:         "hacker",
		PromptIcon:          "series:statue",
		FileColorEnhanced:   true,
		GlassEffect:         "all",
		SidebarOpacity:      58,
		MainOpacity:         72,
		TerminalTranslucent: true,
		Scrollback:          10000,
		CopyOnSelect:    false,
		RightClickPaste: true,
		MacOptionIsMeta: true,
		BellStyle:       "none",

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
		SftpBufferSizeKB:    64,
	}
}
