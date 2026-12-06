'use strict';
// One passing and one failing layout for every rule kind, in the fixture house from helpers.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../engine.js');
const { run, reasonsOf, floor } = require('./helpers.js');

const kinds = (spec, kind, opts = {}) => reasonsOf(run(spec, { kind, ...opts }).results);
const TV_NORTH = ['tv', 'tv', 100, 3, 0]; // on the living room's north wall, facing south; center (120, 4.5)

test('inside-walls flags a piece through a wall and skips exceptions', () => {
  const rules = [{ kind: 'inside-walls', except: { tags: ['wall-mounted'] } }];
  assert.deepEqual(kinds({ rules, placements: [['b', 'box', 50, 50]] }, 'inside-walls'), []);
  assert.deepEqual(kinds({ rules, placements: [['b', 'box', -10, 50]] }, 'inside-walls'), ['b: hits a wall or fixture']);
  assert.deepEqual(kinds({ rules, placements: [['t', 'tv', 1, 50, 270]] }, 'inside-walls'), []);
});

test('door-swings-clear flags a piece in a door swing', () => {
  const rules = [{ kind: 'door-swings-clear' }];
  assert.deepEqual(kinds({ rules, placements: [['b', 'box', 50, 50]] }, 'door-swings-clear'), []);
  assert.deepEqual(kinds({ rules, placements: [['b', 'box', 105, 150]] }, 'door-swings-clear'), ['b: blocks a door swing']);
});

test('door-approach flags furniture in front of a doorway but not open floor zones', () => {
  const rules = [{ kind: 'door-approach', depth: 60 }];
  assert.deepEqual(kinds({ rules, placements: [['b', 'box', 50, 50], ['m', 'mat', 100, 120]] }, 'door-approach'), []);
  assert.deepEqual(kinds({ rules, placements: [['b', 'box', 105, 110]] }, 'door-approach'), ['b: blocks the way through a door (front)']);
});

test('not-in-front-of-window flags tagged pieces near the glass', () => {
  const rules = [{ kind: 'not-in-front-of-window', pieces: { tags: ['bookcase'] } }];
  assert.deepEqual(kinds({ rules, placements: [['k', 'bookcase', 3.5, 130, 90]] }, 'not-in-front-of-window'), []);
  assert.deepEqual(kinds({ rules, placements: [['k', 'bookcase', 3.5, 50, 90]] }, 'not-in-front-of-window'), ['k: in front of a window']);
});

test('no-overlap flags both pieces and lets a share group overlap', () => {
  const rules = [{ kind: 'no-overlap' }];
  assert.deepEqual(kinds({ rules, placements: [['a', 'box', 50, 50], ['b', 'box', 100, 50]] }, 'no-overlap'), []);
  assert.deepEqual(kinds({ rules, placements: [['a', 'box', 50, 50], ['b', 'box', 60, 60]] }, 'no-overlap'), ['a: overlaps Box', 'b: overlaps Box']);
  const shared = [['a', 'box', 50, 50, 0, { share: 'x' }], ['b', 'box', 60, 60, 0, { share: 'x' }]];
  assert.deepEqual(kinds({ rules, placements: shared }, 'no-overlap'), []);
});

test('clearance zones catch pieces and walls, with allowed overlaps and ignores', () => {
  const rules = [{ kind: 'clearance' }];
  assert.deepEqual(kinds({ rules, placements: [['r', 'runner', 50, 20]] }, 'clearance'), []);
  assert.deepEqual(kinds({ rules, placements: [['r', 'runner', 50, 20], ['b', 'box', 50, 100]] }, 'clearance'), ['r: safety zone blocked by Box']);
  assert.deepEqual(kinds({ rules, placements: [['r', 'runner', 50, 20], ['m', 'mat', 40, 100]] }, 'clearance'), []);
  assert.deepEqual(kinds({ rules: [{ kind: 'clearance', ignore: { tags: ['solid'] } }], placements: [['r', 'runner', 50, 20], ['b', 'box', 50, 100]] }, 'clearance'), []);
  assert.deepEqual(kinds({ rules, placements: [['r', 'runner', 50, 100]] }, 'clearance'), ['r: safety zone hits a wall']);
});

