#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_PATH="${1:-$ROOT_DIR/build/bin/TMShell.app}"
VERSION="${2:-v1.0.0}"
ARCH_LABEL="${3:-macOS}"
OUT_DMG="${4:-$ROOT_DIR/build/bin/TMShell-${VERSION}-${ARCH_LABEL}.dmg}"
SRC_ICON="$ROOT_DIR/build/appicon.png"

if [ ! -d "$APP_PATH" ]; then
  echo "Error: App bundle not found at: $APP_PATH" >&2
  echo "Run 'wails build' first." >&2
  exit 1
fi

STAGING_DIR="$(mktemp -d /tmp/tmshell-dmg-stage.XXXXXX)"
trap 'rm -rf "$STAGING_DIR"' EXIT

cp -R "$APP_PATH" "$STAGING_DIR/TMShell.app"

# Validate Info.plist XML syntax so macOS Finder/LaunchServices can always parse the bundle icon
if command -v plutil >/dev/null 2>&1; then
  plutil -lint "$STAGING_DIR/TMShell.app/Contents/Info.plist"
fi

# Rebuild a full 10-size Apple-native iconfile.icns using sips + iconutil
# (Wails v2's built-in icns generator omits 1x icon sizes, which can cause missing icons in Finder)
if [ -f "$SRC_ICON" ] && command -v sips >/dev/null 2>&1 && command -v iconutil >/dev/null 2>&1; then
  ICONSET_DIR="$STAGING_DIR/iconfile.iconset"
  mkdir -p "$ICONSET_DIR"
  sips -z 16 16     "$SRC_ICON" --out "$ICONSET_DIR/icon_16x16.png"      >/dev/null
  sips -z 32 32     "$SRC_ICON" --out "$ICONSET_DIR/icon_16x16@2x.png"   >/dev/null
  sips -z 32 32     "$SRC_ICON" --out "$ICONSET_DIR/icon_32x32.png"      >/dev/null
  sips -z 64 64     "$SRC_ICON" --out "$ICONSET_DIR/icon_32x32@2x.png"   >/dev/null
  sips -z 128 128   "$SRC_ICON" --out "$ICONSET_DIR/icon_128x128.png"    >/dev/null
  sips -z 256 256   "$SRC_ICON" --out "$ICONSET_DIR/icon_128x128@2x.png" >/dev/null
  sips -z 256 256   "$SRC_ICON" --out "$ICONSET_DIR/icon_256x256.png"    >/dev/null
  sips -z 512 512   "$SRC_ICON" --out "$ICONSET_DIR/icon_256x256@2x.png" >/dev/null
  sips -z 512 512   "$SRC_ICON" --out "$ICONSET_DIR/icon_512x512.png"    >/dev/null
  sips -z 1024 1024 "$SRC_ICON" --out "$ICONSET_DIR/icon_512x512@2x.png" >/dev/null

  mkdir -p "$STAGING_DIR/TMShell.app/Contents/Resources"
  iconutil -c icns "$ICONSET_DIR" -o "$STAGING_DIR/TMShell.app/Contents/Resources/iconfile.icns"
  rm -rf "$ICONSET_DIR"

  # Re-apply ad-hoc code signature after replacing iconfile.icns
  if command -v codesign >/dev/null 2>&1; then
    codesign --force --deep --sign - "$STAGING_DIR/TMShell.app" >/dev/null 2>&1 || true
  fi
fi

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
