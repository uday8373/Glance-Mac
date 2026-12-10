# Glance

![Glance: your Mac and your servers, at a glance](docs/banner.png)

A good-looking, lightweight system-stats panel that lives on your Mac's desktop, with optional live stats from your Linux servers over SSH. Developed by [Udayk.dev](https://udayk.dev).

![Glance on the desktop](docs/screenshot.jpg)

<img src="docs/panel.png" alt="Close-up of the Glance panel" width="300" align="right">

## Features

- **Live gauges** for CPU, memory and battery
- **CPU graph** (user / system) with load averages and a warning if the CPU is being slowed to cool down
- **Network** download and upload speed with a live graph, IP address and totals
- **Storage** for your startup disk and external drives
- **Battery** health, charge cycles, temperature, plus swap usage
- **Top 5 processes** by CPU, with their memory use
- Frosted-glass panel that sits on the desktop under all your windows.
- Choose what it shows: click the sliders button on the panel, then click parts to hide or show them.
- Menu bar icon to move it to any corner, refresh it or quit it
- **Optional server panel:** CPU, memory, disk, network, load and top processes of your Linux servers, over SSH, plus running Docker containers and services. Click a server for 24-hour graphs.
- **Alerts:** a macOS notification when a server goes offline or comes back, the CPU stays above 90%, a disk fills up, the battery runs low, or a container or service stops

**Tiny and private:**
- The app is about 200 KB and is built from plain source on your own Mac. There's no Xcode, no Homebrew and nothing else to install.
- It never uses the network unless you add servers, and then it only talks to those servers over your own SSH. No data goes anywhere else.

<br clear="right">

## Install

Open **Terminal** and run:

```bash
curl -fsSL https://raw.githubusercontent.com/uday8373/glance-mac/main/install.sh | bash -s -- --login
```

`--login` makes Glance start automatically when you log in. Leave it out if you'd rather start it yourself from `~/Applications`.

Or clone the repository and run the installer:

```bash
git clone https://github.com/uday8373/glance-mac.git
cd glance-mac
bash install.sh --login
```

Requires macOS 11 Big Sur or newer, on Intel or Apple Silicon.

## Use

- The panel appears in the top-right corner of your desktop.
- Click the **gauge icon** in the menu bar to move it to another corner, refresh it or quit Glance.
- **Choose what it shows:** click the small sliders button at the top right of the panel (or **Customize Panel…** in the gauge menu). Then click any part, such as the clock, one of the three rings, Network or Top processes, to hide or show it, and click **Done**. The panel shrinks to fit, and Glance remembers your choice. **Show all** brings everything back.
- To start it again after quitting, open **Glance** from `~/Applications` or Spotlight.

## Uninstall

```bash
curl -fsSL https://raw.githubusercontent.com/uday8373/glance-mac/main/uninstall.sh | bash
```

Or run `bash uninstall.sh` from a clone. This removes the app, the start-at-login entry, its settings and its temporary files. Your server list (`~/.config/glance/servers`) is kept.

## Monitor your servers (optional)

Glance can show a second panel, next to the first, with live metrics from your Linux servers: CPU, memory, disk, network speed, load, uptime and top processes. Nothing is installed on the servers.

### Add a server

1. Click the **gauge icon** in the menu bar, then **Add Server…**.
2. Paste the command you already use to connect, for example:

   ```
   ssh -i ~/Downloads/login-key.key ubuntu@203.0.113.10
   ```

   `sudo ssh …` works too. You don't need `sudo` with Glance: it fixes the key file's permissions instead.

   No command? Click **Enter Details** and fill in the **IP address**, **user name** (for example `ubuntu`) and **key file** (type the path or click **Choose File…**).
3. Give the server a short name.
4. Glance tests the connection. If the server doesn't accept the login, Glance lets you fix the details, choose another key file, or log in with a password. For a password, Terminal opens once for you to type it. Glance then sets up its own key (`~/.ssh/glance_ed25519`) and never sees or stores the password.
5. The server appears in the panel within about 10 seconds.

Each server you add is listed in the same menu. Point to its name and choose **Edit…** to change its name or SSH command (Glance tests the new command before saving), or **Remove…** to take it off the panel.

### How often servers are checked

By default Glance fetches server details every 10 seconds. To change it, open the gauge menu and choose **Update: every 10 seconds**. Pick every 10 or 30 seconds, every minute, every 5 or 15 minutes, every hour, or **Every day at a set time…** (for example 9:00 or 9am). If the Mac is asleep at that time, Glance fetches as soon as it wakes up. **Update servers now** fetches right away. The panel header shows when details were last fetched and the schedule.

### Server details and 24-hour history

Each server card shows how many Docker containers and services (such as nginx, PostgreSQL, Redis or MySQL) are running, and flags any that stopped or failed. Click a card to open its details: CPU, memory and network graphs for the last 24 hours with average and peak, every disk, and the full list of containers and services. Click **All servers** (or press Esc) to go back.

