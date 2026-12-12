'use strict';
// floorfit audit: fixture notes against the house file, and the door format it checks doors with.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const F = require('../engine.js');
const { audit } = require('../audit.js');
const { house, floor, run } = require('./helpers.js');

function model() {
  const f = floor();
  f.rooms[0].aliases = ['Family room'];
  f.overheads = [{ a: [0, 130], b: [0, 170], depth: 12, bottom: 60, label: 'wall cabinet' }];
  return F.load(house({ floors: { main: f } }));
}
const W = (extra) => ({ kind: 'window', room: 'living', wall: 'W', from: 'NW', ...extra });
const statusOf = (m, notes) => audit(m, notes).map(r => `${r.status}: ${r.detail}`);

test('audit matches windows by room and wall, and reports missing and off ones', () => {
  const m = model();
  assert.deepEqual(statusOf(m, [W({ start: 40, end: 120 })]), ['ok: house 40-120 in from NW; notes 40-120']);
  assert.deepEqual(statusOf(m, [W({ start: 40, end: 140 })]), ['off: house 40-120 in from NW; notes 40-140, 20 in off']);
  // Notes in the hand-kept shape: room names and aliases, `_in` fields, and the kind from a sill height.
  assert.deepEqual(statusOf(m, [{ room: 'Family room', wall: 'W', from_corner: 'NW', start_in: 45, end_in: 115, sill_in: 30 }]),
    ['ok: house 40-120 in from NW; notes 45-115']);
  assert.deepEqual(statusOf(m, [{ room: 'Bedroom', wall: 'E', from_corner: 'NE', start_in: 40, end_in: 100, sill_in: 30 }]),
    ['missing: notes 40-100 in from NE; nothing traced there']);
  assert.equal(audit(m, [{ room: 'Attic', wall: 'N', start: 1, end: 2, sill: 3 }])[0].status, 'unknown-room');
  // Two windows traced as one segment are off: each window gets its own, with the wall between.
  const merged = '; one traced window covers 2 in the notes, so trace each with the wall between';
  assert.deepEqual(statusOf(m, [W({ start: 40, end: 75 }), W({ start: 82, end: 120 })]),
    [`off: house 40-120 in from NW; notes 40-75${merged}`, `off: house 40-120 in from NW; notes 82-120${merged}`]);
});

test('audit checks overheads\' position, bottom, and depth', () => {
  const m = model();
  const note = { room: 'living', wall: 'W', from_corner: 'NW', start_in: 130, end_in: 170, depth_in: 12 };
  assert.deepEqual(statusOf(m, [{ ...note, bottom_in: 61 }]), ['ok: house 130-170 in from NW; notes 130-170']);
  assert.deepEqual(statusOf(m, [{ ...note, bottom_in: 52 }]), ['off: house 130-170 in from NW; notes 130-170; bottom 60 vs 52 in the notes']);
  assert.equal(audit(m, [{ room: 'living', wall: 'W', from_corner: 'over the sofa', bottom_in: 52 }])[0].status, 'skipped');
});

test('audit compares overhead notes only with wall-hung overheads, not a counter\'s overhang', () => {
  const f = floor();
  f.fixtures = [{ rect: [100, 0, 160, 40], label: 'Peninsula', counter: { side: 'south', overhang: 10 } }];
  const m = F.load(house({ floors: { main: f } }));
  assert.deepEqual(statusOf(m, [{ room: 'living', wall: 'W', from_corner: 'NW', start_in: 130, end_in: 170, bottom_in: 60, depth_in: 12 }]),
    ['missing: notes 130-170 in from NW; nothing traced there']);
});

