'use strict';
// floorfit frames: the sharpest frame per interval from a walkthrough video, upright, with a list and sheets.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { parseProbe, sharpness, stamp } = require('../frames.js');

const CLI = path.join(__dirname, '..', 'cli.js');
const hasTool = cmd => !spawnSync(cmd, ['-version']).error;
const ffmpeg = hasTool('ffmpeg') && hasTool('ffprobe');
const magick = hasTool('magick') || hasTool('montage');

// A JPEG's size from its start-of-frame marker.
function jpegSize(file) {
  const b = fs.readFileSync(file);
  for (let i = 2; i < b.length;) {
    const marker = b[i + 1], len = b.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xc3) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += 2 + len;
  }
  return null;
}

test('probe output with repeated keys takes the first of each, and a quarter turn makes a landscape frame portrait', () => {
  const p = parseProbe('width=1920\nheight=1080\ncolor_transfer=arib-std-b67\nrotation=-90\nTAG:rotate=90\nrotation=0\nduration=12.5\nduration=N/A\n');
  assert.deepEqual(p, { duration: 12.5, width: 1920, height: 1080, rotation: -90, portrait: true, hdr: true });
  assert.equal(parseProbe('width=640\nheight=480\nduration=3\n').portrait, false);
  assert.equal(stamp(7.5), 't007.50');
  // Sharp edges score higher than a flat field.
  const pgm = (w, h, f) => Buffer.concat([Buffer.from(`P5\n${w} ${h}\n255\n`, 'latin1'), Buffer.from(Array.from({ length: w * h }, (_, i) => f(i % w, Math.floor(i / w))))]);
  assert.ok(sharpness(pgm(16, 16, x => (x % 2 ? 255 : 0))) > sharpness(pgm(16, 16, () => 128)));
});

test('frames keeps the sharpest frame in each interval, upright, with sharpest.csv and contact sheets', { skip: !ffmpeg && 'ffmpeg isn\'t installed' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'floorfit-frames-test-'));
  const plain = path.join(dir, 'plain.mp4'), video = path.join(dir, 'turned.mp4'), out = path.join(dir, 'out');
  // Two seconds of test pattern, blurred for the first half of each second, stored landscape but marked to
  // play turned a quarter, like a phone held upright.
  const make = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=160x120:rate=12:duration=2',
    '-vf', "boxblur=8:enable='lt(mod(t,1),0.5)'", '-pix_fmt', 'yuv420p', plain], { encoding: 'utf8' });
  assert.equal(make.status, 0, make.stderr);
  const turn = spawnSync('ffmpeg', ['-v', 'error', '-display_rotation', '90', '-i', plain, '-c', 'copy', video], { encoding: 'utf8' });
  assert.equal(turn.status, 0, turn.stderr);
  const args = [CLI, 'frames', video, '-o', out, '--fps', '6', '--per', '1', '--json'];
  if (!magick) args.push('--no-sheets');
  const r = spawnSync(process.execPath, args, { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const res = JSON.parse(r.stdout);
  assert.equal(res.portrait, true);
  // One frame per second, each from the sharp half.
  assert.equal(res.kept.length, 2);
  for (const k of res.kept) assert.ok(k.seconds % 1 >= 0.5, `kept ${k.file}`);
  assert.deepEqual(res.kept.map(k => k.file), res.kept.map(k => `${stamp(k.seconds)}.jpg`));
  assert.deepEqual(jpegSize(path.join(out, res.kept[0].file)), [120, 160]);
  const csv = fs.readFileSync(path.join(out, 'sharpest.csv'), 'utf8').trim().split('\n');
  assert.equal(csv[0], 'file,seconds,sharpness');
  assert.equal(csv.length, 3);
  if (magick) assert.ok(fs.existsSync(path.join(out, 'sheet-001.jpg')));
});

test('frames says which tool is missing and exits 2', { skip: !ffmpeg && 'ffmpeg isn\'t installed' }, () => {
  const r = spawnSync(process.execPath, [CLI, 'frames', __filename, '-o', os.tmpdir()], { encoding: 'utf8', env: { ...process.env, PATH: '/nonexistent' } });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /ffmpeg isn't installed/);
});
