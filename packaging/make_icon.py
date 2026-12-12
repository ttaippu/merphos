"""Draw the Merphos logo (an M made of dots) at any size.

    python packaging/make_icon.py OUT_DIR    icon.png and AppIcon.icns, for build_app.sh
    python packaging/make_icon.py            packaging/logo.png, logo.svg and assets/icon.png
"""
import subprocess
import sys
from pathlib import Path

from PIL import Image, ImageDraw

LOGO = """
ooooo                   ooooo
 ooooo                 ooooo
  ooooo               ooooo
   ooooo             ooooo
    ooooo           ooooo
o    ooooo         ooooo    o
oo    ooooo       ooooo    oo
ooo    ooooo     ooooo    ooo
oooo    ooooo   ooooo    oooo
ooooo    ooooo ooooo    ooooo
oooooo    ooooooooo    oooooo
ooooooo    ooooooo    ooooooo
oooooo      ooooo      oooooo
ooooo        ooo        ooooo
oooo          o          oooo
ooo                       ooo
oo                         oo
o                           o
""".strip("\n").split("\n")
DOTS = [(x, y) for y, row in enumerate(LOGO) for x, c in enumerate(row) if c == "o"]
COLS, ROWS = 29, 18
DX, DY, R = 17.1, 16.12, 6.0                                  # spacing and dot radius, in logo.png pixels


def draw_dots(img, scale, r=R):
    """White dots centred on img, drawn 4x larger and scaled down for smooth edges."""
    k, (w, h) = 4, img.size
    mask = Image.new("L", (w * k, h * k), 0)
    d = ImageDraw.Draw(mask)
    for x, y in DOTS:
        cx = (w / 2 + (x - (COLS - 1) / 2) * DX * scale) * k
        cy = (h / 2 + (y - (ROWS - 1) / 2) * DY * scale) * k
        q = r * scale * k
        d.ellipse((cx - q, cy - q, cx + q, cy + q), fill=255)
    img.paste(Image.new(img.mode, img.size, "white"), mask=mask.resize(img.size, Image.LANCZOS))
    return img


def icon(r=R, width=0.58):
    S = 1024
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    tile = Image.new("L", (S, S), 0)
    ImageDraw.Draw(tile).rounded_rectangle((60, 60, S - 60, S - 60), radius=210, fill=255)
    img.paste(Image.new("RGBA", (S, S), (14, 14, 14, 255)), mask=tile)
    return draw_dots(img, S * width / ((COLS - 1) * DX + 2 * R), r)


def build(out):
    big, small = icon(), icon(r=8.4, width=0.66)              # tiny icons get fatter dots, or the M fades to grey
    big.save(out / "icon.png")
    iconset = out / "AppIcon.iconset"
    iconset.mkdir(exist_ok=True)
    for s in (16, 32, 128, 256, 512):
        for px, name in ((s, f"icon_{s}x{s}.png"), (s * 2, f"icon_{s}x{s}@2x.png")):
            (small if px <= 64 else big).resize((px, px), Image.LANCZOS).save(iconset / name)
    subprocess.run(["iconutil", "-c", "icns", str(iconset), "-o", str(out / "AppIcon.icns")], check=True)


def sources(root):
    draw_dots(Image.new("RGB", (1536, 1024), "black"), 1).save(root / "packaging/logo.png")
    icon().resize((320, 320), Image.LANCZOS).save(root / "assets/icon.png")
    w, h = (COLS - 1) * DX + 2 * R, (ROWS - 1) * DY + 2 * R
    dots = "".join(f'<circle cx="{x * DX + R:.1f}" cy="{y * DY + R:.1f}" r="{R:g}"/>' for x, y in DOTS)
    (root / "packaging/logo.svg").write_text(
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w:.1f} {h:.1f}" fill="#fff">{dots}</svg>\n')


if __name__ == "__main__":
    if len(sys.argv) > 1:
        build(Path(sys.argv[1]))
    else:
        sources(Path(__file__).resolve().parents[1])