test('doors: hinge and opensInto set handedness, and audit compares type, hinge end, and the room it opens into', () => {
  const f = floor();
  f.doors[1] = { id: 'inner', a: [240, 60], b: [240, 96], hinge: 'b', opensInto: 'living' };
  const m = F.load(house({ floors: { main: f } }));
  const d = m.floors.main.doors[1];
  assert.deepEqual([d.a, d.b, d.swing, d.into], [[240, 96], [240, 60], -1, 'living']);
  // The leaf sweeps a quarter circle from its hinge: the corner away from the hinge stays free.
  const tiny = { tiny: { label: 'Tiny', w: 4, d: 4 } };
  const at = (fl, x, y) => run({ rules: [{ kind: 'door-swings-clear', rests: false }], catalog: tiny, floors: { main: fl }, placements: [['t', 'tiny', x, y]] }).results.length;
  assert.equal(at(f, 205, 61), 0);
  assert.equal(at(f, 205, 91), 1);
  const hingedA = floor();
  hingedA.doors[1] = { id: 'inner', a: [240, 60], b: [240, 96], opensInto: 'living' };
  assert.equal(at(hingedA, 205, 61), 1);
  assert.equal(at(hingedA, 205, 91), 0);
  // The old { a, b, swing } form: hinged at a, swinging east into the bedroom.
  const old = model(), D = { kind: 'door', room: 'bedroom', wall: 'W', from: 'NW', start: 60, end: 96 };
  assert.equal(old.floors.main.doors[1].into, 'bedroom');
  assert.deepEqual(statusOf(old, [{ ...D, hinge: 'N', opensInto: 'Bedroom', type: 'single' }]), ['ok: house 60-96 in from NW; notes 60-96']);
  assert.deepEqual(statusOf(old, [{ ...D, hinge: 'S', opens_into: 'living' }]),
    ['off: house 60-96 in from NW; notes 60-96; opens into bedroom in the house file, living in the notes, hinged at the N end in the house file, the S end in the notes']);
  assert.deepEqual(statusOf(old, [{ ...D, type: 'pocket' }]), ['off: house 60-96 in from NW; notes 60-96; single in the house file, pocket in the notes']);
  assert.deepEqual(statusOf(old, [{ ...D, type: 'accordion' }]), ['off: house 60-96 in from NW; notes 60-96; single in the house file, bifold in the notes']);
  const fold = floor();
  fold.doors[1] = { id: 'inner', a: [240, 60], b: [240, 96], kind: 'bifold', opensInto: 'bedroom' };
  assert.deepEqual(statusOf(F.load(house({ floors: { main: fold } })), [{ ...D, type: 'bifold', opensInto: 'Bedroom', hinge: 'N' }]), ['ok: house 60-96 in from NW; notes 60-96']);
  assert.deepEqual(statusOf(F.load(house({ floors: { main: fold } })), [{ ...D, type: 'bifold', opensInto: 'living' }]),
    ['off: house 60-96 in from NW; notes 60-96; opens into bedroom in the house file, living in the notes']);
  // Sliders and pocket doors have no swing.
  f.doors[1] = { id: 'inner', a: [240, 60], b: [240, 96], kind: 'slider' };
  assert.equal(F.swingRects(F.load(house({ floors: { main: f } })).floors.main).some(r => r.door === 'inner'), false);
  assert.throws(() => F.load(house({ floors: { main: { ...f, doors: [{ a: [100, 180], b: [136, 180], opensInto: 'attic' }] } } })), /unknown room "attic"/);
});

test('a door out of a closet traced inside a bigger room opens into the room its opensInto names', () => {
  // The closet's outline sits inside the living room's, so points on either side of its door are both "in" the
  // living room. The swing has to follow the innermost room on each side.
  const f = floor();
  f.rooms.push({ id: 'closet', name: 'Closet', use: 'living', poly: [[180, 0], [240, 0], [240, 40], [180, 40]] });
  f.walls.interior.push([180, 40, 196, 40], [224, 40, 240, 40], [180, 0, 180, 40]);
  f.doors.push({ id: 'closetDoor', a: [196, 40], b: [224, 40], hinge: 'a', opensInto: 'living' });
  const m = F.load(house({ floors: { main: f } }));
  const d = m.floors.main.doors.find(x => x.id === 'closetDoor');
  assert.deepEqual([d.swing, d.into], [1, 'living']);
  f.doors[f.doors.length - 1] = { id: 'closetDoor', a: [196, 40], b: [224, 40], hinge: 'a', opensInto: 'closet' };
  const inward = F.load(house({ floors: { main: f } })).floors.main.doors.find(x => x.id === 'closetDoor');
  assert.deepEqual([inward.swing, inward.into], [-1, 'closet']);
  assert.equal(F.roomAt(m.floors.main, 200, 20).id, 'closet');
});

