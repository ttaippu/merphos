"""Development only: serve the UI in a normal browser against a real Session, so it can be inspected."""
import json
import queue
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from .paths import PKG

SHIM = """
window.pywebview = {api: new Proxy({}, {get: (_, name) => (...args) =>
  fetch('/__api/' + name, {method: 'POST', body: JSON.stringify(args)}).then(r => r.json())})};
(async function poll() { let since = __SINCE__; for (;;) { try { const r = await (await fetch('/__events?since=' + since)).json();
  since = r.next; for (const e of r.events) window.mlab && window.mlab.onEvent(e); } catch (e) { await new Promise(r => setTimeout(r, 500)); } } })();
"""


def serve(api, events, port):
    """events: a list (append-only); every page polls it with its own cursor."""
    ui = PKG / "ui"
    cond = threading.Condition()
    _append = events.append

    def publish(ev):
        with cond:
            _append(ev)
            cond.notify_all()
    events.publish = publish

    class H(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def _send(self, body, ctype):
            self.send_response(200)
            self.send_header("Content-Type", ctype)
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            path = self.path.split("?")[0]
            if path == "/__events":
                since = int(self.path.split("since=")[-1])
                with cond:
                    cond.wait_for(lambda: len(events) > since, timeout=20)
                    batch, nxt = list(events[since:]), len(events)
                return self._send(json.dumps({"events": batch, "next": nxt}).encode(), "application/json")
            if path == "/":
                html = (ui / "index.html").read_text().replace('<script src="vendor/cm.js">', f"<script>{SHIM.replace('__SINCE__', str(len(events)))}</script>\n<script src=\"vendor/cm.js\">")
                return self._send(html.encode(), "text/html")
            f = (ui / path.lstrip("/")).resolve()
            if ui in f.parents and f.is_file():
                ctype = {".js": "text/javascript", ".css": "text/css", ".png": "image/png"}.get(f.suffix, "text/plain")
                return self._send(f.read_bytes(), ctype)
            self.send_error(404)

        def do_POST(self):
            name = self.path.rsplit("/", 1)[-1]
            args = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"[]")
            result = getattr(api, name)(*args) if not name.startswith("_") else None
            self._send(json.dumps(result).encode(), "application/json")

    srv = ThreadingHTTPServer(("127.0.0.1", port), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv
