"""Scenes 2–6: the skin cross-section story (heat, nociceptors, inflammation, blister, first-aid myths, water,
healing), the spinal reflex, and the recap card. Times are global (seconds from the start of the reel)."""
import math

import numpy as np

from engine import (P, Canvas, Sprite, W, H, S, FW, FH, BIG, SMALL, LABEL, TITLE, clamp, mix, seg, ease_out, ease_in_out)
import skin
from skin import TOP, BX, BR, BASAL_Y

# ───────────────────────────── beat times ─────────────────────────────
T_SKIN = 3.0
T_REFLEX = 6.0
T_BACK = 8.2
T_ICE = 11.0
T_PASTE = 12.8
T_WATER = 14.6
T_HEAL = 17.2
T_RECAP = 20.0
T_END = 23.2


def skin_state(T):
    st = {}
    # heat keeps going down after the contact
    fr = skin.TOP - 4 + (102 - skin.TOP + 4) * ease_out(seg(T, 3.25, 4.9))
    st["front"] = fr
    st["front_now"] = fr
    hg = seg(T, 3.1, 3.4) * (1 - seg(T, 5.0, 5.6))
    trapped = seg(T, 13.5, 13.8) * (1 - seg(T, 14.35, 14.6))          # under the toothpaste
    residual = 0.35 * seg(T, 14.6, 14.7) * (1 - seg(T, 15.0, 16.4))     # cooled by the water
    st["heatglow"] = max(hg, trapped * 0.9, residual)
    if trapped > 0 or residual > 0:
        st["front_now"] = 100
    st["cooling"] = residual > 0
    st["noci"] = seg(T, 5.0, 5.25) * (1 - seg(T, 6.2, 8.6))
    st["pulses"] = [x for x in (seg(T, a, a + 0.55) for a in (5.3, 5.55, 5.8)) if 0 < x < 1]
    st["degran"] = seg(T, 8.35, 9.4)
    vd = seg(T, 8.9, 9.6)
    st["constrict"] = seg(T, 11.35, 11.8) * (1 - seg(T, 12.5, 12.9))
    st["vasodilation"] = vd * (1 - 0.8 * seg(T, 17.2, 19.4))
    st["leak"] = seg(T, 9.4, 10.9) * (1 - seg(T, 17.4, 18.4))
    b = 30 * ease_out(seg(T, 9.7, 10.8))
    b *= 1 - 0.25 * seg(T, 11.35, 11.8) * (1 - seg(T, 12.5, 12.9))       # ice shrinks it a bit
    b *= 1 - ease_in_out(seg(T, 17.8, 19.3))                             # resorbed while healing
    st["blister"] = b
    st["regrow"] = seg(T, 18.0, 19.5)
    st["peel"] = seg(T, 19.3, 19.95)
    # macrophages crawl from the loops to the debris and clean it
    if T >= T_HEAL:
        k = seg(T, 17.3, 18.9)
        macs = []
        for i, (dx, dy) in enumerate(skin.DEBRIS[::3]):
            sx, sy = skin.PAPILLAE[2 + i % 5], skin.SUBPAP_Y
            p = clamp(k * 1.3 - i * 0.08)
            macs.append((sx + (dx - sx) * ease_in_out(p), sy + (dy + 10 - sy) * ease_in_out(p), T * 3 + i))
        st["macros"] = macs if T < 19.6 else []
        eaten = int(len(skin.DEBRIS) * clamp((k - 0.45) / 0.5))
        st["debris"] = skin.DEBRIS[eaten:]
    elif T >= 10.0:
        st["debris"] = skin.DEBRIS
    return st


# ───────────────────────────── props ─────────────────────────────

def ice_sprite():
    sp = Sprite(26, 24)
    sp.fill(lambda c, col: c.rect(0, 2, 26, 24, col), P["ice2"])
    sp.fill(lambda c, col: c.rect(2, 0, 24, 2, col), P["ice2"])
    c = sp.c
    c.rect(2, 2, 24, 22, P["ice"])
    c.rect(3, 3, 9, 5, P["icehi"])
    c.rect(3, 3, 5, 12, P["icehi"])
    c.rect(18, 15, 23, 21, P["ice2"])
    c.line(8, 12, 15, 7, P["icehi"])
    c.line(10, 17, 20, 10, P["frost"])
    return sp.rgba(outline=P["ice3"])