test('open-footprint keeps the opened piece clear except for allowed pieces and zones', () => {
  const rules = [{ kind: 'open-footprint' }];
  assert.deepEqual(kinds({ rules, placements: [['s', 'sofa', 20, 20], ['o', 'ottoman', 30, 70], ['m', 'mat', 30, 90]] }, 'open-footprint'), []);
  assert.deepEqual(kinds({ rules, placements: [['s', 'sofa', 20, 20], ['b', 'box', 30, 70]] }, 'open-footprint'), ['s: open bed blocked by Box']);
});

test('faces (edge): a zone right in front of a screen, with nothing between, records the activity', () => {
  const rule = { kind: 'faces', pieces: { tags: ['mat'] }, target: { tags: ['screen'] }, measure: 'edge', min: -1, max: 24, maxOffCenter: 24,
    clearBetween: { ignore: { tags: ['stand'] } }, activity: 'workout', reason: 'not in front of a TV' };
  const ok = run({ rules: [rule], placements: [TV_NORTH, ['m', 'mat', 90, 6]] }, { kind: 'faces' });
  assert.deepEqual(ok.results, []);
  assert.deepEqual(ok.ev.floors.main.usedBy.get('tv'), ['workout']);
  assert.deepEqual(kinds({ rules: [rule], placements: [TV_NORTH, ['m', 'mat', 90, 60]] }, 'faces'), ['m: not in front of a TV']);
  assert.deepEqual(kinds({ rules: [rule], placements: [TV_NORTH, ['m', 'mat', 90, 20], ['b', 'box', 108, 8]] }, 'faces'), ['m: not in front of a TV']);
  const stand = { stand: { label: 'Stand', w: 24, d: 10, tags: ['stand'] } };
  assert.deepEqual(kinds({ rules: [rule], catalog: stand, placements: [TV_NORTH, ['m', 'mat', 90, 20], ['s', 'stand', 108, 8]] }, 'faces'), []);
});

test('faces (center): a seat must point at the screen from the right distance', () => {
  const rule = { kind: 'faces', pieces: { tags: ['seat'] }, target: { tags: ['wall-mounted'] }, measure: 'center', sameRoom: true, onlyIfTarget: true, min: 72, max: 144, maxAngle: 35, targetName: 'TV' };
  assert.deepEqual(kinds({ rules: [rule], placements: [TV_NORTH, ['s', 'seat', 100, 100, 180]] }, 'faces'), []);
  assert.deepEqual(kinds({ rules: [rule], placements: [TV_NORTH, ['s', 'seat', 100, 100, 0]] }, 'faces'), ["s: doesn't face the TV from 6 ft to 12 ft"]);
  assert.deepEqual(kinds({ rules: [rule], placements: [TV_NORTH, ['s', 'seat', 100, 20, 180]] }, 'faces'), ["s: doesn't face the TV from 6 ft to 12 ft"]);
  assert.deepEqual(kinds({ rules: [rule], placements: [TV_NORTH, ['s', 'seat', 280, 100, 180]] }, 'faces'), [], 'no TV in its room, nothing to face');
});

test('faces (opposed): a piece must face back toward the screen', () => {
  const rule = { kind: 'faces', pieces: { tags: ['rig'] }, target: { tags: ['screen'] }, measure: 'edge', opposed: true, min: -1, max: 36, maxOffCenter: 18 };
  assert.deepEqual(kinds({ rules: [rule], placements: [TV_NORTH, ['r', 'rig', 105, 6, 0]] }, 'faces'), []);
  assert.deepEqual(kinds({ rules: [rule], placements: [TV_NORTH, ['r', 'rig', 105, 6, 180]] }, 'faces'), ["r: isn't right in front of a screen"]);
});