History is kept on your Mac in `~/Library/Application Support/Glance/history.json`, so the graphs survive a restart. It builds up as Glance checks the server, at most one point a minute. With a daily schedule there is one point a day.

Containers are shown only if the SSH user can use Docker (for example, it is in the `docker` group). Glance never starts, stops or changes anything.

### Alerts

Glance sends a macOS notification when:

- a server goes offline (two failed checks in a row) or comes back online
- CPU stays above 90% for 5 minutes, on the Mac or a server
- a server's memory stays above 90% for 5 minutes
- a disk is 90% full, on the Mac or a server
- the battery drops to 15% while unplugged
- a Docker container stops or turns unhealthy, or a service fails

Each problem alerts once, and again only after it has cleared. Turn kinds of alerts on or off under **Alerts** in the gauge menu, and use **Send a Test Alert** to check that notifications reach you. If nothing appears, allow notifications for Glance in System Settings → Notifications. Server alerts depend on the check schedule: with a daily check, Glance only knows about a problem once a day.

### Advanced: edit the list by hand

The list is stored in `~/.config/glance/servers`, a plain text file you can open in any editor. Each line is a name, an SSH address, and optionally a port and a key file:

```
# name     address                 [port]  [key file]
web        ubuntu@203.0.113.10
db         admin@db.example.com    2222
aws        ec2-user@3.4.5.6                ~/keys/aws.pem
worker     my-worker               # a Host alias from ~/.ssh/config
```

Then click **Update servers now**. Before adding a server by hand, connect to it once with `ssh` in Terminal so its host key is trusted.

### Security

- Glance uses your own `ssh` with your keys, `ssh-agent` and `~/.ssh/config`, so jump hosts (`ProxyJump`), custom keys and ports all work.
- It never asks for or stores a password. In the guide, the password is typed only into Terminal, where it goes straight to your server.
- The first connection remembers the server's host key, just like answering "yes" in Terminal. After that, a changed host key is reported as an error, never accepted.
- On the server it only runs [`src/remote.sh`](src/remote.sh): read-only commands that read `/proc`, `df`, `uptime` and `top`, and, when installed, list containers with `docker ps` and services with `systemctl list-units`. Any user account works; root is not needed.
- It keeps one shared SSH connection per server open (`ControlMaster`), so it doesn't log in again on every check. Quitting Glance closes those connections.

**Limits:** servers must run Linux. Up to about 4 servers fit on a typical screen. For many servers, or alerts by email or chat, use a dedicated monitoring tool.

## How it works

| File | What it does |
|---|---|
| `src/main.js` | The app, written in JavaScript for Automation (built into macOS). It creates the borderless glass window at desktop level and the menu bar icon, and runs the data collector in the background. |
| `src/stats.sh` | Collects the numbers with built-in commands (`top`, `vm_stat`, `netstat`, `ps`, `pmset`, `ioreg`, `df`). |
| `src/widget.html` | The panel's UI: HTML, CSS and SVG with no libraries. It parses the collector's output and draws the gauges and graphs. |
| `src/servers.sh` | Optional: connects to the servers in your list with `ssh` and runs `remote.sh` on each, all in parallel. |
| `src/remote.sh` | Optional: the read-only commands that run on each Linux server. |
| `src/servers.html` | Optional: the server panel's UI. |
| `install.sh` | Compiles `main.js` into an app with `osacompile`, copies in the other files, and signs the app ad hoc. |

Fast stats (CPU, memory, network, processes) refresh every 5 seconds; battery and disk stats every 60 seconds.

The collector runs in the background, so it never blocks the panel. The page avoids animations and needless repaints so it stays light on WindowServer.

Open `src/widget.html?demo` or `src/servers.html?demo` in a browser to preview each panel with sample data.

## Performance

| | |
|---|---|
| Memory | ~80–100 MB in total, including the built-in web view that draws the panel |
| CPU | ~1–3% on a 2015 dual-core MacBook Air. Less on newer Macs. |

## Troubleshooting

- **The panel doesn't appear:** check for the gauge icon in the menu bar. If it's missing, open Glance from `~/Applications`.
- **macOS says "open" was added as a background item:** that's the start-at-login entry. You can turn it off in System Settings → General → Login Items.
- **Stats show "–" on a desktop Mac:** battery stats only exist on laptops.
- **A server shows "Offline":** the panel says why. "SSH key not accepted" means the login isn't set up: remove the server and add it again with **Add Server…**. "Host key not trusted yet" means you need to connect once in Terminal with the `ssh` command shown.

## Author

Developed by [Udayk.dev](https://udayk.dev).

## License

[MIT](LICENSE) © 2026 Udayk.dev
