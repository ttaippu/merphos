"""Build the Merphos app icon from packaging/logo.png (white M on black): icon.png + AppIcon.icns."""
import subprocess
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageOps

out = Path(sys.argv[1])
logo = Image.open(Path(__file__).with_name("logo.png")).convert("L")
mask_src = logo.point(lambda v: 0 if v < 24 else v)          # kill compression noise in the black
glyph = mask_src.crop(mask_src.getbbox())                     # tight box around the M

S = 1024
img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
tile = Image.new("L", (S, S), 0)
ImageDraw.Draw(tile).rounded_rectangle((60, 60, S - 60, S - 60), radius=210, fill=255)
bg = Image.new("RGBA", (S, S), (14, 14, 14, 255))
img.paste(bg, mask=tile)

target_w = int(S * 0.52)
g = glyph.resize((target_w, int(glyph.height * target_w / glyph.width)), Image.LANCZOS)
white = Image.new("RGBA", g.size, (255, 255, 255, 255))
img.paste(white, ((S - g.width) // 2, (S - g.height) // 2), g)

img.save(out / "icon.png")
iconset = out / "AppIcon.iconset"
iconset.mkdir(exist_ok=True)
for s in (16, 32, 128, 256, 512):
    img.resize((s, s), Image.LANCZOS).save(iconset / f"icon_{s}x{s}.png")
    img.resize((s * 2, s * 2), Image.LANCZOS).save(iconset / f"icon_{s}x{s}@2x.png")
subprocess.run(["iconutil", "-c", "icns", str(iconset), "-o", str(out / "AppIcon.icns")], check=True)
