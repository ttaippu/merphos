<p align="center"><img src="assets/icon.png" width="160" alt="Merphos logo"></p>

# Merphos

A minimal, noise-free Python notebook for machine learning on Apple Silicon Macs.

- One notebook of code cells with a shared Python session
- NumPy, pandas, Matplotlib, seaborn, SciPy, statsmodels, scikit-learn, PyTorch and ISLP preloaded
- Plots appear under the cell; errors are one line with the line number
- Autosave, Stop and Restart
- Every `.csv` in `~/Documents/Merphos Data` is available as a variable named after the file
- Its own private Python: it never touches the system Python

Your notebook and data stay on your Mac. The first launch downloads the libraries (about 1 GB); after that it works offline.

## Install

Open Terminal and paste:

```bash
curl -fsSL https://github.com/ttaippu/merphos/releases/latest/download/install.sh | bash
```

Merphos goes to Applications and opens. To update, run the same line again; your notebook and data stay.

Or download [Merphos.dmg](https://github.com/ttaippu/merphos/releases/latest/download/Merphos.dmg) and drag Merphos to Applications. The app is not notarized by Apple, so macOS blocks the first open: go to System Settings, Privacy & Security, and click Open Anyway.

Needs an Apple Silicon Mac with macOS 14 or newer.

## Build

Building needs [uv](https://docs.astral.sh/uv/).

```bash
python3 -m venv .venv && .venv/bin/pip install pillow
PYTHON=.venv/bin/python packaging/build_app.sh
```

This creates `~/Applications/Merphos.app`. It is unsigned, so approve it once if macOS asks.

`packaging/release.sh` builds the release files into `dist/` (the zip the installer downloads, the DMG and `install.sh`). Publish them with `gh release create v1.0 dist/*`.

## Shortcuts

| Action | Keys |
| --- | --- |
| Run cell / run and move on | ⌘↩ / ⇧↩ |
| Run all | ⌘⇧↩ |
| Add cell below / above | ⌘B / ⌘⇧B |
| Delete cell / undo | ⌘⇧⌫ / ⌘Z |
| Stop / Restart | ⌘. / ⌘⇧R |
| Save | ⌘S |

The preloaded imports live in `~/Library/Application Support/MLab/preload.py`.
