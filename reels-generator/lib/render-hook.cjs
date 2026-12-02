// Hook: the centred caption, rendered by Chromium (real Arabic shaping, Cairo Black, colour emoji) as transparent PNG
// frames the size of the reel: a translucent rounded band, white text with a thick black outline and a drop shadow,
// popping in line by line. "*words*" in a line are highlighted in the accent colour. A line too long for the band
// shrinks the whole text to fit, so any new hook just works.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

// fontsource's Cairo comes in subsets, each for its own characters
const RANGES = {
  arabic: 'U+0600-06FF,U+0750-077F,U+0870-088E,U+0890-0891,U+0897-08E1,U+08E3-08FF,U+200C-200E,U+2010-2011,U+204F,U+2E41,U+FB50-FDFF,U+FE70-FE74,U+FE76-FEFC',
  latin: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD',
};

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const markup = (line) => esc(line).replace(/\*([^*]+)\*/g, '<span class="hi">$1</span>');

function fontFaces(fontDir, weight) {
  return Object.entries(RANGES).map(([subset, range]) => {
    const b64 = fs.readFileSync(path.join(fontDir, `cairo-${subset}-${weight}-normal.woff2`)).toString('base64');
    return `@font-face{font-family:Cairo;font-style:normal;font-weight:${weight};font-display:block;src:url(data:font/woff2;base64,${b64}) format('woff2');unicode-range:${range}}`;
  }).join('\n');
}

function html(hook, width, height, fontDir) {
  const h = {
    fontSize: 62, lineHeight: 1.42, weight: 900, maxWidth: 960, padX: 40, padY: 22, radius: 30, stroke: 13,
    boxOpacity: 0.55, accent: '#FFD60A', color: '#FFFFFF', centerY: 0.5, box: true, ...hook,
  };
  const lines = h.lines.map((l) => `<div class="line"><span class="under">${markup(l)}</span><span class="over">${markup(l)}</span></div>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><style>
${fontFaces(fontDir, h.weight)}
html,body{margin:0;width:${width}px;height:${height}px;background:transparent;overflow:hidden}
#hook{position:absolute;left:50%;top:${Math.round(h.centerY * height)}px;transform:translate(-50%,-50%)}
#wrap{position:relative;padding:${h.padY}px ${h.padX}px;transform-origin:50% 50%}
#box{position:absolute;inset:0;border-radius:${h.radius}px;display:${h.box ? 'block' : 'none'};
  background:rgba(6,8,14,${h.boxOpacity});box-shadow:0 18px 48px rgba(0,0,0,.38),inset 0 0 0 2px rgba(255,255,255,.12)}
.line{position:relative;display:grid;justify-items:center;direction:rtl;white-space:nowrap;
  font-family:Cairo,'Noto Color Emoji',sans-serif;font-weight:${h.weight};font-size:${h.fontSize}px;line-height:${h.lineHeight}}
.line>span{grid-area:1/1}
.under{color:#000;-webkit-text-stroke:${h.stroke}px #000;text-shadow:0 6px 14px rgba(0,0,0,.55)}
.over{color:${h.color}}
.over .hi{color:${h.accent}}
</style></head><body><div id="hook" dir="rtl"><div id="wrap"><div id="box"></div>${lines}</div></div></body></html>`;
}

async function renderHook({ hook, width, height, fps, frames, outDir, fontDir, log = () => {} }) {
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  await page.setContent(html(hook, width, height, fontDir));
  const fit = await page.evaluate(async ({ lines, maxWidth, fontSize }) => {
    for (const w of ['900', '800']) for (const s of ['كي', 'EMD 60']) await document.fonts.load(`${w} 40px Cairo`, s).catch(() => {});
    await document.fonts.ready;
    const widest = () => Math.max(...[...document.querySelectorAll('.over')].map((e) => e.getBoundingClientRect().width));
    let size = fontSize;
    if (widest() > maxWidth) {
      size = Math.floor(fontSize * maxWidth / widest());
      document.querySelectorAll('.line').forEach((e) => { e.style.fontSize = `${size}px`; });
    }
    return { size, widest: Math.round(widest()), cairo: document.fonts.check(`900 ${size}px Cairo`, lines.join(' ')) };
  }, { lines: hook.lines, maxWidth: hook.maxWidth || 960, fontSize: hook.fontSize || 62 });
  log(`hook: font ${fit.size}px, widest line ${fit.widest}px, Cairo loaded: ${fit.cairo}`);

  // The animation, on the page's own timeline, seeked frame by frame. Lines revealed one by one grow the band
  // downwards from its final top edge, so the band is never emptier than its text and no line ever moves.
  const end = await page.evaluate(({ appearAt, lineDelay, centerY, H }) => {
    const ease = 'cubic-bezier(.2,.8,.2,1)';
    const hookEl = document.getElementById('hook'), wrap = document.getElementById('wrap');
    const lines = [...document.querySelectorAll('.line')];
    const heights = lines.map((el) => el.getBoundingClientRect().height);
    hookEl.style.top = `${Math.round(centerY * H - wrap.getBoundingClientRect().height / 2)}px`;
    hookEl.style.transform = 'translate(-50%, 0)';
    const anims = [wrap.animate([
      { opacity: 0, transform: 'scale(.72)' },
      { opacity: 1, transform: 'scale(1.05)', offset: 0.6 },
      { opacity: 1, transform: 'scale(1)' },
    ], { duration: 380, delay: appearAt * 1000, easing: ease, fill: 'both' })];
    lines.forEach((el, i) => {
      const grow = lineDelay > 0 && i > 0;
      const h = (x) => (grow ? { height: `${x}px` } : {});
      anims.push(el.animate([
        { opacity: 0, transform: 'translateY(24px) scale(.9)', ...h(0) },
        { opacity: 1, transform: 'translateY(-4px) scale(1.04)', offset: 0.65, ...h(heights[i]) },
        { opacity: 1, transform: 'none', ...h(heights[i]) },
      ], { duration: 320, delay: (appearAt + 0.08 + i * lineDelay) * 1000, easing: ease, fill: 'both' }));
    });
    anims.forEach((a) => a.pause());
    window.__seek = (ms) => anims.forEach((a) => { a.currentTime = ms; });
    return Math.max(...anims.map((a) => a.effect.getComputedTiming().endTime)) / 1000;
  }, { appearAt: hook.appearAt ?? 0.15, lineDelay: hook.lineDelay ?? 0, centerY: hook.centerY ?? 0.5, H: height });

  // Before it appears and after it settles every frame is the same image: rendered once, then linked.
  const first = Math.floor((hook.appearAt ?? 0.15) * fps), last = Math.min(frames - 1, Math.ceil(end * fps) + 1);
  const file = (f) => path.join(outDir, `${String(f).padStart(4, '0')}.png`);
  for (let f = 0; f < frames; f++) {
    const src = f > 0 && f <= first ? file(0) : f > last ? file(last) : null;
    if (src) { fs.rmSync(file(f), { force: true }); fs.linkSync(src, file(f)); continue; }
    await page.evaluate((ms) => window.__seek(ms), (f / fps) * 1000);
    await page.screenshot({ path: file(f), omitBackground: true });
  }
  await browser.close();
  log(`hook: ${frames} frames (animated ${first}–${last})`);
}

module.exports = { renderHook };
