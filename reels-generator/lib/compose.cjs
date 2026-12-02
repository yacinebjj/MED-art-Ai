// Compose: background + reaction cut-out (bottom, centred) + hook on top, with the reaction's own soundtrack
// (loudness-normalised in two passes to -14 LUFS, the level Reels/TikTok play at, then faded out), encoded for
// posting: H.264 High 4.2, yuv420p BT.709, 30 fps CFR, AAC 48 kHz stereo, moov atom first (+faststart).
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

function run(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error(`${cmd} exited ${r.status}\n${(r.stderr || '').slice(-3000)}`);
  return r;
}

/** Streams of a media file: { duration, video: {width, height, start}, audio: {start} | null }. */
function probe(file) {
  const r = run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height,start_time', '-of', 'json', file]);
  const j = JSON.parse(r.stdout);
  const v = j.streams.find((s) => s.codec_type === 'video');
  const a = j.streams.find((s) => s.codec_type === 'audio');
  return {
    duration: +j.format.duration,
    video: v ? { width: v.width, height: v.height, start: +(v.start_time || 0) } : null,
    audio: a ? { start: +(a.start_time || 0) } : null,
  };
}

/** Audio filter for `seconds` of the source's soundtrack, in sync with its first video frame. */
function audioChain(src, seconds, { lufs = -14, fadeOut = 0.35 } = {}) {
  const p = probe(src);
  if (!p.audio) return null;
  const lead = p.audio.start - (p.video ? p.video.start : 0); // > 0: the sound starts after the picture
  const align = lead > 0.001 ? `adelay=${Math.round(lead * 1000)}:all=1,` : lead < -0.001 ? `atrim=start=${-lead},` : '';
  const base = `${align}asetpts=PTS-STARTPTS,apad,atrim=0:${seconds.toFixed(4)}`;
  // pass 1: measure the loudness of exactly what is kept
  const m = run('ffmpeg', ['-hide_banner', '-nostats', '-i', src, '-vn', '-af', `${base},loudnorm=I=${lufs}:TP=-1.5:LRA=11:print_format=json`, '-f', 'null', '-']);
  const json = m.stderr.slice(m.stderr.lastIndexOf('{'), m.stderr.lastIndexOf('}') + 1);
  const L = JSON.parse(json);
  const norm = Number.isFinite(+L.input_i) && +L.input_i > -70
    ? `loudnorm=I=${lufs}:TP=-1.5:LRA=11:measured_I=${L.input_i}:measured_TP=${L.input_tp}:measured_LRA=${L.input_lra}:measured_thresh=${L.input_thresh}:offset=${L.target_offset}:linear=true`
    : 'anull'; // silent source: nothing to normalise
  return { filter: `${base},${norm},aresample=48000,afade=t=in:d=0.02,afade=t=out:st=${(seconds - fadeOut).toFixed(4)}:d=${fadeOut}`, measured: +L.input_i };
}

function compose({ width, height, fps, frames, background, atlasDir, reactionDir, hookDir, audio, output, log = () => {} }) {
  const seconds = frames / fps;
  const geo = JSON.parse(fs.readFileSync(path.join(reactionDir, 'geometry.json'), 'utf8')); // where the cut-out goes
  const args = ['-hide_banner', '-y', '-loglevel', 'error', '-stats'];
  let bg;
  if (background.type === 'video') {
    args.push('-ss', String(background.start || 0), '-i', background.file);
    bg = `[0:v]fps=${fps},scale=${width}:${height}:force_original_aspect_ratio=increase:flags=lanczos,crop=${width}:${height},setsar=1,format=rgb24[bg]`;
  } else {
    args.push('-framerate', String(fps), '-i', path.join(atlasDir, '%04d.jpg'));
    bg = `[0:v]scale=${width}:${height}:flags=lanczos,setsar=1,format=rgb24[bg]`;
  }
  args.push('-framerate', String(fps), '-i', path.join(reactionDir, '%04d.png'));
  args.push('-framerate', String(fps), '-i', path.join(hookDir, '%04d.png'));
  const filters = [
    bg,
    `[bg][1:v]overlay=x=${geo.x}:y=${geo.y}:format=rgb[v1]`,
    `[v1][2:v]overlay=0:0:format=rgb[v2]`,
    `[v2]scale=out_color_matrix=bt709:out_range=tv,format=yuv420p[v]`,
  ];
  const maps = ['-map', '[v]'];
  if (audio) {
    const a = audioChain(audio.file, seconds, audio);
    if (a) {
      args.push('-i', audio.file);
      filters.push(`[3:a]${a.filter}[a]`);
      maps.push('-map', '[a]');
      log(`audio: source at ${a.measured.toFixed(1)} LUFS, normalised to ${audio.lufs ?? -14} LUFS`);
    }
  }
  fs.mkdirSync(path.dirname(output), { recursive: true });
  args.push('-filter_complex', filters.join(';'), ...maps,
    '-frames:v', String(frames), '-t', seconds.toFixed(4), '-r', String(fps),
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-profile:v', 'high', '-level:v', '4.2', '-pix_fmt', 'yuv420p',
    '-x264-params', 'aq-mode=3', '-g', String(fps * 2), '-maxrate', '25M', '-bufsize', '50M',
    '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv',
    '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2',
    '-movflags', '+faststart', output);
  run('ffmpeg', args);
  return probe(output);
}

module.exports = { compose, probe, run };
