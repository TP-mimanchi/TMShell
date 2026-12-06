package shellstyle

import (
	"fmt"
	"strings"
)

// MacOSLSCOLORS provides an eye-friendly BSD/macOS `ls -G` palette:
// Dir=Bold Cyan, Symlink=Magenta, Socket=Green, Pipe=Brown, Exec=Bold Green
const MacOSLSCOLORS = "GxFxCxDxBxegedabagaced"

// EyeFriendlyLSColors provides a curated 256-color GNU `LS_COLORS` palette
// designed for low eye strain on dark obsidian backgrounds while clearly
// distinguishing directories, executables, code, configs, archives, media, and logs.
const EyeFriendlyLSColors = "" +
	"rs=0:" +
	"di=1;38;5;75:" + // Directories: soft sky blue
	"ln=1;38;5;87:" + // Symlinks: bright cyan
	"mh=00:" +
	"pi=38;5;221:" + // Named pipes: warm amber
	"so=38;5;177:" + // Sockets: soft violet
	"do=38;5;177:" +
	"bd=1;38;5;221:" + // Block devices: bold amber
	"cd=1;38;5;221:" + // Char devices: bold amber
	"or=1;38;5;203:" + // Orphan symlinks: coral red
	"mi=1;38;5;203:" +
	"su=38;5;232;48;5;203:" + // Setuid
	"sg=38;5;232;48;5;221:" + // Setgid
	"tw=38;5;75;48;5;236:" + // Sticky other-writable dir
	"ow=38;5;75;48;5;236:" + // Other-writable dir
	"st=38;5;75;48;5;236:" +
	"ex=1;38;5;84:" + // Executables: cyber mint green
	// Archives: warm coral rose
	"*.tar=1;38;5;204:*.tgz=1;38;5;204:*.gz=1;38;5;204:*.bz2=1;38;5;204:*.xz=1;38;5;204:*.zst=1;38;5;204:*.zip=1;38;5;204:*.7z=1;38;5;204:*.rar=1;38;5;204:*.deb=1;38;5;204:*.rpm=1;38;5;204:*.dmg=1;38;5;204:*.pkg=1;38;5;204:" +
	// Source code & scripts: soft emerald/mint
	"*.go=38;5;115:*.rs=38;5;216:*.py=38;5;114:*.ts=38;5;81:*.tsx=38;5;81:*.js=38;5;222:*.jsx=38;5;222:*.c=38;5;114:*.h=38;5;114:*.cpp=38;5;114:*.hpp=38;5;114:*.java=38;5;216:*.rb=38;5;210:*.php=38;5;147:*.swift=38;5;209:*.kt=38;5;141:*.sh=1;38;5;84:*.bash=1;38;5;84:*.zsh=1;38;5;84:*.lua=38;5;111:*.css=38;5;117:*.scss=38;5;176:*.html=38;5;209:*.vue=38;5;114:*.svelte=38;5;209:" +
	// Config & structured data: warm amber gold
	"*.json=38;5;221:*.yaml=38;5;221:*.yml=38;5;221:*.toml=38;5;221:*.ini=38;5;221:*.conf=38;5;221:*.cfg=38;5;221:*.env=38;5;221:*.xml=38;5;221:*.sql=38;5;222:*.plist=38;5;221:*.mod=38;5;221:*.sum=38;5;245:" +
	// Docs & text: ice sky blue
	"*.md=38;5;153:*.markdown=38;5;153:*.txt=38;5;153:*.rst=38;5;153:*.pdf=38;5;210:*.doc=38;5;153:*.docx=38;5;153:*.csv=38;5;152:*.tsv=38;5;152:" +
	// Images & media: soft lavender violet
	"*.png=38;5;177:*.jpg=38;5;177:*.jpeg=38;5;177:*.gif=38;5;177:*.svg=38;5;177:*.webp=38;5;177:*.ico=38;5;177:*.bmp=38;5;177:*.mp4=38;5;183:*.mov=38;5;183:*.mkv=38;5;183:*.mp3=38;5;183:*.wav=38;5;183:*.flac=38;5;183:" +
	// Logs, locks & temp files: muted cool slate
	"*.log=38;5;245:*.lock=38;5;244:*.bak=38;5;243:*.tmp=38;5;243:*.swp=38;5;243:*.pid=38;5;244"

