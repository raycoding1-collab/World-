"""Titled poster from a natively rendered 2:3 frame.

usage: python export/poster.py raw.png out.jpg
The raw frame comes from: node export/stills.mjs --times 40.6 --size 2400x3600 --cut reels --prefix poster_raw
(blue hour over the toro-nagashi lanterns, Parliament and its reflection).
"""
import subprocess
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

raw, out = sys.argv[1], sys.argv[2]
im = Image.open(raw).convert("RGB")
W, H = im.size


def font(pattern, size):
    path = subprocess.run(["fc-match", "-f", "%{file}", pattern], capture_output=True, text=True).stdout.strip()
    return ImageFont.truetype(path, size)


# Legibility: soft dark gradients at the top (title) and bottom (billing).
a = np.asarray(im).astype(np.float32) / 255.0
y = np.linspace(0.0, 1.0, H)[:, None, None]
top = np.clip(1.0 - y / 0.30, 0.0, 1.0) ** 1.6 * 0.62
bot = np.clip((y - 0.80) / 0.20, 0.0, 1.0) ** 1.4 * 0.70
a *= 1.0 - np.maximum(top, bot)
im = Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))
d = ImageDraw.Draw(im)
ivory = (246, 236, 216)
gold = (232, 196, 128)


def tracked(text, f, y, fill, tracking):
    widths = [d.textlength(ch, font=f) for ch in text]
    total = sum(widths) + tracking * (len(text) - 1)
    x = (W - total) / 2
    for ch, w in zip(text, widths):
        d.text((x, y), ch, font=f, fill=fill)
        x += w + tracking
    return total


u = W / 2400.0
f_kicker = font("Inter:medium", int(34 * u))
f_title = font("Inter Display:extralight", int(178 * u))
f_tag = font("Inter Display:light", int(46 * u))
f_bill = font("Inter:medium", int(30 * u))
f_small = font("Inter:light", int(28 * u))

tracked("A SINGLE-TAKE FILM IN SEVEN WORLDS", f_kicker, 190 * u, gold, 14 * u)
tracked("THE CONTINUUM", f_title, 285 * u, ivory, 30 * u)
tracked("LAGOON", f_title, 485 * u, ivory, 60 * u)
d.line([(W / 2 - 150 * u, 720 * u), (W / 2 + 150 * u, 720 * u)], fill=gold, width=max(2, int(3 * u)))
tracked("Golden hour to blue hour. Ninety seconds. No cuts.", f_tag, 760 * u, ivory, 2 * u)

bill = [
    "ORSZÁGHÁZ  ·  THE PELICAN  ·  EMERALD VALLEY STATION  ·  L0 SCMAGLEV",
    "SENSŌ-JI  ·  YŪZAKURA  ·  ROMA AETERNA",
]
yb = H - 330 * u
for line in bill:
    tracked(line, f_bill, yb, ivory, 6 * u)
    yb += 56 * u
tracked("RENDERED IN REAL TIME WITH THREE.JS  ·  4K  ·  24 FPS", f_small, H - 170 * u, gold, 8 * u)

im.save(out, quality=95, subsampling=0, optimize=True)
print(f"poster: {out} {W}x{H}")
