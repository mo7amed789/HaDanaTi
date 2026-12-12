"""Prepare the supplied logo for the web.

The source PNG is a wide lockup (2200x1200) with a cream background.
This script trims the empty margins to the real artwork, then writes:
- public/logo.png : trimmed wide version, used in the header.
- public/favicon.png : square 512x512 version, centred icon area.
"""
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SOURCE = Path(r"C:\Users\mohamed\Desktop\اللوجو الأساسي.png")
TRIMMED = ROOT / "public" / "logo.png"
FAVICON = ROOT / "public" / "favicon.png"

image = Image.open(SOURCE).convert("RGB")
print("source:", image.size)

# The background is a flat cream colour. Crop to the artwork bounding box,
# sampled against the top-left corner colour so edge noise is ignored.
corner = image.getpixel((2, 2))

def differs(pixel):
    return sum(abs(int(a) - int(b)) for a, b in zip(pixel, corner)) > 36

# Downscale for a fast scan, then scale the box back up.
small = image.resize((550, 300))
pixels = small.load()
min_x, min_y = small.width, small.height
max_x = max_y = -1
for y in range(small.height):
    for x in range(small.width):
        if differs(pixels[x, y]):
            min_x = min(min_x, x)
            max_x = max(max_x, x)
            min_y = min(min_y, y)
            max_y = max(max_y, y)

scale_x = image.width / small.width
scale_y = image.height / small.height
pad = 24
box = (
    max(0, int(min_x * scale_x) - pad),
    max(0, int(min_y * scale_y) - pad),
    min(image.width, int((max_x + 1) * scale_x) + pad),
    min(image.height, int((max_y + 1) * scale_y) + pad),
)
trimmed = image.crop(box)
print("trimmed:", trimmed.size, "box:", box)

TRIMMED.parent.mkdir(parents=True, exist_ok=True)
trimmed.save(TRIMMED, optimize=True)
print("wrote", TRIMMED, TRIMMED.stat().st_size, "bytes")

# Square favicon: keep the full lockup fitted inside a cream square.
size = 512
canvas = Image.new("RGB", (size, size), corner)
fitted = trimmed.copy()
fitted.thumbnail((size, size), Image.LANCZOS)
offset = ((size - fitted.width) // 2, (size - fitted.height) // 2)
canvas.paste(fitted, offset)
canvas.save(FAVICON, optimize=True)
print("wrote", FAVICON, FAVICON.stat().st_size, "bytes")