// bashZeroForkGitFn resolves the current Git branch in pure shell builtins without
// spawning any subshells or `git` processes (falling back to `git` only for linked worktrees).
const bashZeroForkGitFn = `__tmshell_fast_git_ref() {
  __TMS_BR=""
  local d="$PWD" head=""
  while [ -n "$d" ]; do
    if [ -e "$d/.git" ]; then
      if [ -r "$d/.git/HEAD" ]; then
        IFS= read -r head < "$d/.git/HEAD" 2>/dev/null
        case "$head" in
          "ref: refs/heads/"*) __TMS_BR="${head#ref: refs/heads/}"; return 0 ;;
          ?*) __TMS_BR="${head:0:7}"; return 0 ;;
        esac
      fi
      __TMS_BR=$(git symbolic-ref -q --short HEAD 2>/dev/null || git rev-parse --short HEAD 2>/dev/null)
      return 0
    fi
    d="${d%/*}"
  done
}
`

// BashInitSnippet generates the bash rc snippet for eye-friendly file colors,
// OSC 7 directory sync, and zero-fork instant prompt rendering.
func BashInitSnippet(promptStyle string, fileColors bool) string {
	var b strings.Builder

	if fileColors {
		b.WriteString("export CLICOLOR=1\n")
		b.WriteString(fmt.Sprintf("export LSCOLORS='%s'\n", MacOSLSCOLORS))
		b.WriteString(fmt.Sprintf("export LS_COLORS='%s'\n", EyeFriendlyLSColors))
		b.WriteString(`if ls -d --color=auto / >/dev/null 2>&1; then
  alias ls='ls --color=auto'
  alias ll='ls -alh --color=auto'
  alias la='ls -A --color=auto'
elif ls -d -G / >/dev/null 2>&1; then
  alias ls='ls -G'
  alias ll='ls -alhG'
  alias la='ls -AG'
fi
alias grep='grep --color=auto' 2>/dev/null || true
`)
	}

	switch promptStyle {
	case "minimal":
		b.WriteString(bashZeroForkGitFn)
		b.WriteString(`__tmshell_prompt() {
  local ec=$?
  printf '\033]7;file://%s%s\007' "${HOSTNAME:-localhost}" "$PWD"
  local sym_color='\001\033[1;38;5;84m\002'
  [ "$ec" -ne 0 ] && sym_color='\001\033[1;38;5;204m\002'
  __tmshell_fast_git_ref
  local git_part=""
  [ -n "$__TMS_BR" ] && git_part=" \001\033[38;5;177m\002⎇ ${__TMS_BR}\001\033[0m\002"
  PS1="\001\033]777;TMS_ICON\007\002   \001\033[1;38;5;84m\002\u@\h\001\033[0m\002 \001\033[1;38;5;75m\002\w\001\033[0m\002${git_part} ${sym_color}❯\001\033[0m\002 "
}
PROMPT_COMMAND="__tmshell_prompt"
`)
	case "hacker":
		b.WriteString(bashZeroForkGitFn)
		b.WriteString(`__tmshell_prompt() {
  local ec=$?
  printf '\033]7;file://%s%s\007' "${HOSTNAME:-localhost}" "$PWD"
  local sym_color='\001\033[1;38;5;84m\002'
  local err_badge=''
  if [ "$ec" -ne 0 ]; then
    sym_color='\001\033[1;38;5;204m\002'
    err_badge=" \001\033[38;5;204m\002✘ ${ec}\001\033[0m\002"
  fi
  __tmshell_fast_git_ref
  local git_part=""
  [ -n "$__TMS_BR" ] && git_part=" \001\033[38;5;242m\002·\001\033[0m\002 \001\033[38;5;177m\002⎇ ${__TMS_BR}\001\033[0m\002"
  PS1="\001\033[38;5;240m\002╭─\001\033[0m\002 \001\033]777;TMS_ICON\007\002   \001\033[1;38;5;84m\002\u@\h\001\033[0m\002 \001\033[38;5;242m\002in\001\033[0m\002 \001\033[1;38;5;75m\002\w\001\033[0m\002${git_part}${err_badge}\n\001\033[38;5;240m\002╰─\001\033[0m\002${sym_color}❯\001\033[0m\002 "
}
PROMPT_COMMAND="__tmshell_prompt"
`)
	default:
		// native prompt: still report OSC 7 for SFTP folder sync
		b.WriteString(`__tmshell_osc7() {
  printf '\033]7;file://%s%s\007' "${HOSTNAME:-localhost}" "$PWD"
}
case ";${PROMPT_COMMAND};" in
  *";__tmshell_osc7;"*) ;;
  *) PROMPT_COMMAND="__tmshell_osc7${PROMPT_COMMAND:+; $PROMPT_COMMAND}" ;;
esac
`)
	}

	return b.String()
}

