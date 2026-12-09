// Glance: a live system-stats panel pinned to the desktop.
// Written in JavaScript for Automation (built into macOS), compiled into a
// stay-open applet by install.sh. The panel is a frosted-glass window that sits
// just above the wallpaper and desktop icons, under all normal windows, and
// lets clicks pass through. A menu bar icon moves it or quits it.
ObjC.import('Cocoa');
ObjC.import('WebKit');

var app = Application.currentApplication();
app.includeStandardAdditions = true;

var W = 340, H = 770, MARGIN = 22, FAST = 5, SLOW_EVERY = 12; // seconds; slow data every 12 ticks = 60 s
var res, tmp, win, fx, web, statusItem, controller, ticks = 0;
var prefs = $.NSUserDefaults.standardUserDefaults;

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
}

function desktopLevel() {
  // Just above the desktop icons, below every normal window.
  try {
    ObjC.bindFunction('CGWindowLevelForKey', ['int', ['int']]);
    return $.CGWindowLevelForKey(18) + 1; // kCGDesktopIconWindowLevelKey
  } catch (e) { return -2147483603 + 1; }
}

function buildMenu() {
  var menu = $.NSMenu.alloc.init;
  var head = $.NSMenuItem.alloc.initWithTitleActionKeyEquivalent('Panel position', null, '');
  head.enabled = false; menu.addItem(head);
  [['Top right', 'top-right'], ['Top left', 'top-left'], ['Bottom right', 'bottom-right'], ['Bottom left', 'bottom-left']].forEach(function (p) {
    var it = $.NSMenuItem.alloc.initWithTitleActionKeyEquivalent(p[0], 'moveTo:', '');
    it.target = controller; it.representedObject = $(p[1]);
    it.state = corner() === p[1] ? 1 : 0;
    menu.addItem(it);
  });
  menu.addItem($.NSMenuItem.separatorItem);
  var r = $.NSMenuItem.alloc.initWithTitleActionKeyEquivalent('Refresh now', 'refresh:', 'r'); r.target = controller; menu.addItem(r);
  var qi = $.NSMenuItem.alloc.initWithTitleActionKeyEquivalent('Quit Glance', 'quit:', 'q'); qi.target = controller; menu.addItem(qi);
  statusItem.menu = menu;
}

ObjC.registerSubclass({
  name: 'GlanceController',
  methods: {
    'moveTo:': { types: ['void', ['id']], implementation: function (sender) { prefs.setObjectForKey(sender.representedObject, 'corner'); place(); buildMenu(); } },
    'refresh:': { types: ['void', ['id']], implementation: function (sender) { ticks = 0; collect(true); } },
    'quit:': { types: ['void', ['id']], implementation: function (sender) { $.NSApp.terminate(null); } }
  }
});

function readFile(p) {
  var s = $.NSString.stringWithContentsOfFileEncodingError(p, $.NSUTF8StringEncoding, null);
  return (s && !s.isNil()) ? s.js : '';
}

function send(kind, raw) {
  if (!raw) return;
  // WebKit always calls the completion handler, so it must be a real function (nil crashes the bridge).
  web.evaluateJavaScriptCompletionHandler('window.feed && window.feed(' + JSON.stringify(kind) + ',' + JSON.stringify(raw) + '); 0', function (result, error) {});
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

  win = $.NSWindow.alloc.initWithContentRectStyleMaskBackingDefer($.NSMakeRect(0, 0, W, H), $.NSWindowStyleMaskBorderless, $.NSBackingStoreBuffered, false);
  win.opaque = false;
  win.backgroundColor = $.NSColor.clearColor;
  win.hasShadow = true;
  win.level = desktopLevel();
  win.ignoresMouseEvents = true;
  win.collectionBehavior = $.NSWindowCollectionBehaviorCanJoinAllSpaces | $.NSWindowCollectionBehaviorStationary | $.NSWindowCollectionBehaviorIgnoresCycle;
  win.appearance = $.NSAppearance.appearanceNamed('NSAppearanceNameVibrantDark');

  // Real frosted glass: blurs the wallpaper behind the panel. The page avoids
  // needless repaints (no animations, minute clock) to keep this cheap.
  fx = $.NSVisualEffectView.alloc.initWithFrame($.NSMakeRect(0, 0, W, H));
  fx.material = 13;        // HUD window
  fx.blendingMode = 0;     // behind window
  fx.state = 1;            // always active
  fx.wantsLayer = true;
  fx.layer.cornerRadius = 22;
  fx.layer.masksToBounds = true;
  win.contentView = fx;

  web = $.WKWebView.alloc.initWithFrameConfiguration($.NSMakeRect(0, 0, W, H), $.WKWebViewConfiguration.alloc.init);
  web.setValueForKey($.NSNumber.numberWithBool(false), 'drawsBackground');
  web.autoresizingMask = 18; // width + height sizable
  fx.addSubview(web);
  web.loadFileURLAllowingReadAccessToURL($.NSURL.fileURLWithPath(res + '/widget.html'), $.NSURL.fileURLWithPath(res));

  statusItem = $.NSStatusBar.systemStatusBar.statusItemWithLength(-1);
  var img = $.NSImage.imageWithSystemSymbolNameAccessibilityDescription('gauge.with.dots.needle.33percent', 'Glance');
  if (!img || img.isNil()) img = $.NSImage.imageWithSystemSymbolNameAccessibilityDescription('speedometer', 'Glance');
  if (img && !img.isNil()) { img.template = true; statusItem.button.image = img; } else statusItem.button.title = 'Stats';
  buildMenu();

  place();
  win.orderFrontRegardless;
  collect(true);
}

function idle() {
  ticks++;
  var slowToo = ticks % SLOW_EVERY === 0;
  collect(slowToo);
  if (slowToo) place(); // follow screen changes (external display, resolution)
  return FAST;
}

function reopen() { win.orderFrontRegardless; }
