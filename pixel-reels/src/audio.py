"""8-bit score and sound design, synthesized from scratch (no samples): a 120 BPM chiptune (A minor, brightening to
C major when the right first-aid move arrives) and every sound effect, placed on the reel's timeline."""
import math

import numpy as np
from scipy.signal import butter, lfilter, sosfilt

SR = 48000
RNG = np.random.default_rng(42)


def midi(n):
    return 440.0 * 2 ** ((n - 69) / 12)


class Track:
    def __init__(self, seconds):
        self.n = int(seconds * SR) + SR
        self.L = np.zeros(self.n, np.float32)
        self.R = np.zeros(self.n, np.float32)

    def add(self, t0, sig, gain=1.0, pan=0.0):
        i = int(t0 * SR)
        if i >= self.n or len(sig) == 0:
            return
        sig = sig[: self.n - i] * gain
        l, r = math.cos((pan + 1) * math.pi / 4), math.sin((pan + 1) * math.pi / 4)
        self.L[i:i + len(sig)] += sig * l * 1.414
        self.R[i:i + len(sig)] += sig * r * 1.414


def tvec(d):
    return np.arange(int(d * SR)) / SR


def env(n, a=0.004, d=0.0, s=1.0, r=0.03):
    """Attack/decay/sustain/release over n samples."""
    e = np.full(n, s, np.float32)
    na, nd, nr = int(a * SR), int(d * SR), int(r * SR)
    if na:
        e[:na] = np.linspace(0, 1, na)
    if nd:
        e[na:na + nd] = np.linspace(1, s, min(nd, max(0, n - na)))[: len(e[na:na + nd])]
    if nr and n > nr:
        e[-nr:] *= np.linspace(1, 0, nr)
    return e


def square(freq, d, duty=0.5, vib=0.0, vibf=6.0):
    t = tvec(d)
    f = np.broadcast_to(np.asarray(freq, np.float64), t.shape) if np.ndim(freq) else np.full(t.shape, freq)
    if vib:
        f = f * (1 + vib * np.sin(2 * np.pi * vibf * t))
    ph = np.cumsum(f) / SR
    return np.where((ph % 1) < duty, 1.0, -1.0).astype(np.float32)


def tri(freq, d):
    ph = np.cumsum(np.full(int(d * SR), freq)) / SR
    return (2 * np.abs(2 * (ph % 1) - 1) - 1).astype(np.float32)


def sine(freq, d):
    f = np.broadcast_to(np.asarray(freq, np.float64), (int(d * SR),)) if np.ndim(freq) else np.full(int(d * SR), freq)
    return np.sin(2 * np.pi * np.cumsum(f) / SR).astype(np.float32)


def noise(d):
    return RNG.uniform(-1, 1, int(d * SR)).astype(np.float32)


def bp(x, lo, hi, order=2):
    return sosfilt(butter(order, [lo, hi], btype="band", fs=SR, output="sos"), x).astype(np.float32)


def hp(x, f):
    return sosfilt(butter(2, f, btype="high", fs=SR, output="sos"), x).astype(np.float32)


def lp(x, f):
    return sosfilt(butter(2, f, btype="low", fs=SR, output="sos"), x).astype(np.float32)


def crush(x, levels=16):
    return (np.round(x * levels) / levels).astype(np.float32)


def sweep(f0, f1, d, kind="exp"):
    t = tvec(d) / d
    return f0 * (f1 / f0) ** t if kind == "exp" else f0 + (f1 - f0) * t


# ───────────────────────────── instruments ─────────────────────────────

def note(n, d, duty=0.25, vib=0.004, a=0.003, r=0.04, s=0.75, dec=0.08):
    x = square(midi(n), d, duty, vib=vib)
    return x * env(len(x), a=a, d=dec, s=s, r=r)


def kick():
    x = sine(sweep(160, 45, 0.16), 0.16)
    return x * np.exp(-tvec(0.16) * 22).astype(np.float32)


def snare():
    x = hp(noise(0.14), 1200) * 0.8 + sine(190, 0.14) * 0.4
    return x * np.exp(-tvec(0.14) * 26).astype(np.float32)