test('doors: hand and opensInto set the hinge the US way, from the push side', () => {
  const door = extra => {
    const f = floor();
    f.doors[0] = { id: 'front', a: [100, 180], b: [136, 180], ...extra };
    const d = F.load(house({ floors: { main: f } })).floors.main.doors[0];
    return [d.a[0], d.swing, d.into];
  };
  // From outside, facing in, a right-hand inswing front door hinges on the east jamb and opens into the room.
  assert.deepEqual(door({ hand: 'right', opensInto: 'living' }), [136, -1, 'living']);
  assert.deepEqual(door({ hand: 'left', opensInto: 'living' }), [100, -1, 'living']);
  // An outswing door is pushed from inside: facing south, a left-hand one hinges on the east jamb.
  assert.deepEqual(door({ hand: 'left', opensInto: 'outside' }), [136, 1, null]);
  assert.deepEqual(door({ hand: 'right', opensInto: 'outside' }), [100, 1, null]);
  // An inner door, pushed from the living room into the bedroom: right-hand hinges on the south jamb.
  const f = floor();
  f.doors[1] = { id: 'inner', a: [240, 60], b: [240, 96], hand: 'right', opensInto: 'bedroom' };
  assert.deepEqual(F.load(house({ floors: { main: f } })).floors.main.doors[1].a, [240, 96]);
  assert.throws(() => door({ hand: 'right', hinge: 'a', opensInto: 'living' }), /both hinge and hand/);
});

test('floorfit audit exits 1 on a missing or off fixture and 0 when every one matches', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'floorfit-test-'));
  const houseFile = path.join(dir, 'house.json'), good = path.join(dir, 'good.json'), bad = path.join(dir, 'bad.json');
  fs.writeFileSync(houseFile, JSON.stringify(house({ floors: { main: floor() } })));
  fs.writeFileSync(good, JSON.stringify([W({ start: 40, end: 120 })]));
  fs.writeFileSync(bad, JSON.stringify({ fixtures: [{ room: 'bedroom', wall: 'E', start: 40, end: 100, sill: 30 }] }));
  const cli = (...a) => spawnSync(process.execPath, [path.join(__dirname, '..', 'cli.js'), 'audit', houseFile, ...a], { encoding: 'utf8' });
  const ok = cli('--fixtures', good);
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.match(ok.stdout, /1 ok, 0 off, 0 missing/);
  const r = cli('--fixtures', good, bad);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /missing {6}bedroom E window: notes 40-100 in from N; nothing traced there/);
  assert.equal(JSON.parse(cli('--fixtures', bad, '--json').stdout).results[0].status, 'missing');
  // Unless the notes come from an independent source, the audit says a match only shows agreement.
  assert.match(ok.stdout, /a match shows they agree, not that they're right/);
  assert.doesNotMatch(cli('--fixtures', good, '--independent').stdout, /a match shows they agree/);
  // A notes file may keep its list under any key.
  const keyed = path.join(dir, 'keyed.json');
  fs.writeFileSync(keyed, JSON.stringify({ outlets: [W({ start: 40, end: 120 })] }));
  assert.equal(cli('--fixtures', keyed).status, 0);
});

