package importer

import (
	"bufio"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"tmshell/internal/model"
)

// ParseDefaultSSHConfig parses ~/.ssh/config on macOS, Linux, and Windows.
func ParseDefaultSSHConfig() ([]model.ImportedHost, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return nil, err
	}
	return ParseSSHConfigFile(filepath.Join(home, ".ssh", "config"))
}

// ParseSSHConfigFile parses an OpenSSH client config file into ImportedHost entries.
func ParseSSHConfigFile(path string) ([]model.ImportedHost, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()

	home, _ := os.UserHomeDir()
	var results []model.ImportedHost
	var current *model.ImportedHost
	var currentAliases []string

	flush := func() {
		if current == nil || len(currentAliases) == 0 {
			return
		}
		for _, alias := range currentAliases {
			if strings.ContainsAny(alias, "*?!") {
				continue
			}
			entry := *current
			entry.Name = alias
			if entry.Host == "" {
				entry.Host = alias
			}
			if entry.Port <= 0 {
				entry.Port = 22
			}
			if entry.Username == "" {
				entry.Username = "root"
			}
			results = append(results, entry)
		}
	}

	scanner := bufio.NewScanner(f)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		// Strip inline comments
		if idx := strings.Index(line, " #"); idx >= 0 {
			line = strings.TrimSpace(line[:idx])
		}

		key, val := splitDirective(line)
		if key == "" || val == "" {
			continue
		}
		switch strings.ToLower(key) {
		case "host":
			flush()
			currentAliases = strings.Fields(val)
			current = &model.ImportedHost{Port: 22}
		case "hostname":
			if current != nil {
				current.Host = stripQuotes(val)
			}
		case "user":
			if current != nil {
				current.Username = stripQuotes(val)
			}
		case "port":
			if current != nil {
				if p, err := strconv.Atoi(stripQuotes(val)); err == nil && p > 0 && p <= 65535 {
					current.Port = p
				}
			}
		case "identityfile":
			if current != nil && current.PrivateKeyPath == "" {
				p := stripQuotes(val)
				if strings.HasPrefix(p, "~/") && home != "" {
					p = filepath.Join(home, p[2:])
				}
				current.PrivateKeyPath = p
			}
		}
	}
	flush()

	if err := scanner.Err(); err != nil {
		return nil, err
	}
	return results, nil
}

func splitDirective(line string) (string, string) {
	// Support both "Key Value" and "Key=Value"
	if eq := strings.IndexByte(line, '='); eq > 0 {
		sp := strings.IndexAny(line, " \t")
		if sp < 0 || eq < sp {
			return strings.TrimSpace(line[:eq]), strings.TrimSpace(line[eq+1:])
		}
	}
	fields := strings.Fields(line)
	if len(fields) < 2 {
		return "", ""
	}
	rest := strings.TrimSpace(strings.TrimPrefix(line, fields[0]))
	return fields[0], rest
}

func stripQuotes(s string) string {
	s = strings.TrimSpace(s)
	if len(s) >= 2 && ((s[0] == '"' && s[len(s)-1] == '"') || (s[0] == '\'' && s[len(s)-1] == '\'')) {
		return s[1 : len(s)-1]
	}
	return s
}