def hat(d=0.035):
    return hp(noise(d), 7000) * np.exp(-tvec(d) * 90).astype(np.float32)


# ───────────────────────────── sound effects ─────────────────────────────

def blip(f=1320, d=0.035, duty=0.5):
    x = square(f, d, duty)
    return x * env(len(x), 0.001, 0, 1, 0.012)


def typing(tr, t0, n, dur, f=1500, gain=0.10, pan=0.0):
    for k in range(n):
        tr.add(t0 + dur * k / max(1, n), blip(f + (k % 3) * 90, 0.022), gain, pan)


def zap():
    d = 0.16
    x = crush(square(sweep(1800, 260, d), d, 0.5), 8)
    return x * np.exp(-tvec(d) * 9).astype(np.float32)


def riser(d=0.55):
    x = square(sweep(220, 1900, d), d, 0.25, vib=0.02, vibf=14)
    return x * np.linspace(0.2, 1, len(x)).astype(np.float32)


def whoosh(d, f0, f1, q=0.5):
    """Band-passed noise whose centre glides from f0 to f1."""
    n = noise(d)
    out = np.zeros_like(n)
    step = int(0.02 * SR)
    for i in range(0, len(n), step):
        k = i / len(n)
        fc = f0 * (f1 / f0) ** k
        lo, hi = max(40, fc * (1 - q)), min(SR / 2 - 100, fc * (1 + q))
        b, a = butter(2, [lo, hi], btype="band", fs=SR)
        out[i:i + step] = lfilter(b, a, n[max(0, i - 2048):i + step])[-len(n[i:i + step]):]
    e = np.sin(np.linspace(0, np.pi, len(out))) ** 1.5
    return (out * e).astype(np.float32)


def sizzle(d=0.9):
    x = hp(noise(d), 2500) * 0.7
    pops = np.zeros_like(x)
    for _ in range(int(d * 90)):
        i = RNG.integers(0, len(x) - 200)
        pops[i:i + 120] += RNG.uniform(-1, 1) * np.exp(-np.arange(120) / 20)
    x = x + hp(pops, 1500) * 0.9
    return x * np.exp(-tvec(d) * 3.5).astype(np.float32) * env(len(x), 0.002, 0, 1, 0.05)


def crackle(d):
    x = np.zeros(int(d * SR), np.float32)
    for _ in range(int(d * 22)):
        i = RNG.integers(0, len(x) - 300)
        x[i:i + 200] += RNG.uniform(-1, 1) * np.exp(-np.arange(200) / 28)
    return hp(x, 1800)


def thump(f0=110, f1=42, d=0.25):
    x = sine(sweep(f0, f1, d), d)
    return x * np.exp(-tvec(d) * 12).astype(np.float32)


def buzzer():
    d = 0.15
    one = (square(110, d, 0.5) + square(116.5, d, 0.5)) * 0.5
    one = lp(one, 2200) * env(int(d * SR), 0.003, 0, 1, 0.02)
    gap = np.zeros(int(0.05 * SR), np.float32)
    return np.concatenate([one, gap, one])


def chime(notes=(72, 76, 79, 84), step=0.07, d=0.22):
    out = np.zeros(int((step * len(notes) + d) * SR), np.float32)
    for k, n in enumerate(notes):
        x = square(midi(n), d, 0.25) * np.exp(-tvec(d) * 9).astype(np.float32)
        i = int(k * step * SR)
        out[i:i + len(x)] += x
    return out


def clink():
    d = 0.4
    t = tvec(d)
    x = sum(np.sin(2 * np.pi * f * t) * a for f, a in ((2793, 1), (4186, 0.6), (5587, 0.35), (7040, 0.2)))
    x = x * np.exp(-t * 11) + hp(noise(d), 5000) * np.exp(-t * 60) * 0.4
    return x.astype(np.float32)


def bloop(d=1.0):
    x = sine(sweep(130, 520, d), d) * 0.8 + square(sweep(130, 520, d), d, 0.5) * 0.15
    x = x * (0.8 + 0.2 * np.sin(2 * np.pi * 9 * tvec(d)))
    return (x * env(len(x), 0.02, 0, 1, 0.12)).astype(np.float32)