def tube_sprite():
    sp = Sprite(70, 26)
    sp.fill(lambda c, col: c.poly([(14, 2), (64, 0), (68, 13), (64, 25), (14, 23)], col), P["tube"])
    sp.fill(lambda c, col: c.rect(4, 7, 15, 19, col), P["tubecap"])
    sp.fill(lambda c, col: c.rect(0, 10, 5, 16, col), P["tube2"])
    c = sp.c
    c.rect(16, 3, 62, 6, P["white"])
    c.rect(16, 18, 62, 22, P["tube2"])
    c.rect(26, 9, 52, 15, P["pasteb"])
    c.rect(30, 11, 48, 13, P["white"])
    c.rect(62, 2, 66, 24, P["tube2"])
    return sp.rgba(outline=P["ink"])


ICE = ice_sprite()
TUBE = tube_sprite()
GERMS = [(BX - 52 + k * 15, 0) for k in range(8)]


def roof_y(x, lifts):
    return TOP - lifts[int(clamp(x, 0, W - 1))]


def draw_ice(c, T, lifts):
    if not (T_ICE <= T < 12.85):
        return
    t = T - T_ICE
    land = roof_y(BX, lifts) - 23
    if t < 0.35:
        y = -26 + (land + 26) * (t / 0.35) ** 2
    elif t < 0.55:
        y = land - 8 * math.sin(math.pi * (t - 0.35) / 0.2)
    else:
        y = land
    if T > 12.6:                                            # melts away
        k = seg(T, 12.6, 12.85)
        c.blit(ICE[int(k * 22):], BX - 13, y + int(k * 22))
    else:
        c.blit(ICE, BX - 13, y)
    # frost creeping along the roof and into the tissue
    fr = seg(T, 11.35, 11.9) * (1 - seg(T, 12.55, 12.85))
    if fr > 0:
        r = 30 + 60 * fr
        for x in range(int(BX - r), int(BX + r)):
            if 0 <= x < W:
                yy = roof_y(x, lifts)
                for d in range(0, 7):
                    if (x * 7 + d * 3) % 5 < 3 * fr:
                        c.px(x, yy + d, P["frost"] if d < 3 else P["ice"])
        for k in range(9):                                  # crystals
            x = BX - r + k * (2 * r / 8)
            yy = roof_y(x, lifts) - 2
            c.line(x - 2, yy, x + 2, yy, P["icehi"])
            c.line(x, yy - 2, x, yy + 2, P["icehi"])


