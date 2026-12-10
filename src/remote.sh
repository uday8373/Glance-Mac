# Glance server probe. Runs on a Linux server through `ssh <host> sh -s`.
# Read-only: it only reads /proc and runs hostname, uname, df and top.
# Nothing is installed or written on the server. Output is parsed by servers.html.
export LC_ALL=C
echo "##host"; hostname 2>/dev/null || cat /proc/sys/kernel/hostname
echo "##os"; ( . /etc/os-release 2>/dev/null && echo "$PRETTY_NAME" ) || uname -sr
echo "##kernel"; uname -sr
echo "##uptime"; cat /proc/uptime
echo "##load"; cat /proc/loadavg
echo "##ncpu"; grep -c '^processor' /proc/cpuinfo
echo "##stat"; head -n 1 /proc/stat
echo "##mem"; grep -E '^(MemTotal|MemAvailable|SwapTotal|SwapFree):' /proc/meminfo
echo "##df"; df -kP -x tmpfs -x devtmpfs -x overlay -x squashfs -x efivarfs 2>/dev/null || df -kP
echo "##t1"; cut -d" " -f1 /proc/uptime
echo "##net"; cat /proc/net/dev
# Two top frames 0.5 s apart: the second has current (not since-boot) CPU numbers.
echo "##top"; top -b -n 2 -d 0.5 2>/dev/null | awk '
  /^%?Cpu/ { c = $0 }
  /^ *PID / { f++; if (f == 2) print c; next }
  f == 2 && NF >= 12 { print "P", $9, $6, $12; if (++n == 5) exit }'
# A second network reading after top's half second, for a speed from this one check.
echo "##t2"; cut -d" " -f1 /proc/uptime
echo "##net2"; cat /proc/net/dev
exit 0
