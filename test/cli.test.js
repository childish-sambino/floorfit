'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const CLI = path.join(__dirname, '..', 'cli.js');
const SAMPLE = path.join(__dirname, '..', 'examples', 'sample-house', 'house.json');
const cli = (...args) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'floorfit-test-'));

test('check prints pass and fail per option, conflicts, outlets, and clearances, and exits 1 on a conflict', () => {
  const r = cli('check', SAMPLE);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /^PASS {2}A\. Workout in the bedroom$/m);
  assert.match(r.stdout, /^FAIL {2}B\. Workout in the living room$/m);
  assert.match(r.stdout, /conflict {2}55" TV: the family screen is also the workout screen/);
  assert.match(r.stdout, /outlet {4}Exercise bike: nearest is 1 ft 1 in away \(Living outlet, west wall\)/);
  assert.match(r.stdout, /clearance Washer: door clearance: 24" in front \(has 2 ft\)/);
  assert.match(r.stdout, /1 of 2 options pass\./);
});

test('check exits 0 when every checked option passes', () => {
  const r = cli('check', SAMPLE, '--option', 'A');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout, /Workout in the living room/);
});

test('check --json reports structured results', () => {
  const r = cli('check', SAMPLE, '--json');
  const out = JSON.parse(r.stdout);
  assert.deepEqual(out.options.map(o => [o.id, o.pass]), [['A', true], ['B', false]]);
  const b = out.options[1].results.filter(x => x.severity === 'conflict');
  assert.ok(b.some(x => x.kind === 'distinct-screens' && x.pieces[0] === 'tv'));
});

test('check --moves applies a viewer export first, in either export format', () => {
  const dir = tmp();
  const exp = path.join(dir, 'export.json');
  // Move B's mat back where A has it, in front of the bedroom TV.
  fs.writeFileSync(exp, JSON.stringify({ house: 'sample-house', toggles: { leaf: false }, options: { B: { moved: [{ id: 'mat', left: 324, top: 33.5, rot: 90 }] } } }));
  const r = cli('check', SAMPLE, '--option', 'B', '--moves', exp);
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /PASS {2}B\. .*with 1 moved: mat/);
  fs.writeFileSync(exp, JSON.stringify({ tableExtended: false, options: { B: { moved: [{ id: 'mat', left_in: 324, top_in: 33.5, rot: 90 }] } } }));
  assert.equal(cli('check', SAMPLE, '--option', 'B', '--moves', exp).status, 0);
  // And a move that breaks A: the bike onto the sofa.
  fs.writeFileSync(exp, JSON.stringify({ options: { A: { moved: [{ id: 'bike', left: 60, top: 40, rot: 0 }] } } }));
  const bad = cli('check', SAMPLE, '--option', 'A', '--moves', exp);
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /Sleeper sofa overlaps Exercise bike/);
});

test('check --toggle turns a toggle on', () => {
  const r = cli('check', SAMPLE, '--option', 'A', '--toggle', 'leaf');
  assert.match(r.stdout, /^Toggles on: Table leaf in$/m);
  assert.equal(cli('check', SAMPLE, '--toggle', 'nope').status, 2);
});

test('usage errors exit 2 with a message', () => {
  const r = cli('check', SAMPLE, '--option', 'Z');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /no option "Z"/);
  assert.equal(cli('frobnicate').status, 2);
});

test('place --save writes an option that check passes', () => {
  const dir = tmp();
  const file = path.join(dir, 'house.json');
  fs.copyFileSync(SAMPLE, file);
  const r = cli('place', file, '--option', 'A', '--piece', 'bookcase', '--room', 'living', '--prefer', 'against-wall', 'far-from-door', '--top', '3', '--save', 'A2');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^1\. score/m);
  assert.match(r.stdout, /Saved the best layout as option A2/);
  const saved = JSON.parse(fs.readFileSync(file, 'utf8')).options.A2;
  assert.equal(saved.extends, 'A');
  assert.equal(saved.add[0].id, 'bookcase');
  const c = cli('check', file, '--option', 'A2');
  assert.equal(c.status, 0, c.stdout);
});

test('build writes one HTML file with everything inlined', () => {
  const dir = tmp();
  const out = path.join(dir, 'layout.html');
  const r = cli('build', SAMPLE, '-o', out);
  assert.equal(r.status, 0, r.stderr);
  const html = fs.readFileSync(out, 'utf8');
  assert.match(html, /<title>123 Main St: layout options<\/title>/);
  assert.match(html, /FloorfitViewer\.start\(\{/);
  assert.doesNotMatch(html, /<script src=/);
  assert.equal(html.match(/<\/script>/g).length, 3, 'no stray script end tags from the inlined data');
});

test('build escapes house text that looks like markup', () => {
  const { buildHtml } = require('../build.js');
  const house = JSON.parse(fs.readFileSync(SAMPLE, 'utf8'));
  house.options.A.summary = 'Ends early </script><script>alert(1)</script>';
  const html = buildHtml(house, { baseDir: path.dirname(SAMPLE) });
  assert.equal(html.match(/<\/script>/g).length, 3);
  assert.match(html, /Ends early \\u003c\/script>/);
});

test('check on a record lists findings, marks trace errors, and fails only on a trace error', () => {
  const { house } = require('./helpers.js');
  const dir = tmp(), file = path.join(dir, 'house.json');
  const box = { id: 'b', type: 'box', floor: 'main', x: 3, y: 60, rot: 0 };
  const write = placements => fs.writeFileSync(file, JSON.stringify(house({ rules: [{ kind: 'not-in-front-of-window' }, { kind: 'no-overlap' }], options: { R: { title: 'As found', mode: 'as-is', placements } } })));
  write([box]);
  let r = cli('check', file);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^PASS {2}As found$/m);
  assert.match(r.stdout, /A record of the house as it stands/);
  assert.match(r.stdout, /^ {4}Findings: where the house falls short of the rules\n {6}Box: in front of a window$/m);
  assert.doesNotMatch(r.stdout, /conflict/);
  write([box, { id: 'c', type: 'bookcase', floor: 'main', x: 10, y: 66, rot: 0 }]);
  r = cli('check', file);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^ {4}trace error Box overlaps Bookcase \(physically impossible; the trace or a measurement is wrong\)$/m);
});
