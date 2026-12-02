"""Reaction cut-out: the person of a vertical clip, matted frame by frame and placed at its size in the reel, with a
white sticker outline and a soft shadow, written as RGBA PNG frames + geometry.json (where they go in the reel).

  python3 -I lib/cutout.py '<json settings>'

Matte: a person-segmentation network (U^2-Net human seg, 320 px, CPU via onnxruntime) gives the whole silhouette,
dark clothes on dark backgrounds included; a colour guided filter then snaps its edges to the image's own edges
(hair, ears, collar); a 3-frame median keeps it from flickering.

Placement: the person is centred on their head (median over the clip), scaled by `scale`, their highest point at
`top` x reel height, and always reaches the bottom edge of the reel (no floating bust).
"""
import json
import os
import subprocess
import sys

import cv2
import numpy as np
import onnxruntime as ort

P = json.loads(sys.argv[1])
clip, out_dir, frames, fps = P["clip"], P["out"], int(P["frames"]), float(P["fps"])
W, H = int(P["width"]), int(P["height"])
crop_top, scale, top = float(P.get("cropTop", 0)), float(P.get("scale", 1)), float(P.get("top", 0.58))
off_x, off_y = float(P.get("offsetX", 0)), float(P.get("offsetY", 0))
outline, shadow, warmth = int(P.get("outline", 9)), bool(P.get("shadow", True)), float(P.get("whiteBalance", 0))
bumps, bump_amp = P.get("bumps", []), float(P.get("bumpScale", 0.05))
os.makedirs(out_dir, exist_ok=True)


def log(m):
    print(m, flush=True)


probe = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", clip], capture_output=True, text=True, check=True)
sw, sh_ = (int(v) for v in probe.stdout.strip().split(",")[:2])
y_crop = int(round(sh_ * crop_top)) // 2 * 2
cw, ch = sw, sh_ - y_crop
hw, hh = cw // 2, ch // 2  # matte resolution


def decode():
    """The clip's frames (crop applied), at the reel's frame rate; a clip shorter than the reel holds its last frame."""
    p = subprocess.Popen(["ffmpeg", "-v", "error", "-i", clip, "-vf", f"fps={fps},crop={cw}:{ch}:0:{y_crop}", "-frames:v", str(frames), "-f", "rawvideo", "-pix_fmt", "bgr24", "-"], stdout=subprocess.PIPE)
    n, size, img = 0, cw * ch * 3, None
    while n < frames:
        buf = p.stdout.read(size)
        if len(buf) < size:
            break
        img = np.frombuffer(buf, np.uint8).reshape(ch, cw, 3)
        yield img
        n += 1
    p.wait()
    while n < frames and img is not None:
        yield img
        n += 1


sess = ort.InferenceSession(P["model"], providers=["CPUExecutionProvider"])
inp = sess.get_inputs()[0].name
side = sess.get_inputs()[0].shape[2] if isinstance(sess.get_inputs()[0].shape[2], int) else 320


def segment(img):
    x = cv2.resize(cv2.cvtColor(img, cv2.COLOR_BGR2RGB), (side, side), interpolation=cv2.INTER_AREA).astype(np.float32)
    x /= max(1.0, float(x.max()))
    x = (x - np.array((0.485, 0.456, 0.406), np.float32)) / np.array((0.229, 0.224, 0.225), np.float32)
    m = sess.run(None, {inp: x.transpose(2, 0, 1)[None]})[0][0, 0]
    return (m - m.min()) / max(1e-6, float(m.max() - m.min()))


