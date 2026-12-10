import sys
import threading
import time
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from mlab.session import Session  # noqa: E402

FAST_PRELOAD = "import numpy as np\nimport matplotlib.pyplot as plt\nthis_is_not_valid(\nimport does_not_exist_xyz\n"


class Harness:
    """Drives a Session the way the UI does and records every event."""

    def __init__(self, home, preload, data_dir=None):
        self.events = []
        self.cv = threading.Condition()
        self.home = home
        self.preload = preload
        self.data_dir = data_dir
        self.session = None
        self.open()

    def open(self):
        self.session = Session(self.home, sys.executable, self._emit, self.preload, self.data_dir)
        self.session.start()
        self.wait(lambda: self.session._status == "ready", 120)

    def _emit(self, ev):
        with self.cv:
            self.events.append(ev)
            self.cv.notify_all()

    def wait(self, pred, timeout=60):
        end = time.time() + timeout
        with self.cv:
            while not pred():
                left = end - time.time()
                if left <= 0:
                    raise TimeoutError(f"condition not met; last events: {self.events[-5:]}")
                self.cv.wait(min(left, 0.2))

    def cell(self, cid, source):
        s = self.session
        if s._cell(cid) is None:
            s.insert_cell(cid, len(s.cells), source)
        else:
            s.set_source(cid, source)

    def run(self, cid, source=None, timeout=60):
        if source is not None:
            self.cell(cid, source)
        n = len([e for e in self.events if e["t"] == "done" and e["id"] == cid])
        self.session.run(cid)
        self.wait(lambda: len([e for e in self.events if e["t"] == "done" and e["id"] == cid]) > n, timeout)
        return self.session._cell(cid)["out"]

    def close(self):
        self.session.shutdown()


@pytest.fixture
def preload_file(tmp_path):
    p = tmp_path / "preload.py"
    p.write_text(FAST_PRELOAD)
    return p


@pytest.fixture
def nb(tmp_path, preload_file):
    h = Harness(tmp_path / "home", preload_file)
    yield h
    h.close()