// ZshInitSnippet generates the zsh rc snippet for eye-friendly file colors,
// OSC 7 directory sync, and zero-fork precmd prompt rendering (never spawning
// subprocesses on prompt redraw or window resize).
func ZshInitSnippet(promptStyle string, fileColors bool) string {
	var b strings.Builder

	if fileColors {
		b.WriteString("export CLICOLOR=1\n")
		b.WriteString(fmt.Sprintf("export LSCOLORS='%s'\n", MacOSLSCOLORS))
		b.WriteString(fmt.Sprintf("export LS_COLORS='%s'\n", EyeFriendlyLSColors))
		b.WriteString(`if ls -d --color=auto / >/dev/null 2>&1; then
  alias ls='ls --color=auto'
  alias ll='ls -alh --color=auto'
  alias la='ls -A --color=auto'
elif ls -d -G / >/dev/null 2>&1; then
  alias ls='ls -G'
  alias ll='ls -alhG'
  alias la='ls -AG'
fi
alias grep='grep --color=auto' 2>/dev/null || true
`)
	}

	switch promptStyle {
	case "minimal":
		b.WriteString(`setopt PROMPT_SUBST
typeset -g __TMS_GIT=""
__tmshell_precmd() {
  printf '\033]7;file://%s%s\007' "${HOST:-localhost}" "$PWD"
  local d="$PWD" head="" br=""
  while [[ -n "$d" ]]; do
    if [[ -e "$d/.git" ]]; then
      if [[ -r "$d/.git/HEAD" ]]; then
        IFS= read -r head < "$d/.git/HEAD" 2>/dev/null
        if [[ "$head" == "ref: refs/heads/"* ]]; then
          br="${head#ref: refs/heads/}"
        elif [[ -n "$head" ]]; then
          br="${head[1,7]}"
        fi
      else
        br=$(git symbolic-ref -q --short HEAD 2>/dev/null || git rev-parse --short HEAD 2>/dev/null)
      fi
      break
    fi
    d="${d%/*}"
  done
  if [[ -n "$br" ]]; then
    br="${br//\%/%%}"
    __TMS_GIT=" %F{177}⎇ ${br}%f"
  else
    __TMS_GIT=""
  fi
}
autoload -Uz add-zsh-hook 2>/dev/null && add-zsh-hook precmd __tmshell_precmd
PROMPT=$'%{\e]777;TMS_ICON\a%}   %B%F{84}%n@%m%f%b %B%F{75}%~%f%b${__TMS_GIT} %(?.%B%F{84}❯%f%b.%B%F{204}❯%f%b) '
`)
	case "hacker":
		b.WriteString(`setopt PROMPT_SUBST
typeset -g __TMS_GIT=""
__tmshell_precmd() {
  printf '\033]7;file://%s%s\007' "${HOST:-localhost}" "$PWD"
  local d="$PWD" head="" br=""
  while [[ -n "$d" ]]; do
    if [[ -e "$d/.git" ]]; then
      if [[ -r "$d/.git/HEAD" ]]; then
        IFS= read -r head < "$d/.git/HEAD" 2>/dev/null
        if [[ "$head" == "ref: refs/heads/"* ]]; then
          br="${head#ref: refs/heads/}"
        elif [[ -n "$head" ]]; then
          br="${head[1,7]}"
        fi
      else
        br=$(git symbolic-ref -q --short HEAD 2>/dev/null || git rev-parse --short HEAD 2>/dev/null)
      fi
      break
    fi
    d="${d%/*}"
  done
  if [[ -n "$br" ]]; then
    br="${br//\%/%%}"
    __TMS_GIT=" %F{242}·%f %F{177}⎇ ${br}%f"
  else
    __TMS_GIT=""
  fi
}
autoload -Uz add-zsh-hook 2>/dev/null && add-zsh-hook precmd __tmshell_precmd
PROMPT=$'%F{240}╭─%f %{\e]777;TMS_ICON\a%}   %B%F{84}%n@%m%f%b %F{242}in%f %B%F{75}%~%f%b${__TMS_GIT}%(?.. %F{204}✘ %?%f)\n%F{240}╰─%f%(?.%B%F{84}❯%f%b.%B%F{204}❯%f%b) '
`)
	default:
		b.WriteString(`__tmshell_precmd() {
  printf '\033]7;file://%s%s\007' "${HOST:-localhost}" "$PWD"
}
autoload -Uz add-zsh-hook 2>/dev/null && add-zsh-hook precmd __tmshell_precmd
`)
	}

	return b.String()
}