test('audit reads outlets from free-text kinds and positions, skips switches, and says where a noted one goes', () => {
  const m = model();
  const duplex = { room: 'Family room', wall: 'W', from_corner: 'NW', kind: 'duplex (in a molding notch)', height_in: 14 };
  assert.deepEqual(statusOf(m, [{ ...duplex, pos_in: 146 }]), ['ok: house 150-150 in from NW; notes 146-146']);
  const [off] = audit(m, [{ ...duplex, pos_in: 125 }]);
  assert.equal(off.status, 'off');
  assert.deepEqual([off.at[0], off.inward, off.matched.index], [[0, 125], [1, 0], 0]);
  assert.equal(audit(m, [{ ...duplex, pos_in: 60 }])[0].status, 'missing');
  assert.equal(audit(m, [{ ...duplex, kind: 'jack (coax)', pos_in: 100 }])[0].status, 'skipped');
});

test('audit skips a position measured from a landmark instead of reading it from a corner', () => {
  const m = model();
  const note = { room: 'living', wall: 'W', start_in: 40, end_in: 120, sill_in: 30 };
  assert.equal(audit(m, [{ ...note, from_corner: 'NW' }])[0].status, 'ok');
  assert.deepEqual(statusOf(m, [{ ...note, from_corner: 'the bookcase\'s west end' }]),
    ["skipped: measured from the bookcase's west end, not a corner; give its distance from a corner"]);
});

test('audit places switches, controls, thermostats, and grilles, and points off the walls by `at`', () => {
  const f = floor();
  f.jacks.push({ x: 2.5, y: 100, kind: 'switch', label: 'Switch' }, { x: 120, y: 90, kind: 'outlet', label: 'Floor box' },
    { x: 237.5, y: 20, kind: 'thermostat', label: 'Thermostat' }, { x: 2.5, y: 30, kind: 'control', label: 'Keypad' });
  const m = F.load(house({ floors: { main: f } }));
  const W = (kind, pos) => ({ room: 'living', wall: 'W', from_corner: 'NW', kind, pos_in: pos });
  assert.deepEqual(statusOf(m, [W('switch (two plates)', 100)]), ['ok: house 100-100 in from NW; notes 100-100']);
  assert.equal(audit(m, [W('switch', 120)])[0].status, 'off');
  assert.deepEqual(statusOf(m, [W('alarm keypad', 30)]), ['ok: house 30-30 in from NW; notes 30-30']);
  assert.deepEqual(statusOf(m, [{ room: 'living', wall: 'E', from_corner: 'NE', kind: 'thermostat (Nest)', pos_in: 20 }]), ['ok: house 20-20 in from NE; notes 20-20']);
  // The grille is a wall segment (237.5, 130 to 150), so a noted span lines up with it.
  assert.deepEqual(statusOf(m, [{ room: 'living', wall: 'E', from_corner: 'NE', kind: 'grille (return)', start_in: 130, end_in: 150 }]), ['ok: house 130-150 in from NE; notes 130-150']);
  // An outlet in the floor or an island: an `at` point instead of a wall and a distance.
  assert.deepEqual(statusOf(m, [{ room: 'living', kind: 'duplex (floor box)', at: [122, 92] }]), ['ok: house (120, 90); notes (122, 92)']);
  assert.equal(audit(m, [{ room: 'living', kind: 'duplex', at: [150, 90] }])[0].status, 'off');
  assert.equal(audit(m, [{ room: 'living', kind: 'duplex', at: [60, 160] }])[0].status, 'missing');
});

test('audit measures along the room\'s main wall on that side, not a short jog past it', () => {
  const f = floor();
  f.rooms = [{ id: 'kitchen', name: 'Kitchen', use: 'living', poly: [[0, 0], [100, 0], [100, 130], [80, 130], [80, 100], [0, 100]] }];
  f.windows = [[10, 100, 50, 100]];
  f.doors = [];
  const m = F.load(house({ floors: { main: f } }));
  assert.deepEqual(statusOf(m, [{ room: 'Kitchen', wall: 'S', from: 'SW', start: 10, end: 50, sill: 30 }]), ['ok: house 10-50 in from SW; notes 10-50']);
});

