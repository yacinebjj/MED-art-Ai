"""The skin cross-section (fingertip pad): epidermis (granular, spinous, basal layers), dermis with nerves, capillary
loops, follicle and sweat gland, deep vascular plexus and fat. Static tissue is drawn once; each frame adds what the
story changes: heat and damage (centred on the contact zone), nerve pulses, histamine, vasodilation, plasma and the
blister, ice and frost, toothpaste, water, macrophages, regrowth and peeling."""
import math

import numpy as np

from engine import P, Canvas, W, H, clamp, mix

TOP = 64            # skin surface (stratum corneum top)
SC = 5              # stratum corneum
ROWS_Y = [(70, 5), (76, 7), (84, 7)]   # granular, spinous x2 (y0, h)
BASAL_Y = 92
EPI_BOT = 104       # mean dermo-epidermal junction
PAP_A, PAP_P = 5, 30
SUBPAP_Y = 130      # subpapillary plexus
DERM_BOT = 298
FAT_TOP = 322
BX, BR = 135, 70    # burn / blister centre and half-width


def dej(x):
    return EPI_BOT + PAP_A * math.sin(2 * math.pi * x / PAP_P + 0.6)


def heat_profile(x):
    """1 in the contact zone, falling to 0 at its edges."""
    d = abs(x - BX)
    if d < BR - 8:
        return 1.0
    if d > BR + 22:
        return 0.0
    return 0.5 + 0.5 * math.cos(math.pi * (d - (BR - 8)) / 30)


rng = np.random.default_rng(11)


def wavy(x0, y0, y1, amp, seed, step=3):
    r = np.random.default_rng(seed)
    ph = r.uniform(0, 6)
    return [(x0 + amp * math.sin(y / 13 + ph) + 1.5 * math.sin(y / 5 + ph * 2), y) for y in range(int(y0), int(y1) + 1, step)]


# nerves: trunk along the bottom of the dermis, four branches rising to free endings in the epidermis
TRUNK_Y = 282
BRANCH_X = [52, 110, 168, 222]


def branch(bx, seed):
    yend = dej(bx) - 8
    pts = wavy(bx, yend + 6, TRUNK_Y, 4, seed)
    return [(bx + 2, yend), (pts[0][0], pts[0][1])] + pts[1:]


BRANCHES = [branch(b, 20 + i) for i, b in enumerate(BRANCH_X)]
TRUNK = [(x, TRUNK_Y + 2.5 * math.sin(x / 21)) for x in range(236, -1, -4)]


def nerve_path(i):
    """From the ending of branch i to the left edge (where the nerve leaves for the spinal cord)."""
    b = BRANCHES[i]
    end = b[-1]
    trunk = [p for p in TRUNK if p[0] <= end[0]]
    return b + trunk


NERVES = [nerve_path(i) for i in range(len(BRANCH_X))]


