import os
import shutil
from pathlib import Path

PKG = Path(__file__).resolve().parent
DATA = Path(os.environ.get("MERPHOS_DATA") or Path.home() / "Documents" / "Merphos Data")   # your datasets; also the cells' working folder
HOME = Path(os.environ.get("MLAB_HOME") or Path.home() / "Library" / "Application Support" / "MLab")


def ensure_home():
    HOME.mkdir(parents=True, exist_ok=True)
    DATA.mkdir(parents=True, exist_ok=True)
    preload = HOME / "preload.py"
    if not preload.exists():          # copied once; after that it is yours to edit
        shutil.copy(PKG / "preload.py", preload)
    return preload
