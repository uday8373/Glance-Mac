// Glance: a live system-stats panel pinned to the desktop.
// Written in JavaScript for Automation (built into macOS), compiled into a
// stay-open applet by install.sh. The panel is a frosted-glass window that sits
// just above the wallpaper and desktop icons, under all normal windows, and
// lets clicks pass through. A menu bar icon moves it or quits it.
//
// Optional second panel: metrics from your Linux servers over SSH, listed in
// ~/.config/glance/servers. It only appears once that file lists a server.
ObjC.import('Cocoa');
ObjC.import('WebKit');

var app = Application.currentApplication();
app.includeStandardAdditions = true;

var W = 340, H = 770, MARGIN = 22, GAP = 14, FAST = 5, SLOW_EVERY = 12; // seconds; slow data every 12 ticks = 60 s
var SCHEDULES = [['Every 10 seconds', '10'], ['Every 30 seconds', '30'], ['Every minute', '60'], ['Every 5 minutes', '300'], ['Every 15 minutes', '900'], ['Every hour', '3600']];
var lastPoll = 0, lastRaw = '';                    // when servers were last fetched; what the panel shows
var res, tmp, win, web, statusItem, controller, ticks = 0;
var srv = null, srvCount = 0, srvFit = 0, srvDetailH = 0; // server panel {win, web}; detail view height
var APP_SUPPORT = $.NSHomeDirectory().js + '/Library/Application Support/Glance';
var HISTORY_FILE = APP_SUPPORT + '/history.json';    // 24 hours of server stats
var prefs = $.NSUserDefaults.standardUserDefaults;
var HOME = $.NSHomeDirectory().js;
var CONF_DIR = HOME + '/.config/glance', CONF = CONF_DIR + '/servers';

