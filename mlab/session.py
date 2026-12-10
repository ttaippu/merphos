"""The notebook session: cells, outputs, the run queue and autosave. UI-agnostic and testable."""
import threading
from pathlib import Path
import time
from collections import deque

from .kernel import Kernel
from .store import Store
from .textbuf import TextBuffer

SAVE_DELAY = 0.15
STREAM_EVERY = 0.05


class Session:
    def __init__(self, home, python, emit, preload_path, data_dir=None):
        self.home = Path(home)
        self.emit = emit
        self.data_dir = Path(data_dir or Path.home())
        self.store = Store(home)
        self.cells = self.store.load() or [{"id": "c1", "source": "", "out": None}]
        self.store.collect_garbage(self.cells)
        self._trash = {}
        self.fresh = set()          # cells whose output belongs to the live kernel
        self.queue = deque()
        self.running = None
        self._interrupted = None
        self._buf = None
        self._last_stream = 0.0
        self._lock = threading.RLock()
        self._timer = None
        self._status = "starting"
        self.kernel = Kernel(self._on_kernel, preload_path, python, log_path=self.home / "engine.log", cwd=self.data_dir)

    # ---- startup / shutdown -----------------------------------------
    def start(self):
        self.kernel.start()

    def shutdown(self):
        self.flush_save()
        self.kernel.stop_process()

    # ---- state for the UI -------------------------------------------
    def get_state(self):
        with self._lock:
            return {"status": self._status,
                    "cells": [self._public(c) for c in self.cells]}

    def _public(self, c):
        out = c["out"]
        if out is not None:
            out = dict(out)
            out["images"] = [f"data:image/png;base64,{b}" for b in
                             (self.store.get_image_b64(h) for h in out["images"]) if b]
        state = ("running" if c["id"] == self.running else
                 "queued" if c["id"] in self.queue else "idle")
        return {"id": c["id"], "source": c["source"], "out": out,
                "stale": out is not None and c["id"] not in self.fresh, "state": state}

    def _cell(self, cid):
        for c in self.cells:
            if c["id"] == cid:
                return c
        return None

    # ---- editing -----------------------------------------------------
    def set_source(self, cid, text):
        with self._lock:
            c = self._cell(cid)
            if c is not None and c["source"] != text:
                c["source"] = text
                self._dirty()

    def insert_cell(self, cid, index, source="", out=None):
        with self._lock:
            if self._cell(cid) is None:
                index = max(0, min(index, len(self.cells)))
                self.cells.insert(index, {"id": cid, "source": source, "out": out})
                self._dirty()

    def delete_cell(self, cid):
        """Remove a cell (kept in memory so it can be restored). Returns {index, replacement}."""
        with self._lock:
            c = self._cell(cid)
            if c is None:
                return None
            idx = self.cells.index(c)
            self.cells.remove(c)
            self._trash[cid] = (c, cid in self.fresh)
            if cid in self.queue:
                self.queue.remove(cid)
            replacement = None
            if not self.cells:  # the notebook always keeps at least one cell
                self.cells.append({"id": "c" + str(int(time.time() * 1000)), "source": "", "out": None})
                replacement = self._public(self.cells[0])
            self._dirty()
            return {"index": idx, "replacement": replacement}

    def restore_cell(self, cid, index, drop_id=None):
        """Undo a delete. drop_id: the empty placeholder created when the last cell was deleted."""
        with self._lock:
            item = self._trash.pop(cid, None)
            if item is None or self._cell(cid) is not None:
                return None
            c, was_fresh = item
            drop = self._cell(drop_id) if drop_id else None
            if drop is not None and not drop["source"] and drop["out"] is None:
                self.cells.remove(drop)
            self.cells.insert(max(0, min(index, len(self.cells))), c)
            if was_fresh:
                self.fresh.add(cid)
            self._dirty()
            return self._public(c)

    # ---- running -----------------------------------------------------
    def run(self, cid):
        with self._lock:
            if self._cell(cid) is None or cid == self.running or cid in self.queue:
                return
            self.queue.append(cid)
            self.emit({"t": "cell", "id": cid, "state": "queued"})
        self._pump()

    def run_all(self):
        for c in list(self.cells):
            self.run(c["id"])

    def _pump(self):
        with self._lock:
            if self.running is not None or not self.queue or not self.kernel.ready:
                return
            cid = self.queue.popleft()
            c = self._cell(cid)
            if c is None:
                pass
            else:
                self.running, self._interrupted = cid, None
                self._buf, self._last_stream = TextBuffer(), 0.0
                self.emit({"t": "cell", "id": cid, "state": "running"})
                try:
                    self.kernel.run(cid, c["source"])
                    return
                except RuntimeError:
                    self.running = None
                    self.queue.appendleft(cid)
                    return
        self._pump()

    def stop(self):
        """First press interrupts; a second press while still running restarts the engine."""
        with self._lock:
            self._drop_queue()
            cid = self.running
            if cid is None:
                return
            if self._interrupted == cid:
                self._finish(cid, error="Interrupted: engine restarted, variables cleared",
                             value=None, images=[], warnings=[])
                self.fresh.clear()
                self.kernel.restart()
                return
            self._interrupted = cid
            self.kernel.interrupt()

    def restart(self):
        with self._lock:
            self._drop_queue()
            cid = self.running
            if cid is not None:
                self._finish(cid, error="Interrupted: engine restarted", value=None, images=[], warnings=[])
            self.fresh.clear()
            self.emit({"t": "stale", "ids": [c["id"] for c in self.cells if c["out"]]})
            self.kernel.restart()

    def _drop_queue(self):
        while self.queue:
            self.emit({"t": "cell", "id": self.queue.popleft(), "state": "idle"})

    # ---- kernel events -----------------------------------------------
    def _on_kernel(self, ev):
        kind = ev.get("ev")
        with self._lock:
            if kind == "starting":
                self._set_status("starting")
            elif kind == "ready":
                self._set_status("ready")
            elif kind == "stream" and ev["id"] == self.running:
                self._buf.write(ev["text"])
                now = time.monotonic()
                if now - self._last_stream >= STREAM_EVERY:
                    self._last_stream = now
                    self.emit({"t": "out", "id": ev["id"], "text": self._buf.finish()})
            elif kind == "done" and ev["id"] == self.running:
                self._finish(ev["id"], ev["error"], ev["value"], ev["images"], ev["warnings"])
                if ev["error"]:
                    self._drop_queue()
            elif kind == "died":
                cid = self.running
                if cid is not None:
                    self._finish(cid, "Engine stopped unexpectedly (out of memory?) and was restarted; variables cleared",
                                 None, [], [])
                self._drop_queue()
                self.fresh.clear()
                self.emit({"t": "stale", "ids": [c["id"] for c in self.cells if c["out"]]})
                threading.Thread(target=self.kernel.start, daemon=True).start()
                return
        if kind == "ready":
            self._pump()
        elif kind == "done":
            self._pump()

    def _set_status(self, s):
        self._status = s
        self.emit({"t": "status", "state": s})

    def _finish(self, cid, error, value, images, warnings):
        c = self._cell(cid)
        text = self._buf.finish(value) if self._buf is not None else (value or "")
        self.running, self._buf = None, None
        if c is not None:
            hashes = [self.store.put_image(b) for b in images]
            c["out"] = {"text": text, "images": hashes, "warnings": warnings, "error": error}
            self.fresh.add(cid)
            self._dirty()
            self.emit({"t": "done", "id": cid, "cell": self._public(c)})
        else:
            self.emit({"t": "cell", "id": cid, "state": "idle"})

    # ---- autosave ----------------------------------------------------
    def _dirty(self):
        if self._timer is not None:
            self._timer.cancel()
        self._timer = threading.Timer(SAVE_DELAY, self.flush_save)
        self._timer.daemon = True
        self._timer.start()

    def flush_save(self):
        with self._lock:
            if self._timer is not None:
                self._timer.cancel()
                self._timer = None
            self.store.save(self.cells)
