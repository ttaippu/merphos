"""Parent-side handle on the worker process: start, run, interrupt, restart."""
import json
import os
import signal
import subprocess
import sys
import threading
from pathlib import Path

WORKER = Path(__file__).with_name("worker.py")


class Kernel:
    """One worker process at a time. Events are delivered to on_event(dict) from a reader thread.

    Extra events generated here: {"ev": "starting"} when a fresh worker is launched,
    {"ev": "died", "id": cell_id|None} when the worker exits without being asked to.
    """

    def __init__(self, on_event, preload_path, python=None, log_path=None, cwd=None):
        self.on_event = on_event
        self.preload_path = str(preload_path)
        self.python = python or sys.executable
        self.log_path = log_path
        self.cwd = str(cwd or Path.home())
        self._proc = None
        self._gen = 0
        self._lock = threading.RLock()
        self.ready = False
        self.current = None  # id of the cell being run

    # ---- lifecycle ---------------------------------------------------
    def start(self):
        Path(self.cwd).mkdir(parents=True, exist_ok=True)   # the data folder always exists
        with self._lock:
            self._gen += 1
            gen = self._gen
            self.ready, self.current = False, None
            log = open(self.log_path, "ab") if self.log_path else subprocess.DEVNULL
            env = {k: v for k, v in os.environ.items() if not k.startswith("PYTHON")}
            env["MPLBACKEND"] = "Agg"
            self._proc = subprocess.Popen(
                [self.python, "-I", str(WORKER), self.preload_path],
                stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=log,
                cwd=self.cwd, env=env, text=True, encoding="utf-8", bufsize=1,
                start_new_session=True)  # own process group: a Ctrl-C to the app never reaches it
            proc = self._proc
        self.on_event({"ev": "starting"})
        threading.Thread(target=self._read, args=(proc, gen), daemon=True).start()

    def _read(self, proc, gen):
        for line in proc.stdout:
            if gen != self._gen:
                return
            try:
                ev = json.loads(line)
            except ValueError:
                continue
            if ev.get("ev") == "ready":
                self.ready = True
            elif ev.get("ev") == "done":
                self.current = None
            self.on_event(ev)
        proc.wait()
        if gen == self._gen:  # exited on its own: crash, OOM kill, sys.exit in user code...
            cid, self.current, self.ready = self.current, None, False
            self.on_event({"ev": "died", "id": cid})

    def restart(self):
        """Kill the worker (and anything it started) and launch a clean one."""
        self.stop_process()
        self.start()

    def stop_process(self):
        with self._lock:
            self._gen += 1  # silences the old reader
            proc, self._proc = self._proc, None
            self.ready, self.current = False, None
        if proc is None:
            return
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except (ProcessLookupError, PermissionError):
            pass
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            pass

    # ---- commands ----------------------------------------------------
    def run(self, cell_id, code):
        with self._lock:
            if not self.ready or self.current is not None or self._proc is None:
                raise RuntimeError("kernel not ready")
            self.current = cell_id
            self._proc.stdin.write(json.dumps({"op": "run", "id": cell_id, "code": code}) + "\n")
            self._proc.stdin.flush()

    def interrupt(self):
        with self._lock:
            if self._proc is not None and self.current is not None:
                os.kill(self._proc.pid, signal.SIGINT)