def pop():
    return (sine(sweep(900, 300, 0.06), 0.06) * np.exp(-tvec(0.06) * 40)).astype(np.float32)


def squish(d=0.6):
    x = lp(noise(d), 900) * (0.6 + 0.4 * np.sin(2 * np.pi * 13 * tvec(d)))
    return (x * env(len(x), 0.02, 0, 1, 0.1)).astype(np.float32)


def water(d):
    x = lp(noise(d), 1800) * 0.7 + bp(noise(d), 2500, 6000) * 0.25
    drops = np.zeros_like(x)
    for _ in range(int(d * 18)):
        i = RNG.integers(0, len(x) - 3000)
        f = RNG.uniform(900, 2600)
        dd = 0.03
        s = sine(sweep(f, f * 1.6, dd), dd) * np.exp(-tvec(dd) * 70)
        drops[i:i + len(s)] += s * 0.5
    return (x + drops) * env(len(x), 0.15, 0, 1, 0.3)


def glitch(d=0.14):
    x = crush(noise(d), 4) * 0.6
    for k in range(0, len(x), int(0.02 * SR)):
        x[k:k + int(0.01 * SR)] *= RNG.choice([0, 1, 1])
    x = x + crush(square(RNG.uniform(300, 900), d, 0.5), 3) * 0.3
    return x.astype(np.float32)


def sparkle(n=6, f0=84):
    out = np.zeros(int((0.05 * n + 0.2) * SR), np.float32)
    for k in range(n):
        x = blip(midi(f0 + RNG.choice([0, 3, 5, 7, 10, 12])), 0.05, 0.25) * 0.6
        i = int(k * 0.05 * SR)
        out[i:i + len(x)] += x
    return out


def ouch():
    d = 0.32
    x = (square(midi(76), d, 0.5, vib=0.03, vibf=11) + square(midi(77), d, 0.5, vib=0.03, vibf=9)) * 0.5
    return x * env(len(x), 0.003, 0.05, 0.6, 0.08)


# ───────────────────────────── the score ─────────────────────────────

BAR = 2.0          # 120 BPM, 4/4
SIX = BAR / 16
PROG_MINOR = [(57, (57, 60, 64)), (53, (53, 57, 60)), (48, (48, 52, 55)), (55, (55, 59, 62))]   # Am F C G
PROG_MAJOR = [(48, (48, 52, 55)), (55, (55, 59, 62)), (57, (57, 60, 64)), (53, (53, 57, 60))]   # C G Am F
MEL_MINOR = [[(0, 76, 2), (3, 76, 2), (6, 81, 2), (8, 79, 2), (10, 76, 2), (12, 74, 2), (14, 72, 2)],
             [(0, 72, 2), (3, 72, 2), (6, 77, 2), (8, 76, 2), (10, 72, 2), (12, 69, 2), (14, 72, 2)],
             [(0, 67, 2), (3, 72, 2), (6, 76, 2), (8, 79, 2), (10, 76, 2), (12, 74, 2), (14, 72, 2)],
             [(0, 74, 2), (3, 71, 2), (6, 74, 2), (8, 79, 3), (11, 77, 2), (13, 76, 1), (14, 74, 2)]]
MEL_MAJOR = [[(0, 79, 2), (2, 76, 2), (4, 72, 2), (6, 76, 2), (8, 79, 4), (12, 84, 4)],
             [(0, 83, 2), (2, 79, 2), (4, 74, 2), (6, 79, 2), (8, 83, 4), (12, 86, 4)],
             [(0, 84, 2), (2, 81, 2), (4, 76, 2), (6, 81, 2), (8, 84, 3), (11, 83, 2), (13, 81, 3)],
             [(0, 81, 2), (2, 77, 2), (4, 72, 2), (6, 77, 2), (8, 79, 4), (12, 76, 4)]]