test('between: centered in front of one piece, and short of another', () => {
  const rule = { kind: 'between', pieces: { tags: ['ottoman'] }, from: { tags: ['sofa'] }, to: { tags: ['screen'] }, gap: [14, 20], maxOffCenter: 6, fromName: 'sofa' };
  const sofa = ['s', 'sofa', 78, 120, 180];
  assert.deepEqual(kinds({ rules: [rule], placements: [TV_NORTH, sofa, ['o', 'ottoman', 100, 84]] }, 'between'), []);
  assert.deepEqual(kinds({ rules: [rule], placements: [TV_NORTH, sofa, ['o', 'ottoman', 100, 40]] }, 'between'), ['o: not centered 14" to 20" in front of a sofa']);
  assert.deepEqual(kinds({ rules: [rule], placements: [sofa, ['o', 'ottoman', 100, 84]] }, 'between'), ['o: not centered 14" to 20" in front of a sofa'], 'no screen beyond it');
});

test('same-room keeps a piece with its partner', () => {
  const rule = { kind: 'same-room', pieces: { ids: ['b'] }, with: { tags: ['sofa'] }, withName: 'sofa' };
  assert.deepEqual(kinds({ rules: [rule], placements: [['s', 'sofa', 20, 20], ['b', 'box', 150, 120]] }, 'same-room'), []);
  assert.deepEqual(kinds({ rules: [rule], placements: [['s', 'sofa', 20, 20], ['b', 'box', 300, 120]] }, 'same-room'), ['b: not in the same room as a sofa']);
});

test('floor-only keeps a piece on its floors', () => {
  const floors = { main: floor(), up: { ...floor(), title: 'Upstairs' } };
  const rule = { kind: 'floor-only', pieces: { tags: ['solid'] }, floors: ['main'] };
  assert.deepEqual(kinds({ rules: [rule], floors, placements: [['b', 'box', 50, 50]] }, 'floor-only'), []);
  assert.deepEqual(kinds({ rules: [rule], floors, placements: [{ id: 'b', type: 'box', floor: 'up', x: 50, y: 50 }] }, 'floor-only'), ['b: belongs on the main floor']);
});

test('room-allows lets only tagged pieces into a room', () => {
  const rule = { kind: 'room-allows', rooms: ['bedroom'], allow: { tags: ['bed'] } };
  assert.deepEqual(kinds({ rules: [rule], placements: [['d', 'bed', 270, 3], ['b', 'box', 50, 50]] }, 'room-allows'), []);
  assert.deepEqual(kinds({ rules: [rule], placements: [['b', 'box', 300, 120]] }, 'room-allows'), ["b: doesn't belong in the bedroom"]);
});

test('room-forbids keeps tagged pieces out of rooms by use, and an option can change a room\'s use', () => {
  const rule = { kind: 'room-forbids', pieces: { tags: ['solid'] }, uses: ['bedroom'] };
  assert.deepEqual(kinds({ rules: [rule], placements: [['b', 'box', 50, 50]] }, 'room-forbids'), []);
  assert.deepEqual(kinds({ rules: [rule], placements: [['b', 'box', 300, 120]] }, 'room-forbids'), ["b: doesn't belong in the bedroom"]);
  const options = { A: { title: 'A', uses: { bedroom: 'office' }, placements: [{ id: 'b', type: 'box', floor: 'main', x: 300, y: 120 }] } };
  assert.deepEqual(kinds({ rules: [rule], options }, 'room-forbids'), []);
});

test('near-fixture wants a fixture kind within reach', () => {
  const rule = { kind: 'near-fixture', pieces: { tags: ['fridge'] }, fixtures: { kinds: ['outlet'] }, within: 36 };
  assert.deepEqual(kinds({ rules: [rule], placements: [['f', 'fridge', 4, 120]] }, 'near-fixture'), []);
  assert.deepEqual(kinds({ rules: [rule], placements: [['f', 'fridge', 150, 60]] }, 'near-fixture'), ['f: more than 36" from an outlet']);
});

test('on-fixture keeps a piece over its hookup, with slack measured along the piece', () => {
  const rule = { kind: 'on-fixture', pieces: { tags: ['washer'] }, fixture: { id: 'washer-box' }, depthSlack: 6, widthSlack: -2 };
  assert.deepEqual(kinds({ rules: [rule], placements: [['w', 'washer', 327, 136, 90]] }, 'on-fixture'), []);
  assert.deepEqual(kinds({ rules: [rule], placements: [['w', 'washer', 327, 60, 90]] }, 'on-fixture'), ['w: not in front of the washer box']);
});