def along(pts, s):
    d = [0.0]
    for a, b in zip(pts[:-1], pts[1:]):
        d.append(d[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
    L = d[-1] * clamp(s)
    for i in range(len(pts) - 1):
        if d[i + 1] >= L:
            k = (L - d[i]) / max(1e-6, d[i + 1] - d[i])
            return pts[i][0] + (pts[i + 1][0] - pts[i][0]) * k, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * k
    return pts[-1]


# capillary loops: in each papilla (where the junction rises)
PAPILLAE = [int(round((1.5 * math.pi - 0.6) / (2 * math.pi) * PAP_P + k * PAP_P)) for k in range(-1, W // PAP_P + 2)]
PAPILLAE = [x for x in PAPILLAE if 3 <= x <= W - 3]
COMM_X = [74, 196]                       # vessels joining the loops to the deep plexus
MAST = [(84, 214), (150, 236), (208, 206)]
FIBRO = [(30, 186), (124, 172), (176, 262), (252, 230), (96, 258), (236, 150), (60, 150)]


def build_base():
    c = Canvas(bg=P["derm"])
    a = c.a
    for x in range(W):                                   # papillary dermis
        y0 = int(dej(x))
        a[y0:SUBPAP_Y + 6, x] = P["derm3"]
    for i, y in enumerate(range(150, DERM_BOT - 3, 8)):  # reticular collagen bundles
        ph = rng.uniform(0, 6)
        pts = [(x, y + 2.5 * math.sin(x / 12 + ph) + 1.2 * math.sin(x / 5 + ph * 2)) for x in range(0, W + 1, 2)]
        c.lines(pts, P["dermdk"], t=2)
        c.lines([(x, y - 1) for (x, y) in pts], P["derm2"])
        c.lines([(x, y + 2) for (x, y) in pts[::3]], P["derm3"])
    for k in range(30):                                   # loose papillary fibres
        x0, y0 = rng.uniform(0, W), rng.uniform(EPI_BOT + 8, SUBPAP_Y + 2)
        c.lines([(x0 + j * 3, y0 + 1.5 * math.sin(j * 1.3 + k)) for j in range(5)], P["derm"])
    # hair follicle with hair shaft (it continues above the surface in draw_skin), sebaceous gland, arrector pili
    c.poly([(8, TOP), (26, TOP), (48, 232), (56, 250), (44, 264), (30, 254), (30, 236)], P["gland2"])
    c.poly([(13, TOP), (21, TOP), (43, 232), (49, 248), (43, 256), (35, 249), (35, 234)], P["gland"])
    c.ellipse(43, 252, 9, 8, P["gland2"])
    c.ellipse(43, 252, 6, 5, P["hair2"])
    c.lines([(43, 250), (32, 168), (20, 92), (16, TOP)], P["hair"], t=3)
    c.lines([(42, 246), (31, 166), (19, 90)], P["hair2"])
    for (sx, sy) in ((44, 124), (51, 134), (42, 140)):
        c.circle(sx, sy, 6, P["plasma2"])
        c.circle(sx - 1, sy - 1, 4, P["plasma"])
        c.px(sx - 2, sy - 3, P["plasmahi"])
    c.lines([(48, 196), (62, 166), (74, 128)], P["muscle2"], t=2)
    # sweat gland coil + duct
    for k in range(8):
        x, y = 240 + 10 * math.cos(k * 1.31), 268 + 7 * math.sin(k * 1.73)
        c.ellipse(x, y, 7, 5, P["gland2"])
        c.ellipse(x, y, 5, 3, P["gland"])
        c.px(x, y, P["gland2"])
    c.lines([(240 + 3 * math.sin(y / 8), y) for y in range(262, int(dej(240)), -2)], P["gland2"], t=3)
    c.lines([(240 + 3 * math.sin(y / 8), y) for y in range(262, int(dej(240)), -2)], P["gland"])
    for (x, y) in FIBRO:                                  # fibroblasts
        c.ellipse(x, y, 8, 2, P["fib"])
        c.line(x - 10, y + 1, x - 8, y, P["fib"])
        c.line(x + 8, y, x + 10, y - 1, P["fib"])
        c.rect(x - 2, y - 1, x + 2, y + 1, P["fibnuc"])
    c.rect(0, DERM_BOT, W, FAT_TOP, P["dermdk"])
    # fat lobules (Voronoi)
    seeds = []
    while len(seeds) < 40:
        p = (rng.uniform(-10, W + 10), rng.uniform(FAT_TOP - 4, H + 10))
        if all(math.hypot(p[0] - q[0], (p[1] - q[1]) * 1.1) > 20 for q in seeds):
            seeds.append(p)
    yy, xx = np.mgrid[FAT_TOP:H, 0:W]
    S = np.array(seeds, np.float32)
    d = (xx[..., None] - S[:, 0]) ** 2 + ((yy[..., None] - S[:, 1]) * 1.1) ** 2
    lab = np.argmin(d, axis=-1)
    dd = np.sort(d, axis=-1)
    edge = (np.sqrt(dd[..., 1]) - np.sqrt(dd[..., 0])) < 2.6
    fat = np.empty(lab.shape + (3,), np.uint8)
    fat[:] = P["fat"]
    dx, dy = xx - S[lab, 0], yy - S[lab, 1]
    fat[(dx + dy) < -9] = P["fathi"]
    fat[(dx + dy) > 9] = P["fat2"]
    fat[edge] = P["fatline"]
    a[FAT_TOP:H] = fat
    a[FAT_TOP:FAT_TOP + 2] = P["fatline"]
    return a


BASE = build_base()

# epidermis cells: [x0, y0, w, h, row (0 = basal), cx]
CELLS = []
for r, (y0, h) in enumerate(reversed(ROWS_Y)):           # row 1 = lower spinous … row 3 = granular
    row = r + 1
    off = -(row % 2) * 6
    for x0 in range(off, W, 12):
        CELLS.append([x0, y0, 12, h, row, x0 + 6])
for x0 in range(-2, W, 8):                                # basal row: columnar cells down to the junction
    cx = x0 + 4
    bot = int(dej(min(W - 1, max(0, cx))))
    CELLS.append([x0, BASAL_Y, 8, bot - BASAL_Y - 1, 0, cx])
NROWS = 4


def dome(x, height):
    k = (x - BX) / BR
    if abs(k) >= 1 or height <= 0:
        return 0
    return int(round(height * (1 - k * k) ** 0.65))


HIST = np.random.default_rng(3).random((70, 6))
PLAS = np.random.default_rng(5).random((50, 6))
DEBRIS = [(int(BX - 60 + k * 10 + (k % 3) * 2), int(BASAL_Y + 2 + (k * 5) % 9)) for k in range(13)]


def cell(c, x0, y, w, h, fill, line, hi, nuc, granules=False):
    """A rounded pixel cell: outline, fill, top light, nucleus."""
    if h < 3:
        c.rect(x0, y, x0 + w, y + h + 1, line)
        return
    c.rect(x0 + 1, y, x0 + w - 1, y + h + 1, line)
    c.rect(x0, y + 1, x0 + w, y + h, line)
    c.rect(x0 + 1, y + 1, x0 + w - 1, y + h, fill)
    if hi is not None:
        c.rect(x0 + 2, y + 1, x0 + w - 3, y + 2, hi)
    if nuc is not None:
        cx, cy = x0 + w // 2, y + h // 2 + (1 if h > 8 else 0)
        c.rect(cx - 1, cy - 1, cx + 2 if w > 9 else cx + 1, cy + 1 + (1 if h > 6 else 0), nuc)
    if granules:
        c.px(x0 + 3, y + 2, nuc or line)
        c.px(x0 + w - 4, y + 3, nuc or line)


def draw_skin(c, t, st):
    a = c.a
    a[:TOP + 1] = P["air"]
    for y in range(0, TOP, 8):                            # air: soft bands
        a[y:y + 4, :] = P["air2"] if (y // 8) % 2 else P["air"]
    a[TOP + 1:] = BASE[TOP + 1:]
    a[:TOP, 14:18] = a[:TOP, 14:18]
    # hair shaft above the surface
    c.lines([(16, TOP), (13, 40), (11, 18), (12, 6)], P["hair"], t=3)
    c.lines([(15, TOP - 2), (12, 40), (10, 18)], P["hair2"])

    vd = st.get("vasodilation", 0.0)
    cn = st.get("constrict", 0.0)
    if vd > 0.02:                                         # inflamed dermis: reddening (two bands)
        m = np.zeros((H, W), bool)
        m[EPI_BOT - 6:DERM_BOT] = True
        prof = np.array([heat_profile(x) for x in range(W)])
        amt = np.broadcast_to((np.floor(prof * 2) / 2 * 0.22 * vd)[None, :], (H, W))
        c.tint(m, P["rbc"], amt)
    if cn > 0.02:
        m = np.zeros((H, W), bool)
        m[TOP:FAT_TOP] = True
        c.tint(m, P["ice2"], 0.25 * cn)

    # capillaries: loops in the papillae, subpapillary plexus, communicating vessels
    cap = mix(mix(P["art"], P["rbc"], clamp(vd)), P["ice3"], clamp(cn) * 0.7)
    cap2 = mix(P["art2"], P["art"], clamp(vd) * 0.5)
    wide = 1 if (vd > 0.4 and cn < 0.3) else 0
    for x in PAPILLAE:
        top = dej(x) + 4
        loop = [(x - 2 - wide, SUBPAP_Y), (x - 2 - wide, top + 4), (x - 1, top), (x + 1, top), (x + 2 + wide, top + 4), (x + 2 + wide, SUBPAP_Y)]
        c.lines(loop, cap2, t=2 + wide)
        c.lines(loop, cap, t=1 + wide)
    sub = [(x, SUBPAP_Y + 2 * math.sin(x / 17)) for x in range(0, W + 1, 3)]
    c.lines(sub, cap2, t=3 + wide)
    c.lines(sub, cap, t=1 + wide)
    for i, x0 in enumerate(COMM_X):
        pts = wavy(x0, SUBPAP_Y, DERM_BOT, 5, 40 + i)
        c.lines(pts, cap2, t=3 + wide)
        c.lines(pts, cap, t=1 + wide)

    # nerves
    glow = st.get("noci", 0.0)
    ncol = mix(P["nerve"], P["nervehi"], glow)
    c.lines(TRUNK, P["nerve2"], t=5)
    c.lines(TRUNK, ncol, t=3)
    for x in range(8, 236, 16):                           # myelin segments
        y = TRUNK_Y + 2.5 * math.sin(x / 21)
        c.line(x, y - 1, x, y + 1, P["nerve2"])
    for b in BRANCHES:
        c.lines(b[1:], P["nerve2"], t=3)
        c.lines(b[1:], ncol, t=1)
        ex, ey = b[0]
        sx, sy = b[1]
        c.line(sx, sy, ex, ey, ncol)
        c.line(sx, sy, ex - 5, ey + 2, ncol)
        c.line(sx, sy, ex + 5, ey + 3, ncol)
        hot = glow > 0.5 and int(t * 12) % 2 == 0
        for (px, py) in ((ex, ey), (ex - 5, ey + 2), (ex + 5, ey + 3)):
            c.rect(px - 1, py - 1, px + 2, py + 2, P["white"] if hot else P["nervehi"])
    for s in st.get("pulses", []):
        for i, pts in enumerate(NERVES):
            sp = s - i * 0.07
            if 0 < sp < 1:
                for k in range(6):
                    x, y = along(pts, max(0, sp - k * 0.01))
                    if k == 0:
                        c.rect(x - 2, y - 2, x + 3, y + 3, P["white"])
                    else:
                        c.rect(x - 1, y - 1, x + 1, y + 1, P["nervehi"])

    # mast cells and histamine
    deg = st.get("degran", 0.0)
    for (mx, my) in MAST:
        c.circle(mx, my, 8, P["mast2"])
        c.circle(mx, my, 7, P["mast"])
        c.rect(mx - 1, my - 1, mx + 2, my + 2, P["mast2"])
        for k in range(9):
            if deg < 0.5 or k % 3 == 0:
                c.px(mx + 4.5 * math.cos(k * 0.7), my + 4.5 * math.sin(k * 0.7), P["gran"])
    if deg > 0:
        for i, p in enumerate(HIST):
            src = MAST[i % 3]
            life = clamp((deg - p[0] * 0.4) / 0.6)
            if life <= 0:
                continue
            ang = p[1] * 6.283
            r = 6 + life * (14 + 30 * p[2])
            x = src[0] + r * math.cos(ang) + 2 * math.sin(t * 5 + i)
            y = src[1] + r * math.sin(ang) * 0.8 - life * 26 * p[3]
            c.rect(x, y, x + 2, y + 2, P["hist"])

    # deep plexus with flowing blood
    th = 2 if (vd > 0.45 and cn < 0.3) else 0
    tc = 2 if cn > 0.4 else 0
    c.rect(0, DERM_BOT + 1 - th + tc, W, DERM_BOT + 11 - tc, P["art2"])
    c.rect(0, DERM_BOT + 2 - th + tc, W, DERM_BOT + 10 - tc, cap)
    c.rect(0, DERM_BOT + 12, W, FAT_TOP - 1, P["vein2"])
    c.rect(0, DERM_BOT + 13, W, FAT_TOP - 2, P["vein"])
    c.rect(0, DERM_BOT + 13, W, DERM_BOT + 14, P["veinhi"])
    speed = 46 * (1 + 0.8 * vd - 0.7 * cn)
    for k in range(18):
        x = (k * 17 + t * speed) % (W + 10) - 5
        c.ellipse(x, DERM_BOT + 6 + (k % 2), 3, 2, P["rbc"])
        c.px(x, DERM_BOT + 6 + (k % 2), P["rbc2"])
    for k in range(12):
        x = W - ((k * 23 + t * speed * 0.7) % (W + 10)) + 5
        c.ellipse(x, DERM_BOT + 16, 2, 1, P["veinhi"])

    # plasma leaking from the loops towards the junction
    leak = st.get("leak", 0.0)
    if leak > 0:
        for i, p in enumerate(PLAS):
            x0 = PAPILLAE[i % len(PAPILLAE)]
            if abs(x0 - BX) > BR - 6 or leak < p[1] * 0.4:
                continue
            ph = (leak * 2.4 + p[0]) % 1
            x = x0 + 5 * math.sin(i + ph * 6)
            y = SUBPAP_Y + 10 - ph * (SUBPAP_Y - EPI_BOT + 4)
            c.rect(x, y, x + 3, y + 3, P["plasma2"])
            c.rect(x, y, x + 2, y + 2, P["plasma"])

    # macrophages
    for (x, y, ph) in st.get("macros", []):
        c.circle(x, y, 7, P["mac2"])
        c.circle(x, y, 6, P["mac"])
        for k in range(3):
            ang = ph * 2 + k * 2.1
            c.circle(x + 7 * math.cos(ang), y + 6 * math.sin(ang), 3, P["mac2"])
            c.circle(x + 7 * math.cos(ang), y + 6 * math.sin(ang), 2, P["mac"])
        c.rect(x - 2, y - 1, x + 2, y + 2, P["macnuc"])
    for (dx, dy) in st.get("debris", []):
        c.rect(dx, dy, dx + 2, dy + 2, P["char"])

    # ── epidermis
    front = st.get("front", TOP - 4)                       # deepest the heat reached, at the centre
    lift_h = st.get("blister", 0.0)
    regrow = st.get("regrow", 0.0)
    peel = st.get("peel", 0.0)
    lifts = [dome(x, lift_h) for x in range(W)]

    def dmg_at(x, y):
        f = TOP - 4 + (front - TOP + 4) * heat_profile(x)
        return clamp((f - y) / 7)

    # floor first (basal layer), then the cavity, then the roof
    for (x0, y0, w, h, row, cx) in CELLS:
        if row != 0:
            continue
        cxi = min(W - 1, max(0, cx))
        d = dmg_at(cxi, y0 + h // 2)
        healed = regrow > 0 and heat_profile(cxi) > 0
        if healed:
            d *= (1 - clamp(regrow * 1.6))
        fill = mix(P["epi2"], P["dmg"], d)
        cell(c, x0, y0, w, h, fill, mix(P["epi3"], mix(P["dmg2"], P["dmg"], 0.45), d), mix(P["epi"], P["dmg"], d), mix(P["nuc"], P["char"], d))
    if lift_h > 0:                                         # blister cavity
        for x in range(max(0, BX - BR), min(W, BX + BR)):
            L = lifts[x]
            if L <= 0:
                continue
            y1 = BASAL_Y
            ya = BASAL_Y - L
            a[ya:y1, x] = P["plasma"]
            a[y1 - 1:y1 + 1, x] = P["plasma2"]
        for x in range(BX - BR + 8, BX + BR - 8):        # glossy highlight inside the dome
            L = lifts[x]
            yh = BASAL_Y - L + 3
            if abs(x - (BX - 22)) < 20 and L > 8:
                a[yh:yh + 2, x] = P["plasmahi"]
    for (x0, y0, w, h, row, cx) in CELLS:
        if row == 0:
            continue
        cxi = min(W - 1, max(0, cx))
        L = lifts[cxi]
        d = dmg_at(cxi, y0 + h // 2)
        y = y0 - L
        is_new = regrow > 0 and heat_profile(cxi) > 0.3 and row <= regrow * (NROWS + 0.5)
        if is_new:
            if peel <= 0:
                pass
            y = y0                                         # new cells grow in place, under the old roof
            cell(c, x0, y, w, h, P["newcell"], P["epi2"], P["epihi"], P["nuc"], granules=(row == 3))
            continue
        if peel > 0 and d > 0.5:
            k = clamp(peel * 1.4 - (row / NROWS) * 0.3)
            if k >= 1:
                continue
            y = y - int(k * 24) - (row * 2)
        g = row == 3
        cell(c, x0, y, w, h, mix(P["epihi"] if g else P["epi"], P["dmg"], d), mix(P["epi3"], mix(P["dmg2"], P["dmg"], 0.45), d),
             None if d > 0.6 else mix(P["epihi"], P["dmg"], d), None if d > 0.85 else mix(P["nuc"], P["char"], d), granules=g)
    for x in range(W):                                     # basement membrane
        a[int(dej(x)), x] = P["bm"]
    for x in range(W):                                     # stratum corneum (part of the roof)
        L = lifts[x]
        d = dmg_at(x, TOP + 2)
        if peel > 0 and d > 0.5 and peel > 0.35:
            continue
        y0 = TOP - L - (int(peel * 30) if (peel > 0 and d > 0.5) else 0)
        col = mix(P["corneum"], P["dmg2"], d * 0.75)
        a[max(0, y0):y0 + SC, x] = col
        if x % 6 < 4:
            a[y0 + 2, x] = mix(P["corneum2"], P["char"], d * 0.6)
        a[max(0, y0), x] = mix(P["white"], col, 0.45)

    # heat: glow over the contact zone + chevrons travelling down
    hg = st.get("heatglow", 0.0)
    if hg > 0:
        f = st.get("front_now", front)
        prof = np.array([heat_profile(x) for x in range(W)])
        yy = np.arange(H)[:, None]
        fx = TOP - 4 + (f - TOP + 4) * prof[None, :]
        roof = (TOP - np.array(lifts))[None, :]
        inside = (yy < fx) & (yy >= roof) & (prof[None, :] > 0)
        band = inside & (yy > fx - 8)
        c.tint(inside, P["hot"], 0.24 * hg)
        c.tint(band, P["hot2"], 0.5 * hg)
        cooling = st.get("cooling", False)
        for k in range(10):
            x = BX - BR + 6 + k * 15
            r0 = TOP - lifts[int(x)]
            span = max(10, f - r0 + 30)
            ph = (t * 60 + k * 11) % span
            if cooling:                                    # heat leaving: chevrons rise out of the skin
                y = f - ph
                if y > r0 - 30:
                    c.lines([(x - 4, y + 4), (x, y), (x + 4, y + 4)], P["fyellow"] if k % 2 else P["hot2"], t=1)
            else:
                y = r0 - 30 + ph
                if y < TOP - 4 + (f - TOP + 4) * heat_profile(x) - 2:
                    c.lines([(x - 4, y - 4), (x, y), (x + 4, y - 4)], P["fyellow"] if k % 2 else P["hot2"], t=1)
    return lifts
