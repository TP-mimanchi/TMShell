package metrics

import "testing"

func TestParseLinuxMetrics(t *testing.T) {
	c := NewCollector()
	raw := `
__OS__linux
__CPU__
cpu  1000 0 500 8000 100 0 0 0 0 0
cpu  1150 0 550 8750 100 0 0 0 0 0
__LOAD__
0.42 0.38 0.31 1/412 19283
__MEM__
MemTotal:       16384000 kB
MemFree:         2048000 kB
MemAvailable:    8192000 kB
Buffers:          512000 kB
Cached:          4096000 kB
__DISK__
/dev/vda1      104857600 41943040  62914560      40% /
`
	m, err := c.Parse("sess1", raw)
	if err != nil {
		t.Fatalf("Parse failed: %v", err)
	}
	if m.CPUPercent < 20 || m.CPUPercent > 22 {
		t.Fatalf("unexpected CPU%%: %.1f", m.CPUPercent)
	}
	if m.LoadAvg != "0.42 / 0.38 / 0.31" {
		t.Fatalf("expected LoadAvg '0.42 / 0.38 / 0.31', got %q", m.LoadAvg)
	}
	if m.MemPercent != 50.0 {
		t.Fatalf("expected MemPercent 50.0, got %.1f", m.MemPercent)
	}
	if m.DiskPercent != 40.0 || m.DiskTotalGB != 100.0 || m.DiskUsedGB != 40.0 {
		t.Fatalf("unexpected disk metrics: %+v", m)
	}
}

func TestParseWindowsMetrics(t *testing.T) {
	c := NewCollector()
	raw := `
__OS__windows
__CPU__
35.5
__MEM__
16777216 8388608
__DISK__
214748364800 107374182400 C:
`
	m, err := c.Parse("win1", raw)
	if err != nil {
		t.Fatalf("Parse windows metrics failed: %v", err)
	}
	if m.CPUPercent != 35.5 {
		t.Fatalf("expected CPUPercent 35.5, got %.1f", m.CPUPercent)
	}
	if m.MemPercent != 50.0 || m.MemTotalMB != 16384.0 {
		t.Fatalf("unexpected windows memory metrics: %+v", m)
	}
	if m.DiskPercent != 50.0 || m.DiskTotalGB != 200.0 || m.DiskMount != "C:" {
		t.Fatalf("unexpected windows disk metrics: %+v", m)
	}
}