def guided(I, p, r=6, eps=2e-3):
    """Colour guided filter (He et al.): p's edges follow I's."""
    box = lambda x: cv2.boxFilter(x, -1, (2 * r + 1, 2 * r + 1), borderType=cv2.BORDER_REFLECT)
    mI, mp = box(I), box(p)
    cIp = box(I * p[..., None]) - mI * mp[..., None]
    V = np.empty(I.shape[:2] + (3, 3), np.float32)
    for i in range(3):
        for j in range(i, 3):
            v = box(I[..., i] * I[..., j]) - mI[..., i] * mI[..., j]
            V[..., i, j] = v
            V[..., j, i] = v
    V += eps * np.eye(3, dtype=np.float32)
    a = np.linalg.solve(V, cIp[..., None])[..., 0]
    b = mp - (a * mI).sum(-1)
    return (box(a) * I).sum(-1) + box(b)


# Pass 1: mattes at half resolution (and the person's average colour, for the white balance).
raw, means = [], []
for i, img in enumerate(decode()):
    small = cv2.resize(img, (hw, hh), interpolation=cv2.INTER_AREA)
    m = cv2.resize(segment(img), (hw, hh), interpolation=cv2.INTER_LINEAR)
    g = np.clip(guided(small.astype(np.float32) / 255, m), 0, 1)
    raw.append(g.astype(np.float16))
    if i % 10 == 0 and (g > 0.6).any():
        means.append(small[g > 0.6].reshape(-1, 3).mean(0))
    if i % 30 == 0:
        log(f"cutout matte {i}/{frames}")

alphas = []
for i in range(frames):
    m = np.median(np.stack([raw[max(0, i - 1)], raw[i], raw[min(frames - 1, i + 1)]]).astype(np.float32), axis=0)
    a = np.clip((m - 0.3) / 0.4, 0, 1)
    n, lab, stats, _ = cv2.connectedComponentsWithStats((a > 0.5).astype(np.uint8), 8)
    if n > 1:  # the person only: the largest blob, and any blob at least a third of its size
        areas = stats[1:, cv2.CC_STAT_AREA]
        keep = np.zeros(n, bool)
        keep[1:] = areas >= max(areas.max() / 3, 200)
        a = a * keep[lab]
    alphas.append(a)
del raw

# Placement, from the whole clip: highest point, head centre, colour cast.
tops, heads, heads_y = [], [], []
for a in alphas:
    ys, xs = np.nonzero(a > 0.5)
    if len(ys) == 0:
        continue
    t = ys.min()
    tops.append(t)
    band = ys < t + 0.25 * (hh - t)
    heads.append(np.median(xs[band]))
    heads_y.append(np.median(ys[band]))
if not tops:
    sys.exit("cutout: no person found in the clip")
src_top = 2 * float(np.percentile(tops, 3))  # in crop pixels (ignores a stray frame)
head_x = 2 * float(np.median(heads))
y_place = top * H + off_y
if y_place + (ch - src_top) * scale < H:  # would float above the bottom edge: lower it
    y_place = H - (ch - src_top) * scale
    log(f"cutout: moved down so the person reaches the bottom edge (top at {y_place / H:.3f})")
y0 = int(max(0, np.floor(y_place - outline - 24)))
out_h = H - y0
# source crop pixel (sx, sy) → output pixel
M = np.array([[scale, 0, W / 2 + off_x - head_x * scale], [0, scale, y_place - src_top * scale - y0]], np.float32)
Mh = M.copy()
Mh[:, :2] *= 2  # same placement for the half-resolution mattes
left_edge = M[0, 2]
right_edge = M[0, 2] + cw * scale
if left_edge > 0 or right_edge < W:
    log(f"cutout: note: the clip's side edge lands inside the reel (x {left_edge:.0f}..{right_edge:.0f}); raise scale or offsetX if the body looks cut")

