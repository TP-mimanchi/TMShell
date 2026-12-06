package metrics

import (
	"fmt"
	"math"
	"strconv"
	"strings"
	"sync"

	"tmshell/internal/model"
)

type cpuSample struct {
	total uint64
	idle  uint64
}

// Collector tracks previous CPU samples per session so subsequent polls compute
// exact CPU utilization without sleeping on the remote host.
type Collector struct {
	mu       sync.Mutex
	prevCPUs map[string]cpuSample
}

func NewCollector() *Collector {
	return &Collector{
		prevCPUs: make(map[string]cpuSample),
	}
}

func (c *Collector) Forget(sessionID string) {
	c.mu.Lock()
	delete(c.prevCPUs, sessionID)
	c.mu.Unlock()
}

// RemoteProbeCommand returns a fast POSIX shell one-liner that collects
// CPU, Memory, LoadAvg, and local root Disk stats in one shot on Linux or macOS.
func (c *Collector) RemoteProbeCommand(sessionID string) string {
	c.mu.Lock()
	_, hasPrev := c.prevCPUs[sessionID]
	c.mu.Unlock()

	cpuStep := `read -r _l < /proc/stat && printf '%s\n' "$_l"`
	if !hasPrev {
		cpuStep = `read -r _l < /proc/stat && printf '%s\n' "$_l"; sleep 0.15; read -r _l < /proc/stat && printf '%s\n' "$_l"`
	}

	return fmt.Sprintf(`sh -c '
if [ -r /proc/stat ] && [ -r /proc/meminfo ]; then
  echo "__OS__linux"
  echo "__CPU__"
  %s
  echo "__LOAD__"
  read -r _ld < /proc/loadavg 2>/dev/null && printf "%%s\n" "$_ld"
  echo "__MEM__"
  grep -E "^(MemTotal|MemFree|MemAvailable|Buffers|Cached):" /proc/meminfo
  echo "__DISK__"
  (df -lkP / 2>/dev/null || df -kP / 2>/dev/null) | tail -n 1
elif [ "$(uname -s 2>/dev/null)" = "Darwin" ]; then
  echo "__OS__darwin"
  echo "__CPU__"
  ps -A -o %%cpu 2>/dev/null | awk -v n="$(sysctl -n hw.logicalcpu 2>/dev/null || echo 1)" "NR>1{s+=\$1} END{if(n<1)n=1; u=s/n; if(u>100)u=100; printf \"CPU usage: %%.1f%%%% user, 0.0%%%% sys, %%.1f%%%% idle\n\", u, 100-u}"
  echo "__LOAD__"
  sysctl -n vm.loadavg 2>/dev/null
  echo "__MEM__"
  sysctl -n hw.memsize 2>/dev/null
  vm_stat 2>/dev/null
  echo "__DISK__"
  (df -lkP / 2>/dev/null || df -kP / 2>/dev/null) | tail -n 1
fi
'`, cpuStep)
}

// WindowsLocalProbeScript returns a non-interactive PowerShell script that
// outputs CPU, Memory (KB), and System Drive Disk (Bytes) for Windows local terminals.
func (c *Collector) WindowsLocalProbeScript() string {
	return `$ErrorActionPreference='SilentlyContinue'; ` +
		`Write-Output '__OS__windows'; ` +
		`Write-Output '__CPU__'; ` +
		`(Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average; ` +
		`Write-Output '__MEM__'; ` +
		`$os = Get-CimInstance Win32_OperatingSystem; "$($os.TotalVisibleMemorySize) $($os.FreePhysicalMemory)"; ` +
		`Write-Output '__DISK__'; ` +
		`$d = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='$env:SystemDrive'"; "$($d.Size) $($d.FreeSpace) $($d.DeviceID)"`
}

