#!/bin/bash
# Glance server collector. Reads metrics from your Linux servers over SSH.
#   servers.sh <tmpdir> <servers-file>
# It uses your own SSH keys, ssh-agent and ~/.ssh/config, never a password
# (BatchMode), and keeps one shared connection per server open (ControlMaster)
# so each poll is cheap. On the server it runs only the read-only remote.sh.
# Runs every 10 s, so it avoids starting extra programs: per server it starts
# only ssh; everything else is a bash built-in.
export LC_ALL=C
T="$1"; CONF="$2"; HERE="${0%/*}"
SSH="${GLANCE_SSH:-/usr/bin/ssh}"
[ -f "$CONF" ] || { [ -f "$T/servers.txt" ] && rm -f "$T/servers.txt"; exit 0; }
[ -d "$T/srv" ] || mkdir -p "$T/srv"

# One run at a time; a lock older than 2 minutes is left over from a crash.
if ! mkdir "$T/servers.lock" 2>/dev/null; then
  [ -n "$(find "$T/servers.lock" -maxdepth 0 -mmin +2 2>/dev/null)" ] && rmdir "$T/servers.lock"
  exit 0
fi
trap 'rmdir "$T/servers.lock" 2>/dev/null' EXIT

CM="/tmp/glance-$UID"                 # short path: SSH socket paths are limited to ~100 chars
[ -d "$CM" ] || { mkdir -p "$CM" && chmod 700 "$CM"; }
read -r now _ < <(date +%s)

i=0
# Each line: name target [port] [key-file]   (port is a number, key file a path)
while read -r name target extra; do
  case "$name" in ''|\#*) continue ;; esac
  [ -n "$target" ] || target="$name"
  i=$((i + 1)); f="$T/srv/$i"
  (
    opts=(-o BatchMode=yes -o ConnectTimeout=8 -o ServerAliveInterval=10 -o ServerAliveCountMax=2
          -o ControlMaster=auto -o "ControlPath=$CM/%C" -o ControlPersist=180 -o LogLevel=ERROR)
    set -f   # no wildcard expansion of the extra fields
    for x in $extra; do
      case "$x" in
        \#*) break ;;
        *[!0-9]*) ;;
        *) opts+=(-p "$x"); continue ;;
      esac
      case "$x" in "~/"*) x="$HOME/${x#\~/}" ;; esac
      case "$x" in /*) opts+=(-i "$x") ;; esac
    done
    if [[ $target == -* ]]; then
      echo "Invalid server address: $target" > "$f.err"; : > "$f.out"
    else
      "$SSH" "${opts[@]}" -- "$target" 'sh -s' < "$HERE/remote.sh" > "$f.out" 2> "$f.err"
    fi
    first=""; err=""
    read -r first < "$f.out"; read -r err < "$f.err"
    if [ "$first" = "##host" ]; then st=ok; else st=error; : > "$f.out"; fi
    printf '##end\n##server\n%s\n%s\n%s\n%s\n%s\n' "$name" "$target" "$st" "$now" "${err:0:240}" > "$f.head"
  ) < /dev/null &
done < "$CONF"
wait

files=()
for ((n = 1; n <= i; n++)); do files+=("$T/srv/$n.head" "$T/srv/$n.out"); done
[ $i -gt 0 ] && cat "${files[@]}" > "$T/servers.new" && mv -f "$T/servers.new" "$T/servers.txt"
[ $i -gt 0 ] || { [ -f "$T/servers.txt" ] && rm -f "$T/servers.txt"; }
exit 0