test('fixture-clear keeps solid pieces off low grilles and in-use outlets', () => {
  const grille = { kind: 'fixture-clear', pieces: { tags: ['solid'] }, grilles: true, depth: 6 };
  assert.deepEqual(kinds({ rules: [grille], placements: [['b', 'box', 150, 128]] }, 'fixture-clear'), []);
  assert.deepEqual(kinds({ rules: [grille], placements: [['b', 'box', 213.5, 128]] }, 'fixture-clear'), ['b: blocks a low return grille']);
  const jack = { kind: 'fixture-clear', pieces: { tags: ['solid'] }, jacks: { inUse: true }, box: 12 };
  assert.deepEqual(kinds({ rules: [jack], placements: [['b', 'box', 160, 3]] }, 'fixture-clear'), []);
  assert.deepEqual(kinds({ rules: [jack], placements: [['b', 'box', 110, 3]] }, 'fixture-clear'), ["b: covers an outlet that's in use"]);
});

test('needs-outlet warns when no outlet is in reach, on the room\'s own side of a wall', () => {
  const catalog = { gadget: { label: 'Gadget', w: 24, d: 24, tags: ['needs'] }, tvw: { label: 'Wall TV', w: 40, d: 3, front: 'south', screen: true, tags: ['screen', 'wall-mounted', 'needs'] } };
  const rule = { kind: 'needs-outlet', pieces: { tags: ['needs'] }, outlets: { kinds: ['outlet'] }, wallMounted: { tags: ['wall-mounted'] }, via: 'faces' };
  const out = placements => run({ rules: [rule], catalog, placements }, { kind: 'needs-outlet' }).results;
  assert.deepEqual(out([['g', 'gadget', 5, 130]]), []);
  const far = out([['g', 'gadget', 150, 60]]);
  assert.equal(far.length, 1);
  assert.equal(far[0].severity, 'warning');
  assert.equal(far[0].reasons.g, 'new outlet needed (Gadget, living room)');
  assert.equal(out([['g', 'gadget', 213, 20]]).length, 1, 'the bedroom outlet behind the shared wall does not count');
  assert.deepEqual(out([['t', 'tvw', 3, 130, 270]]), [], 'a TV on the west wall uses the west outlet');
  assert.equal(out([['t', 'tvw', 200, 3, 0]])[0].reasons.t, 'new outlet needed (Wall TV, living room, north wall)');
});

test('needs-outlet through a faced screen measures on the screen\'s wall', () => {
  const catalog = { rig: { label: 'Rig', w: 30, d: 60, tags: ['rig', 'needs'] } };
  const rules = [
    { kind: 'faces', pieces: { tags: ['rig'] }, target: { tags: ['screen'] }, measure: 'edge', opposed: true, min: -1, max: 36, maxOffCenter: 18 },
    { kind: 'needs-outlet', pieces: { tags: ['needs'] }, outlets: { kinds: ['outlet'] }, wallMounted: { tags: ['wall-mounted'] }, via: 'faces' },
  ];
  assert.deepEqual(kinds({ rules, catalog, placements: [TV_NORTH, ['r', 'rig', 105, 6]] }, 'needs-outlet'), []);
  assert.deepEqual(kinds({ rules, catalog, placements: [['tv', 'tv', 200, 3], ['r', 'rig', 205, 6]] }, 'needs-outlet'), ['r: new outlet needed (Rig, living room, north wall)']);
});

test('open-sides: back to a wall, both sides and the front clear', () => {
  const rule = { kind: 'open-sides', pieces: { tags: ['bed'] }, side: 24, front: 36, backName: 'headboard', frontName: 'foot' };
  const bed = ['d', 'bed', 60, 3];
  assert.deepEqual(kinds({ rules: [rule], placements: [bed] }, 'open-sides'), []);
  assert.deepEqual(kinds({ rules: [rule], placements: [['d', 'bed', 60, 30]] }, 'open-sides'), ['d: headboard not against a wall']);
  assert.deepEqual(kinds({ rules: [rule], placements: [bed, ['b', 'box', 125, 20]] }, 'open-sides'), ['d: needs 24" open on both long sides']);
  assert.deepEqual(kinds({ rules: [rule], placements: [bed, ['b', 'box', 70, 90]] }, 'open-sides'), ['d: needs 36" at the foot']);
});

