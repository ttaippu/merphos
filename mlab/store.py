"""Crash-safe notebook storage in one folder: notebook.json, images/, backups/."""
import hashlib
import json
import os
import shutil
import time
from pathlib import Path

BACKUP_EVERY = 600      # seconds between rolling backups
BACKUP_KEEP = 20


class Store:
    def __init__(self, home):
        self.home = Path(home)
        self.path = self.home / "notebook.json"
        self.images = self.home / "images"
        self.backups = self.home / "backups"
        for d in (self.home, self.images, self.backups):
            d.mkdir(parents=True, exist_ok=True)

    # ---- load --------------------------------------------------------
    def load(self):
        """Return the list of cells. Falls back to the newest valid backup if the file is damaged."""
        candidates = [self.path] + sorted(self.backups.glob("notebook-*.json"), reverse=True)
        for p in candidates:
            try:
                data = json.loads(p.read_text(encoding="utf-8"))
                cells = [self._clean(c) for c in data["cells"]]
                if cells:
                    return cells
            except (OSError, ValueError, KeyError, TypeError):
                continue
        return []

    @staticmethod
    def _clean(c):
        out = c.get("out")
        if out is not None:
            out = {"text": str(out.get("text", "")), "images": list(out.get("images", [])),
                   "warnings": list(out.get("warnings", [])), "error": out.get("error")}
        return {"id": str(c["id"]), "source": str(c.get("source", "")), "out": out}

    # ---- save --------------------------------------------------------
    def save(self, cells):
        self._maybe_backup()
        tmp = self.path.with_suffix(".json.tmp")
        data = json.dumps({"version": 1, "cells": cells}, ensure_ascii=False, indent=1)
        with open(tmp, "w", encoding="utf-8") as fh:
            fh.write(data)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp, self.path)  # atomic: a crash leaves the old or the new file, never half

    def _maybe_backup(self):
        if not self.path.exists():
            return
        existing = sorted(self.backups.glob("notebook-*.json"))
        if existing and time.time() - existing[-1].stat().st_mtime < BACKUP_EVERY:
            return
        try:
            json.loads(self.path.read_text(encoding="utf-8"))  # never back up a damaged file
        except (OSError, ValueError):
            return
        shutil.copy2(self.path, self.backups / time.strftime("notebook-%Y%m%d-%H%M%S.json"))
        for old in sorted(self.backups.glob("notebook-*.json"))[:-BACKUP_KEEP]:
            old.unlink(missing_ok=True)

    # ---- images ------------------------------------------------------
    def put_image(self, b64):
        import base64
        raw = base64.b64decode(b64)
        h = hashlib.sha1(raw).hexdigest()[:16]
        p = self.images / f"{h}.png"
        if not p.exists():
            tmp = p.with_suffix(".tmp")
            tmp.write_bytes(raw)
            os.replace(tmp, p)
        return h

    def get_image_b64(self, h):
        import base64
        try:
            return base64.b64encode((self.images / f"{h}.png").read_bytes()).decode("ascii")
        except OSError:
            return None

    def collect_garbage(self, cells):
        keep = {h for c in cells if c["out"] for h in c["out"]["images"]}
        for p in self.images.glob("*.png"):
            if p.stem not in keep:
                p.unlink(missing_ok=True)