def beats():
    """Times of the big hits of the clip's soundtrack: the level jumps 8 dB above the previous 0.4 s, above -14 dBFS."""
    r = subprocess.run(["ffmpeg", "-v", "error", "-i", clip, "-vn", "-ac", "1", "-ar", "8000", "-f", "f32le", "-"], capture_output=True)
    x = np.frombuffer(r.stdout, np.float32)
    if len(x) < 8000:
        return []
    hop, win = 80, 400
    n = (len(x) - win) // hop
    db = np.array([10 * np.log10(np.mean(x[i * hop:i * hop + win] ** 2) + 1e-10) for i in range(n)])
    out = []
    for i in range(40, n):
        if db[i] > -14 and db[i] - 10 * np.log10(np.mean(10 ** (db[i - 40:i - 2] / 10)) + 1e-10) > 8:
            t = i * hop / 8000
            if not out or t - out[-1] > 1.2:
                out.append(t)
    return [t for t in out if t < frames / fps]


if bumps == "auto":
    bumps = beats()
    log(f"cutout: beat bumps at {[round(t, 2) for t in bumps]} s")


def bump(t):
    """Zoom punch on each beat: up in 50 ms, back down over ~0.3 s."""
    b = 0.0
    for tk in bumps:
        dt = t - tk
        if -0.05 <= dt < 0:
            b = max(b, 1 + dt / 0.05)
        elif dt >= 0:
            b = max(b, float(np.exp(-dt / 0.16)))
    return 1 + bump_amp * b


gains = np.ones(3, np.float32)
if warmth > 0 and means:  # pull the person's colour cast (e.g. a blue screen glow) part of the way to neutral
    mean = np.median(np.array(means), axis=0)
    gains = ((mean.mean() / np.maximum(mean, 1)) ** warmth).astype(np.float32)
    log(f"cutout: white balance gains (BGR) {np.round(gains, 3).tolist()}")

ring = max(1, outline)
kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * ring + 1, 2 * ring + 1))
head_out = np.array([W / 2 + off_x, M[1, 1] * 2 * float(np.median(heads_y)) + M[1, 2]], np.float32)  # bump centre


def bumped(m, k):
    """m, scaled by k around the head centre (output pixels)."""
    m = m.copy()
    m[:, :2] *= k
    m[:, 2] = head_out + k * (m[:, 2] - head_out)
    return m


for i, img in enumerate(decode()):
    k = bump(i / fps)
    person = cv2.warpAffine(img, bumped(M, k), (W, out_h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE).astype(np.float32)
    person = np.clip(person * gains, 0, 255)
    a = cv2.warpAffine(alphas[i], bumped(Mh, k), (W, out_h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    a = np.clip((a - 0.5) * 1.6 + 0.5, 0, 1)  # re-firm the edge after upscaling
    a = cv2.GaussianBlur(a, (0, 0), 0.8)
    edge = cv2.GaussianBlur(cv2.dilate((a > 0.5).astype(np.float32), kernel), (0, 0), 1.0)
    # layers composited "over" each other, premultiplied: shadow, white sticker outline, person
    C = np.zeros((out_h, W, 3), np.float32)
    A = np.zeros((out_h, W), np.float32)
    if shadow:  # the outline's silhouette, 12 px down and 8 px right (no wrap-around), blurred
        sh = np.zeros_like(edge)
        sh[12:, 8:] = edge[:-12, :-8]
        A = cv2.GaussianBlur(sh, (0, 0), 10) * 0.5
    for color, k in ((255.0, edge), (person, a)):
        C = C * (1 - k[..., None]) + color * k[..., None]
        A = A * (1 - k) + k
    rgb = C / np.maximum(A, 1e-4)[..., None]
    cv2.imwrite(os.path.join(out_dir, f"{i:04d}.png"), np.dstack([rgb, A * 255]).clip(0, 255).astype(np.uint8))
    if i % 60 == 0:
        log(f"cutout frame {i}/{frames}")

json.dump({"x": 0, "y": y0, "w": W, "h": out_h}, open(os.path.join(out_dir, "geometry.json"), "w"))
log(f"cutout done: {frames} frames {W}x{out_h} at y={y0}, scale {scale}, head x {head_x:.0f}, top {src_top:.0f}")