test('open-sides backCoverage wants most of the back against a wall', () => {
  // Headboard against the shared wall, but mostly across the doorway between the rooms.
  const bed = ['d', 'bed', 157.75, 40, 90];
  assert.deepEqual(kinds({ rules: [{ kind: 'open-sides', pieces: { tags: ['bed'] }, backName: 'headboard' }], placements: [bed] }, 'open-sides'), []);
  assert.deepEqual(kinds({ rules: [{ kind: 'open-sides', pieces: { tags: ['bed'] }, backName: 'headboard', backCoverage: 0.75 }], placements: [bed] }, 'open-sides'), ['d: headboard not against a wall']);
});

test('in-room keeps a piece in its room', () => {
  const rule = { kind: 'in-room', pieces: { ids: ['d'] }, room: 'bedroom' };
  assert.deepEqual(kinds({ rules: [rule], placements: [['d', 'bed', 270, 3]] }, 'in-room'), []);
  assert.deepEqual(kinds({ rules: [rule], placements: [['d', 'bed', 60, 3]] }, 'in-room'), ['d: not in the bedroom']);
});

test('one-per-room flags two of a kind in one room', () => {
  const rule = { kind: 'one-per-room', pieces: { tags: ['bed'] }, name: 'bed' };
  assert.deepEqual(kinds({ rules: [rule], placements: [['d1', 'bed', 60, 3], ['d2', 'bed', 270, 3]] }, 'one-per-room'), []);
  assert.deepEqual(kinds({ rules: [rule], placements: [['d1', 'bed', 243, 3], ['d2', 'bed', 290, 90]] }, 'one-per-room'), ['d1: shares a room with another bed', 'd2: shares a room with another bed']);
});

test('distinct-screens: a screen kept for one activity is never another\'s', () => {
  const rules = [
    { kind: 'faces', pieces: { tags: ['mat'] }, target: { tags: ['screen'] }, measure: 'edge', min: -1, max: 24, maxOffCenter: 24, activity: 'workout' },
    { kind: 'distinct-screens', activity: 'family', notWith: ['workout'] },
  ];
  const family = ['tv', 'tv', 100, 3, 0, { activities: ['family'] }];
  assert.deepEqual(kinds({ rules, placements: [family, ['t2', 'tv', 270, 3], ['m', 'mat', 260, 6]] }, 'distinct-screens'), []);
  assert.deepEqual(kinds({ rules, placements: [family, ['m', 'mat', 90, 6]] }, 'distinct-screens'), ['tv: the family screen is also the workout screen']);
});

test('spread wants a kind of piece in more than one room', () => {
  const rule = { kind: 'spread', pieces: { tags: ['screen'] }, minRooms: 2 };
  assert.deepEqual(kinds({ rules: [rule], placements: [TV_NORTH, ['t2', 'tv', 270, 3]] }, 'spread'), []);
  assert.deepEqual(kinds({ rules: [rule], placements: [TV_NORTH, ['t2', 'tv', 170, 3]] }, 'spread'), ['tv: needs another TV in a different room', 't2: needs another TV in a different room']);
});

test('exists wants some piece to fill a role', () => {
  const rule = { kind: 'exists', select: { activities: ['family'] }, blame: { tags: ['screen'] }, reason: 'no family TV' };
  assert.deepEqual(kinds({ rules: [rule], placements: [['tv', 'tv', 100, 3, 0, { activities: ['family'] }]] }, 'exists'), []);
  assert.deepEqual(kinds({ rules: [rule], placements: [TV_NORTH] }, 'exists'), ['tv: no family TV']);
});

