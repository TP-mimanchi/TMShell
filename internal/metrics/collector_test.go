package metrics

import "testing"

func TestParseLinuxMetrics(t *testing.T) {
	c := NewCollector()
	raw := `
__OS__linux
__CPU__
cpu  1000 0 500 8000 100 0 0 0 0 0
cpu  1150 0 550 8750 100 0 0 0 0 0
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
	if m.MemPercent != 50.0 {
		t.Fatalf("expected MemPercent 50.0, got %.1f", m.MemPercent)
	}
	if m.DiskPercent != 40.0 || m.DiskTotalGB != 100.0 || m.DiskUsedGB != 40.0 {
		t.Fatalf("unexpected disk metrics: %+v", m)
	}
}