def draw_paste(c, T, lifts):
    if not (T_PASTE <= T < 14.62):
        return
    t = T - T_PASTE
    # tube slides in from the top right, squeezes
    k = ease_out(seg(t, 0.0, 0.3))
    out = seg(T, 14.35, 14.62)
    tx = 300 - 140 * k + 200 * out
    ty = 8 - 2 * math.sin(min(1, seg(t, 0.35, 0.8)) * math.pi * 3)
    c.blit(TUBE, tx, ty)
    nozzle = (tx + 1, ty + 13)
    cover = seg(t, 0.35, 0.95) * (1 - out)
    # ribbon falling from the nozzle
    if 0.3 < t < 1.0 and out == 0:
        for y in range(int(nozzle[1]), int(roof_y(nozzle[0], lifts))):
            c.rect(nozzle[0] - 3, y, nozzle[0] + 3, y + 1, P["paste"] if (y // 3) % 3 else P["pasteb"])
    if cover > 0:
        x0, x1 = BX + BR - 2 * BR * cover, BX + BR
        for x in range(int(max(0, x0)), int(min(W, x1))):
            yy = roof_y(x, lifts)
            c.rect(x, yy - 7, x + 1, yy, P["paste"])
            c.px(x, yy - 7, P["paste2"])
            if (x // 4) % 3 == 0:
                c.rect(x, yy - 5, x + 1, yy - 3, P["pasteb"])
    # germs multiplying in the paste
    g = seg(T, 13.75, 14.3) * (1 - out)
    for i, (gx, _) in enumerate(GERMS):
        if g * len(GERMS) > i:
            yy = roof_y(gx, lifts) - 3 + (i % 2)
            wob = int(math.sin(T * 9 + i) * 1.2)
            c.rect(gx - 2 + wob, yy - 2, gx + 3 + wob, yy + 2, P["germ2"])
            c.rect(gx - 1 + wob, yy - 1, gx + 2 + wob, yy + 1, P["germ"])
            c.px(gx + 3 + wob, yy - 3, P["germ2"])


def draw_water(c, T, lifts):
    if not (T_WATER <= T < 17.25):
        return
    on = seg(T, T_WATER, T_WATER + 0.25) * (1 - seg(T, 16.9, 17.25))
    if on <= 0:
        return
    w = int(70 * on)
    x0 = BX - w // 2
    for x in range(x0, x0 + w):                              # the stream
        yb = roof_y(x, lifts)
        for y in range(0, yb - 1):
            v = (y + int(T * 160) + (x * 7) % 11) % 14
            col = P["water"] if v < 9 else (P["water3"] if v < 12 else P["waterhi"])
            c.a[y, x] = col if (x - x0) not in (0, w - 1) else P["water2"]
    for k in range(26):                                      # splashes and a water film on the skin
        ph = (T * 2.3 + k * 0.137) % 1
        side = -1 if k % 2 else 1
        x = BX + side * (w // 2 + 6 + 60 * ph)
        yb = roof_y(x, lifts)
        y = yb - 3 - 22 * math.sin(math.pi * ph)
        c.rect(x, y, x + 2, y + 2, P["waterhi"] if k % 3 == 0 else P["water3"])
    for x in range(max(0, BX - BR - 20), min(W, BX + BR + 20)):
        yy = roof_y(x, lifts)
        c.rect(x, yy - 2, x + 1, yy, P["water3"])
    # steam: the heat leaves
    st = seg(T, 14.8, 16.4)
    for k in range(10):
        ph = (T * 0.8 + k * 0.1) % 1
        if st <= 0 or ph > 0.9:
            continue
        x = BX - 70 + k * 15 + 3 * math.sin(T * 4 + k)
        y = roof_y(x, lifts) - 6 - 48 * ph
        if not (x0 - 2 <= x <= x0 + w + 2):
            c.rect(x, y, x + 3, y + 2, mix(P["air"], P["steam"], 0.8 * (1 - ph)))


# ───────────────────────────── the skin scenes ─────────────────────────────

def camera_zoom(T):
    """Pixel-perfect x2 push on the blister for the first-aid beats."""
    return 1 + ease_in_out(seg(T, 10.95, 11.25)) * (1 - ease_in_out(seg(T, 17.0, 17.3)))


def skin_scene(c, T, ui):
    st = skin_state(T)
    lifts = skin.draw_skin(c, T, st)
    draw_ice(c, T, lifts)
    draw_paste(c, T, lifts)
    draw_water(c, T, lifts)

    def L(s, tx, ty, lx, ly, a, b, f=LABEL, color=P["white"]):
        if a <= T < b:
            ui.label(s, tx, ty, lx, ly, progress=seg(T, a, a + 0.35), f=f, color=color)

    # the layers, then the heat
    L("ÉPIDERME", 236, 84, 610, 176, 3.3, 5.0)
    L("DERME", 246, 196, 650, 690, 3.55, 5.0)
    L("HYPODERME", 230, 372, 540, 1330, 3.8, 5.0)
    L("CHALEUR", 96, 84, 80, 176, 4.15, 5.0, color=P["hot2"])
    L("NOCICEPTEURS", 168, int(skin.dej(168) - 8), 400, 176, 5.05, 6.0, color=P["nervehi"])
    L("HISTAMINE", 150, 236, 170, 1330, 8.4, 9.35, color=P["gran"])
    L("VASODILATATION", 110, 130, 150, 1330, 9.35, 10.2, color=P["rbc"])
    L("PHLYCTÈNE", 172, 84, 560, 1330, 10.15, 10.95, color=P["plasma"])
    if 10.4 <= T < 10.95:
        ui.text(540, 1428, "= BRÛLURE DU 2e DEGRÉ"[: int(21 * seg(T, 10.4, 10.7))], f=SMALL, fill=P["yellow"], anchor="mt")
    L("MACROPHAGES", int(st["macros"][0][0]) if st.get("macros") else 100, int(st["macros"][0][1]) if st.get("macros") else 150, 140, 1330, 17.5, 18.5, color=P["mac"])
    L("NOUVELLES CELLULES", 200, 96, 150, 1330, 18.5, 19.4, color=P["newcell"])

    # first-aid myths and the right move
    ui.banner("PAS DE GLACE", "bad", 1330, progress=seg(T, 11.55, 11.85)) if 11.55 <= T < 12.8 else None
    if 11.85 <= T < 12.8:
        ui.text(540, 1428, "LE FROID EXTRÊME AGGRAVE LA LÉSION"[: int(34 * seg(T, 11.85, 12.3))], f=SMALL, anchor="mt")
    ui.banner("PAS DE DENTIFRICE", "bad", 1330, progress=seg(T, 13.6, 13.9)) if 13.6 <= T < 14.6 else None
    if 13.9 <= T < 14.6:
        ui.text(540, 1428, "IL PIÈGE LA CHALEUR + MICROBES"[: int(30 * seg(T, 13.9, 14.3))], f=SMALL, anchor="mt")
    if 15.05 <= T < 17.2:
        ui.banner("EAU FRAÎCHE", "good", 1330, progress=seg(T, 15.05, 15.35))
        if T >= 15.35:
            ui.text(540, 1428, "SOUS LE ROBINET, PAS GLACÉE"[: int(27 * seg(T, 15.35, 15.75))], f=SMALL, anchor="mt")
    if 14.9 <= T < 17.2:                                   # timer to 20 minutes
        m = int(20 * ease_in_out(seg(T, 15.0, 16.6)))
        ui.text(70, 150, f"{m:02d}:00", f=BIG, fill=P["water3"])
        ui.text(70, 214, "MINUTES", f=SMALL, fill=P["waterhi"])
    if 17.3 <= T < T_RECAP:                                # healing day counter
        days = [1, 3, 7, 14][min(3, int(seg(T, 17.3, 19.4) * 4))]
        ui.text(70, 150, f"J+{days}", f=BIG, fill=P["newcell"])
    if 19.45 <= T < T_RECAP:
        ui.banner("CICATRISATION", "good", 1330, progress=seg(T, 19.45, 19.75))
        if T >= 19.7:
            ui.text(540, 1428, "EN 1 À 3 SEMAINES, SANS CICATRICE", f=SMALL, anchor="mt")
    return {}


# ───────────────────────────── spinal reflex ─────────────────────────────

CORD = (150, 226)
DRG = (84, 186)
BRAIN = (150, 62)
MUSCLE = (100, 334)
TIP = (14, 160)
AFF = [(26, 164), (56, 172), (DRG[0] - 10, DRG[1] - 2), (DRG[0] + 12, DRG[1] + 4), (112, 196), (124, 194)]
INTER = [(126, 200), (134, 222), (128, 238)]
EFF = [(124, 242), (116, 262), (104, 286), (MUSCLE[0] + 4, MUSCLE[1] - 18)]
ASC = [(126, 196), (150, 210), (176, 204), (180, 160), (174, 120), (156, 100)]


def butterfly(cx, cy):
    rel = [(-4, -4), (-10, -16), (-20, -30), (-26, -34), (-24, -26), (-18, -12), (-24, 0), (-34, 10), (-36, 20),
           (-26, 25), (-14, 16), (-4, 6), (4, 6), (14, 16), (26, 25), (36, 20), (34, 10), (24, 0), (18, -12),
           (24, -26), (26, -34), (20, -30), (10, -16), (4, -4)]
    return [(cx + x, cy + y) for (x, y) in rel]


def brain(c, x, y, flash):
    col, col2, col3 = P["epi"], P["epi3"], P["epihi"]
    if flash > 0:
        col, col2 = mix(P["epi"], P["red"], flash), P["red2"]
    c.ellipse(x + 16, y + 20, 15, 9, col2)                  # cerebellum
    c.ellipse(x + 16, y + 20, 13, 7, mix(col, col2, 0.35))
    for k in range(-2, 3):
        c.line(x + 6, y + 20 + k * 3, x + 27, y + 20 + k * 3, col2)
    c.poly([(x - 2, y + 22), (x + 6, y + 22), (x + 6, y + 40), (x, y + 40)], col2)   # brainstem
    c.poly([(x - 1, y + 22), (x + 5, y + 22), (x + 5, y + 39), (x + 1, y + 39)], col)
    c.ellipse(x - 4, y + 2, 38, 24, col2)                    # cerebrum
    c.ellipse(x - 4, y + 2, 36, 22, col)
    c.ellipse(x - 12, y - 8, 20, 10, col3)                   # light on top
    c.ellipse(x - 4, y + 2, 36, 22, col, fill=False)
    for k, (gx, gy) in enumerate(((-30, -6), (-18, -14), (-4, -16), (10, -12), (22, -4), (-26, 8), (-12, 4), (4, 2), (18, 10), (-16, 16), (2, 14))):
        c.lines([(x + gx - 5, y + gy), (x + gx - 2, y + gy - 3), (x + gx + 2, y + gy + 1), (x + gx + 5, y + gy - 2)], col2)
    c.lines([(x - 30, y + 12), (x - 10, y + 6), (x + 12, y + 12)], col2)   # lateral sulcus


def muscle(c, x, y, k):
    """Biceps-like belly; k = contraction 0..1 (shorter, thicker)."""
    L = 60 - 16 * k
    T_ = 14 + 8 * k
    c.rect(x - 92, y - 2, x + 92, y + 3, P["cord2"])          # tendons
    c.rect(x - 92, y - 1, x + 92, y + 2, P["cord"])
    c.ellipse(x, y, L + 1, T_ + 1, P["muscle2"])
    c.ellipse(x, y, L, T_, P["muscle"])
    for j in range(-2, 3):
        c.line(x - L + 12, y + j * 5, x + L - 12, y + j * 5, P["muscle2"] if j % 2 else P["musclehi"])
    c.ellipse(x - L // 3, y - T_ + 4, L // 3, 2, P["musclehi"])


def path_draw(c, pts, col, t=2):
    c.lines(pts, P["nerve2"], t=t + 2)
    c.lines(pts, col, t=t)


def reflex_scene(c, t, ui):
    T = T_REFLEX + t
    c.a[:] = P["night"]
    for x in range(0, W, 15):
        c.a[:, x] = P["night2"]
    for y in range(0, H, 15):
        c.a[y, :] = P["night2"]
    contract = seg(T, 7.0, 7.12) * (1 - 0.3 * seg(T, 7.6, 8.1))
    # the burnt fingertip (left), jerked back when the muscle contracts
    jx = -int(10 * ease_out(seg(T, 7.05, 7.2)))
    fx, fy = TIP[0] + jx, TIP[1]
    c.ellipse(fx, fy + 4, 22, 12, P["skinline"])
    c.ellipse(fx, fy + 4, 21, 11, P["skin"])
    c.ellipse(fx + 4, fy, 12, 4, P["skinhi"])
    c.ellipse(fx + 10, fy + 6, 5, 4, P["burn"])
    c.px(fx + 9, fy + 5, P["burn2"])
    if 7.05 <= T < 7.5:
        for k in range(3):
            c.line(fx + 26, fy - 4 + k * 7, fx + 26 + 12 * (1 - seg(T, 7.05, 7.5)), fy - 4 + k * 7, P["steelhi"])
    # spinal cord
    cx, cy = CORD
    c.ellipse(cx, cy, 58, 44, P["cord2"])
    c.ellipse(cx, cy, 56, 42, P["cord"])
    gm = butterfly(cx, cy)
    c.poly(gm, P["gray2"])
    c.poly([(x + (cx - x) * 0.1, y + (cy - y) * 0.1) for (x, y) in gm], P["gray"])
    c.circle(cx, cy, 2, P["ink"])
    c.line(cx, cy + 30, cx, cy + 42, P["cord2"])            # anterior fissure
    # brain, muscle
    flash = seg(T, 7.85, 8.0) * (1 - seg(T, 8.15, 8.25))
    brain(c, BRAIN[0], BRAIN[1], flash)
    muscle(c, MUSCLE[0], MUSCLE[1], contract)
    # pathways
    act = lambda a, b: mix(P["nerve"], P["nervehi"], seg(T, a, b))
    path_draw(c, AFF, act(6.05, 6.5))
    c.ellipse(DRG[0], DRG[1], 13, 9, P["nerve2"])
    c.ellipse(DRG[0], DRG[1], 11, 7, P["nerve"])
    c.rect(DRG[0] - 2, DRG[1] - 2, DRG[0] + 3, DRG[1] + 3, P["nervehi"])
    path_draw(c, INTER, act(6.5, 6.7), t=1)
    path_draw(c, EFF, act(6.7, 7.0))
    c.poly([(118, 236), (128, 234), (126, 246), (118, 246)], P["nervehi"])    # motor neuron
    path_draw(c, ASC, act(6.6, 7.9), t=1)

    def pulse(pts, a, b, r=3):
        if a <= T < b:
            x, y = skin.along(pts, (T - a) / (b - a))
            c.rect(x - r, y - r, x + r + 1, y + r + 1, P["white"])
    pulse(AFF, 6.05, 6.5)
    pulse(INTER, 6.5, 6.7, 2)
    pulse(EFF, 6.7, 7.0)
    pulse(ASC, 6.65, 7.9, 2)
    if 7.0 <= T < 7.5:                                        # contraction burst
        k = seg(T, 7.0, 7.5)
        for a in range(0, 360, 30):
            r = 24 + 40 * k
            c.rect(MUSCLE[0] + r * math.cos(math.radians(a)) * 1.5, MUSCLE[1] + r * math.sin(math.radians(a)) * 0.6,
                   MUSCLE[0] + r * math.cos(math.radians(a)) * 1.5 + 2, MUSCLE[1] + r * math.sin(math.radians(a)) * 0.6 + 2, P["yellow"])
    if T >= 7.85:                                             # pain lightning around the brain
        for k, (dx, dy) in enumerate(((-50, -10), (40, -18), (-48, 16), (46, 10))):
            if int(T * 10 + k) % 2 == 0:
                x, y = BRAIN[0] + dx, BRAIN[1] + dy
                c.lines([(x, y - 7), (x + 4, y - 1), (x - 2, y + 1), (x + 2, y + 8)], P["yellow"], t=2)

    def L(s, tx, ty, lx, ly, a, b, color=P["white"], f=LABEL):
        if a <= T < b:
            ui.label(s, tx, ty, lx, ly, progress=seg(T, a, a + 0.3), color=color, f=f)
    L("MOELLE ÉPINIÈRE", 206, 226, 520, 690, 6.1, T_BACK)
    L("RÉFLEXE : 0,1 S", 160, 334, 420, 1150, 7.0, T_BACK, color=P["yellow"])
    L("DOULEUR", 186, 60, 640, 150, 7.9, T_BACK, color=P["red"])
    if 6.25 <= T < T_BACK:
        full = "TA MAIN RECULE AVANT MÊME|QUE TU SENTES LA DOULEUR"
        txt = full[:int(round(len(full) * seg(T, 6.25, 6.9)))]
        for i, line in enumerate(txt.split("|")):
            ui.text(540, 1418 + i * 58, line, f=SMALL, anchor="mt")
    return {}


# ───────────────────────────── recap card ─────────────────────────────

RULES = [("good", "EAU FRAÎCHE 20 MIN"), ("bad", "GLACE"), ("bad", "DENTIFRICE, BEURRE"), ("bad", "PERCER LA CLOQUE")]


def recap(c, T, ui):
    k = seg(T, T_RECAP, T_RECAP + 0.25)
    if k <= 0:
        return
    a = c.a.astype(np.float32)
    c.a[:] = (a * (1 - 0.55 * k)).astype(np.uint8)
    if k < 1:
        return
    x0, y0, x1, y1 = 84, 330, FW - 84, 1290
    ui.box(x0 - 6, y0 - 6, x1 + 6, y1 + 6, P["ink"], P["ink"])
    ui.box(x0, y0, x1, y1, P["night2"], P["yellow"], hi=None)
    ui.text(FW // 2, y0 + 80, "LES BONS RÉFLEXES", f=TITLE, fill=P["yellow"], anchor="mm", unit=8)
    for i, (kind, s) in enumerate(RULES):
        p = seg(T, T_RECAP + 0.35 + i * 0.32, T_RECAP + 0.5 + i * 0.32)
        if p <= 0:
            continue
        y = y0 + 190 + i * 150
        ui._icon(x0 + 60, y - 27, 54, kind == "good") if p > 0 else None
        col = P["green"] if kind == "good" else P["red"]
        ui.box(x0 + 48, y - 40, x0 + 126, y + 38, col, P["ink"])
        ui._icon(x0 + 60, y - 27, 54, kind == "good")
        ui.text(x0 + 160, y, s, f=LABEL, anchor="lm")
    if T >= T_RECAP + 1.55:
        ui.text(FW // 2, y1 + 70, "BRÛLURE ÉTENDUE, PROFONDE", f=SMALL, anchor="mt", fill=P["yellow"])
        ui.text(FW // 2, y1 + 128, "OU AU VISAGE : CONSULTE UN MÉDECIN", f=SMALL, anchor="mt", fill=P["yellow"])
