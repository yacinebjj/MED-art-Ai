// Background: a real MedArt Atlas Zoom dive, recorded from the live site as a phone screen (540x960 CSS px at 2x =
// 1080x1920). Frame-exact: once the atlas is loaded, the page runs on a virtual clock (performance.now, rAF, timers
// and CSS animations) that this script advances by exactly 1/fps per screenshot, so the video is perfectly smooth at
// any machine speed.
//
// The camera follows the atlas' own dive path, the one its depth scrubber uses (camAtDepth): from plate to plate the
// zoom is anchored on the one point that stays still, so each next plate grows in place instead of sliding off to a
// corner. The zoom is eased over the whole clip in log scale (slow on the first plate while the hook is read, fast
// through the middle, slow at the end), and the last stretch pushes in on a chosen point of the last plate (endFocus).
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const VIRTUAL_CLOCK = () => {
  let vt = performance.now();
  const t0 = vt;
  let rafs = [];
  let rafId = 1;
  const timers = new Map();
  let timerId = 1e6;
  const seen = new Map();
  performance.now = () => vt;
  window.requestAnimationFrame = (cb) => { rafs.push([rafId, cb]); return rafId++; };
  window.cancelAnimationFrame = (id) => { rafs = rafs.filter(([i]) => i !== id); };
  window.setTimeout = (cb, ms = 0, ...args) => { const id = timerId++; timers.set(id, { at: vt + Math.max(0, ms), cb, args }); return id; };
  window.clearTimeout = (id) => { timers.delete(id); };
  window.__vtStep = (dt) => {
    vt += dt;
    for (const [id, t] of [...timers.entries()].sort((a, b) => a[1].at - b[1].at)) {
      if (t.at > vt) continue;
      timers.delete(id);
      try { typeof t.cb === 'function' ? t.cb(...t.args) : null; } catch (e) { console.error(e); }
    }
    const due = rafs; rafs = [];
    for (const [, cb] of due) { try { cb(vt); } catch (e) { console.error(e); } }
    // CSS animations and transitions follow the same clock
    for (const a of document.getAnimations()) {
      if (!seen.has(a)) seen.set(a, vt);
      try { a.pause(); a.currentTime = Math.max(0, vt - seen.get(a)); } catch {}
    }
    return vt - t0;
  };
};

/** In the page: the dive as a function of u (0 → 1), on the atlas' own plate geometry. */
const DIVE_PATH = ({ startDepth, endDepth, last, focus }) => {
  const A = window.__atlas, R = A.R, N = R.length, cam = A.cam;
  const { aw, ah, vcx, vcy } = window.__dive;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const homeZ = (k) => Math.min(aw / R[k].w, ah / R[k].h);
  const home = (k) => ({ cx: R[k].x + R[k].w / 2, cy: R[k].y + R[k].h / 2, z: homeZ(k) });
  // the atlas' camAtDepth(): log-zoom between two plate homes, centre on the straight line between them, paced so
  // the similarity's fixed point stays put on screen
  const camAtDepth = (t) => {
    t = clamp(t, 0, N - 1); const k = Math.min(N - 2, Math.floor(t)); const f = t - k; const a = home(k), b = home(k + 1);
    const z = Math.exp(Math.log(a.z) + (Math.log(b.z) - Math.log(a.z)) * f); const w = (1 / z - 1 / a.z) / (1 / b.z - 1 / a.z);
    return { cx: a.cx + (b.cx - a.cx) * w, cy: a.cy + (b.cy - a.cy) * w, z };
  };
  const LZ = R.map((_, k) => Math.log(homeZ(k)));
  const slopeEnd = last > 0 ? LZ[last] - LZ[last - 1] : Math.log(2); // the push keeps the pace of the last plate change
  const lzOf = (d) => (d <= last || !focus ? (() => { const k = Math.min(N - 2, Math.floor(clamp(d, 0, N - 1))); return LZ[k] + (d - k) * (LZ[k + 1] - LZ[k]); })() : LZ[last] + (d - last) * slopeEnd);
  const depthOfLz = (lz) => {
    if (focus && lz >= LZ[last]) return last + (lz - LZ[last]) / slopeEnd;
    for (let k = 0; k < N - 1; k++) if (lz <= LZ[k + 1]) return k + (lz - LZ[k]) / (LZ[k + 1] - LZ[k]);
    return N - 1;
  };
  const sst = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const E = focus ? [R[last].x + focus[0] * R[last].w, R[last].y + focus[1] * R[last].h] : null;
  const lz0 = lzOf(startDepth), lz1 = lzOf(endDepth);
  const cv = document.querySelector('canvas');
  window.__diveAt = (u) => {
    const lz = lz0 + (lz1 - lz0) * u, d = depthOfLz(lz), z = Math.exp(lz);
    let c = camAtDepth(Math.min(d, focus ? last : N - 1));
    if (focus) { // push in on E: the zoom anchored on E from the last plate's home, blended in around the arrival
      const hl = home(last), s = sst(last - 0.35, last + 0.05, d);
      const p = { cx: E[0] + (hl.cx - E[0]) * hl.z / z, cy: E[1] + (hl.cy - E[1]) * hl.z / z };
      c = { cx: c.cx + (p.cx - c.cx) * s, cy: c.cy + (p.cy - c.cy) * s };
    }
    cam.cx = c.cx; cam.cy = c.cy; cam.z = z;
    // a zero wheel step at the view centre: the atlas' own "camera changed, draw" (need())
    cv.dispatchEvent(new WheelEvent('wheel', { deltaY: 0, deltaMode: 0, clientX: vcx, clientY: vcy, bubbles: true, cancelable: true }));
    return { depth: d, dominant: A.dominant() };
  };
};

