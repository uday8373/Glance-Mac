# Glance

A good-looking, lightweight system-stats panel that lives on your Mac's desktop.

![Glance on the desktop](docs/screenshot.jpg)

<img src="docs/panel.png" alt="Close-up of the Glance panel" width="300" align="right">

## Features

- **Live gauges** for CPU, memory and battery
- **CPU graph** (user / system) with load averages and a warning if the CPU is being slowed to cool down
- **Network** download and upload speed with a live graph, IP address and totals
- **Storage** for your startup disk and external drives
- **Battery** health, charge cycles, temperature, plus swap usage
- **Top 5 processes** by CPU, with their memory use
- Frosted-glass panel that sits on the desktop under all your windows. Clicks pass straight through it.
- Menu bar icon to move it to any corner, refresh it or quit it

**Tiny and private:**
- The app is about 200 KB and is built from plain source on your own Mac. There's no Xcode, no Homebrew and nothing else to install.
- It never uses the network. No data leaves your Mac.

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
- To start it again after quitting, open **Glance** from `~/Applications` or Spotlight.

## Uninstall

```bash
curl -fsSL https://raw.githubusercontent.com/uday8373/glance-mac/main/uninstall.sh | bash
```

Or run `bash uninstall.sh` from a clone. This removes the app, the start-at-login entry, its settings and its temporary files.

## How it works

| File | What it does |
|---|---|
| `src/main.js` | The app, written in JavaScript for Automation (built into macOS). It creates the borderless glass window at desktop level and the menu bar icon, and runs the data collector in the background. |
| `src/stats.sh` | Collects the numbers with built-in commands (`top`, `vm_stat`, `netstat`, `ps`, `pmset`, `ioreg`, `df`). |
| `src/widget.html` | The panel's UI: HTML, CSS and SVG with no libraries. It parses the collector's output and draws the gauges and graphs. |
| `install.sh` | Compiles `main.js` into an app with `osacompile`, copies in the other files, and signs the app ad hoc. |

Fast stats (CPU, memory, network, processes) refresh every 5 seconds; battery and disk stats every 60 seconds.

The collector runs in the background, so it never blocks the panel. The page avoids animations and needless repaints so it stays light on WindowServer.

Open `src/widget.html` in a browser to preview the design with sample data.

## Performance

| | |
|---|---|
| Memory | ~80–100 MB in total, including the built-in web view that draws the panel |
| CPU | ~1–3% on a 2015 dual-core MacBook Air. Less on newer Macs. |

## Troubleshooting

- **The panel doesn't appear:** check for the gauge icon in the menu bar. If it's missing, open Glance from `~/Applications`.
- **macOS says "open" was added as a background item:** that's the start-at-login entry. You can turn it off in System Settings → General → Login Items.
- **Stats show "–" on a desktop Mac:** battery stats only exist on laptops.

## License

[MIT](LICENSE)
