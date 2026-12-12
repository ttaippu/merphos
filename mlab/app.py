"""Merphos entry point: native window (pywebview) around the notebook page."""
import json
import os
import sys
import threading
import time

from . import installer, paths
from .api import Api
from .claude_chat import ClaudeChat
from .session import Session

UI = paths.PKG / "ui"


class Bridge(Api):
    """What the page can call. The session appears once the environment is ready."""

    def __init__(self, on_retry):
        self._s = None
        self._chat = None
        self._on_retry = on_retry

    def retry_setup(self):
        self._on_retry()


def brand_process():
    """Make the Dock icon and menu bar say Merphos instead of Python."""
    try:
        from AppKit import NSApplication, NSBundle, NSImage
        from Foundation import NSProcessInfo
        NSProcessInfo.processInfo().setProcessName_("Merphos")
        info = NSBundle.mainBundle().infoDictionary()
        info["CFBundleName"] = "Merphos"
        icon = paths.PKG / "ui" / "icon.png"
        if icon.exists():
            NSApplication.sharedApplication().setApplicationIconImage_(NSImage.alloc().initWithContentsOfFile_(str(icon)))
    except Exception:
        pass


_lock_fh = None


def single_instance():
    """Two copies on one notebook would overwrite each other. Returns False if another copy runs."""
    global _lock_fh
    import fcntl
    _lock_fh = open(paths.HOME / "app.lock", "w")
    try:
        fcntl.flock(_lock_fh, fcntl.LOCK_EX | fcntl.LOCK_NB)
        return True
    except OSError:
        return False


def main(argv):
    preload = paths.ensure_home()
    if "--dev" not in argv and not single_instance():
        return  # already open: macOS brings the running window forward
    if "--dev" in argv:
        return dev(preload, int(argv[argv.index("--dev") + 1]) if len(argv) > argv.index("--dev") + 1 else 4190)

    import webview
    brand_process()
    ready = installer.is_ready()
    bridge = Bridge(on_retry=lambda: threading.Thread(target=setup_then_open, daemon=True).start())
    window = webview.create_window(
        "Merphos", url=str(UI / ("index.html" if ready else "setup.html")), js_api=bridge,
        width=1040, height=820, min_size=(620, 420), background_color="#1e1e1e", text_select=True)
    holder = {}

    def js(code):
        try:
            window.evaluate_js(code)
        except Exception:
            pass

    def emit(ev):
        js("window.mlab && window.mlab.onEvent(%s)" % json.dumps(ev))

    def open_notebook():
        sess = Session(paths.HOME, sys.executable, emit, preload, paths.DATA)
        bridge._s = holder["session"] = sess
        bridge._chat = holder["chat"] = ClaudeChat(paths.HOME, emit)
        sess.start()

    def setup_then_open():
        try:
            installer.install(lambda p, m: js("setup.progress(%d, %s)" % (p, json.dumps(m))), preload)
        except Exception as e:  # noqa: BLE001
            js("setup.fail(%s)" % json.dumps(str(e) if isinstance(e, RuntimeError) else "Setup failed. Please try again."))
            return
        open_notebook()
        window.load_url((UI / "index.html").as_uri())

    def boot():
        if ready:
            open_notebook()
        else:
            setup_then_open()

    import atexit
    atexit.register(lambda: holder.get("session") and holder["session"].flush_save())
    window.events.closing += lambda: holder.get("session") and holder["session"].flush_save()

    webview.start(boot, private_mode=False, storage_path=str(paths.HOME / "webview"))
    if holder.get("chat"):
        holder["chat"].stop()
    if holder.get("session"):
        holder["session"].shutdown()
    os._exit(0)


def dev(preload, port):
    from .devserver import serve
    class Events(list):
        publish = None
    events = Events()
    sess = Session(paths.HOME, sys.executable, lambda ev: events.publish(ev), preload, paths.DATA)
    bridge = Bridge(lambda: None)
    bridge._s = sess
    bridge._chat = ClaudeChat(paths.HOME, lambda ev: events.publish(ev))
    serve(bridge, events, port)
    sess.start()
    print(f"Merphos dev UI: http://127.0.0.1:{port}/  (home: {paths.HOME})", flush=True)
    try:
        while True:
            time.sleep(3600)
    finally:
        sess.shutdown()