function q(s) { return "'" + String(s).replace(/'/g, "'\\''") + "'"; }

function corner() {
  var c = prefs.stringForKey('corner');
  return (c && !c.isNil()) ? c.js : 'top-right';
}

function place() {
  var f = $.NSScreen.mainScreen.visibleFrame, c = corner();
  var x = c.indexOf('left') >= 0 ? f.origin.x + MARGIN : f.origin.x + f.size.width - W - MARGIN;
  var y = c.indexOf('bottom') >= 0 ? f.origin.y + MARGIN : f.origin.y + f.size.height - H - MARGIN;
  win.setFrameDisplay($.NSMakeRect(x, y, W, H), true);
  placeServers();
}

// The server panel sits beside the main panel, on the side facing the screen centre.
function serverHeight(n) { return 14 + 36 + n * (8 + 190) + 12 + (n < srvCount ? 22 : 0); }
function placeServers() {
  if (!srv) return;
  var f = $.NSScreen.mainScreen.visibleFrame, c = corner(), m = win.frame;
  var maxH = f.size.height - 2 * MARGIN;
  srvFit = srvCount;                                   // as many server cards as fit on screen
  while (srvFit > 1 && serverHeight(srvFit) > maxH) srvFit--;
  var h = Math.min(srvDetailH || serverHeight(srvFit), maxH);   // the detail view sets its own height
  var x = c.indexOf('left') >= 0 ? m.origin.x + W + GAP : m.origin.x - W - GAP;
  var y = c.indexOf('bottom') >= 0 ? m.origin.y : m.origin.y + m.size.height - h;
  srv.win.setFrameDisplay($.NSMakeRect(x, y, W, h), true);
}

function desktopLevel() {
  // Just above the desktop icons, below every normal window.
  try {
    ObjC.bindFunction('CGWindowLevelForKey', ['int', ['int']]);
    return $.CGWindowLevelForKey(18) + 1; // kCGDesktopIconWindowLevelKey
  } catch (e) { return -2147483603 + 1; }
}

// A borderless frosted-glass window showing one HTML page.
// ---------- customizing the panel ----------
// Parts of the widget the person chose to hide (keys from widget.html data-part).
function hiddenParts() {
  var s = prefs.stringForKey('hiddenParts');
  try { return (s && !s.isNil()) ? JSON.parse(s.js) : []; } catch (e) { return []; }
}
function onPageMessage(m, from) {
  if (m.type === 'alert') { notify(m.kind, m.title, m.body); return; }
  if (from === 'glanceServers') {
    if (m.type === 'height') { srvDetailH = m.h > 0 ? Math.round(m.h) : 0; placeServers(); }
    else if (m.type === 'history') saveHistory(m.data);
    return;
  }
  if (m.type === 'height') {
    var h = Math.max(120, Math.min(1400, Math.round(m.h)));
    if (h !== H) { H = h; place(); }
  } else if (m.type === 'customize') {
    // Bring the panel above other windows so it can be clicked comfortably.
    win.level = 3;                               // floating
    $.NSApp.activateIgnoringOtherApps(true);
    win.makeKeyAndOrderFront(null);
  } else if (m.type === 'hidden') {
    prefs.setObjectForKey($(JSON.stringify(m.hidden || [])), 'hiddenParts');
    win.level = desktopLevel();
    win.orderFrontRegardless;
  }
}

function makePanel(h, page, bridge) {
  var w = (HAS_WINDOW ? $.GlanceWindow : $.NSWindow).alloc.initWithContentRectStyleMaskBackingDefer($.NSMakeRect(0, 0, W, h), $.NSWindowStyleMaskBorderless, $.NSBackingStoreBuffered, false);
  w.opaque = false;
  w.backgroundColor = $.NSColor.clearColor;
  w.hasShadow = true;
  w.level = desktopLevel();
  w.ignoresMouseEvents = true;
  w.releasedWhenClosed = false;
  w.collectionBehavior = $.NSWindowCollectionBehaviorCanJoinAllSpaces | $.NSWindowCollectionBehaviorStationary | $.NSWindowCollectionBehaviorIgnoresCycle;
  w.appearance = $.NSAppearance.appearanceNamed('NSAppearanceNameVibrantDark');

  // Real frosted glass: blurs the wallpaper behind the panel. The pages avoid
  // needless repaints (no animations, minute clock) to keep this cheap.
  var fx = $.NSVisualEffectView.alloc.initWithFrame($.NSMakeRect(0, 0, W, h));
  fx.material = 13;        // HUD window
  fx.blendingMode = 0;     // behind window
  fx.state = 1;            // always active
  fx.wantsLayer = true;
  fx.layer.cornerRadius = 22;
  fx.layer.masksToBounds = true;
  fx.autoresizingMask = 18;
  w.contentView = fx;

  // bridge: { name: message handler the page posts to, js: script run before the page loads }.
  // Pages with a bridge are clickable (Customize button, server details).
  var cfg = $.WKWebViewConfiguration.alloc.init;
  if (bridge) {
    cfg.userContentController.addScriptMessageHandlerName($.GlanceBridge.alloc.init, bridge.name);
    cfg.userContentController.addUserScript($.WKUserScript.alloc.initWithSourceInjectionTimeForMainFrameOnly(bridge.js, 0, true));
    w.ignoresMouseEvents = false;
  }
  var v = (HAS_WEBVIEW ? $.GlanceWebView : $.WKWebView).alloc.initWithFrameConfiguration($.NSMakeRect(0, 0, W, h), cfg);
  v.setValueForKey($.NSNumber.numberWithBool(false), 'drawsBackground');
  v.autoresizingMask = 18; // width + height sizable
  fx.addSubview(v);
  v.loadFileURLAllowingReadAccessToURL($.NSURL.fileURLWithPath(res + '/' + page), $.NSURL.fileURLWithPath(res));
  return { win: w, web: v };
}

function buildMenu() {
  var menu = $.NSMenu.alloc.init;
  menu.autoenablesItems = false;                  // enable items ourselves; headers stay grey
  function item(title, action, key) {
    var it = $.NSMenuItem.alloc.initWithTitleActionKeyEquivalent(title, action, key || '');
    it.target = controller; it.enabled = true; menu.addItem(it); return it;
  }
  function header(title) { var h = $.NSMenuItem.alloc.initWithTitleActionKeyEquivalent(title, null, ''); h.enabled = false; menu.addItem(h); }
  header('Panel position');
  [['Top right', 'top-right'], ['Top left', 'top-left'], ['Bottom right', 'bottom-right'], ['Bottom left', 'bottom-left']].forEach(function (p) {
    var it = item(p[0], 'moveTo:'); it.representedObject = $(p[1]); it.state = corner() === p[1] ? 1 : 0;
  });
  menu.addItem($.NSMenuItem.separatorItem);
  header('Servers');
  serverNames().forEach(function (n) { serverMenu(menu, n); });
  item('Add Server…', 'addServer:');
  if (srvCount) { menu.addItem($.NSMenuItem.separatorItem); scheduleMenu(menu); item('Update servers now', 'reloadServers:'); }
  menu.addItem($.NSMenuItem.separatorItem);
  alertsMenu(menu);
  item('Customize Panel…', 'customize:');
  item('Refresh now', 'refresh:', 'r');
  item('About Glance', 'about:');
  item('Quit Glance', 'quit:', 'q');
  statusItem.menu = menu;
}

var TEMPLATE = [
  '# Glance servers: one per line.',
  '#',
  '#   name   ssh-target   [port]',
  '#',
  '# ssh-target is anything that works with `ssh` in Terminal: user@host, an IP,',
  '# or a Host alias from ~/.ssh/config (best place for keys, ports and jump hosts).',
  '# Glance needs key login (it never uses passwords) and only reads /proc on Linux.',
  '# Connect to each server once in Terminal first, so its host key is trusted.',
  '#',
  '# Examples (remove the # to use):',
  '#   web      ubuntu@203.0.113.10',
  '#   db       admin@db.example.com   2222',
  '#   worker   my-worker-alias',
  ''
].join('\n');

// Registers a subclass that overrides one BOOL-returning method. BOOL is a
// char on Intel Macs and a bool on Apple silicon, so try both.
function boolSubclass(name, superclass, sel, args) {
  var types = ['char', 'bool'];
  for (var i = 0; i < types.length; i++) {
    try {
      var m = {}; m[sel] = { types: [types[i], args], implementation: function () { return 1; } };
      ObjC.registerSubclass({ name: name, superclass: superclass, methods: m });
      return true;
    } catch (e) {}
  }
  return false;
}
// A borderless window that can take keyboard focus (needed while customizing),
// and a web view that reacts to the first click even when Glance isn't active.
var HAS_WINDOW = boolSubclass('GlanceWindow', 'NSWindow', 'canBecomeKeyWindow', []);
var HAS_WEBVIEW = boolSubclass('GlanceWebView', 'WKWebView', 'acceptsFirstMouse:', ['id']);

// Receives messages from widget.html (window.webkit.messageHandlers.glance).
ObjC.registerSubclass({
  name: 'GlanceBridge',
  superclass: 'NSObject',
  methods: {
    'userContentController:didReceiveScriptMessage:': { types: ['void', ['id', 'id']], implementation: function (ucc, msg) {
      try { onPageMessage(JSON.parse(msg.body.js), msg.name.js); } catch (e) { logError('bridge', e); }
    } }
  }
});

ObjC.registerSubclass({
  name: 'GlanceController',
  methods: {
    'moveTo:': { types: ['void', ['id']], implementation: function (sender) { prefs.setObjectForKey(sender.representedObject, 'corner'); place(); buildMenu(); } },
    'customize:': { types: ['void', ['id']], implementation: function (sender) { evalIn(web, 'window.customize && window.customize(true)'); } },
    'refresh:': { types: ['void', ['id']], implementation: function (sender) { ticks = 0; collect(true); loadServers(); pollServers(true); } },
    'setSchedule:': { types: ['void', ['id']], implementation: function (sender) { prefs.setObjectForKey(sender.representedObject, 'serverSchedule'); lastRaw = ''; buildMenu(); pollServers(false); } },
    'setDaily:': { types: ['void', ['id']], implementation: function (sender) { guarded(askDailyTime); } },
    'reloadServers:': { types: ['void', ['id']], implementation: function (sender) { loadServers(); pollServers(true); } },
    'addServer:': { types: ['void', ['id']], implementation: function (sender) { guarded(addServer); } },
    'removeServer:': { types: ['void', ['id']], implementation: function (sender) { var n = sender.representedObject.js; guarded(function () { removeServer(n); }); } },
    'editServer:': { types: ['void', ['id']], implementation: function (sender) { var n = sender.representedObject.js; guarded(function () { editServer(n); }); } },
    'about:': { types: ['void', ['id']], implementation: function (sender) { guarded(showAbout); } },
    'toggleAlert:': { types: ['void', ['id']], implementation: function (sender) {
      var k = sender.representedObject.js, off = alertsOff(), i = off.indexOf(k);
      if (i >= 0) off.splice(i, 1); else off.push(k);
      prefs.setObjectForKey($(JSON.stringify(off)), 'alertsOff'); buildMenu();
    } },
    'testAlert:': { types: ['void', ['id']], implementation: function (sender) { notify('test', 'Glance alerts are on', 'This is how alerts will look.', true); } },
    'quit:': { types: ['void', ['id']], implementation: function (sender) { closeSshConnections(); $.NSApp.terminate(null); } }
  }
});

function readFile(p) {
  var s = $.NSString.stringWithContentsOfFileEncodingError(p, $.NSUTF8StringEncoding, null);
  return (s && !s.isNil()) ? s.js : '';
}

function evalIn(view, js) {
  // WebKit always calls the completion handler, so it must be a real function (nil crashes the bridge).
  view.evaluateJavaScriptCompletionHandler(js + '; 0', function (result, error) {});
}

function send(kind, raw) {
  if (!raw) return;
  evalIn(web, 'window.feed && window.feed(' + JSON.stringify(kind) + ',' + JSON.stringify(raw) + ')');
}

// Each tick: show the results of the previous background run, then start the next run.
// The collector never blocks this app's main thread.
function collect(slowToo) {
  send('slow', readFile(tmp + '/slow.txt'));
  send('fast', readFile(tmp + '/fast.txt'));
  var sh = 'bash ' + q(res + '/stats.sh') + ' fast ' + q(tmp) + ' > ' + q(tmp + '/fast.new') + ' && mv -f ' + q(tmp + '/fast.new') + ' ' + q(tmp + '/fast.txt');
  if (slowToo) sh += '; bash ' + q(res + '/stats.sh') + ' slow ' + q(tmp) + ' > ' + q(tmp + '/slow.new') + ' && mv -f ' + q(tmp + '/slow.new') + ' ' + q(tmp + '/slow.txt');
  try { app.doShellScript('( ' + sh + ' ) </dev/null >/dev/null 2>&1 &'); } catch (e) {}
}

// ---------- servers ----------
function countServers() {
  var n = 0;
  readFile(CONF).split('\n').forEach(function (l) { l = l.trim(); if (l && l.charAt(0) !== '#') n++; });
  return n;
}

// Show, resize or hide the server panel to match the servers file.
function loadServers() {
  var n = countServers();
  if (n === srvCount && (n === 0 || srv)) return;
  srvCount = n;
  if (n === 0) {
    if (srv) srv.win.orderOut(null);
  } else {
    if (!srv) srv = makePanel(serverHeight(n), 'servers.html', { name: 'glanceServers', js: 'window.GLANCE_HISTORY = ' + loadHistory() + ';' });
    placeServers();
    srv.win.orderFrontRegardless;
  }
  buildMenu();
}

// ---------- server schedule ----------
// 'serverSchedule' is a number of seconds, or 'daily' (at 'serverDailyTime', HH:MM).
function schedule() { var s = prefs.stringForKey('serverSchedule'); return (s && !s.isNil()) ? s.js : '10'; }
function dailyTime() { var s = prefs.stringForKey('serverDailyTime'); return (s && !s.isNil()) ? s.js : '09:00'; }
// Short form for the panel header.
function shortLabel() {
  var s = schedule();
  if (s === 'daily') return 'daily at ' + dailyTime();
  return { '10': 'every 10 s', '30': 'every 30 s', '60': 'every min', '300': 'every 5 min', '900': 'every 15 min', '3600': 'hourly' }[s] || 'every ' + s + ' s';
}
function scheduleLabel() {
  var s = schedule();
  if (s === 'daily') return 'Every day at ' + dailyTime();
  for (var i = 0; i < SCHEDULES.length; i++) if (SCHEDULES[i][1] === s) return SCHEDULES[i][0];
  return 'Every ' + s + ' seconds';
}
// After this many seconds without fresh data the panel marks a server "Stale".
function maxAge() { var s = schedule(); return s === 'daily' ? 26 * 3600 : Number(s) * 2 + 30; }
// The most recent daily slot at or before `now` (today's if it has passed, else yesterday's).
function lastDailySlot(now) {
  var p = dailyTime().split(':'), d = new Date(now);
  d.setHours(Number(p[0]), Number(p[1]), 0, 0);
  if (d.getTime() > now) d.setDate(d.getDate() - 1);
  return d.getTime();
}
// Fetch once at start, then per the schedule. A daily fetch missed while the Mac
// was asleep or off happens as soon as it is back.
function pollDue(now) {
  if (!lastPoll) return true;
  var s = schedule();
  if (s === 'daily') return lastPoll < lastDailySlot(now);
  return now - lastPoll >= Number(s) * 1000 - 1000;
}

function scheduleMenu(menu) {
  var sub = $.NSMenu.alloc.init, cur = schedule();
  sub.autoenablesItems = false;
  SCHEDULES.forEach(function (p) {
    var it = $.NSMenuItem.alloc.initWithTitleActionKeyEquivalent(p[0], 'setSchedule:', '');
    it.target = controller; it.enabled = true; it.representedObject = $(p[1]); it.state = cur === p[1] ? 1 : 0; sub.addItem(it);
  });
  sub.addItem($.NSMenuItem.separatorItem);
  var d = $.NSMenuItem.alloc.initWithTitleActionKeyEquivalent(cur === 'daily' ? 'Every day at ' + dailyTime() + '…' : 'Every day at a set time…', 'setDaily:', '');
  d.target = controller; d.enabled = true; d.state = cur === 'daily' ? 1 : 0; sub.addItem(d);
  var parent = $.NSMenuItem.alloc.initWithTitleActionKeyEquivalent('Update: ' + scheduleLabel().replace(/^Every/, 'every'), null, '');
  parent.submenu = sub; parent.enabled = true; menu.addItem(parent);
}

// One menu entry per server, with Edit and Remove.
function serverMenu(menu, name) {
  var sub = $.NSMenu.alloc.init;
  sub.autoenablesItems = false;
  [['Edit…', 'editServer:'], ['Remove…', 'removeServer:']].forEach(function (p) {
    var it = $.NSMenuItem.alloc.initWithTitleActionKeyEquivalent(p[0], p[1], '');
    it.target = controller; it.enabled = true; it.representedObject = $(name); sub.addItem(it);
  });
  var parent = $.NSMenuItem.alloc.initWithTitleActionKeyEquivalent(name, null, '');
  parent.submenu = sub; parent.enabled = true;
  var ic = $.NSImage.imageWithSystemSymbolNameAccessibilityDescription('server.rack', 'Server');
  if (ic && !ic.isNil()) parent.image = ic;
  menu.addItem(parent);
}

// "9", "9:30", "09:00", "9am", "9:30 pm", "21:00" -> "HH:MM", or '' if not a time.
function parseTime(s) {
  var m = String(s).trim().toLowerCase().replace(/\./g, '').match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/);
  if (!m) return '';
  var h = Number(m[1]), min = Number(m[2] || 0);
  if (m[3]) { if (h < 1 || h > 12) return ''; h = h % 12 + (m[3] === 'pm' ? 12 : 0); }
  if (h > 23 || min > 59) return '';
  return (h < 10 ? '0' : '') + h + ':' + (min < 10 ? '0' : '') + min;
}

function askDailyTime() {
  var t = dailyTime();
  while (true) {
    var r = app.displayDialog('Fetch server details once a day at:\n\nFor example 9:00, 9am or 21:30.\nIf the Mac is asleep then, Glance fetches as soon as it wakes up.', {
      defaultAnswer: t, buttons: ['Cancel', 'Save'], defaultButton: 'Save', cancelButton: 'Cancel', withTitle: 'Update servers' });
    t = parseTime(r.textReturned);
    if (t) break;
    say("That doesn't look like a time. Try 9:00, 9am or 21:30.", ['Cancel', 'Try again'], 'Update servers');
    t = r.textReturned;
  }
  prefs.setObjectForKey($(t), 'serverDailyTime');
  prefs.setObjectForKey($('daily'), 'serverSchedule');
  lastRaw = ''; buildMenu(); pollServers(false);
}

// Show new results as soon as they arrive (checked every 5 s), and start a fetch
// when the schedule says so, or right away when force is true.
function pollServers(force) {
  if (!srvCount || !srv) return;
  var raw = readFile(tmp + '/servers.txt');
  if (raw && raw !== lastRaw) {
    lastRaw = raw;
    evalIn(srv.web, 'window.feed && window.feed(' + JSON.stringify(raw) + ',' + srvFit + ',' + maxAge() + ',' + JSON.stringify(shortLabel()) + ')');
  }
  var now = Date.now();
  if (!force && !pollDue(now)) return;
  lastPoll = now;
  try { app.doShellScript('bash ' + q(res + '/servers.sh') + ' ' + q(tmp) + ' ' + q(CONF) + ' </dev/null >/dev/null 2>&1 &'); } catch (e) {}
}

function closeSshConnections() {
  // Shared SSH connections would otherwise linger for up to 3 minutes after quitting.
  try { app.doShellScript('pkill -f "/tmp/glance-$(id -u)/" >/dev/null 2>&1; true'); } catch (e) {}
}

// ---------- Add Server / Remove Server guides ----------
// Plain dialogs, so nobody has to write SSH config. Passwords are typed only into
// Terminal, straight to ssh: Glance never sees or stores them. A password login
// is replaced by a key made for Glance (~/.ssh/glance_ed25519) on first setup.
var GLANCE_KEY = HOME + '/.ssh/glance_ed25519';
var CANCELLED = 'cancelled';

function guarded(fn) {
  try { $.NSApp.activateIgnoringOtherApps(true); fn(); }
  catch (e) {
    if (e === CANCELLED || /-128|cancel/i.test(String(e))) return;
    logError('dialog', e);
    try { say('Something went wrong: ' + e, ['OK']); } catch (e2) {}
  }
}

function say(text, buttons, title) {
  buttons = buttons || ['OK'];
  var o = { buttons: buttons, defaultButton: buttons[buttons.length - 1], withTitle: title || 'Glance' };
  if (buttons.indexOf('Cancel') >= 0) o.cancelButton = 'Cancel';
  return app.displayDialog(text, o).buttonReturned;
}

function ask(text, def) {
  return app.displayDialog(text, { defaultAnswer: def || '', buttons: ['Cancel', 'Next'], defaultButton: 'Next', cancelButton: 'Cancel', withTitle: 'Add Server' }).textReturned.trim();
}

function sh(cmd) { return app.doShellScript(cmd, { alteringLineEndings: false }); }

function expandHome(p) { return p.indexOf('~/') === 0 ? HOME + p.slice(1) : p; }
function tildeHome(p) { return p.indexOf(HOME + '/') === 0 ? '~' + p.slice(HOME.length) : p; }

// Accepts "user@host", "user@host:2222", or a whole pasted ssh command such as
// "sudo ssh -i ~/Downloads/key.key -p 2222 ubuntu@1.2.3.4" (sudo is ignored:
// Glance fixes the key file's permissions instead, which is why sudo was needed).
function parseAddress(s) {
  s = s.replace(/\\\s*\r?\n/g, ' ')              // "\" line continuations
       .replace(/[\r\n\t]+/g, ' ')                // line breaks from wrapped copies
       .replace(/[“”]/g, '"').replace(/[‘’]/g, "'")   // smart quotes
       .replace(/[–—](?=[A-Za-z]\b)/g, '-')                    // "-i" turned into a dash
       .replace(/—/g, '--').replace(/–/g, '-')                 // other smart dashes
       .replace(/^\s*[$%#>]\s+/, '');             // a copied shell prompt
  var t = s.replace(/^\s*(sudo\s+(-\S+\s+)*)?ssh\s+/, '').match(/"[^"]*"|'[^']*'|\S+/g) || [], o = { target: '', port: '', key: '', user: '' };
  for (var i = 0; i < t.length; i++) {
    var a = t[i].replace(/^["']|["']$/g, '');
    if (!a) continue;
    if (a === '-p') o.port = t[++i] || '';
    else if (a === '-i') o.key = (t[++i] || '').replace(/^["']|["']$/g, '');
    else if (a === '-l') o.user = t[++i] || '';
    else if (a.charAt(0) === '-') { if (/^-[oJFbcDEeLmORSWw]$/.test(a)) i++; }
    else if (!o.target) o.target = a.replace(/^ssh:\/\//, '');
  }
  var m = o.target.match(/^([^\[\]]+):(\d+)$/);
  if (m) { o.target = m[1]; o.port = o.port || m[2]; }
  if (o.user && o.target.indexOf('@') < 0) o.target = o.user + '@' + o.target;
  if (o.key) o.key = expandHome(o.key);
  return o;
}

function sshArgs(o) {
  return ' -o BatchMode=yes -o ConnectTimeout=10 -o StrictHostKeyChecking=accept-new' +
    (o.port ? ' -p ' + o.port : '') + (o.key ? ' -i ' + q(o.key) : '') + ' -- ' + q(o.target);
}

// Logs in once with keys only. The first time, the server's host key is
// remembered (like answering "yes" in Terminal); after that it must match.
function testServer(o) {
  sh('mkdir -p ~/.ssh && chmod 700 ~/.ssh');
  var probe = 'uname -s; ( . /etc/os-release 2>/dev/null && echo "$PRETTY_NAME" ) || uname -sr';
  var out = sh('/usr/bin/ssh' + sshArgs(o) + ' ' + q(probe) + ' 2>&1; echo "##rc=$?"');
  var rc = (out.match(/##rc=(\d+)/) || [])[1];
  out = out.replace(/##rc=\d+\s*$/, '').trim();
  var lines = out.split('\n');
  return { ok: rc === '0' && lines[0] === 'Linux', loggedIn: rc === '0', os: lines[1] || 'Linux', text: out };
}

function explainSsh(text) {
  if (/Permission denied/i.test(text)) return 'needs-login';
  if (/Could not resolve hostname|nodename nor servname/i.test(text)) return "Glance couldn't find that server. Check the address for typos.";
  if (/timed out/i.test(text)) return "The server didn't answer. Check the address, that the server is running, and that its firewall allows SSH (port 22, or the port you use).";
  if (/Connection refused/i.test(text)) return 'The server refused the connection. SSH may be turned off, or it may use a different port (add it like this: user@host:2222).';
  if (/No route to host|Network is unreachable/i.test(text)) return "This Mac can't reach that network. Are you online, or does the server need a VPN?";
  if (/REMOTE HOST IDENTIFICATION HAS CHANGED|Host key verification failed/i.test(text)) return "The server's identity has changed since this Mac last connected. This can mean the server was rebuilt, or that something is intercepting the connection. Check with whoever runs the server before continuing.";
  if (/UNPROTECTED PRIVATE KEY|bad permissions/i.test(text)) return 'needs-login';
  return 'The connection failed:\n\n' + text.slice(0, 400);
}

// One-time password step, in Terminal: installs Glance's own key on the server.
function setupWithPassword(o, name) {
  sh('mkdir -p ~/.ssh && chmod 700 ~/.ssh; [ -f ' + q(GLANCE_KEY) + ' ] || /usr/bin/ssh-keygen -q -t ed25519 -N "" -C "glance@$(hostname -s)" -f ' + q(GLANCE_KEY));
  var file = tmp + '/add-server.command';
  var script = [
    '#!/bin/bash',
    'clear',
    "printf '\\n  Glance: one-time setup for %s\\n\\n' " + q(name),
    "printf '  Type your server password below and press Return.\\n'",
    "printf '  (Nothing appears while you type. That is normal.)\\n'",
    "printf '  The password goes only to your server. Glance never sees or stores it.\\n\\n'",
    '/usr/bin/ssh-copy-id -i ' + q(GLANCE_KEY + '.pub') + ' -o StrictHostKeyChecking=accept-new' + (o.port ? ' -p ' + o.port : '') + ' ' + q(o.target),
    'if [ $? -eq 0 ]; then',
    "  printf '\\n  Done! Close this window and click Continue in Glance.\\n\\n'",
    'else',
    "  printf '\\n  That did not work. Check the password and try again.\\n'",
    "  printf '  If your server only allows key files (common on AWS and Google Cloud),\\n'",
    "  printf '  choose \"I have a key file\" in Glance instead.\\n\\n'",
    'fi',
    'rm -f "$0"',
    ''
  ].join('\n');
  $(script).writeToFileAtomicallyEncodingError(file, true, $.NSUTF8StringEncoding, null);
  sh('chmod 700 ' + q(file) + ' && open -a Terminal ' + q(file));
  say('A Terminal window opened.\n\nType your server password there and press Return. When it says "Done", come back and click Continue.', ['Cancel', 'Continue'], 'Add Server');
  o.key = GLANCE_KEY;
}

function chooseKeyFile() {
  var o = { withPrompt: 'Choose the key file you log in with (for example login-key.key or a .pem file):' };
  try { o.defaultLocation = Path(HOME + '/Downloads'); } catch (e) {}
  return app.chooseFile(o).toString();
}

// Finds the key file even when the path is slightly off, e.g. "/Downloads/key.key"
// (missing ~) or just "key.key". Returns '' if it can't be found.
function resolveKey(p) {
  if (!p) return '';
  p = expandHome(p.trim().replace(/^["']|["']$/g, ''));
  var fm = $.NSFileManager.defaultManager, base = p.split('/').pop();
  var tries = [p, HOME + (p.charAt(0) === '/' ? '' : '/') + p, HOME + '/Downloads/' + base, HOME + '/.ssh/' + base, HOME + '/Desktop/' + base];
  for (var i = 0; i < tries.length; i++) {
    var isDir = Ref();
    if (fm.fileExistsAtPathIsDirectory(tries[i], isDir) && !isDir[0]) return tries[i];
  }
  return '';
}

// ssh refuses key files that others can read (how downloads arrive), which is
// why people end up typing "sudo ssh". Fixing the permissions removes the need.
function prepareKey(path) {
  if (sh('[ -r ' + q(path) + ' ] && echo yes || echo no').trim() !== 'yes') {
    var b = say('Glance can\'t read this key file:\n\n' + tildeHome(path) + '\n\nIt belongs to the administrator account, probably because it was used with "sudo". Glance can give it back to your account (macOS will ask for your Mac password).', ['Cancel', 'Fix It'], 'Add Server');
    if (b !== 'Fix It') throw CANCELLED;
    app.doShellScript('chown "$USER" ' + q(path) + ' && chmod 600 ' + q(path), { administratorPrivileges: true });
    return;
  }
  var mode = sh('stat -f %Lp ' + q(path)).trim();
  if (!/^[46]00$/.test(mode)) sh('chmod 600 ' + q(path));
}

// Step-by-step form: IP address, user name, key file. Pre-filled from p.
function askDetails(p) {
  p = p || {};
  var host = (p.target || '').split('@').pop(), user = (p.target || '').indexOf('@') > 0 ? p.target.split('@')[0] : '';
  while (true) {
    host = ask('Server IP address (or host name):\n\nFor example:  203.0.113.10', host + (p.port && host.indexOf(':') < 0 ? ':' + p.port : ''));
    var m = host.match(/^([^\[\]:]+):(\d+)$/), port = '';
    if (m) { host = m[1]; port = m[2]; }
    if (/^[A-Za-z0-9.\-]+$/.test(host) || /^\[?[0-9A-Fa-f:]+\]?$/.test(host)) break;
    say("That doesn't look like an IP address or host name.", ['Cancel', 'Try again'], 'Add Server');
  }
  while (true) {
    user = ask('User name:\n\n   ubuntu   (Ubuntu servers)\n   ec2-user   (Amazon Linux)\n   opc   (Oracle Linux)\n   root   (most VPS providers)', user || 'ubuntu');
    if (/^[A-Za-z0-9._\-]+$/.test(user)) break;
    say('A user name can only contain letters, numbers, dots, dashes and underscores.', ['Cancel', 'Try again'], 'Add Server');
  }
  var key = p.key ? tildeHome(p.key) : '';
  while (true) {
    var r = app.displayDialog('Key file:\n\nThe private key you log in with, for example\n~/Downloads/login-key.key\n\nType the path or click Choose File. Leave it empty if you log in with a password.', {
      defaultAnswer: key, buttons: ['Cancel', 'Choose File…', 'Next'], defaultButton: 'Next', cancelButton: 'Cancel', withTitle: 'Add Server' });
    if (r.buttonReturned === 'Choose File…') { key = chooseKeyFile(); break; }
    key = r.textReturned.trim();
    if (!key) break;
    var found = resolveKey(key);
    if (found) { key = found; break; }
    say('Glance couldn\'t find this file:\n\n' + key + '\n\nCheck the name, or click Choose File to pick it.', ['Cancel', 'Try again'], 'Add Server');
  }
  return { target: user + '@' + host, port: port, key: key ? expandHome(key) : '' };
}

function readServerLines() { return readFile(CONF).split('\n'); }
function serverNames() {
  return readServerLines().map(function (l) { return l.trim(); }).filter(function (l) { return l && l.charAt(0) !== '#'; }).map(function (l) { return l.split(/\s+/)[0]; });
}

// A line of the servers file for this server. The file is split on spaces,
// so a key path with spaces gets a short link in ~/.ssh.
function serverLine(name, o) {
  if (o.key && /\s/.test(o.key)) {
    var link = HOME + '/.ssh/glance-' + name.replace(/[^A-Za-z0-9._-]/g, '_') + '.key';
    sh('ln -sf ' + q(o.key) + ' ' + q(link));
    o.key = link;
  }
  return name + '  ' + o.target + (o.port ? '  ' + o.port : '') + (o.key ? '  ' + tildeHome(o.key) : '');
}

function saveServer(name, o) {
  var fm = $.NSFileManager.defaultManager;
  fm.createDirectoryAtPathWithIntermediateDirectoriesAttributesError(CONF_DIR, true, $(), null);
  var text = fm.fileExistsAtPath(CONF) ? readFile(CONF) : TEMPLATE;
  if (text && text.slice(-1) !== '\n') text += '\n';
  $(text + serverLine(name, o) + '\n').writeToFileAtomicallyEncodingError(CONF, true, $.NSUTF8StringEncoding, null);
}

// Reads a servers-file line the same way servers.sh does.
function parseServerLine(l) {
  var f = l.trim().split(/\s+/), o = { name: f[0], target: f[1] || '', port: '', key: '' };
  for (var i = 2; i < f.length && f[i].charAt(0) !== '#'; i++) {
    if (/^\d+$/.test(f[i])) o.port = f[i];
    else if (/^[~\/]/.test(f[i])) o.key = expandHome(f[i]);
  }
  return o;
}

function commandFor(o) {
  var k = o.key ? tildeHome(o.key) : '';
  return 'ssh' + (k ? ' -i ' + (/\s/.test(k) ? '"' + k + '"' : k) : '') + (o.port ? ' -p ' + o.port : '') + ' ' + o.target;
}

function serverIndex(lines, name) {
  for (var i = 0; i < lines.length; i++) {
    var t = lines[i].trim();
    if (t && t.charAt(0) !== '#' && t.split(/\s+/)[0] === name) return i;
  }
  return -1;
}

// The Edit Server dialog: a name field and the ssh command, both editable.
function askEdit(name, cmd, note) {
  var a = $.NSAlert.alloc.init;
  a.messageText = 'Edit Server';
  var ic = $.NSImage.imageWithSystemSymbolNameAccessibilityDescription('server.rack', 'Server');
  if (ic && !ic.isNil()) a.icon = ic;
  a.informativeText = note || 'Change the name shown in the panel, or the command used to connect.';
  ['Save', 'Cancel'].forEach(function (t) { a.addButtonWithTitle(t); });
  var W2 = 440, view = $.NSView.alloc.initWithFrame($.NSMakeRect(0, 0, W2, 150));
  function label(text, y) { var l = $.NSTextField.labelWithString(text); l.frame = $.NSMakeRect(0, y, W2, 17); l.font = $.NSFont.boldSystemFontOfSize(12); view.addSubview(l); }
  label('Name', 130);
  var nf = $.NSTextField.alloc.initWithFrame($.NSMakeRect(0, 102, W2, 24));
  nf.stringValue = name; view.addSubview(nf);
  label('SSH command', 76);
  var sv = $.NSScrollView.alloc.initWithFrame($.NSMakeRect(0, 0, W2, 72));
  sv.hasVerticalScroller = true; sv.borderType = 2; sv.autohidesScrollers = true;
  var tv = $.NSTextView.alloc.initWithFrame($.NSMakeRect(0, 0, W2 - 4, 72));
  tv.richText = false;
  tv.automaticQuoteSubstitutionEnabled = false; tv.automaticDashSubstitutionEnabled = false;
  tv.automaticTextReplacementEnabled = false; tv.automaticSpellingCorrectionEnabled = false;
  tv.font = $.NSFont.userFixedPitchFontOfSize(12);
  tv.textContainerInset = $.NSMakeSize(4, 5);
  tv.verticallyResizable = true; tv.horizontallyResizable = false;
  tv.autoresizingMask = 2; tv.textContainer.widthTracksTextView = true;
  tv.string = cmd;
  sv.documentView = tv; view.addSubview(sv);
  nf.nextKeyView = tv;
  a.accessoryView = view;
  a.layout;
  a.window.initialFirstResponder = nf;
  if (Number(a.runModal) !== 1000) throw CANCELLED;
  return { name: nf.stringValue.js.trim(), cmd: tv.string.js.trim() };
}

function editServer(oldName) {
  var lines = readServerLines(), idx = serverIndex(lines, oldName);
  if (idx < 0) { say(oldName + ' is no longer in the server list.', ['OK'], 'Edit Server'); return; }
  var cur = parseServerLine(lines[idx]), name = oldName, cmd = commandFor(cur), note = '';
  while (true) {
    var r = askEdit(name, cmd, note);
    name = r.name.replace(/[\s#]+/g, '-'); cmd = r.cmd; note = '';
    if (!name) { note = 'Please give the server a name.'; continue; }
    var others = serverNames().filter(function (n) { return n !== oldName; });
    if (others.indexOf(name) >= 0) { note = 'Another server is already called "' + name + '". Choose a different name.'; continue; }
    var p = parseAddress(cmd);
    if (!p.target || p.target.charAt(0) === '-' || !/^[A-Za-z0-9._@\-\[\]:]+$/.test(p.target) || (p.port && !/^\d+$/.test(p.port))) {
      note = "Glance couldn't find a server address in the command. It should look like:  ssh -i ~/Downloads/login-key.key ubuntu@203.0.113.10"; continue;
    }
    if (p.key) {
      var found = resolveKey(p.key);
      if (!found) { note = "Glance couldn't find the key file " + tildeHome(p.key) + '. Check the path.'; continue; }
      p.key = found;
    }
    var changed = p.target !== cur.target || (p.port || '') !== (cur.port || '') || (p.key || '') !== (cur.key || '');
    if (changed) {
      if (p.key) prepareKey(p.key);
      var t = testServer(p);
      if (!t.ok) {
        var why = t.loggedIn ? 'Glance connected, but this server is not running Linux.' : explainSsh(t.text);
        if (why === 'needs-login') why = 'The server didn\'t accept the login for user "' + p.target.split('@')[0] + '". Check the user name and the key file.';
        var b = say(why, ['Cancel', 'Save Anyway', 'Edit Again'], 'Edit Server');
        if (b === 'Edit Again') continue;
      }
    }
    break;
  }
  lines = readServerLines(); idx = serverIndex(lines, oldName);
  var line = serverLine(name, p);
  if (idx < 0) lines.push(line); else lines[idx] = line;
  $(lines.join('\n')).writeToFileAtomicallyEncodingError(CONF, true, $.NSUTF8StringEncoding, null);
  lastRaw = ''; loadServers(); buildMenu(); pollServers(true);
}

function removeServer(name) {
  if (say('Remove ' + name + ' from Glance?\n\nThis only removes it from the panel. Nothing changes on the server.', ['Cancel', 'Remove'], 'Remove Server') !== 'Remove') return;
  var kept = readServerLines().filter(function (l) { var t = l.trim(); return !(t && t.charAt(0) !== '#' && t.split(/\s+/)[0] === name); });
  $(kept.join('\n')).writeToFileAtomicallyEncodingError(CONF, true, $.NSUTF8StringEncoding, null);
  lastRaw = ''; loadServers(); buildMenu(); pollServers(true);
}

// The paste box: a wide, multi-line text area, so a long or wrapped command is
// shown in full (a one-line field only shows the last line of a pasted line break).
// Smart quotes and dashes are off, so "--" and quotes stay exactly as pasted.
function askCommand(text) {
  var a = $.NSAlert.alloc.init;
  a.messageText = 'Add Server';
  var ic = $.NSImage.imageWithSystemSymbolNameAccessibilityDescription('server.rack', 'Server');
  if (ic && !ic.isNil()) a.icon = ic;
  a.informativeText = 'Paste the command you use to connect to your server, for example:\n\nssh -i ~/Downloads/login-key.key ubuntu@203.0.113.10\n\nNo command? Click Enter Details to type the IP address, user name and key file.';
  ['Next', 'Enter Details', 'Cancel'].forEach(function (t) { a.addButtonWithTitle(t); });
  var W2 = 440, H2 = 74;
  var sv = $.NSScrollView.alloc.initWithFrame($.NSMakeRect(0, 0, W2, H2));
  sv.hasVerticalScroller = true; sv.borderType = 2; sv.autohidesScrollers = true;
  var tv = $.NSTextView.alloc.initWithFrame($.NSMakeRect(0, 0, W2 - 4, H2));
  tv.richText = false;
  tv.automaticQuoteSubstitutionEnabled = false;
  tv.automaticDashSubstitutionEnabled = false;
  tv.automaticTextReplacementEnabled = false;
  tv.automaticSpellingCorrectionEnabled = false;
  tv.font = $.NSFont.userFixedPitchFontOfSize(12);
  tv.textContainerInset = $.NSMakeSize(4, 5);
  tv.verticallyResizable = true; tv.horizontallyResizable = false;
  tv.autoresizingMask = 2;                        // width follows the scroll view
  tv.textContainer.widthTracksTextView = true;
  tv.string = text || '';
  sv.documentView = tv;
  a.accessoryView = sv;
  a.layout;
  a.window.initialFirstResponder = tv;
  var b = Number(a.runModal);                     // 1000 = first button
  if (b === 1002) throw CANCELLED;
  return { buttonReturned: b === 1001 ? 'Enter Details' : 'Next', textReturned: tv.string.js };
}

function addServer() {
  var o = null, cmd = '';
  // Step 1: paste the ssh command you already use, or fill in the details.
  while (!o) {
    var r = askCommand(cmd);
    cmd = r.textReturned.trim();
    if (r.buttonReturned === 'Enter Details' || !cmd) { o = askDetails(cmd ? parseAddress(cmd) : null); break; }
    var p = parseAddress(cmd);
    if (!p.target || p.target.charAt(0) === '-' || !/^[A-Za-z0-9._@\-\[\]:]+$/.test(p.target) || (p.port && !/^\d+$/.test(p.port))) {
      say("Glance couldn't find a server address in that. It should look like:\n\n   ssh -i ~/Downloads/login-key.key ubuntu@203.0.113.10", ['Cancel', 'Try again'], 'Add Server');
      continue;
    }
    if (p.key) {
      var found = resolveKey(p.key);
      if (!found) { say('Glance couldn\'t find the key file from your command:\n\n' + tildeHome(p.key) + '\n\nNext, check the details and choose the file.', ['Cancel', 'Next'], 'Add Server'); p.key = ''; o = askDetails(p); break; }
      p.key = found;
    }
    if (p.target.indexOf('@') < 0) { o = askDetails(p); break; }   // no user name in the command
    o = p;
  }
  if (o.key) prepareKey(o.key);
  var host = o.target.split('@').pop();
  var def = /^[\d.:\[\]]+$/.test(host) ? 'server-' + (serverNames().length + 1) : host.split('.')[0];
  var name = ask('Give this server a short name. It is shown in the panel.', def).replace(/[\s#]+/g, '-') || def;
  var names = serverNames(), base = name, n = 2;
  while (names.indexOf(name) >= 0) name = base + '-' + n++;

  // 1. Maybe it already works (existing keys, or a key in the pasted command).
  var r = testServer(o), how = null;
  while (!r.ok) {
    var why = r.loggedIn ? 'Glance connected, but this server is not running Linux. The server panel only supports Linux for now.' : explainSsh(r.text);
    if (r.loggedIn) { say(why, ['OK'], 'Add Server'); return; }
    if (why !== 'needs-login') {
      if (say(why, ['Cancel', 'Try again'], 'Add Server') === 'Try again') { r = testServer(o); continue; }
      return;
    }
    // 2. The server didn't accept the login: let the person fix it.
    var user = o.target.split('@')[0];
    var prompt = o.key
      ? 'The server didn\'t accept the key file for user "' + user + '".\n\nThe user name or the key file may be wrong. What would you like to do?'
      : 'The server needs a login for user "' + user + '". How do you log in?';
    var opts = ['Check the IP, user name and key file', 'Choose a key file', 'I log in with a password'];
    var choice = app.chooseFromList(opts, { withTitle: 'Add Server', withPrompt: prompt, defaultItems: [how || opts[o.key ? 0 : 1]], okButtonName: 'Next' });
    if (!choice) return;
    how = choice[0];
    if (how === opts[0]) o = askDetails(o);
    else if (how === opts[1]) o.key = chooseKeyFile();
    else setupWithPassword(o, name);
    if (o.key && o.key !== GLANCE_KEY) prepareKey(o.key);
    r = testServer(o);
  }

  saveServer(name, o);
  loadServers(); pollServers(true);
  say('Connected to ' + name + ' (' + r.os + ').\n\nIt now shows in the Servers panel next to Glance. The first numbers appear within about 10 seconds.', ['Done'], 'Add Server');
}


function run() {
  try { start(); } catch (e) { logError('start', e); }
}

function logError(where, e) {
  var dir = $.NSTemporaryDirectory().js + 'glance';
  $.NSFileManager.defaultManager.createDirectoryAtPathWithIntermediateDirectoriesAttributesError(dir, true, $(), null);
  $.NSString.stringWithString(where + ': ' + e + '\n' + (e && e.stack || '')).writeToFileAtomicallyEncodingError(dir + '/error.txt', true, 4, null);
}

function start() {
  res = $.NSBundle.mainBundle.resourcePath.js;
  tmp = $.NSTemporaryDirectory().js + 'glance';
  $.NSFileManager.defaultManager.createDirectoryAtPathWithIntermediateDirectoriesAttributesError(tmp, true, $(), null);
  controller = $.GlanceController.alloc.init;

  var p = makePanel(H, 'widget.html', { name: 'glance', js: 'window.GLANCE_HIDDEN = ' + JSON.stringify(hiddenParts()) + ';' });
  win = p.win; web = p.web;

  statusItem = $.NSStatusBar.systemStatusBar.statusItemWithLength(-1);
  var img = $.NSImage.imageWithSystemSymbolNameAccessibilityDescription('gauge.with.dots.needle.33percent', 'Glance');
  if (!img || img.isNil()) img = $.NSImage.imageWithSystemSymbolNameAccessibilityDescription('speedometer', 'Glance');
  if (img && !img.isNil()) { img.template = true; statusItem.button.image = img; } else statusItem.button.title = 'Stats';

  place();
  win.orderFrontRegardless;
  loadServers();
  buildMenu();
  collect(true);
  pollServers(true);
}

function idle() {
  ticks++;
  var slowToo = ticks % SLOW_EVERY === 0;
  collect(slowToo);
  if (slowToo) { loadServers(); place(); } // pick up edits to the servers file; follow screen changes
  if (srvCount) pollServers(false);         // shows new results; fetches only when the schedule says so
  syncHeights();
  return FAST;
}

// The pages report their height when it changes, but a report sent while the
// window is still resizing can be missed, leaving the panel cut off. So ask
// each page for its height every tick too.
function askHeight(view, js, apply) {
  view.evaluateJavaScriptCompletionHandler(js, function (r, e) {
    try { var h = (r && !r.isNil()) ? Number(r.doubleValue) : NaN; if (isFinite(h)) apply(Math.ceil(h)); } catch (x) {}
  });
}
function syncHeights() {
  askHeight(web, "(function(){var p=document.getElementById('panel');return p?p.getBoundingClientRect().height:-1})()", function (h) {
    if (h > 0 && Math.max(120, Math.min(1400, h)) !== H) onPageMessage({ type: 'height', h: h }, 'glance');
  });
  if (srv) askHeight(srv.web, "(function(){var p=document.querySelector('.panel');return (typeof detail!=='undefined'&&detail&&p)?p.getBoundingClientRect().height:0})()", function (h) {
    if (h >= 0 && h !== srvDetailH) onPageMessage({ type: 'height', h: h }, 'glanceServers');
  });
}

function reopen() { win.orderFrontRegardless; if (srv && srvCount) srv.win.orderFrontRegardless; }

function quit() { closeSshConnections(); return true; } // true: go on quitting

function showAbout() {
  var v = $.NSBundle.mainBundle.objectForInfoDictionaryKey('CFBundleShortVersionString');
  var b = say('Glance' + (v && !v.isNil() ? ' ' + v.js : '') + '\n\nA lightweight system-stats panel for your Mac desktop.\n\nDeveloped by Udayk.dev\nOpen source under the MIT License.', ['Visit Udayk.dev', 'OK'], 'About Glance');
  if (b === 'Visit Udayk.dev') sh('open https://udayk.dev');
}

// ---------- alerts ----------
var ALERT_KINDS = [
  ['offline', 'Server goes offline or comes back'],
  ['cpu', 'High CPU (above 90% for 5 minutes)'],
  ['memory', 'High memory on a server (above 90%)'],
  ['disk', 'Disk almost full (90%)'],
  ['battery', 'Battery low (15%)'],
  ['apps', 'Container or service stopped']
];
var lastAlert = {};                                  // title|body -> time, to avoid repeats
function alertsOff() {
  var s = prefs.stringForKey('alertsOff');
  try { return (s && !s.isNil()) ? JSON.parse(s.js) : []; } catch (e) { return []; }
}
function notify(kind, title, body, force) {
  if (!force && alertsOff().indexOf(kind) >= 0) return;
  var key = title + '|' + body, now = Date.now();
  if (!force && lastAlert[key] && now - lastAlert[key] < 30 * 60000) return;   // same alert within 30 min
  lastAlert[key] = now;
  try { app.displayNotification(String(body || ''), { withTitle: String(title), soundName: 'Submarine' }); }
  catch (e) { logError('notify', e); }
}
function alertsMenu(menu) {
  var sub = $.NSMenu.alloc.init, off = alertsOff();
  sub.autoenablesItems = false;
  function add(title, action, rep, state) {
    var it = $.NSMenuItem.alloc.initWithTitleActionKeyEquivalent(title, action, '');
    it.target = controller; it.enabled = true; if (rep) it.representedObject = $(rep); it.state = state ? 1 : 0; sub.addItem(it);
  }
  var h = $.NSMenuItem.alloc.initWithTitleActionKeyEquivalent('Notify me when:', null, ''); h.enabled = false; sub.addItem(h);
  ALERT_KINDS.forEach(function (k) { add(k[1], 'toggleAlert:', k[0], off.indexOf(k[0]) < 0); });
  sub.addItem($.NSMenuItem.separatorItem);
  add('Send a Test Alert', 'testAlert:');
  var on = ALERT_KINDS.length - off.filter(function (k) { return ALERT_KINDS.some(function (a) { return a[0] === k; }); }).length;
  var parent = $.NSMenuItem.alloc.initWithTitleActionKeyEquivalent(on ? 'Alerts' : 'Alerts: off', null, '');
  parent.submenu = sub; parent.enabled = true; menu.addItem(parent);
}

// ---------- server history (saved so graphs survive a restart) ----------
function loadHistory() {
  var s = readFile(HISTORY_FILE);
  try { JSON.parse(s); return s; } catch (e) { return '{}'; }
}
function saveHistory(data) {
  try {
    JSON.parse(data);
    $.NSFileManager.defaultManager.createDirectoryAtPathWithIntermediateDirectoriesAttributesError(APP_SUPPORT, true, $(), null);
    $(data).writeToFileAtomicallyEncodingError(HISTORY_FILE, true, $.NSUTF8StringEncoding, null);
  } catch (e) { logError('history', e); }
}