test('walkway keeps a band clear around a piece', () => {
  const rule = { kind: 'walkway', pieces: { tags: ['table'] }, width: 36 };
  assert.deepEqual(kinds({ rules: [rule], placements: [['t', 'table', 90, 70]] }, 'walkway'), []);
  assert.deepEqual(kinds({ rules: [rule], placements: [['t', 'table', 20, 70]] }, 'walkway'), ['t: 36" walkway crosses a wall']);
  assert.deepEqual(kinds({ rules: [rule], placements: [['t', 'table', 90, 70], ['b', 'box', 160, 70]] }, 'walkway'), ['t: 36" walkway crosses furniture']);
});

test('chairs warns about a chair with no room, and a toggle variant changes the table', () => {
  const rule = { kind: 'chairs' };
  assert.deepEqual(kinds({ rules: [rule], placements: [['t', 'table', 90, 70]] }, 'chairs'), []);
  const r = run({ rules: [rule], placements: [['t', 'table', 5, 70]] }, { kind: 'chairs' });
  assert.deepEqual(reasonsOf(r.results), ['t: no room for the chair on the west end (a wall)']);
  assert.equal(r.results[0].severity, 'warning');
  assert.equal(r.ev.pass, true);
  const toggles = [{ id: 'leaf', label: 'Leaf in' }];
  // 84" with the leaf: 2 ends plus 3 a side.
  assert.equal(run({ rules: [rule], toggles, placements: [['t', 'table', 90, 70]] }, { toggles: { leaf: true } }).ev.floors.main.chairs.length, 8);
  assert.equal(run({ rules: [rule], toggles, placements: [['t', 'table', 90, 70]] }).ev.floors.main.chairs.length, 6);
});

test('same-across-options flags a piece that moved between options', () => {
  const rule = { kind: 'same-across-options', pieces: { ids: ['b'] } };
  const A = { title: 'A', placements: [{ id: 'b', type: 'box', floor: 'main', x: 50, y: 50 }] };
  assert.deepEqual(kinds({ rules: [rule], options: { A, B: { extends: 'A', title: 'B' } } }, 'same-across-options', { option: 'B' }), []);
  const moved = { A, B: { extends: 'A', title: 'B', add: [{ id: 'b', type: 'box', floor: 'main', x: 80, y: 50 }] } };
  assert.deepEqual(kinds({ rules: [rule], options: moved }, 'same-across-options', { option: 'B' }), ['b: placed differently than in option A']);
});

test('cluster keeps a group together, touching its anchor, in an allowed room, out of walkways', () => {
  const rule = { kind: 'cluster', pieces: { tags: ['craft'] }, anchor: { tags: ['rug'] }, touch: 1, forbidUses: ['bedroom'], forbidRoomsWith: { tags: ['mat'] }, clearOfWalkways: true };
  const rug = ['r', 'rug', 20, 100];
  assert.deepEqual(kinds({ rules: [rule], placements: [rug, ['c', 'cart', 68, 100]] }, 'cluster'), []);
  assert.deepEqual(kinds({ rules: [rule], placements: [rug, ['c', 'cart', 100, 100]] }, 'cluster'), ["c: doesn't touch the Rug"]);
  assert.deepEqual(kinds({ rules: [rule], placements: [rug, ['c', 'cart', 300, 100]] }, 'cluster'), ['c: not in a room this group is allowed in', 'c: not in the same room as the Rug']);
  assert.deepEqual(kinds({ rules: [rule], placements: [rug, ['c', 'cart', 68, 100], ['m', 'mat', 150, 20]] }, 'cluster'),
    ['r: not in a room this group is allowed in', 'c: not in a room this group is allowed in']);
  const walk = [rule, { kind: 'walkway', pieces: { tags: ['table'] }, width: 36 }];
  assert.deepEqual(kinds({ rules: walk, placements: [rug, ['c', 'cart', 68, 100], ['t', 'table', 106, 40]] }, 'cluster'), ['c: sits in a walkway']);
});

test('every rule kind has a test above', () => {
  const src = require('fs').readFileSync(__filename, 'utf8');
  for (const kind of Object.keys(F.RULES)) assert.ok(src.includes(`kind: '${kind}'`), `no test uses rule kind ${kind}`);
});