def score(tr, total):
    nbars = int(math.ceil(total / BAR))
    for b in range(nbars):
        t0 = b * BAR
        major = t0 >= 14.0
        root, chord = (PROG_MAJOR if major else PROG_MINOR)[b % 4]
        final = t0 >= 22.0
        if final:
            root, chord = 48, (48, 52, 55)
        # bass: 8ths, root and octave
        for k in range(8):
            if final and k > 0:
                break
            n = root - 24 + (12 if k % 2 else 0)
            x = tri(midi(n), SIX * 2 * 0.9 if not final else 1.2)
            tr.add(t0 + k * SIX * 2, x * env(len(x), 0.003, 0, 1, 0.03), 0.20)
        # arpeggio: 16ths
        arp = [chord[0], chord[1], chord[2], chord[0] + 12]
        for k in range(16):
            if final:
                break
            if t0 < 4.0 and k % 2:
                continue
            tr.add(t0 + k * SIX, note(arp[k % 4] + 12, SIX * 0.9, duty=0.125, vib=0, dec=0.03, s=0.4), 0.045, pan=0.3)
        # drums from bar 2 (the cross-section), lighter in the reflex
        if 4.0 <= t0 < 22.0:
            for k in range(4):
                if k in (0, 2):
                    tr.add(t0 + k * BAR / 4, kick(), 0.5)
                else:
                    tr.add(t0 + k * BAR / 4, snare(), 0.22)
            for k in range(16 if major else 8):
                tr.add(t0 + k * (SIX if major else 2 * SIX), hat(), 0.07, pan=-0.3)
        # lead from bar 2
        if 4.0 <= t0 < 22.0:
            mel = (MEL_MAJOR if major else MEL_MINOR)[b % 4]
            for (s16, n, ln) in mel:
                tr.add(t0 + s16 * SIX, note(n, ln * SIX * 0.95, duty=0.25 if major else 0.125), 0.075, pan=-0.15)
        if final:
            for n in (72, 76, 79, 84):
                x = note(n, 1.2, duty=0.25, s=0.6, r=0.4)
                tr.add(t0, x, 0.06)