test('audit measures from the named corner on the wall stretch that reaches it, when the wall jogs', () => {
  // The north wall runs in two stretches: 0-60 at y 0, then a bath juts in and it runs 60-160 at y 40.
  const f = floor();
  f.rooms = [{ id: 'bedroom', name: 'Bedroom', use: 'bedroom', poly: [[0, 0], [60, 0], [60, 40], [160, 40], [160, 180], [0, 180]] }];
  f.doors = [];
  f.grilles = [{ a: [1, 2.25], b: [31, 2.25], normal: [0, 1] }, { a: [120, 42.25], b: [140, 42.25], normal: [0, 1] }];
  const m = F.load(house({ floors: { main: f } }));
  assert.deepEqual(statusOf(m, [{ room: 'Bedroom', wall: 'N', from: 'NW', kind: 'grille', start: 1, end: 31 }]), ['ok: house 1-31 in from NW; notes 1-31']);
  assert.deepEqual(statusOf(m, [{ room: 'Bedroom', wall: 'N', from: 'NE', kind: 'grille', start: 20, end: 40 }]), ['ok: house 20-40 in from NE; notes 20-40']);
});

test('audit compares a door by its house-file id, in the door survey\'s wording', () => {
  const m = model();
  const door = extra => ({ id: 'inner', floor: 'main', room_a: 'Bedroom', kind: 'single', confidence: 'sure', ...extra });
  assert.deepEqual(statusOf(m, [door({ hinge_end: 'hinged at the north end', swings_into: 'Bedroom' })]), ['ok: single, opens into bedroom']);
  assert.deepEqual(statusOf(m, [door({ kind: 'single (louvered)', hinge_end: 'hinged at the south end', swings_into: 'Family room' })]),
    ['off: opens into bedroom in the house file, living in the notes; hinged at the N end in the house file, the S end in the notes']);
  assert.deepEqual(statusOf(m, [door({ hinge_end: 'not verified', swings_into: 'not verified', kind: undefined, confidence: 'unsure' })]), ['unverified: nothing in the notes to compare']);
  assert.deepEqual(statusOf(m, [door({ id: null, room_b: 'Closet', hinge_end: 'not verified' })]), ['missing: not in the house file']);
  assert.deepEqual(statusOf(m, [door({ id: 'attic', hinge_end: 'hinged at the west end' })]), ['missing: no door "attic" in the house file']);
});

test('audit joins traced pieces inside one noted span, and keeps an overhead to its own side of a shared wall', () => {
  const f = floor();
  f.windows = [[0, 40, 0, 60], [0, 90, 0, 120]];
  f.overheads = [
    { a: [240, 10], b: [240, 50], normal: [-1, 0], depth: 12, bottom: 50, label: 'living side' },
    { a: [240, 10], b: [240, 50], normal: [1, 0], depth: 12, bottom: 70, label: 'bedroom side' },
  ];
  const m = F.load(house({ floors: { main: f } }));
  assert.deepEqual(statusOf(m, [W({ start: 40, end: 120 })]), ['ok: house 40-120 in from NW; notes 40-120']);
  assert.deepEqual(statusOf(m, [{ room: 'bedroom', wall: 'W', from: 'NW', start: 10, end: 50, bottom: 70, depth: 12 }]), ['ok: house 10-50 in from NW; notes 10-50']);
  assert.deepEqual(statusOf(m, [{ room: 'living', wall: 'E', from: 'NE', start: 10, end: 50, bottom: 50, depth: 12 }]), ['ok: house 10-50 in from NE; notes 10-50']);
  // An overhead traced only on the other side of the wall doesn't count for this room.
  const one = floor();
  one.overheads = [f.overheads[0]];
  assert.equal(audit(F.load(house({ floors: { main: one } })), [{ room: 'bedroom', wall: 'W', from: 'NW', start: 10, end: 50, bottom: 70, depth: 12 }])[0].status, 'missing');
});
