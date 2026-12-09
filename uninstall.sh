#!/bin/bash
# Removes Glance: the app, its start-at-login entry, its settings and temporary files.
set -uo pipefail
APP="$HOME/Applications/Glance.app"
AGENT="$HOME/Library/LaunchAgents/io.github.uday8373.glance.agent.plist"

osascript -e 'tell application id "io.github.uday8373.glance" to quit' >/dev/null 2>&1
pkill -f "Glance.app/Contents/MacOS/applet" >/dev/null 2>&1
if [ -f "$AGENT" ]; then
  launchctl bootout "gui/$(id -u)" "$AGENT" >/dev/null 2>&1
  rm -f "$AGENT"
fi
rm -rf "$APP" "${TMPDIR:-/tmp}/glance"
defaults delete io.github.uday8373.glance >/dev/null 2>&1
echo "Glance has been removed."
