"""Render chosen times of the reel to PNG for review: python3 -I src/preview.py OUT_DIR t1 t2 ..."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from PIL import Image

from timeline import render_frame

out = sys.argv[1]
os.makedirs(out, exist_ok=True)
ts = [float(x) for x in sys.argv[2:]]
thumbs = []
for t in ts:
    f = render_frame(t)
    Image.fromarray(f).save(os.path.join(out, f"t{t:05.2f}.png"))
    thumbs.append(Image.fromarray(f).resize((270, 480), Image.NEAREST))
sheet = Image.new("RGB", (270 * len(thumbs), 480))
for i, th in enumerate(thumbs):
    sheet.paste(th, (i * 270, 0))
sheet.save(os.path.join(out, "sheet.png"))
print("ok", len(ts))