def sfx(tr):
    # kitchen: flame and oil, the reach, the burn, the jerk, focus, zoom
    tr.add(0.0, lp(noise(3.0), 500) * env(int(3.0 * SR), 0.3, 0, 1, 0.3), 0.10)
    tr.add(0.0, crackle(3.0), 0.16, pan=-0.2)
    tr.add(0.0, chime((69, 72, 76), 0.06, 0.2), 0.14)
    typing(tr, 0.05, 14, 0.5, 1700, 0.05)
    tr.add(0.5, whoosh(0.7, 500, 1800, 0.6), 0.30, pan=0.5)
    tr.add(1.2, thump(140, 50, 0.3), 0.9)
    tr.add(1.2, sizzle(1.1), 0.75)
    tr.add(1.21, crush(square(sweep(1400, 2600, 0.12), 0.12, 0.5), 6) * np.exp(-tvec(0.12) * 10).astype(np.float32), 0.20)
    tr.add(1.4, whoosh(0.3, 2500, 600, 0.5), 0.55, pan=0.6)
    tr.add(0.55, blip(990, 0.03), 0.12)
    tr.add(2.05, blip(1760, 0.05, 0.25), 0.18)
    tr.add(2.25, blip(1760, 0.05, 0.25), 0.18)
    tr.add(2.45, riser(0.55), 0.20)
    tr.add(3.0, glitch(0.15), 0.40)
    # cross-section: layers, heat, nociceptors
    for t0, n in ((3.3, 8), (3.55, 5), (3.8, 9), (4.15, 7), (5.05, 12)):
        typing(tr, t0 + 0.08, n, 0.26, 1500, 0.08)
    tr.add(3.25, lp(noise(1.8), 300) * env(int(1.8 * SR), 0.3, 0, 1, 0.5), 0.25)
    tr.add(3.25, crackle(1.8), 0.10)
    for t0 in (5.3, 5.55, 5.8):
        tr.add(t0, zap(), 0.30, pan=-0.4)
    # reflex
    tr.add(6.0, whoosh(0.25, 3000, 400), 0.35)
    tr.add(6.05, zap(), 0.30, pan=-0.6)
    tr.add(6.5, blip(2200, 0.03), 0.15)
    tr.add(6.7, zap(), 0.28, pan=0.2)
    tr.add(7.0, thump(120, 45, 0.3), 0.9)
    tr.add(7.0, square(sweep(300, 700, 0.18), 0.18, 0.5) * np.exp(-tvec(0.18) * 8).astype(np.float32), 0.15)
    typing(tr, 6.1, 14, 0.3, 1500, 0.06)
    typing(tr, 7.0, 14, 0.3, 1600, 0.06)
    tr.add(7.85, ouch(), 0.22)
    typing(tr, 7.9, 7, 0.3, 1400, 0.06)
    tr.add(8.2, whoosh(0.25, 400, 3000), 0.35)
    # inflammation
    tr.add(8.35, sparkle(10, 88), 0.10, pan=0.3)
    typing(tr, 8.45, 9, 0.3, 1500, 0.07)
    tr.add(8.9, thump(90, 50, 0.2), 0.35)
    tr.add(9.25, thump(90, 50, 0.2), 0.30)
    typing(tr, 9.4, 14, 0.3, 1500, 0.07)
    tr.add(9.7, bloop(1.1), 0.30)
    tr.add(10.8, pop(), 0.35)
    typing(tr, 10.2, 9, 0.3, 1500, 0.07)
    # ice
    tr.add(11.0, square(sweep(2400, 900, 0.33), 0.33, 0.25) * np.linspace(0.4, 1, int(0.33 * SR)).astype(np.float32), 0.06)
    tr.add(11.35, clink(), 0.55)
    tr.add(11.5, clink() * 0.5, 0.25)
    tr.add(11.35, hp(noise(0.8), 6000) * env(int(0.8 * SR), 0.05, 0, 1, 0.4), 0.10)
    tr.add(11.58, buzzer(), 0.32)
    # toothpaste
    tr.add(12.8, whoosh(0.3, 800, 2400), 0.25, pan=0.6)
    tr.add(13.15, squish(0.6), 0.45)
    tr.add(13.75, sparkle(8, 60), 0.10)
    tr.add(13.63, buzzer(), 0.32)
    tr.add(14.4, whoosh(0.25, 2000, 600), 0.25, pan=0.6)
    # water, timer, success
    tr.add(14.6, water(2.5), 0.40)
    for k in range(17):
        tr.add(15.0 + k * 0.1, blip(2000 if k % 5 else 2600, 0.015), 0.05)
    tr.add(15.08, chime((72, 76, 79, 84)), 0.22)
    # healing
    for t0 in (17.3, 17.9, 18.5, 19.2):
        tr.add(t0, blip(1320, 0.05, 0.25), 0.12)
    tr.add(17.5, sparkle(12, 84), 0.07, pan=-0.3)
    tr.add(18.5, sparkle(12, 88), 0.07, pan=0.3)
    typing(tr, 17.55, 11, 0.3, 1500, 0.06)
    typing(tr, 18.55, 18, 0.3, 1500, 0.06)
    tr.add(19.48, chime((76, 79, 84, 88)), 0.24)
    # recap
    tr.add(20.0, whoosh(0.3, 300, 2600), 0.30)
    for k in range(4):
        tr.add(20.35 + k * 0.32, chime((79, 84), 0.05, 0.15) if k == 0 else blip(330, 0.09, 0.5), 0.20 if k == 0 else 0.16)
    typing(tr, 21.55, 16, 0.4, 1400, 0.05)


def build(path, total):
    tr = Track(total)
    score(tr, total)
    sfx(tr)
    n = int(total * SR)
    st = np.stack([tr.L[:n], tr.R[:n]], 1)
    st *= np.minimum(1.0, (np.arange(n) / (0.01 * SR)))[:, None]                 # no click at the start
    st *= np.minimum(1.0, (n - np.arange(n)) / (0.25 * SR))[:, None]             # gentle tail
    peak = np.abs(st).max() or 1
    st = np.tanh(st / peak * 1.25) / math.tanh(1.25) * 0.89                      # soft-clip + headroom
    import wave
    with wave.open(path, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((st * 32767).astype("<i2").tobytes())
    return path
