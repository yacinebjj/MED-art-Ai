"""Pixel engine: a 270x480 logical canvas (pixel art, no anti-aliasing) scaled x4 to 1080x1920, a UI layer drawn at
full resolution with real pixel fonts (labels with leader lines, banners, title), and the MedArt logo plate."""
import math
import os

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

W, H, S = 270, 480, 4
FW, FH = W * S, H * S
FPS = 30
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONTS = os.path.join(ROOT, "assets", "fonts")


def hexc(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


P = {k: hexc(v) for k, v in {
    # night kitchen
    "ink": "#0d0b14", "night": "#14121f", "night2": "#1f1b2e",
    "tile": "#24324f", "tile2": "#2a3a5c", "grout": "#18223a", "tilehi": "#34496f",
    "steel": "#8f9bb0", "steel2": "#5d6880", "steel3": "#3a4254", "steel4": "#262b38", "steelhi": "#c9d2e0",
    "knob": "#1b1f29", "glass": "#10131c", "glasshi": "#2c3446",
    "pan": "#2c323d", "pan2": "#3d4552", "pan3": "#1c2028", "panrim": "#a9b4c4", "panrimhi": "#e3e9f2",
    "oil": "#e0a83a", "oil2": "#c98a22", "oilhi": "#ffe39a",
    "fblue": "#3d8bff", "fblue2": "#8cc4ff", "fcore": "#e6f3ff", "forange": "#ff9a3c", "fyellow": "#ffd35c",
    "hot": "#ff5a2a", "hot2": "#ffb347", "hotwhite": "#fff1c9",
    "skin": "#f0b48c", "skin2": "#d98f6a", "skin3": "#b8704f", "skinhi": "#f9d2b4", "skinline": "#5e3223",
    "nail": "#f8d9cb", "sleeve": "#2f6fb0", "sleeve2": "#235690", "sleevehi": "#5a96d6", "cuff": "#e8eef6",
    "burn": "#e0483e", "burn2": "#a8282c",
    "steam": "#cfd8e3", "smoke": "#7d8696",
    # skin cross-section
    "air": "#17141f", "air2": "#211c2c",
    "corneum": "#f1d6b8", "corneum2": "#d9b392",
    "epi": "#eaa3ad", "epi2": "#c9707f", "epi3": "#a24f63", "epihi": "#f7c9cc", "nuc": "#7e3354",
    "bm": "#fff0e4",
    "derm": "#c56e88", "derm2": "#b15d79", "derm3": "#d98ba1", "dermdk": "#93465f",
    "fib": "#8c4a3a", "fibnuc": "#f2c9a6",
    "nerve": "#f2c94c", "nerve2": "#b8892a", "nervehi": "#fff6b8",
    "art": "#c3233a", "art2": "#8e1328", "rbc": "#ff5b66", "rbc2": "#d21f35",
    "vein": "#2f6c78", "vein2": "#1f4c57", "veinhi": "#4f98a3",
    "fat": "#f1c24d", "fat2": "#d79c2f", "fathi": "#ffe28c", "fatline": "#80521c",
    "hair": "#3a2418", "hair2": "#5a3a26", "gland": "#e7b0c0", "gland2": "#b9768c",
    "mast": "#7a4fa3", "mast2": "#5a3480", "gran": "#c7a2ff", "hist": "#b48cff",
    "plasma": "#ffe9a6", "plasma2": "#f5d27a", "plasmahi": "#fffbe3",
    "dmg": "#a3403e", "dmg2": "#6e2a2a", "char": "#3d2020",
    "ice": "#c4ecff", "ice2": "#86cbef", "ice3": "#4d9fd1", "icehi": "#f2fbff", "frost": "#dff5ff",
    "paste": "#f4f7ff", "paste2": "#cdd6ea", "pasteb": "#3fa2ff", "tube": "#e9eef5", "tube2": "#b7c1d1", "tubecap": "#3fa2ff",
    "germ": "#5fd16a", "germ2": "#2c8a3a",
    "water": "#4fc3f7", "water2": "#1e88e5", "waterhi": "#e1f5fe", "water3": "#81d4fa",
    "mac": "#f0a650", "mac2": "#b86b22", "macnuc": "#6e3b12",
    "newcell": "#f4b6be",
    # spinal cord
    "cord": "#e9dfd3", "cord2": "#c9bba9", "gray": "#9a8f9e", "gray2": "#7d7183", "muscle": "#c8423f", "muscle2": "#8f2a2b", "musclehi": "#e56a63",
    # UI
    "white": "#ffffff", "red": "#e5383b", "red2": "#a4161a", "green": "#2fbf71", "green2": "#1a7a46", "yellow": "#ffd23f",
}.items()}


def lerp(a, b, t):
    return a + (b - a) * t


def clamp(x, a=0.0, b=1.0):
    return max(a, min(b, x))


def ease_out(t):
    t = clamp(t)
    return 1 - (1 - t) ** 3


def ease_in_out(t):
    t = clamp(t)
    return 0.5 - 0.5 * math.cos(math.pi * t)


def seg(t, a, b):
    """0 before a, 1 after b, linear in between."""
    return clamp((t - a) / (b - a)) if b > a else float(t >= a)


def mix(c1, c2, t):
    return tuple(int(round(lerp(a, b, clamp(t)))) for a, b in zip(c1, c2))


BAYER4 = (np.array([[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]], np.float32) + 0.5) / 16


class Canvas:
    """The logical pixel canvas (RGB, no anti-aliasing anywhere)."""

    def __init__(self, w=W, h=H, bg=(0, 0, 0)):
        self.a = np.empty((h, w, 3), np.uint8)
        self.a[:] = bg
        self.w, self.h = w, h
        yy, xx = np.mgrid[0:h, 0:w]
        self.bayer = BAYER4[yy % 4, xx % 4]

    def rect(self, x0, y0, x1, y1, c):
        x0, y0, x1, y1 = int(max(0, x0)), int(max(0, y0)), int(min(self.w, x1)), int(min(self.h, y1))
        if x1 > x0 and y1 > y0:
            self.a[y0:y1, x0:x1] = c

    def poly(self, pts, c):
        cv2.fillPoly(self.a, [np.round(np.array(pts, np.float32)).astype(np.int32)], c, lineType=cv2.LINE_8)

    def lines(self, pts, c, closed=False, t=1):
        cv2.polylines(self.a, [np.round(np.array(pts, np.float32)).astype(np.int32)], closed, c, t, lineType=cv2.LINE_8)

    def line(self, x0, y0, x1, y1, c, t=1):
        cv2.line(self.a, (int(round(x0)), int(round(y0))), (int(round(x1)), int(round(y1))), c, t, lineType=cv2.LINE_8)

    def circle(self, x, y, r, c, fill=True):
        cv2.circle(self.a, (int(round(x)), int(round(y))), int(round(r)), c, -1 if fill else 1, lineType=cv2.LINE_8)

    def ellipse(self, x, y, rx, ry, c, fill=True, a0=0, a1=360, t=1):
        cv2.ellipse(self.a, (int(round(x)), int(round(y))), (max(0, int(round(rx))), max(0, int(round(ry)))), 0, a0, a1, c,
                    -1 if fill else t, lineType=cv2.LINE_8)

    def px(self, x, y, c):
        x, y = int(x), int(y)
        if 0 <= x < self.w and 0 <= y < self.h:
            self.a[y, x] = c

    def dither(self, mask, c, level):
        """Ordered-dither `level` (0..1, scalar or per-pixel) of colour c over mask: pixel-art transparency."""
        m = mask & (self.bayer < level)
        self.a[m] = c

    def tint(self, mask, c, amount):
        """Real blend (for glows); amount scalar or per-pixel array."""
        amt = (amount if np.isscalar(amount) else amount[mask])
        src = self.a[mask].astype(np.float32)
        self.a[mask] = np.clip(src + (np.array(c, np.float32) - src) * (np.array(amt)[..., None] if not np.isscalar(amt) else amt), 0, 255).astype(np.uint8)

    def blit(self, spr, x, y):
        """Paste an RGBA sprite (alpha 0/255) at integer position."""
        h, w = spr.shape[:2]
        x, y = int(round(x)), int(round(y))
        sx0, sy0 = max(0, -x), max(0, -y)
        dx0, dy0 = max(0, x), max(0, y)
        dx1, dy1 = min(self.w, x + w), min(self.h, y + h)
        if dx1 <= dx0 or dy1 <= dy0:
            return
        sub = spr[sy0:sy0 + (dy1 - dy0), sx0:sx0 + (dx1 - dx0)]
        m = sub[..., 3] > 127
        self.a[dy0:dy1, dx0:dx1][m] = sub[..., :3][m]


class Sprite:
    """An offscreen RGBA canvas drawn with the same primitives, then outlined."""

    def __init__(self, w, h):
        self.c = Canvas(w, h, (0, 0, 0))
        self.mask = np.zeros((h, w), np.uint8)

    def fill(self, draw, c):
        """draw(canvas, colour) on both the colour plane and the mask."""
        draw(self.c, c)
        tmp = Canvas(self.c.w, self.c.h, (0, 0, 0))
        draw(tmp, (255, 255, 255))
        self.mask |= (tmp.a[..., 0] > 0).astype(np.uint8)

    def rgba(self, outline=None):
        a = (self.mask * 255).astype(np.uint8)
        rgb = self.c.a.copy()
        if outline is not None:
            k = np.array([[0, 1, 0], [1, 1, 1], [0, 1, 0]], np.uint8)
            dil = cv2.dilate(self.mask, k)
            ring = (dil > 0) & (self.mask == 0)
            rgb[ring] = outline
            a = np.where(dil > 0, 255, 0).astype(np.uint8)
        return np.dstack([rgb, a])


def upscale(a):
    return np.repeat(np.repeat(a, S, axis=0), S, axis=1)


def zoom_view(a, cx, cy, z):
    """The logical image seen through a camera zoomed z times on (cx, cy): nearest-neighbour, pixels grow."""
    h, w = a.shape[:2]
    vw, vh = w / z, h / z
    x0 = clamp(cx - vw / 2, 0, w - vw)
    y0 = clamp(cy - vh / 2, 0, h - vh)
    xs = np.clip((x0 + (np.arange(w) + 0.5) / z).astype(np.int32), 0, w - 1)
    ys = np.clip((y0 + (np.arange(h) + 0.5) / z).astype(np.int32), 0, h - 1)
    return a[ys][:, xs]


# ───────────────────────────── UI layer (full resolution) ─────────────────────────────

_fonts = {}


def font(name, size):
    k = (name, size)
    if k not in _fonts:
        _fonts[k] = ImageFont.truetype(os.path.join(FONTS, name), size)
    return _fonts[k]


LABEL = ("silkscreen-700.woff", 48)   # 6 px font pixels
SMALL = ("silkscreen-700.woff", 40)   # 5 px font pixels
BIG = ("press-start-2p.woff", 48)     # 6 px font pixels (digits, no accents)
BANNER = ("silkscreen-700.woff", 56)  # 7 px font pixels
TITLE = ("silkscreen-700.woff", 64)   # 8 px font pixels
HUGE = ("press-start-2p.woff", 72)    # 9 px font pixels


class UI:
    def __init__(self):
        self.img = Image.new("RGBA", (FW, FH), (0, 0, 0, 0))
        self.d = ImageDraw.Draw(self.img)
        self.d.fontmode = "1"

    def text(self, x, y, s, f=LABEL, fill=P["white"], outline=P["ink"], anchor="la", unit=None):
        ft = font(*f)
        u = unit or max(1, f[1] // 8)
        if outline is not None:
            for dx in (-u, 0, u):
                for dy in (-u, 0, u):
                    if dx or dy:
                        self.d.text((x + dx, y + dy), s, font=ft, fill=outline + (255,), anchor=anchor)
            self.d.text((x, y + u), s, font=ft, fill=outline + (255,), anchor=anchor)  # drop shadow under
            self.d.text((x + u, y + u), s, font=ft, fill=outline + (255,), anchor=anchor)
        self.d.text((x, y), s, font=ft, fill=tuple(fill) + (255,), anchor=anchor)

    def size(self, s, f=LABEL):
        b = font(*f).getbbox(s)
        return b[2] - b[0], b[3] - b[1]

    def box(self, x0, y0, x1, y1, fill, border=P["ink"], u=6, hi=None):
        """Pixel-art panel: chamfered corners, solid border, optional top highlight."""
        d = self.d
        d.rectangle([x0 + u, y0, x1 - u, y1], fill=border + (255,))
        d.rectangle([x0, y0 + u, x1, y1 - u], fill=border + (255,))
        d.rectangle([x0 + u, y0 + u, x1 - u, y1 - u], fill=tuple(fill) + (255,))
        if hi is not None:
            d.rectangle([x0 + 2 * u, y0 + u, x1 - 2 * u, y0 + 2 * u - 1], fill=tuple(hi) + (255,))

    def label(self, s, tx, ty, lx, ly, progress=1.0, f=LABEL, color=P["white"], dot=True):
        """A label typed in at (lx, ly) (final px, top-left of text), with an L-shaped leader line to the target
        (tx, ty) in logical pixels. progress 0..1 grows the line then types the text."""
        if progress <= 0:
            return
        X, Y = tx * S + S // 2, ty * S + S // 2
        w, h = self.size(s, f)
        lx = int(clamp(lx, 36, FW - 36 - w))
        line_p = clamp(progress / 0.35)
        text_p = clamp((progress - 0.25) / 0.75)
        # leader: from the label's nearest edge, vertical then horizontal to the target
        ax = lx + w // 2 if abs(X - (lx + w // 2)) < w // 2 else (lx - 10 if X < lx else lx + w + 10)
        ay = ly + h + 18 if Y > ly + h else ly - 18
        pts = [(ax, ay), (ax, Y), (X, Y)] if abs(X - ax) > 2 else [(ax, ay), (X, Y)]
        # total path, drawn progressively
        segs = list(zip(pts[:-1], pts[1:]))
        total = sum(abs(b[0] - a[0]) + abs(b[1] - a[1]) for a, b in segs) or 1
        left = total * line_p
        for a, b in segs:
            L = abs(b[0] - a[0]) + abs(b[1] - a[1])
            if left <= 0:
                break
            k = min(1.0, left / L) if L else 1
            e = (a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k)
            for wd, col in ((10, P["ink"]), (4, color)):
                self.d.line([a, e], fill=tuple(col) + (255,), width=wd)
            left -= L
        if dot and line_p >= 1:
            self.d.rectangle([X - 9, Y - 9, X + 9, Y + 9], fill=P["ink"] + (255,))
            self.d.rectangle([X - 5, Y - 5, X + 5, Y + 5], fill=tuple(color) + (255,))
        n = int(round(len(s) * text_p))
        if n:
            self.text(lx, ly, s[:n], f=f, fill=color)

    def banner(self, s, kind, cy, progress=1.0, sub=None):
        """✗ / ✓ callout banner centred at y=cy (final px), popping in."""
        if progress <= 0:
            return
        f = BANNER
        w, h = self.size(s, f)
        icon = 56
        bw, bh = w + icon + 96, h + 60
        sc = 1.0 if progress >= 1 else (0.6 + 0.6 * ease_out(progress / 0.7) if progress < 0.7 else 1.2 - 0.2 * ease_out((progress - 0.7) / 0.3))
        bw2, bh2 = int(bw * sc) // 6 * 6, int(bh * sc) // 6 * 6
        x0, y0 = FW // 2 - bw2 // 2, cy - bh2 // 2
        good = kind == "good"
        fill, dark = (P["green"], P["green2"]) if good else (P["red"], P["red2"])
        self.box(x0 - 6, y0 - 6, x0 + bw2 + 6, y0 + bh2 + 6, P["ink"], P["ink"])
        self.box(x0, y0, x0 + bw2, y0 + bh2, fill, dark, hi=mix(fill, P["white"], 0.35))
        if sc >= 0.95:
            ix, iy = x0 + 30, y0 + bh2 // 2 - icon // 2
            self._icon(ix, iy, icon, good)
            self.text(ix + icon + 30, y0 + bh2 // 2 + 3, s, f=f, anchor="lm")
            if sub:
                self.text(FW // 2, y0 + bh2 + 30, sub, f=SMALL, anchor="mt")

    def _icon(self, x, y, s, good):
        u = s // 9
        d = self.d
        if good:
            cells = [(1, 5), (2, 6), (3, 7), (4, 6), (5, 5), (6, 4), (7, 3), (8, 2), (2, 5), (3, 6), (4, 5), (5, 4), (6, 3), (7, 2)]
        else:
            cells = [(i, i) for i in range(1, 8)] + [(i, 8 - i) for i in range(1, 8)] + [(i + 1, i) for i in range(1, 7)] + [(i + 1, 8 - i) for i in range(1, 7)]
        for cx, cy in cells:
            d.rectangle([x + cx * u - u, y + cy * u - u, x + cx * u + 2 * u - 1, y + cy * u + 2 * u - 1], fill=P["ink"] + (255,))
        for cx, cy in cells:
            d.rectangle([x + cx * u, y + cy * u, x + cx * u + u - 1, y + cy * u + u - 1], fill=P["white"] + (255,))


def logo_plate(path, height=178):
    """The official MedArt logo, unaltered, on a clean pixel-framed light plate (RGBA, ready to paste)."""
    logo = Image.open(path).convert("RGBA")
    bb = logo.getchannel("A").getbbox()
    logo = logo.crop(bb)
    w = int(round(logo.width * height / logo.height))
    logo = logo.resize((w, height), Image.LANCZOS)
    pad, u = 24, 6
    pw, ph = w + 2 * pad, height + 2 * pad
    pw, ph = (pw + u - 1) // u * u, (ph + u - 1) // u * u
    plate = Image.new("RGBA", (pw + 2 * u, ph + 2 * u), (0, 0, 0, 0))
    d = ImageDraw.Draw(plate)
    # shadow, border, face (chamfered pixel corners)
    def chamfer(x0, y0, x1, y1, col):
        d.rectangle([x0 + u, y0, x1 - u, y1], fill=col)
        d.rectangle([x0, y0 + u, x1, y1 - u], fill=col)
    chamfer(u, u, pw + u, ph + u, (0, 0, 0, 110))
    chamfer(0, 0, pw - 1, ph - 1, P["ink"] + (255,))
    chamfer(u, u, pw - 1 - u, ph - 1 - u, (246, 248, 251, 255))
    d.rectangle([2 * u, u, pw - 1 - 2 * u, 2 * u - 1], fill=(255, 255, 255, 255))
    plate.alpha_composite(logo, ((pw - w) // 2, (ph - height) // 2))
    return plate


def finish(logical, ui, plate, plate_y):
    """Upscaled pixel art + UI + logo plate → final RGB frame (numpy)."""
    big = Image.fromarray(upscale(logical), "RGB").convert("RGBA")
    big.alpha_composite(ui.img)
    big.alpha_composite(plate, ((FW - plate.width) // 2, plate_y))
    return np.asarray(big.convert("RGB"))
