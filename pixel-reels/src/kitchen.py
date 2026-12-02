"""Scene 1 — the kitchen: a pan on the flame, a hand touches its rim, jerks back; focus brackets, zoom into the burn."""
import math

import numpy as np

from engine import P, Canvas, Sprite, W, H, ease_out, ease_in_out, seg, clamp, mix, zoom_view

RNG = np.random.default_rng(7)
TOUCH = (174, 262)          # fingertip on the pan's rim
REST = (214, 236)           # fingertip after the reflex


def build_hand():
    """Side view of a right hand reaching left (index tip at the sprite's left edge), with sleeve."""
    sp = Sprite(134, 46)
    poly = lambda pts: (lambda cv, c: cv.poly(pts, c))
    # back fingers first (darker), then palm, index, thumb on top
    sp.fill(poly([(12, 31), (14, 30), (26, 30), (40, 30), (40, 36), (26, 37), (15, 37), (12, 35)]), P["skin3"])
    sp.fill(poly([(6, 25), (8, 23), (16, 23), (26, 22), (38, 22), (38, 30), (26, 30), (16, 30), (9, 30), (6, 28)]), P["skin2"])
    sp.fill(poly([(34, 10), (48, 8), (62, 9), (74, 12), (74, 36), (62, 38), (48, 38), (38, 37), (36, 30), (36, 13)]), P["skin"])
    sp.fill(poly([(72, 12), (98, 14), (98, 34), (72, 36)]), P["skin"])
    sp.fill(poly([(1, 19), (3, 17), (8, 15), (16, 14), (26, 13), (36, 13), (36, 21), (26, 21), (16, 22), (8, 23), (3, 23), (1, 21)]), P["skin"])
    sp.fill(poly([(18, 11), (21, 9), (30, 8), (42, 9), (50, 12), (47, 15), (36, 14), (26, 14), (20, 14)]), P["skin"])
    sp.fill(poly([(96, 10), (134, 8), (134, 42), (96, 40)]), P["sleeve"])
    c = sp.c
    # shading
    c.lines([(3, 22), (8, 22), (16, 21), (26, 20), (35, 20)], P["skin2"])            # index underside
    c.lines([(4, 17), (8, 16), (16, 15), (26, 14), (35, 14)], P["skinhi"])           # index top light
    c.lines([(21, 10), (30, 9), (42, 10), (48, 12)], P["skinhi"])                    # thumb light
    c.lines([(22, 13), (34, 13), (46, 14)], P["skin2"])                              # thumb shadow
    c.rect(38, 33, 74, 37, P["skin2"])                                               # palm underside
    c.rect(72, 31, 98, 34, P["skin2"])
    c.lines([(48, 9), (62, 10), (73, 13)], P["skinhi"])
    c.line(16, 15, 16, 20, P["skin3"])                                               # knuckle creases
    c.line(27, 14, 27, 19, P["skin3"])
    c.line(17, 24, 17, 28, P["skin3"])
    c.rect(2, 16, 6, 18, P["nail"])                                                  # nail
    c.rect(96, 10, 101, 41, P["cuff"])                                               # shirt cuff
    c.rect(101, 9, 134, 13, P["sleevehi"])
    c.rect(101, 36, 134, 42, P["sleeve2"])
    c.line(118, 14, 116, 36, P["sleeve2"])
    return sp.rgba(outline=P["skinline"])


HAND = build_hand()