// Parse transforms the raw output from RemoteProbeCommand into ServerMetrics.
func (c *Collector) Parse(sessionID, raw string) (model.ServerMetrics, error) {
	var m model.ServerMetrics
	m.DiskMount = "/"

	lines := strings.Split(strings.ReplaceAll(raw, "\r\n", "\n"), "\n")
	osType := ""
	section := ""
	var cpuLines, loadLines, memLines, diskLines []string

	for _, line := range lines {
		t := strings.TrimSpace(line)
		if t == "" {
			continue
		}
		if strings.HasPrefix(t, "__OS__") {
			osType = strings.TrimPrefix(t, "__OS__")
			continue
		}
		switch t {
		case "__CPU__":
			section = "cpu"
			continue
		case "__LOAD__":
			section = "load"
			continue
		case "__MEM__":
			section = "mem"
			continue
		case "__DISK__":
			section = "disk"
			continue
		}
		switch section {
		case "cpu":
			cpuLines = append(cpuLines, t)
		case "load":
			loadLines = append(loadLines, t)
		case "mem":
			memLines = append(memLines, t)
		case "disk":
			diskLines = append(diskLines, t)
		}
	}

	if osType == "" {
		return m, fmt.Errorf("unsupported remote host for metrics")
	}

	if len(loadLines) > 0 {
		cleaned := strings.Trim(loadLines[0], "{} ")
		fields := strings.Fields(cleaned)
		if len(fields) >= 3 {
			m.LoadAvg = fmt.Sprintf("%s / %s / %s", fields[0], fields[1], fields[2])
		} else if len(fields) >= 1 {
			m.LoadAvg = fields[0]
		}
	}

	// Parse Disk (POSIX df -kP /)
	if len(diskLines) > 0 {
		fields := strings.Fields(diskLines[len(diskLines)-1])
		// Filesystem 1024-blocks Used Available Capacity Mounted on
		if len(fields) >= 6 {
			totalKB, err1 := strconv.ParseFloat(fields[1], 64)
			usedKB, err2 := strconv.ParseFloat(fields[2], 64)
			if err1 == nil && err2 == nil && totalKB > 0 {
				m.DiskTotalGB = round1(totalKB / (1024 * 1024))
				m.DiskUsedGB = round1(usedKB / (1024 * 1024))
				m.DiskPercent = clampPct(usedKB * 100 / totalKB)
				m.DiskMount = fields[5]
			}
		}
	}

	if osType == "linux" {
		// Parse Linux CPU
		var samples []cpuSample
		for _, cl := range cpuLines {
			if s, ok := parseProcStatCPU(cl); ok {
				samples = append(samples, s)
			}
		}
		if len(samples) >= 2 {
			m.CPUPercent = diffCPU(samples[0], samples[len(samples)-1])
			c.mu.Lock()
			c.prevCPUs[sessionID] = samples[len(samples)-1]
			c.mu.Unlock()
		} else if len(samples) == 1 {
			cur := samples[0]
			c.mu.Lock()
			prev, ok := c.prevCPUs[sessionID]
			c.prevCPUs[sessionID] = cur
			c.mu.Unlock()
			if ok {
				m.CPUPercent = diffCPU(prev, cur)
			}
		}

		// Parse Linux /proc/meminfo
		memMap := make(map[string]float64)
		for _, ml := range memLines {
			parts := strings.Fields(ml)
			if len(parts) >= 2 {
				key := strings.TrimSuffix(parts[0], ":")
				if val, err := strconv.ParseFloat(parts[1], 64); err == nil {
					memMap[key] = val // kB
				}
			}
		}
		if totalKB := memMap["MemTotal"]; totalKB > 0 {
			availKB, hasAvail := memMap["MemAvailable"]
			if !hasAvail {
				availKB = memMap["MemFree"] + memMap["Buffers"] + memMap["Cached"]
			}
			usedKB := totalKB - availKB
			if usedKB < 0 {
				usedKB = 0
			}
			m.MemTotalMB = round1(totalKB / 1024)
			m.MemUsedMB = round1(usedKB / 1024)
			m.MemPercent = clampPct(usedKB * 100 / totalKB)
		}
	} else if osType == "darwin" {
		// Parse macOS CPU usage line: "CPU usage: 12.3% user, 0.0% sys, 87.7% idle"
		for _, cl := range cpuLines {
			lower := strings.ToLower(cl)
			if idx := strings.Index(lower, "idle"); idx > 0 {
				before := strings.TrimSpace(cl[:idx])
				fields := strings.Fields(before)
				if len(fields) > 0 {
					numStr := strings.TrimSuffix(fields[len(fields)-1], "%")
					if idlePct, err := strconv.ParseFloat(numStr, 64); err == nil {
						m.CPUPercent = clampPct(100 - idlePct)
					}
				}
			}
		}

		// Parse macOS hw.memsize + vm_stat
		var totalBytes float64
		var pageSize float64 = 16384
		var active, wired, compressed float64
		for i, ml := range memLines {
			if i == 0 {
				if v, err := strconv.ParseFloat(ml, 64); err == nil {
					totalBytes = v
				}
				continue
			}
			if strings.Contains(ml, "page size of") {
				for _, f := range strings.Fields(ml) {
					if v, err := strconv.ParseFloat(f, 64); err == nil && v >= 4096 {
						pageSize = v
						break
					}
				}
				continue
			}
			if strings.HasPrefix(ml, "Pages active:") {
				active = parseVMStatVal(ml)
			} else if strings.HasPrefix(ml, "Pages wired down:") {
				wired = parseVMStatVal(ml)
			} else if strings.HasPrefix(ml, "Pages occupied by compressor:") {
				compressed = parseVMStatVal(ml)
			}
		}
		if totalBytes > 0 {
			usedBytes := (active + wired + compressed) * pageSize
			if usedBytes > totalBytes {
				usedBytes = totalBytes
			}
			m.MemTotalMB = round1(totalBytes / (1024 * 1024))
			m.MemUsedMB = round1(usedBytes / (1024 * 1024))
			m.MemPercent = clampPct(usedBytes * 100 / totalBytes)
		}
	} else if osType == "windows" {
		if len(cpuLines) > 0 {
			if v, err := strconv.ParseFloat(strings.ReplaceAll(cpuLines[0], ",", "."), 64); err == nil {
				m.CPUPercent = clampPct(v)
			}
		}
		if len(memLines) > 0 {
			parts := strings.Fields(memLines[0])
			if len(parts) >= 2 {
				totalKB, e1 := strconv.ParseFloat(parts[0], 64)
				freeKB, e2 := strconv.ParseFloat(parts[1], 64)
				if e1 == nil && e2 == nil && totalKB > 0 {
					usedKB := totalKB - freeKB
					if usedKB < 0 {
						usedKB = 0
					}
					m.MemTotalMB = round1(totalKB / 1024)
					m.MemUsedMB = round1(usedKB / 1024)
					m.MemPercent = clampPct(usedKB * 100 / totalKB)
				}
			}
		}
		if len(diskLines) > 0 {
			parts := strings.Fields(diskLines[0])
			if len(parts) >= 2 {
				sizeBytes, e1 := strconv.ParseFloat(parts[0], 64)
				freeBytes, e2 := strconv.ParseFloat(parts[1], 64)
				if e1 == nil && e2 == nil && sizeBytes > 0 {
					usedBytes := sizeBytes - freeBytes
					if usedBytes < 0 {
						usedBytes = 0
					}
					m.DiskTotalGB = round1(sizeBytes / (1024 * 1024 * 1024))
					m.DiskUsedGB = round1(usedBytes / (1024 * 1024 * 1024))
					m.DiskPercent = clampPct(usedBytes * 100 / sizeBytes)
					if len(parts) >= 3 {
						m.DiskMount = parts[2]
					}
				}
			}
		}
	}

	return m, nil
}

