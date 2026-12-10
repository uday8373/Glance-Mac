#!/bin/bash
# Removes Glance: the app, its start-at-login entry, its settings and temporary files.
set -uo pipefail
APP="$HOME/Applications/Glance.app"
AGENT="$HOME/Library/LaunchAgents/io.github.uday8373.glance.agent.plist"

osascript -e 'tell application id "io.github.uday8373.glance" to quit' >/dev/null 2>&1
pkill -f "Glance.app/Contents/MacOS/applet" >/dev/null 2>&1
pkill -f "/tmp/glance-$(id -u)/" >/dev/null 2>&1   # shared SSH connections to your servers
if [ -f "$AGENT" ]; then
  launchctl bootout "gui/$(id -u)" "$AGENT" >/dev/null 2>&1
  rm -f "$AGENT"
fi
rm -rf "$APP" "${TMPDIR:-/tmp}/glance" "/tmp/glance-$(id -u)"
defaults delete io.github.uday8373.glance >/dev/null 2>&1
echo "Glance has been removed."
[ -f "$HOME/.config/glance/servers" ] && echo "Your server list was kept at ~/.config/glance/servers (delete it yourself if you no longer need it)."
[ -f "$HOME/.ssh/glance_ed25519" ] && echo "The SSH key Glance made for your servers was kept at ~/.ssh/glance_ed25519."
