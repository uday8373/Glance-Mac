#!/bin/bash
# Glance data collector. Prints raw command output in sections ("##name");
# the widget page parses it. Kept to as few processes as possible.
#   stats.sh fast <tmpdir>   every 5 s: CPU, memory, network counters, processes
#   stats.sh slow <tmpdir>   every 60 s: battery, disks, thermal, names
export LC_ALL=C
T="${2:-${TMPDIR:-/tmp}/glance}"
[ -d "$T" ] || mkdir -p "$T"

if [ "$1" = slow ]; then
  echo "##batt"; pmset -g batt
  echo "##therm"; pmset -g therm
  echo "##ioreg"; ioreg -rn AppleSmartBattery
  echo "##df"; df -kl
  echo "##route"; route -n get default 2>/dev/null
  echo "##name"; scutil --get ComputerName
  echo "##os"; sw_vers -productVersion
  echo "##ip"; for i in en0 en1 en2; do a=$(ipconfig getifaddr $i 2>/dev/null) && echo "$i $a"; done
  exit 0
fi

# CPU usage needs two samples 1 s apart: sample in the background now, report the previous sample.
( top -l 2 -s 1 -n 0 > "$T/cpu.tmp" 2>/dev/null && mv -f "$T/cpu.tmp" "$T/cpu" ) </dev/null >/dev/null 2>&1 &
echo "##cpu"
c=""; [ -f "$T/cpu" ] && while IFS= read -r l; do [[ $l == "CPU usage"* ]] && c=$l; done < "$T/cpu"; echo "$c"
echo "##sysctl"; sysctl vm.loadavg vm.swapusage kern.boottime hw.memsize hw.physicalcpu hw.ncpu hw.model
echo "##vm"; vm_stat
echo "##net"; netstat -ibn
echo "##ps"; ps -Aceo pcpu=,rss=,comm= -r