/** Smooth start and end (ease in-out sine). */
const ease = (x) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, x)));

async function captureAtlas({ bg, width, height, fps, frames, outDir, log = () => {} }) {
  fs.mkdirSync(outDir, { recursive: true });
  const seconds = frames / fps;
  const last = Math.max(1, bg.diveToPlate) - 1; // plate index the dive lands on
  const startDepth = bg.startDepth ?? 0;
  const endDepth = last + (bg.endPush ?? 0.4);
  const t0 = bg.holdStart ?? 0.25;
  const t1 = bg.diveEnd ?? seconds - (bg.tail ?? 0.1);

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: width / 2, height: height / 2 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'fr-FR', colorScheme: 'dark' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => log(`page error: ${e.message}`));
  await page.goto(bg.url, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForSelector('#loader.done', { timeout: 90000 });
  await page.waitForTimeout(2600); // the opening flight ends and the first plates decode
  // UI that means nothing in a video (usage hint, zoom buttons, plate-name toast) can be hidden: bg.hide
  const hide = bg.hide || (bg.hideHint ? ['#hint'] : []);
  if (hide.length) await page.addStyleTag({ content: `${hide.join(',')}{visibility:hidden!important}` });

  // The plates' focal point sits at focusY of the screen: the hook and the reaction take the middle and the bottom.
  await page.evaluate((focusY) => {
    const W = innerWidth, H = innerHeight, top = 56, vcy = Math.round(H * focusY);
    const bottom = Math.max(0, H + top - 2 * vcy);
    window.__azMargins = () => [top, bottom, 0, 0];
    // the atlas' own layout() arithmetic (view centre, fitting box)
    window.__dive = { vcx: W / 2, vcy: top + (H - top - bottom) / 2, aw: W * 0.985, ah: (H - top - bottom) * 0.985 };
    dispatchEvent(new Event('resize'));
  }, bg.focusY ?? 0.27);
  await page.waitForTimeout(400);

  // Decode the plates of the dive ahead (into the HTTP and image caches), so every frame shows the real plate.
  await page.evaluate(async (n) => {
    const list = window.__atlas.PLATES;
    await Promise.all(list.slice(0, n).map((p) => window.__azPlate(window.__IMG__[p.img], true).then((pl) => window.__azFree(pl), () => null)));
  }, Math.min(last + 2, 99));

  await page.evaluate(VIRTUAL_CLOCK);
  await page.evaluate(DIVE_PATH, { startDepth, endDepth, last, focus: bg.endFocus || null });
  const step = () => page.evaluate((dt) => window.__vtStep(dt), 1000 / fps);
  const at = (u) => page.evaluate((x) => window.__diveAt(x), u);

  // Unrecorded pre-roll on the first frame's camera: plates decode, pins settle.
  for (let i = 0; i < 20; i++) { await at(0); await step(); }
  await page.waitForTimeout(500);

  let shown = -1;
  for (let f = 0; f < frames; f++) {
    const t = f / fps;
    const s = await at(ease((t - t0) / (t1 - t0)));
    await step();
    if (s.dominant !== shown) { // a new plate takes over: let its image decode (real time) and draw it again
      shown = s.dominant;
      await page.waitForTimeout(350);
      await at(ease((t - t0) / (t1 - t0)));
      await page.evaluate(() => window.__vtStep(0));
    } else {
      await page.waitForTimeout(25);
    }
    await page.screenshot({ path: path.join(outDir, `${String(f).padStart(4, '0')}.jpg`), type: 'jpeg', quality: 95 });
    if (f % 30 === 0 || f === frames - 1) log(`atlas frame ${f}/${frames} depth ${s.depth.toFixed(2)} plate ${s.dominant + 1}`);
  }
  await browser.close();
}

module.exports = { captureAtlas };
