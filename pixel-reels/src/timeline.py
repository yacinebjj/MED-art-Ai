"""The reel's timeline: which scene draws at time t, transitions, then upscale + UI + logo."""
import os

import numpy as np

from engine import P, Canvas, UI, finish, logo_plate, ROOT, FH, W, H, seg, ease_in_out, zoom_view
import kitchen
import story

PLATE = logo_plate(os.path.join(ROOT, "assets", "brand", "medart-logo.png"))
PLATE_Y = FH - PLATE.height - 110
DURATION = story.T_END


def draw_at(T, c, ui):
    if T < story.T_SKIN:
        return kitchen.kitchen(c, T, ui) or {}
    if story.T_REFLEX <= T < story.T_BACK:
        return story.reflex_scene(c, T - story.T_REFLEX, ui) or {}
    fx = story.skin_scene(c, T, ui) or {}
    z = story.camera_zoom(T)
    if z > 1.001:
        c.a[:] = zoom_view(c.a, story.BX, 108, z)
    story.recap(c, T, ui)
    return fx


def slide(T, a, dur, from_left):
    """x offset (logical px) of the incoming scene during a slide transition starting at a."""
    k = ease_in_out(seg(T, a, a + dur))
    return int(round((-1 if from_left else 1) * W * (1 - k)))


def render_frame(T):
    c = Canvas(bg=P["night"])
    ui = UI()
    fx = draw_at(T, c, ui)
    # slide transitions into and out of the reflex scene
    for a, from_left, prev_T in ((story.T_REFLEX, True, story.T_REFLEX - 0.001), (story.T_BACK, False, story.T_BACK - 0.001)):
        if a <= T < a + 0.2:
            off = slide(T, a, 0.2, from_left)
            prev = Canvas(bg=P["night"])
            draw_at(prev_T, prev, UI())
            out = np.empty_like(c.a)
            if off < 0:      # incoming from the left
                out[:, :W + off] = c.a[:, -off:]
                out[:, W + off:] = prev.a[:, :-off] if off else prev.a
            else:
                out[:, off:] = c.a[:, :W - off]
                out[:, :off] = prev.a[:, W - off:]
            c.a[:] = out
            ui = UI()        # labels appear once the slide has settled
    # glitch into the skin
    if story.T_SKIN <= T < story.T_SKIN + 0.14:
        r = np.random.default_rng(int(T * 1000))
        for y0 in range(0, H, 6):
            sh = int(r.integers(-18, 18)) if r.random() < 0.6 else 0
            c.a[y0:y0 + 6] = np.roll(c.a[y0:y0 + 6], sh, axis=1)
        for y in r.integers(0, H, 10):
            c.a[y] = P["white"] if r.random() < 0.5 else P["hot2"]
    sh = fx.get("shake", 0)
    if sh:
        c.a[:] = np.roll(c.a, (sh if int(T * 60) % 2 else -sh, sh // 2), (1, 0))
    return finish(c.a, ui, PLATE, PLATE_Y)
