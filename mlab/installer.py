"""One-time install of the heavy libraries into the private environment, with honest progress."""
import hashlib
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

from .paths import HOME, PKG

ENV = HOME / "env"
CACHE = HOME / "cache"
MARK = ENV / ".mlab-ready"
EXPECTED_BYTES = 1.05e9       # what uv fetches for requirements.lock; drives the progress bar only
RES = Path(os.environ.get("MLAB_RES") or PKG.parent / "packaging")


def lock_file():
    return RES / "requirements.lock"


def lock_hash():
    return hashlib.sha256(lock_file().read_bytes()).hexdigest()[:16]


def is_ready():
    try:
        return MARK.read_text().strip() == lock_hash()
    except OSError:
        return False


def uv_path():
    bundled = RES / "uv"
    return str(bundled) if bundled.exists() else (shutil.which("uv") or str(Path.home() / ".local/bin/uv"))


def _tree_bytes(root):
    total = 0
    stack = [str(root)]
    while stack:
        try:
            with os.scandir(stack.pop()) as it:
                for e in it:
                    if e.is_dir(follow_symlinks=False):
                        stack.append(e.path)
                    else:
                        try:
                            total += e.stat(follow_symlinks=False).st_size
                        except OSError:
                            pass
        except OSError:
            pass
    return total


def install(progress, preload_path):
    """progress(percent:int, message:str). Raises RuntimeError with a short user-facing message."""
    env = {**os.environ, "UV_CACHE_DIR": str(CACHE), "UV_PYTHON_INSTALL_DIR": str(HOME / "python"),
           "UV_PYTHON_PREFERENCE": "only-managed", "UV_NO_PROGRESS": "1"}
    progress(1, "Downloading libraries")
    base = _tree_bytes(CACHE)
    log = open(HOME / "install.log", "ab")
    proc = subprocess.Popen([uv_path(), "pip", "install", "--python", sys.executable, "-r", str(lock_file())],
                            stdout=log, stderr=log, env=env)
    while proc.poll() is None:
        got = max(0, _tree_bytes(CACHE) - base)
        pct = min(88, int(2 + 86 * got / EXPECTED_BYTES))
        progress(pct, "Downloading libraries" if pct < 80 else "Installing")
        time.sleep(0.8)
    if proc.returncode != 0:
        raise RuntimeError("Couldn't download the libraries. Check your internet connection and try again.")

    progress(90, "Preparing libraries (first start takes a minute)")
    warm = subprocess.Popen([sys.executable, "-I", str(PKG / "worker.py"), str(preload_path)],
                            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=log, text=True)
    t = time.time()
    line = warm.stdout.readline()  # blocks until the worker has imported everything
    warm.stdin.close()
    warm.wait(timeout=30)
    if '"ready"' not in line:
        raise RuntimeError("The libraries installed but could not be loaded. Please try again.")
    progress(99, "Almost done")
    MARK.write_text(lock_hash())
    progress(100, "Done")
