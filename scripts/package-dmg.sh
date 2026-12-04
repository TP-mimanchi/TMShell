#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_PATH="${1:-$ROOT_DIR/build/bin/TMShell.app}"
VERSION="${2:-v1.0.0}"
ARCH_LABEL="${3:-macOS}"
OUT_DMG="${4:-$ROOT_DIR/build/bin/TMShell-${VERSION}-${ARCH_LABEL}.dmg}"

if [ ! -d "$APP_PATH" ]; then
  echo "Error: App bundle not found at: $APP_PATH" >&2
  echo "Run 'wails build' first." >&2
  exit 1
fi

STAGING_DIR="$(mktemp -d /tmp/tmshell-dmg-stage.XXXXXX)"
trap 'rm -rf "$STAGING_DIR"' EXIT

cp -R "$APP_PATH" "$STAGING_DIR/TMShell.app"
ln -s /Applications "$STAGING_DIR/Applications"

cat <<'EOF' > "$STAGING_DIR/安装说明.txt"
TMShell macOS 安装说明
======================

1. 将 TMShell.app 拖入右侧的 Applications（应用程序）文件夹即可完成安装。

2. 若首次打开提示「无法验证开发者」或「已损坏，无法打开」：
   这是因为免费开源版本未购买 Apple Developer 签名证书，请打开系统「终端」执行一次以下命令即可正常启动：

   xattr -cr /Applications/TMShell.app

项目主页：https://github.com/TP-mimanchi/TMShell
EOF

mkdir -p "$(dirname "$OUT_DMG")"
rm -f "$OUT_DMG"

hdiutil create \
  -volname "TMShell ${VERSION}" \
  -srcfolder "$STAGING_DIR" \
  -ov \
  -format UDZO \
  -imagekey zlib-level=9 \
  "$OUT_DMG"

echo "DMG created successfully: $OUT_DMG"
