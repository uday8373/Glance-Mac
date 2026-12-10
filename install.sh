#!/bin/bash
# Glance installer. Builds the app from source with tools that ship with
# macOS (no Xcode, no Homebrew) and installs it to ~/Applications.
#
#   ./install.sh            install and start Glance
#   ./install.sh --login    also start it automatically when you log in
#
# Without cloning:
#   curl -fsSL https://raw.githubusercontent.com/uday8373/glance-mac/main/install.sh | bash -s -- --login
set -euo pipefail

REPO="${GLANCE_REPO:-uday8373/glance-mac}"   # GitHub "owner/name" used when run through curl
APP="$HOME/Applications/Glance.app"
AGENT="$HOME/Library/LaunchAgents/io.github.uday8373.glance.agent.plist"
LOGIN=0
for a in "$@"; do
  case "$a" in
    --login) LOGIN=1 ;;
    -h|--help) echo "Usage: install.sh [--login]"; exit 0 ;;
    *) echo "Unknown option: $a"; exit 1 ;;
  esac
done

[ "$(uname -s)" = Darwin ] || { echo "Glance only runs on macOS."; exit 1; }
major=$(sw_vers -productVersion | cut -d. -f1)
[ "$major" -ge 11 ] || { echo "Glance needs macOS 11 Big Sur or newer."; exit 1; }

# Use the files next to this script (a clone), or download them (curl | bash).
here="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" 2>/dev/null && pwd || true)"
SRC="$here/src"
if [ ! -f "$SRC/main.js" ]; then
  tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
  echo "Downloading Glance from github.com/$REPO …"
  curl -fsSL "https://github.com/$REPO/archive/refs/heads/main.tar.gz" | tar -xz -C "$tmp" --strip-components 1
  SRC="$tmp/src"
fi

echo "Building Glance …"
osascript -e 'tell application id "io.github.uday8373.glance" to quit' >/dev/null 2>&1 || true
pkill -f "Glance.app/Contents/MacOS/applet" >/dev/null 2>&1 || true
mkdir -p "$HOME/Applications"
rm -rf "$APP"
osacompile -l JavaScript -s -o "$APP" "$SRC/main.js"          # -s: stay-open applet
cp "$SRC/widget.html" "$SRC/stats.sh" "$SRC/servers.html" "$SRC/servers.sh" "$SRC/remote.sh" "$APP/Contents/Resources/"
chmod +x "$APP/Contents/Resources/stats.sh" "$APP/Contents/Resources/servers.sh"
plist="$APP/Contents/Info.plist"
plutil -replace LSUIElement -bool true "$plist"                 # menu bar only, no Dock icon
plutil -replace CFBundleIdentifier -string io.github.uday8373.glance "$plist"
plutil -replace CFBundleName -string Glance "$plist"
plutil -replace NSHumanReadableCopyright -string "Developed by Udayk.dev" "$plist"
codesign --force --deep --sign - "$APP" >/dev/null 2>&1 || true  # ad-hoc signature

if [ "$LOGIN" = 1 ]; then
  mkdir -p "$(dirname "$AGENT")"
  cat > "$AGENT" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>io.github.uday8373.glance.agent</string>
  <key>ProgramArguments</key>
  <array><string>/usr/bin/open</string><string>-g</string><string>$APP</string></array>
  <key>RunAtLoad</key><true/>
</dict>
</plist>
EOF
  echo "Glance will start automatically when you log in."
fi

open -g "$APP"
echo
echo "Glance is installed at $APP and running."
echo "Use the gauge icon in the menu bar to move the panel or quit it."
[ "$LOGIN" = 1 ] || echo "To start it at login, run the installer again with --login."
