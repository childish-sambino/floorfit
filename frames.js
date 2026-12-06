'use strict';
// Frames from a walkthrough video: extracts frames at `fps`, scores each one's sharpness by edge strength,
// keeps the sharpest in each `per`-second interval as t<seconds>.jpg, and writes sharpest.csv and contact
// sheets labeled with the time. Shells out to ffmpeg and ffprobe, and to ImageMagick for the sheets.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

class MissingTool extends Error {}

function run(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 26 });
  if (r.error && r.error.code === 'ENOENT') throw new MissingTool(`${cmd} isn't installed (or isn't on PATH)`);
  if (r.status !== 0) throw new Error(`${cmd} failed: ${(r.stderr || '').trim().split('\n').slice(-3).join(' ')}`);
  return r.stdout;
}
function has(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf8' });
  return !(r.error && r.error.code === 'ENOENT');
}

// What ffprobe says about the video. Its default output is one key=value per line, and a phone video can
// repeat keys (side data and tags both carry a rotation, HDR adds more side data), so take the first of each.
function probe(video) {
  const out = run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries',
    'format=duration:stream=width,height,color_transfer:stream_side_data=rotation:stream_tags=rotate', '-of', 'default=noprint_wrappers=1', video]);
  return parseProbe(out);
}
function parseProbe(text) {
  const first = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^(?:TAG:)?([\w]+)=(.*)$/);
    if (m && !(m[1] in first) && m[2] !== 'N/A' && m[2] !== '') first[m[1]] = m[2];
  }
  const rotation = Number(first.rotation != null ? first.rotation : first.rotate || 0);
  return {
    duration: Number(first.duration) || null,
    width: Number(first.width) || null, height: Number(first.height) || null,
    rotation,
    // A quarter turn swaps the frame's sides; ffmpeg applies it when decoding.
    portrait: Math.abs(rotation) % 180 === 90 ? Number(first.width) > Number(first.height) : Number(first.height) > Number(first.width),
    hdr: /smpte2084|arib-std-b67/.test(first.color_transfer || ''),
  };
}

// Edge strength: the variance of a 4-neighbor Laplacian over a grayscale PGM. Blur flattens it.
function sharpness(pgm) {
  const head = pgm.toString('latin1', 0, 64).match(/^P5\s+(\d+)\s+(\d+)\s+(\d+)\s/);
  if (!head) throw new Error('not a binary PGM');
  const w = Number(head[1]), h = Number(head[2]), px = pgm.subarray(head[0].length);
  let sum = 0, sq = 0, n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const v = px[i - 1] + px[i + 1] + px[i - w] + px[i + w] - 4 * px[i];
      sum += v; sq += v * v; n++;
    }
  }
  return n ? sq / n - (sum / n) ** 2 : 0;
}

// A font for the sheets' labels: FLOORFIT_FONT, one ImageMagick knows, or a common system font file.
// ImageMagick often ships with no fonts configured, and then any label fails.
function sheetFont(magick) {
  if (process.env.FLOORFIT_FONT) return process.env.FLOORFIT_FONT;
  const r = spawnSync(magick[0], ['-list', 'font'], { encoding: 'utf8' });
  const known = ((r.stdout || '').match(/glyphs:\s*(\S+)/) || [])[1];
  if (known && fs.existsSync(known)) return known;
  return ['/System/Library/Fonts/Helvetica.ttc', '/System/Library/Fonts/Supplemental/Arial.ttf', '/Library/Fonts/Arial.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', '/usr/share/fonts/dejavu/DejaVuSans.ttf', 'C:\\Windows\\Fonts\\arial.ttf'].find(f => fs.existsSync(f)) || null;
}

const stamp = t => `t${t.toFixed(2).padStart(6, '0')}`;

function frames(video, outDir, opts) {
  opts = opts || {};
  const fps = opts.fps || 6, per = opts.per || 0.5;
  if (!fs.existsSync(video)) throw new Error(`no video at ${video}`);
  run('ffmpeg', ['-version']);
  run('ffprobe', ['-version']);
  const magick = opts.sheets === false ? null : has('magick', ['-version']) ? ['magick', 'montage'] : has('montage', ['-version']) ? ['montage'] : null;
  if (opts.sheets !== false && !magick) throw new MissingTool('ImageMagick isn\'t installed, so no contact sheets (install it, or pass --no-sheets)');
  const info = probe(video);
  fs.mkdirSync(outDir, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'floorfit-frames-'));
  try {
    // ffmpeg turns a rotated (portrait phone) video upright as it decodes. A JPEG holds 8 bits, so an HDR
    // or 10-bit video converts on the way out.
    run('ffmpeg', ['-v', 'error', '-i', video, '-vf', `fps=${fps},format=yuvj420p`, '-q:v', '3', path.join(tmp, 'f%06d.jpg')]);
    run('ffmpeg', ['-v', 'error', '-i', video, '-vf', `fps=${fps},scale=320:-2,format=gray`, path.join(tmp, 'g%06d.pgm')]);
    const grays = fs.readdirSync(tmp).filter(f => f.endsWith('.pgm')).sort();
    const best = new Map();
    grays.forEach((g, i) => {
      const t = i / fps, slot = Math.floor(t / per + 1e-9), score = sharpness(fs.readFileSync(path.join(tmp, g)));
      const cur = best.get(slot);
      if (!cur || score > cur.score) best.set(slot, { t, score, src: g.replace(/^g/, 'f').replace(/\.pgm$/, '.jpg') });
    });
    const kept = [...best.values()].sort((a, b) => a.t - b.t).map(k => {
      const file = `${stamp(k.t)}.jpg`;
      fs.copyFileSync(path.join(tmp, k.src), path.join(outDir, file));
      return { file, seconds: Math.round(k.t * 100) / 100, score: Math.round(k.score * 10) / 10 };
    });
    fs.writeFileSync(path.join(outDir, 'sharpest.csv'), 'file,seconds,sharpness\n' + kept.map(k => `${k.file},${k.seconds},${k.score}`).join('\n') + '\n');
    const sheets = [];
    if (magick) {
      const perSheet = opts.perSheet || 20, font = sheetFont(magick);
      for (let i = 0; i < kept.length; i += perSheet) {
        const batch = kept.slice(i, i + perSheet), sheet = `sheet-${String(sheets.length + 1).padStart(3, '0')}.jpg`;
        const args = [...magick.slice(1)];
        if (font) args.push('-font', font);
        // With no font to label with, the sheets go unlabeled; the kept files still carry the time.
        for (const k of batch) args.push(...(font ? ['-label', `${k.seconds.toFixed(2)} s`] : []), path.join(outDir, k.file));
        args.push('-tile', '5x', '-geometry', '320x320>+4+4', '-pointsize', '14', path.join(outDir, sheet));
        run(magick[0], args);
        sheets.push(sheet);
      }
    }
    return { video, fps, per, frames: grays.length, kept, sheets, ...info };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

module.exports = { frames, parseProbe, sharpness, stamp, MissingTool };