func parseProcStatCPU(line string) (cpuSample, bool) {
	fields := strings.Fields(line)
	if len(fields) < 5 || !strings.HasPrefix(fields[0], "cpu") {
		return cpuSample{}, false
	}
	var total, idle uint64
	for i := 1; i < len(fields); i++ {
		v, err := strconv.ParseUint(fields[i], 10, 64)
		if err != nil {
			continue
		}
		total += v
		// fields[4] = idle, fields[5] = iowait
		if i == 4 || i == 5 {
			idle += v
		}
	}
	return cpuSample{total: total, idle: idle}, total > 0
}

func diffCPU(prev, cur cpuSample) float64 {
	if cur.total <= prev.total {
		return 0
	}
	dt := float64(cur.total - prev.total)
	di := float64(0)
	if cur.idle >= prev.idle {
		di = float64(cur.idle - prev.idle)
	}
	return clampPct((dt - di) * 100 / dt)
}

func parseVMStatVal(line string) float64 {
	parts := strings.Split(line, ":")
	if len(parts) < 2 {
		return 0
	}
	s := strings.TrimSpace(strings.TrimSuffix(strings.TrimSpace(parts[1]), "."))
	v, _ := strconv.ParseFloat(s, 64)
	return v
}

func round1(v float64) float64 {
	return math.Round(v*10) / 10
}

func clampPct(v float64) float64 {
	if v < 0 {
		return 0
	}
	if v > 100 {
		return 100
	}
	return round1(v)
}