def tiles(c, t, glow):
    c.rect(0, 0, W, 300, P["grout"])
    for r, y in enumerate(range(-4, 300, 20)):
        off = (r % 2) * 10
        for x in range(-off, W, 20):
            col = P["tile"] if (x // 20 + r) % 3 else P["tile2"]
            c.rect(x + 1, y + 1, x + 20, y + 20, col)
            c.rect(x + 1, y + 1, x + 20, y + 2, P["tilehi"])
    # warm light of the flames on the wall (dithered, flickers)
    yy, xx = np.mgrid[0:300, 0:W]
    d = np.hypot((xx - 104) / 1.4, yy - 300)
    lvl = np.clip(1 - d / 150, 0, 1) * glow
    amt = (np.floor(lvl * 4) / 4) * (0.30 + 0.03 * math.sin(t * 23))    # 4 light bands, pixel-art style
    sub = c.a[:300].astype(np.float32)
    c.a[:300] = np.clip(sub + (np.array(P["forange"], np.float32) - sub) * amt[..., None], 0, 255).astype(np.uint8)
    # shelf with jars (right wall)
    c.rect(176, 118, 262, 122, P["steel2"])
    c.rect(176, 122, 262, 124, P["steel4"])
    for jx, jh, col in ((184, 18, "#c9a227"), (202, 24, "#b5452e"), (222, 14, "#5f9e6e"), (240, 20, "#d9d2c3")):
        jc = tuple(int(col[i:i + 2], 16) for i in (1, 3, 5))
        c.rect(jx, 118 - jh, jx + 14, 118, jc)
        c.rect(jx + 1, 118 - jh - 3, jx + 13, 118 - jh, P["steel"])
        c.rect(jx + 2, 118 - jh + 2, jx + 4, 116, mix(jc, P["white"], 0.4))


def stove(c):
    c.rect(0, 300, W, 307, P["steel"])
    c.rect(0, 300, W, 301, P["steelhi"])
    c.rect(0, 306, W, 307, P["steel2"])
    c.rect(0, 307, W, H, P["steel3"])
    for x in (40, 80, 120, 200, 240):
        c.circle(x, 324, 7, P["knob"])
        c.circle(x - 2, 322, 2, P["steel2"])
        c.rect(x - 1, 317, x + 1, 321, P["steel"])
    c.rect(18, 344, W - 18, 470, P["steel2"])
    c.rect(24, 352, W - 24, 462, P["glass"])
    for k in range(4):
        c.line(40 + k * 6, 452, 80 + k * 6, 360, P["glasshi"])
    c.rect(30, 340, W - 30, 345, P["steelhi"])


def flames(c, t):
    # grate
    c.rect(36, 296, 172, 300, P["steel4"])
    for x in range(40, 172, 18):
        c.rect(x, 292, x + 3, 300, P["steel4"])
    for i, x in enumerate(range(42, 170, 5)):
        h = 6 + 4 * math.sin(t * 19 + i * 1.7) + 2 * math.sin(t * 31 + i * 0.6)
        h = max(3, h)
        c.poly([(x - 2, 297), (x + 2, 297), (x + 0.5, 297 - h)], P["fblue"])
        c.poly([(x - 1, 297), (x + 1, 297), (x, 297 - h * 0.55)], P["fblue2"])
        if (i + int(t * 12)) % 5 == 0:
            c.px(x, 296 - h, P["forange"])


def pan(c, t, heat):
    cx = 104
    # handle (left)
    c.poly([(0, 251), (38, 259), (38, 268), (0, 261)], P["pan3"])
    c.line(0, 252, 37, 260, P["pan2"])
    c.circle(40, 264, 2, P["panrim"])
    # wall
    c.poly([(36, 266), (48, 292), (160, 292), (172, 266)], P["pan"])
    c.ellipse(cx, 292, 56, 6, P["pan3"], a0=0, a1=180)
    c.poly([(36, 266), (48, 292), (66, 292), (58, 266)], P["pan3"])
    c.lines([(140, 269), (136, 290)], P["pan2"], t=2)
    c.lines([(146, 269), (142, 290)], P["panrim"])
    # glowing hot wall (dithered)
    if heat > 0:
        m = np.zeros(c.a.shape[:2], bool)
        m[266:292, 36:172] = True
        cc = Canvas()
        cc.poly([(36, 266), (48, 292), (160, 292), (172, 266)], (255, 255, 255))
        m &= cc.a[..., 0] > 0
        yy = np.broadcast_to(np.arange(H)[:, None], m.shape)
        c.tint(m & (yy < 272), P["hot"], 0.55 * heat)
        c.tint(m & (yy >= 272) & (yy < 280), P["hot"], 0.28 * heat)
    # rim + inside (oil)
    c.ellipse(cx, 266, 68, 10, P["panrim"])
    c.ellipse(cx, 266, 65, 8, P["pan3"])
    c.ellipse(cx, 267, 62, 6, P["oil"])
    c.ellipse(cx - 8, 266, 40, 3, P["oil2"])
    for k in range(9):  # bubbles appear and pop
        ph = (t * 3 + k * 0.37) % 1
        bx = cx - 50 + (k * 37) % 100
        by = 265 + (k * 13) % 4
        r = 1 if ph < 0.6 else 2
        if ph < 0.85:
            c.circle(bx, by, r, P["oilhi"], fill=False)
    c.ellipse(cx, 266, 68, 10, P["panrimhi"], fill=False, a0=10, a1=170)
    c.ellipse(cx, 266, 68, 10, P["panrim"], fill=False, a0=180, a1=360)
    # oil droplets jumping
    for k in range(6):
        ph = (t * 1.7 + k * 0.29) % 1
        x = cx - 40 + k * 16 + math.sin(k * 3) * 4
        y = 262 - 18 * math.sin(math.pi * ph)
        c.px(x, y, P["oilhi"])


def shimmer(c, t):
    for i, x0 in enumerate((62, 92, 122, 150)):
        ph = (t * 0.9 + i * 0.27) % 1                     # each wave rises and fades
        y1 = 252 - 40 * ph
        pts = [(x0 + 2.5 * math.sin(y / 6 + t * 6 + i), y) for y in range(int(y1 - 22), int(y1))]
        col = mix(P["tile2"], P["fyellow"], 0.55 * (1 - ph))
        for (x, y) in pts:
            c.px(x, y, col)


def kitchen(c, t, ui):
    """t: scene time (0..3). Returns nothing; draws into c and ui."""
    tiles(c, t, 1.0)
    stove(c)
    flames(c, t)
    pan(c, t, heat=0.7 + 0.3 * math.sin(t * 4))
    shimmer(c, t)

    # hand path
    if t < 1.2:
        k = ease_out(seg(t, 0.45, 1.2))
        tip = (300 + (TOUCH[0] + 1 - 300) * k, 250 + (TOUCH[1] - 250) * k)
    elif t < 1.4:
        tip = (TOUCH[0] + 1, TOUCH[1])
    elif t < 1.62:
        k = ease_out(seg(t, 1.4, 1.62))
        tip = (TOUCH[0] + 1 + (REST[0] - TOUCH[0] - 1) * k, TOUCH[1] + (REST[1] - TOUCH[1]) * k)
    else:
        tip = (REST[0] + round(math.sin(t * 47)), REST[1] + round(math.sin(t * 61) * 0.8))
    tx, ty = tip
    c.blit(HAND, tx - 1, ty - 19)

    # burn on the fingertip (after contact)
    burnt = seg(t, 1.25, 1.7)
    if burnt > 0:
        bx, by = int(round(tx)), int(round(ty))
        for (dx, dy) in [(1, 0), (2, -1), (2, 0), (2, 1), (3, -2), (3, -1), (3, 0), (3, 1), (4, -2), (4, -1), (4, 0), (4, 1), (5, -1), (5, 0), (5, 1), (6, 0), (6, 1), (7, 1)]:
            if RNG.random() < burnt + 0.3:
                c.px(bx + dx, by + dy, P["burn"] if (dx + dy) % 3 else P["burn2"])
        if t > 1.7:
            c.px(bx + 3, by - 1, P["skinhi"])

    # contact: flash and sparks
    if 1.2 <= t < 1.55:
        k = seg(t, 1.2, 1.55)
        x0, y0 = TOUCH[0] + 1, TOUCH[1]
        r = 4 + 16 * k
        for a in range(0, 360, 30):
            ang = math.radians(a + 15 * (a // 30 % 2))
            for s in range(int(r * 0.4), int(r)):
                if (s + a) % 3 == 0:
                    c.px(x0 + s * math.cos(ang), y0 + s * math.sin(ang), P["hotwhite"] if s < r * 0.7 else P["hot2"])
        if k < 0.3:
            c.circle(x0, y0, 5 - 10 * k, P["hotwhite"])
    # motion lines during the jerk back
    if 1.4 <= t < 1.75:
        for k, y in enumerate((ty - 8, ty, ty + 8, ty + 14)):
            L = 18 * (1 - seg(t, 1.4, 1.75))
            c.line(tx - 6 - L, y, tx - 6, y, P["steelhi"] if k % 2 else P["steam"])
    # steam puff from the burn
    if t > 1.3:
        for k in range(5):
            ph = (t - 1.3) * 0.9 + k * 0.2
            if ph < 1.3:
                c.circle(TOUCH[0] + 2 + math.sin(ph * 6 + k) * 4, TOUCH[1] - 6 - ph * 30, 2 + ph * 3, P["steam"], fill=False)

    # UI
    if t < 2.3:
        n = len("BRÛLURE")                 # on screen from the first frame (cover + autoplay)
        from engine import HUGE, SMALL, BIG
        ui.text(540, 200, "BRÛLURE"[:n], f=("silkscreen-700.woff", 96), fill=P["yellow"], anchor="mm", unit=12)
        sub = "QUE SE PASSE-T-IL DANS TA PEAU ?"
        m = int(round(len(sub) * seg(t, 0.0, 0.5)))
        ui.text(540, 292, sub[:m], f=SMALL, anchor="mm")
        ui.label("200°C", 52, 280, 70, 800, progress=seg(t, 0.55, 1.0), f=BIG)
    if 1.25 <= t < 2.2:
        from engine import BIG
        k = seg(t, 1.25, 1.35)
        ui.text(760, 880, "TSSS!", f=BIG, fill=P["hot2"], anchor="mm") if k > 0 else None

    # focus brackets, then the dive into the burn
    focus = (REST[0] + 4, REST[1] + 1)
    z = 1.0
    if t >= 2.45:
        z = 1 + 30 * ease_in_out(seg(t, 2.45, 3.0)) ** 2
    if z > 1:
        c.a[:] = zoom_view(c.a, focus[0], focus[1], z)
    if 2.05 <= t < 2.45:
        blink = int((t - 2.05) * 10) % 2 == 0 or t > 2.3
        if blink:
            bx, by, s = focus[0], focus[1], 14
            for sx in (-1, 1):
                for sy in (-1, 1):
                    x, y = bx + sx * s, by + sy * s
                    c.rect(min(x, x - sx * 6), y, max(x, x - sx * 6) + 1, y + 1, P["white"])
                    c.rect(x, min(y, y - sy * 6), x + 1, max(y, y - sy * 6) + 1, P["white"])
    return {"shake": 2 if 1.2 <= t < 1.33 else 0}
