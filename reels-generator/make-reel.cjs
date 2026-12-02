#!/usr/bin/env node
// MedArt reel generator: one config file → one ready-to-post 9:16 MP4 (1080x1920, H.264, 30 fps).
//
//   node make-reel.cjs                      # reel.config.json
//   node make-reel.cjs reel-02.config.json  # another reel (keep configs in this folder: their paths are relative to them)
//   node make-reel.cjs --fresh              # redo every step (otherwise unchanged steps come from cache/)
//
// Steps, each cached under cache/<name>/<step> and redone only when its settings or its script change:
//   atlas     the background: a live MedArt Atlas Zoom dive recorded frame by frame (lib/capture-atlas.cjs)
//   reaction  the reaction clip, cut out (person only, white sticker outline) at its size in the reel (lib/cutout.py)
//   hook      the centred caption as transparent frames (lib/render-hook.cjs)
//   compose   everything stacked + the reaction's soundtrack → the MP4 (lib/compose.cjs)
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { captureAtlas } = require('./lib/capture-atlas.cjs');
const { renderHook } = require('./lib/render-hook.cjs');
const { compose, probe } = require('./lib/compose.cjs');

const HERE = __dirname;
const argv = process.argv.slice(2);
const cfgPath = path.resolve(argv.find((a) => !a.startsWith('--')) || path.join(HERE, 'reel.config.json'));
const fresh = argv.includes('--fresh');
const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
const at = (p) => path.resolve(path.dirname(cfgPath), p);
const log = (m) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${m}`);

const { width = 1080, height = 1920, fps = 30 } = cfg;
const reaction = { cropTop: 0, scale: 1, top: 0.58, offsetX: 0, offsetY: 0, outline: 9, shadow: true, whiteBalance: 0, model: './models/u2net_human_seg.onnx', ...cfg.reaction };
reaction.source = at(reaction.source);
reaction.model = at(reaction.model);
for (const [what, file] of [['reaction clip', reaction.source], ['segmentation model', reaction.model]]) {
  if (!fs.existsSync(file)) { console.error(`Missing ${what}: ${file} (see README.md)`); process.exit(1); }
}

// Length: the reaction clip's own (its soundtrack plays whole), kept within durationRange; or a fixed number.
const [minS, maxS] = cfg.durationRange || [7, 9];
const seconds = cfg.duration === 'auto' || cfg.duration == null
  ? Math.min(maxS, Math.max(minS, probe(reaction.source).duration))
  : +cfg.duration;
const frames = Math.round(seconds * fps);
log(`${cfg.name || 'reel'}: ${frames} frames, ${(frames / fps).toFixed(2)} s at ${fps} fps, ${width}x${height}`);

const slug = String(cfg.name || 'reel').replace(/[^\w.-]+/g, '-').replace(/^\.+/, '') || 'reel';
const cacheDir = path.join(HERE, 'cache', slug);
const hashOf = (...parts) => crypto.createHash('sha256').update(parts.map((p) => (typeof p === 'string' ? p : JSON.stringify(p))).join('\0')).digest('hex').slice(0, 16);
const fileHash = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

/** Runs `make` into cache/<name>/<step> unless that folder already holds the frames for the same key. */
async function step(name, key, make) {
  const dir = path.join(cacheDir, name);
  const stamp = path.join(dir, '.key');
  const have = fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8') === key;
  if (have && !fresh) { log(`${name}: cached`); return dir; }
  fs.rmSync(path.join(cacheDir, name), { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const t0 = Date.now();
  await make(dir);
  fs.writeFileSync(stamp, key);
  log(`${name}: done in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  return dir;
}

(async () => {
  const bg = { type: 'atlas', holdStart: 0.25, diveToPlate: 7, startDepth: 0, endPush: 0.4, focusY: 0.27, hide: ['#hint', '.ctrl', '#toast', '.dock'], ...cfg.background };
  if (bg.type === 'video') bg.file = at(bg.file);

  // The cut-out (python, CPU-bound) runs while the browser records the background.
  const cut = path.join(HERE, 'lib/cutout.py');
  const reactionStep = step('reaction', hashOf(reaction, fps, frames, fileHash(reaction.source), fileHash(cut)), (dir) => new Promise((ok, ko) => {
    const settings = { ...reaction, clip: reaction.source, out: dir, frames, fps, width, height };
    const p = spawn('python3', ['-I', cut, JSON.stringify(settings)], { stdio: ['ignore', 'pipe', 'inherit'] });
    p.stdout.on('data', (d) => String(d).trim().split('\n').forEach((l) => log(l)));
    p.on('error', ko);
    p.on('close', (code) => (code === 0 ? ok() : ko(new Error(`cut-out failed (${code})`))));
  }));
  reactionStep.catch(() => {});

  const atlasDir = bg.type === 'atlas'
    ? await step('atlas', hashOf(bg, width, height, fps, frames, fileHash(path.join(HERE, 'lib/capture-atlas.cjs'))),
      (dir) => captureAtlas({ bg, width, height, fps, frames, outDir: dir, log }))
    : null;

  const reactionDir = await reactionStep;

  const hook = { centerY: 0.5, appearAt: 0.15, lineDelay: 0, ...cfg.hook };
  const fontDir = path.join(HERE, 'assets/fonts');
  const hookDir = await step('hook', hashOf(hook, width, height, fps, frames, fileHash(path.join(HERE, 'lib/render-hook.cjs'))),
    (dir) => renderHook({ hook, width, height, fps, frames, outDir: dir, fontDir, log }));

  const output = at(cfg.output || `../reels-output/${slug}.mp4`);
  const audio = reaction.audio === 'none' ? null
    : { file: reaction.audio && reaction.audio !== 'source' ? at(reaction.audio) : reaction.source, lufs: cfg.lufs ?? -10, fadeOut: 0.35 };
  log('compose: encoding');
  const out = compose({ width, height, fps, frames, background: bg, atlasDir, reactionDir, hookDir, audio, output, log });
  const mb = fs.statSync(output).size / 1e6;
  log(`✔ ${path.relative(process.cwd(), output)}: ${out.video.width}x${out.video.height}, ${out.duration.toFixed(2)} s, ${mb.toFixed(1)} MB`);
})().catch((e) => { console.error(e); process.exit(1); });
