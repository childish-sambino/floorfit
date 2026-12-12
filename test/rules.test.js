'use strict';
// One passing and one failing layout for every rule kind, in the fixture house from helpers.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../engine.js');
const { run, reasonsOf, floor, house } = require('./helpers.js');

const kinds = (spec, kind, opts = {}) => reasonsOf(run(spec, { kind, ...opts }).results);
const TV_NORTH = ['tv', 'tv', 100, 3, 0]; // on the living room's north wall, facing south; center (120, 4.5)

test('inside-walls flags a piece through a wall and skips exceptions', () => {
  const rules = [{ kind: 'inside-walls', except: { tags: ['wall-mounted'] } }];
  assert.deepEqual(kinds({ rules, placements: [['b', 'box', 50, 50]] }, 'inside-walls'), []);
  assert.deepEqual(kinds({ rules, placements: [['b', 'box', -10, 50]] }, 'inside-walls'), ['b: hits a wall or fixture']);
  assert.deepEqual(kinds({ rules, placements: [['t', 'tv', 1, 50, 270]] }, 'inside-walls'), []);
});

test('a diagonal wall blocks pieces on its line but not the corner beside it, and its door swings off the line', () => {
  const f = floor();
  f.walls.interior.push([200, 100, 240, 140]);
  const tiny = { tiny: { label: 'Tiny', w: 6, d: 6 } };
  const at = (x, y, rules = [{ kind: 'inside-walls' }]) => kinds({ rules, catalog: tiny, floors: { main: f }, placements: [['t', 'tiny', x, y]] }, rules[0].kind);
  assert.deepEqual(at(217, 117), ['t: hits a wall or fixture']);
  assert.deepEqual(at(200, 130), []);
  // Just clear of the wall's face, a few inches off the line.
  assert.deepEqual(at(210, 122), []);
  assert.deepEqual(F.lineNormal([0, 0], [10, 10]).map(v => Math.round(v * 1000) / 1000), [-0.707, 0.707]);
  // A door on that line swings to the side its swing names.
  f.doors.push({ id: 'diag', a: [150, 40], b: [175, 65], swing: 1 });
  const swing = [{ kind: 'door-swings-clear', rests: false }];
  assert.deepEqual(at(145, 60, swing), ['t: blocks a door swing']);
  assert.deepEqual(at(175, 28, swing), []);
});

test('a level change is walked over but nothing stands across it', () => {
  const f = floor();
  f.levels = [{ a: [120, 0], b: [120, 180], label: 'step down 7"' }];
  const rules = [{ kind: 'inside-walls' }];
  assert.deepEqual(kinds({ rules, floors: { main: f }, placements: [['b', 'box', 110, 50]] }, 'inside-walls'), ['b: straddles the step down 7"']);
  assert.deepEqual(kinds({ rules, floors: { main: f }, placements: [['b', 'box', 96, 50]] }, 'inside-walls'), []);
  assert.deepEqual(kinds({ rules: [{ kind: 'routes', width: 30, rooms: ['living'] }], floors: { main: f }, placements: [['s', 'seat', 160, 20]] }, 'routes'), []);
});

test('a piece at 45 degrees takes the square around it and faces the next quarter turn', () => {
  const r = run({ placements: [['b', 'bookcase', 100, 50, 45]] });
  const p = F.pieces(r.model, 'A')[0], side = (30 + 12) / Math.SQRT2;
  assert.deepEqual([p.w, p.h].map(v => Math.round(v * 100) / 100), [side, side].map(v => Math.round(v * 100) / 100));
  assert.deepEqual([p.cx, p.cy].map(v => Math.round(v * 100) / 100), [100 + side / 2, 50 + side / 2].map(v => Math.round(v * 100) / 100));
  assert.deepEqual(F.facing(p), [1, 0]);
  assert.throws(() => run({ placements: [['b', 'bookcase', 100, 50, 30]] }), /multiple of 45/);
});

test('a piece marked hidesWall says the wall behind it wasn\'t seen, so a missing outlet may be there', () => {
  const rules = [{ kind: 'needs-outlet', pieces: { tags: ['needs-outlet'] }, outlets: { kinds: ['outlet'] } }];
  const catalog = { lamp: { label: 'Lamp', w: 10, d: 10, tags: ['needs-outlet'] } };
  const lamp = ['l', 'lamp', 330, 150];
  const { results } = run({ rules, catalog, placements: [lamp, ['b', 'box', 330, 3, 180, { hidesWall: true }]] });
  assert.deepEqual(results.map(r => `${r.severity}: ${r.message}`), [
    'warning: Lamp: new outlet needed in the bedroom; none within 6 ft (the wall behind the Box wasn\'t seen)',
    'note: Box: wall not seen behind it, so an outlet or other fixture there may be missing from the notes',
  ]);
  assert.equal(run({ rules, catalog, placements: [lamp, ['b', 'box', 330, 3, 180]] }).results.length, 1);
  assert.deepEqual(F.hiddenWall(F.pieces(run({ placements: [['b', 'box', 330, 3, 180]] }).model, 'A')[0]), { x: 330, y: -3, w: 24, h: 6 });
});

test('door-swings-clear flags a piece in a door swing', () => {
  const rules = [{ kind: 'door-swings-clear' }];
  assert.deepEqual(kinds({ rules, placements: [['b', 'box', 50, 50]] }, 'door-swings-clear'), []);
  assert.deepEqual(kinds({ rules, placements: [['b', 'box', 105, 150]] }, 'door-swings-clear'), ['b: blocks a door swing']);
  // Where the leaf rests open along the wall beside its hinge, only something doorstop-low may stand.
  assert.deepEqual(kinds({ rules, placements: [['b', 'box', 243, 30]] }, 'door-swings-clear'), ['b: stands where a door rests open against the wall']);
  assert.deepEqual(kinds({ rules, placements: [['b', 'box', 243, 30, 0, { height: 3 }]] }, 'door-swings-clear'), []);
  assert.deepEqual(kinds({ rules: [{ kind: 'door-swings-clear', rests: false }], placements: [['b', 'box', 243, 30]] }, 'door-swings-clear'), []);
  // A wall that turns the corner before the leaf's full width stops it, so the next room isn't kept clear.
  const f = floor();
  f.rooms[1].poly = [[240, 40], [360, 40], [360, 180], [240, 180]];
  f.rooms.push({ id: 'closet', name: 'Closet', use: 'bedroom', poly: [[240, 0], [360, 0], [360, 40], [240, 40]] });
  const tiny = { tiny: { label: 'Tiny', w: 6, d: 6 } };
  const at = y => kinds({ rules, catalog: tiny, floors: { main: f }, placements: [['t', 'tiny', 243, y]] }, 'door-swings-clear');
  assert.deepEqual(at(30), []);
  assert.deepEqual(at(45), ['t: stands where a door rests open against the wall']);
});

test('a glass slider counts as a window for furniture in front of it and for a bedroom, unless the rule says not', () => {
  const f = floor();
  f.windows = [];
  f.doors[0] = { id: 'front', a: [100, 180], b: [136, 180], kind: 'slider' };
  const box = ['b', 'box', 105, 150];
  assert.deepEqual(kinds({ rules: [{ kind: 'not-in-front-of-window' }], floors: { main: f }, placements: [box] }, 'not-in-front-of-window'), ['b: in front of a window']);
  assert.deepEqual(kinds({ rules: [{ kind: 'not-in-front-of-window', sliders: false }], floors: { main: f }, placements: [box] }, 'not-in-front-of-window'), []);
  const glassy = floor();
  glassy.windows = [];
  glassy.doors[1] = { id: 'inner', a: [360, 60], b: [360, 96], kind: 'slider' };
  assert.equal(run({ rules: [{ kind: 'bedroom-has-window' }], floors: { main: glassy } }).results.length, 0);
  assert.equal(run({ rules: [{ kind: 'bedroom-has-window' }], floors: { main: { ...glassy, doors: [] } } }).results.length, 1);
});

test('a bifold keeps clear about half a set\'s width in front of it and its folded stack, less than a swinging door', () => {
  const tiny = { tiny: { label: 'Tiny', w: 4, d: 4 } };
  const rules = [{ kind: 'door-swings-clear', rests: false }];
  // The bedroom door, 36 in wide on x = 240, folding east into the bedroom.
  const at = (door, x, y) => {
    const f = floor();
    f.doors[1] = { id: 'inner', a: [240, 60], b: [240, 96], opensInto: 'bedroom', ...door };
    return kinds({ rules, catalog: tiny, floors: { main: f }, placements: [['t', 'tiny', x, y]] }, 'door-swings-clear').length;
  };
  // One set: 18 in deep across the whole opening. A swinging leaf would reach 36 in.
  assert.equal(at({ kind: 'bifold' }, 252, 85), 1);
  assert.equal(at({ kind: 'bifold' }, 262, 85), 0);
  assert.equal(at({ kind: 'single' }, 262, 61), 1);
  // A pair: two sets of 18 in, each 9 in deep.
  assert.equal(at({ kind: 'bifold', pair: true }, 245, 75), 1);
  assert.equal(at({ kind: 'bifold', pair: true }, 252, 75), 0);
  const m = F.load(require('./helpers.js').house({ floors: { main: { ...floor(), doors: [{ id: 'c', a: [240, 60], b: [240, 96], kind: 'bifold', swing: 1 }] } } }));
  const parts = F.foldRects(m.floors.main.doors[0], m.unit.stack);
  assert.deepEqual(parts.map(r => [r.fold, r.x, r.y, r.w, r.h]), [['sweep', 240, 60, 18, 36], ['stack', 240, 60, 18, 3]]);
});

test('door zones stop at the back wall of a shallow closet instead of reaching into the room behind it', () => {
  // A reach-in closet 26 in deep off the living room, inside the bedroom's outline, its door on x = 240.
  const closet = door => {
    const f = floor();
    f.rooms.push({ id: 'closet', name: 'Closet', poly: [[240, 60], [266, 60], [266, 96], [240, 96]] });
    f.walls.interior.push([240, 60, 266, 60], [266, 60, 266, 96], [266, 96, 240, 96]);
    f.doors[1] = { id: 'inner', a: [240, 60], b: [240, 96], opensInto: 'closet', label: 'closet door', ...door };
    return f;
  };
  const flags = (door, x, y, rules) => kinds({ rules, floors: { main: closet(door) }, placements: [['b', 'box', x, y]] });
  const approach = [{ kind: 'door-approach', depth: 36 }], swing = [{ kind: 'door-swings-clear' }];
  // In the bedroom behind the closet's back wall: within 36 in of the door, but a wall away.
  assert.deepEqual(flags({}, 270, 66, approach), []);
  assert.deepEqual(flags({}, 270, 66, swing), []);
  assert.deepEqual(flags({ kind: 'bifold', pair: true }, 270, 66, swing), []);
  // Inside the closet, and on the living room side, the zones still count.
  assert.deepEqual(flags({}, 214, 66, approach), ['b: blocks the way through the closet door (inner)']);
  const tiny = { kind: 'door-approach', depth: 36, pieces: { type: 'tiny' } };
  assert.deepEqual(kinds({ rules: [tiny], catalog: { tiny: { label: 'Tiny', w: 4, d: 4 } }, floors: { main: closet({}) }, placements: [['t', 'tiny', 255, 70]] }), ['t: blocks the way through the closet door (inner)']);
  const m = F.load(require('./helpers.js').house({ floors: { main: closet({}) } }));
  assert.deepEqual(F.approachRects(m.floors.main, m.floors.main.doors[1], 36).map(r => [r.x, r.y, r.w, r.h]), [[240, 60, 26, 36], [204, 60, 36, 36]]);
  assert.ok(m.floors.main.swings.every(r => r.x + r.w <= 266), 'the sweep ends at the back wall');
  // An open leaf resting along the wall stops where a closet traced inside the room begins.
  const shelf = door => {
    const f = floor();
    f.rooms.push({ id: 'nook', name: 'Nook', poly: [[240, 0], [270, 0], [270, 40], [240, 40]] });
    f.walls.interior.push([240, 40, 270, 40], [270, 40, 270, 0]);
    f.doors[1] = { id: 'inner', a: [240, 60], b: [240, 96], opensInto: 'bedroom', hinge: 'a' };
    return kinds({ rules: [{ kind: 'door-swings-clear' }], catalog: { tiny: { label: 'Tiny', w: 2, d: 2 } }, floors: { main: f }, placements: [['t', 'tiny', 241, 30]] });
  };
  assert.deepEqual(shelf(), []);
  // From the room around the closet, a zone stops where the closet (the innermost room there) begins.
  const z = F.clipToRoom(m.floors.main, { a: [300, 66], b: [300, 90] }, [-1, 0], { x: 240, y: 66, w: 60, h: 24 });
  assert.deepEqual([z.x, z.w], [266, 34]);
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
  // With no selector every piece counts, except open floor zones.
  const all = [{ kind: 'not-in-front-of-window' }];
  assert.deepEqual(kinds({ rules: all, placements: [['b', 'box', 3, 60], ['m', 'mat', 3, 50, 90]] }, 'not-in-front-of-window'), ['b: in front of a window']);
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

test('reachable wants a walking path between points and blames the pieces that close it', () => {
  const catalog = { counter: { label: 'Counter', w: 200, d: 20, tags: ['solid'] } };
  const rule = { kind: 'reachable', from: { at: [118, 175], name: 'the front door' }, to: [{ at: [230, 78], name: 'the bedroom door' }] };
  const counter = ['c', 'counter', 40, 100];
  assert.deepEqual(kinds({ rules: [rule], catalog, placements: [counter] }, 'reachable'), []);
  assert.deepEqual(kinds({ rules: [rule], catalog, placements: [counter, ['b', 'box', 0, 98], ['x', 'box', 150, 20]] }, 'reachable'),
    ['c: blocks the 28" path from the front door to the bedroom door', 'b: blocks the 28" path from the front door to the bedroom door']);
  assert.deepEqual(kinds({ rules: [{ ...rule, width: 44 }], catalog, placements: [counter] }, 'reachable'),
    ['c: blocks the 44" path from the front door to the bedroom door']);
  // Zones are walked over.
  assert.deepEqual(kinds({ rules: [rule], catalog, placements: [counter, ['m', 'mat', 0, 80, 90]] }, 'reachable'), []);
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

test('the window rule is on by default for every piece, with exceptions, and a house can turn it off', () => {
  const table = ['t', 'table', 5, 60];
  const on = run({ defaultRules: {}, placements: [table] });
  assert.deepEqual(reasonsOf(on.results), ['t: in front of a window']);
  assert.equal(on.results[0].rule, 'windows');
  assert.equal(run({ defaultRules: { windows: false }, placements: [table] }).results.length, 0);
  assert.equal(run({ defaultRules: {}, placements: [['t', 'table', 5, 60, 0, { allowUnderWindow: true }]] }).results.length, 0);
  assert.equal(run({ defaultRules: {}, catalog: { table: { label: 'Table', w: 60, d: 36, allowUnderWindow: true } }, placements: [table] }).results.length, 0);
  // A house rule of the kind replaces the default; its allowUnderWindow selector lets tagged pieces stay.
  const own = [{ kind: 'not-in-front-of-window', allowUnderWindow: { tags: ['table'] } }];
  assert.equal(run({ defaultRules: {}, rules: own, placements: [table] }).results.length, 0);
  assert.equal(run({ defaultRules: {}, placements: [['m', 'mat', 3, 50, 90]] }).results.length, 0);
});

test('the grille rule is on by default, keeps furniture 12 in off a low grille, and a house can turn it off', () => {
  // The fixture grille is on the living room's east wall face (x 237.5), y 130 to 150.
  const box = ['b', 'box', 205, 128]; // spans x 205 to 229: within 12 in of the grille, clear of 6 in
  const on = run({ defaultRules: { windows: false }, placements: [box] });
  assert.deepEqual(reasonsOf(on.results), ['b: blocks a low return grille']);
  assert.equal(on.results[0].rule, 'grilles');
  assert.equal(run({ defaultRules: { windows: false, grilles: false }, placements: [box] }).results.length, 0);
  assert.equal(run({ defaultRules: { windows: false }, placements: [['b', 'box', 150, 128]] }).results.length, 0);
  // Open floor and a wall-mounted piece above the grille don't block it.
  assert.equal(run({ defaultRules: { windows: false }, placements: [['m', 'mat', 207, 110, 90]] }).results.length, 0);
  const shelf = { shelf: { label: 'Shelf', w: 30, d: 10, mounted: { bottom: 48 } } };
  assert.equal(run({ defaultRules: { windows: false }, catalog: shelf, placements: [['s', 'shelf', 227.5, 125, 0]] }).results.length, 0);
  // A house rule for grilles replaces the default, with its own depth and pieces.
  const own = [{ kind: 'fixture-clear', grilles: true, depth: 6 }];
  assert.equal(run({ defaultRules: { windows: false }, rules: own, placements: [box] }).results.length, 0);
});

test('bedroom-has-window flags a bedroom with no window traced, by the option\'s use of the room', () => {
  const rule = { kind: 'bedroom-has-window' };
  assert.deepEqual(run({ rules: [rule] }, { kind: 'bedroom-has-window' }).results.map(r => r.message),
    ['Bedroom (bedroom): no window traced; a bedroom needs an egress window, so one is probably missing']);
  const withWindow = floor();
  withWindow.windows.push([360, 40, 360, 100]);
  assert.equal(run({ rules: [rule], floors: { main: withWindow } }, { kind: 'bedroom-has-window' }).results.length, 0);
  const asOffice = { A: { title: 'A', uses: { bedroom: 'office' }, placements: [] } };
  assert.equal(run({ rules: [rule], options: asOffice }, { kind: 'bedroom-has-window' }).results.length, 0);
});

test('overheads: nothing taller than an overhead\'s bottom under it, and no head strike where people stand', () => {
  const low = floor();
  low.overheads = [{ a: [0, 130], b: [0, 170], depth: 12, bottom: 60, label: 'wall cabinet' }];
  const spec = placements => ({ rules: [{ kind: 'overheads' }], floors: { main: low }, placements });
  assert.deepEqual(kinds(spec([['b', 'box', 3, 135, 0, { height: 30 }]]), 'overheads'), []);
  assert.deepEqual(kinds(spec([['b', 'box', 3, 135]]), 'overheads'), ["b: under the wall cabinet (bottom at 60\"), and its height isn't known"]);
  assert.deepEqual(kinds(spec([['b', 'box', 3, 135, 0, { height: 70 }]]), 'overheads'), ['b: 70" tall, under the wall cabinet (bottom at 60")']);
  assert.deepEqual(kinds(spec([['m', 'mat', 3, 120, 90]]), 'overheads'), ['m: the Mat is under the wall cabinet (bottom at 60"), below 80" head room']);
  // A seat facing the wall needs room to stand up; so does a chair at the table's end.
  assert.deepEqual(kinds(spec([['s', 'seat', 18, 130, 90, { height: 30 }]]), 'overheads'),
    ['s: the room to stand up from the Seat is under the wall cabinet (bottom at 60"), below 80" head room']);
  assert.deepEqual(kinds(spec([['t', 'table', 24, 132, 0, { height: 30 }]]), 'overheads'),
    ['t: the chair on the west end is under the wall cabinet (bottom at 60"), below 80" head room']);
  assert.deepEqual(kinds({ ...spec([['m', 'mat', 3, 120, 90]]), extra: { headClear: 58 } }, 'overheads'), []);
  // A zero-width side check only tests the piece's edges against walls; nobody stands in it.
  const unit = { unit: { label: 'Unit', w: 20, d: 20, clear: { side: 0 } } };
  assert.deepEqual(kinds({ ...spec([['u', 'unit', 6, 135, 0, { height: 30 }]]), catalog: unit }, 'overheads'), []);
  // With no normal given, the strip reaches into the room, whichever side that is.
  assert.deepEqual(F.overheadRect(low, { a: [360, 20], b: [360, 60], depth: 12 }), { x: 348, y: 20, w: 12, h: 40 });
  assert.deepEqual(F.overheadRect(low, { a: [0, 20], b: [0, 60], depth: 12 }), { x: 0, y: 20, w: 12, h: 40 });
});

test('activities: open floor may overlap only when its activities never happen at the same time', () => {
  const catalog = { runner2: { label: 'Runner', w: 30, d: 70, clear: { back: 48, side: 12, name: 'safety zone' }, activities: ['run'] } };
  const pl = [['r', 'runner2', 50, 20], ['m', 'mat', 40, 100, 0, { activities: ['yoga'] }]];
  const rules = [{ kind: 'clearance' }];
  assert.deepEqual(kinds({ rules, catalog, placements: pl }, 'clearance'), []);
  assert.deepEqual(kinds({ rules, catalog, placements: pl, extra: { together: [['run', 'yoga']] } }, 'clearance'), ['r: safety zone blocked by Mat']);
  assert.deepEqual(kinds({ rules, catalog, placements: [pl[0], ['m', 'mat', 40, 100]] }, 'clearance'), ['r: safety zone blocked by Mat']);
  // Two zones, and a furniture body that's always there.
  const zones = [['m', 'mat', 40, 100, 0, { activities: ['stretch'] }], ['n', 'mat', 60, 110, 0, { activities: ['yoga'] }]];
  assert.deepEqual(kinds({ rules: [{ kind: 'no-overlap' }], placements: zones }, 'no-overlap'), []);
  assert.equal(kinds({ rules: [{ kind: 'no-overlap' }], placements: zones, extra: { together: [['stretch', 'yoga']] } }, 'no-overlap').length, 2);
  assert.deepEqual(kinds({ rules, catalog, placements: [pl[0], ['b', 'box', 50, 100, 0, { activities: ['yoga'] }]] }, 'clearance'), ['r: safety zone blocked by Box']);
  // A piece pushed aside for the mat's activity may sit on the mat; one that stays put may not.
  const pouf = { pouf: { label: 'Pouf', w: 20, d: 20, movable: true, activities: ['tv'] } };
  const onMat = [['m', 'mat', 40, 100, 0, { activities: ['yoga'] }], ['p', 'pouf', 50, 105]];
  assert.deepEqual(kinds({ rules: [{ kind: 'no-overlap' }], catalog: pouf, placements: onMat }, 'no-overlap'), []);
  assert.equal(kinds({ rules: [{ kind: 'no-overlap' }], catalog: { pouf: { ...pouf.pouf, movable: false } }, placements: onMat }, 'no-overlap').length, 2);
});

test('counter-seats: a counter stool needs knee overhang and a clear seated zone', () => {
  const catalog = {
    bar: { label: 'Bar top', w: 60, d: 12, front: 'south', zone: true, mounted: { bottom: 35 }, counter: { overhang: 12 } },
    shelf: { label: 'Shallow top', w: 60, d: 6, front: 'south', zone: true, mounted: { bottom: 35 }, counter: { overhang: 6 } },
    stool: { label: 'Stool', w: 16, d: 16, seat: 'counter', height: 26, activities: ['breakfast'] },
  };
  const rules = [{ kind: 'counter-seats' }, { kind: 'no-overlap' }];
  const bar = ['c', 'bar', 100, 3], stool = ['s', 'stool', 110, 10];
  assert.deepEqual(reasonsOf(run({ rules, catalog, placements: [bar, stool] }).results), []);
  assert.deepEqual(kinds({ rules, catalog, placements: [['c', 'shelf', 100, 3], ['s', 'stool', 110, 4]] }, 'counter-seats'), ['s: needs a 12" overhang for knees; the Shallow top has 6"']);
  assert.deepEqual(kinds({ rules, catalog, placements: [bar, stool], extra: { kneeOverhang: 15 } }, 'counter-seats'), ['s: needs a 15" overhang for knees; the Bar top has 12"']);
  assert.deepEqual(kinds({ rules, catalog, placements: [bar, ['s', 'stool', 110, 60]] }, 'counter-seats'), ['s: not pulled up to a counter edge']);
  assert.deepEqual(kinds({ rules, catalog, placements: [bar, stool, ['b', 'box', 106, 36]] }, 'counter-seats'), ['s: needs 36" clear behind the counter edge (Box)']);
  // A table's chairs count only when the table is used at the same time.
  const table = ['t', 'table', 90, 52, 0, { activities: ['dinner'] }];
  assert.deepEqual(kinds({ rules, catalog, placements: [bar, stool, table] }, 'counter-seats'), []);
  const breakfast = ['t', 'table', 90, 52, 0, { activities: ['breakfast'] }];
  assert.deepEqual(kinds({ rules, catalog, placements: [bar, stool, breakfast] }, 'counter-seats'), ['s: needs 36" clear behind the counter edge (a chair at the Table)']);
});

test('counter-seats: a built-in counter with an overhang seats a stool, blocks only its cabinet, and is no place to stand up', () => {
  const f = floor();
  f.fixtures = [{ rect: [100, 0, 160, 40], label: 'Peninsula', counter: { side: 'south', overhang: 10 } }];
  const catalog = { stool: { label: 'Stool', w: 16, d: 16, seat: 'counter', height: 26 } };
  const rules = [{ kind: 'counter-seats' }, { kind: 'inside-walls' }, { kind: 'overheads' }];
  // Tucked 3" under the top: it clears the cabinet, fits under the top, and has 10" of knee room.
  const stool = ['s', 'stool', 110, 37];
  assert.deepEqual(reasonsOf(run({ rules, catalog, floors: { main: f }, placements: [stool], extra: { kneeOverhang: 10 } }).results), []);
  assert.deepEqual(kinds({ rules, catalog, floors: { main: f }, placements: [stool] }, 'counter-seats'), ['s: needs a 12" overhang for knees; the Peninsula has 10"']);
  // Pushed into the cabinet itself, it hits the fixture.
  assert.deepEqual(kinds({ rules, catalog, floors: { main: f }, placements: [['s', 'stool', 110, 25]] }, 'inside-walls'), ['s: hits a wall or fixture']);
  // A seat whose room to stand up runs under the top is stopped by the counter, not by head room.
  assert.deepEqual(kinds({ rules, catalog, floors: { main: f }, placements: [['c', 'seat', 110, 45, 180]] }, 'overheads'),
    ['c: the room to stand up from the Seat is under the Peninsula\'s overhang (bottom at 34.5"), too low to stand up or push a chair back under']);
});

test('chairs: a table with a seat count needs that many open chair spots, with head room and clear of counter seats in use', () => {
  const table = extra => ['t', 'table', 100, 70, 0, extra];
  const box = ['b', 'box', 60, 76]; // blocks the west end
  const rules = [{ kind: 'chairs' }];
  assert.deepEqual(kinds({ rules, placements: [table(), box] }, 'chairs'), ['t: no room for the chair on the west end (Box)']);
  assert.deepEqual(kinds({ rules, placements: [table({ seats: 5 }), box] }, 'chairs'), []);
  assert.deepEqual(kinds({ rules, placements: [table({ seats: 6 }), box] }, 'chairs'), ['t: room for 5 of 6 chairs (west end: Box)']);
  // The room to stand up behind the east end chair is under a low cabinet.
  const f = floor();
  f.overheads = [{ a: [190, 60], b: [190, 120], normal: [-1, 0], depth: 10, bottom: 60, label: 'cabinet' }];
  assert.deepEqual(kinds({ rules, floors: { main: f }, placements: [table({ seats: 5 }), box] }, 'chairs'), ['t: room for 4 of 5 chairs (west end: Box; east end: a low overhead)']);
  // A spot the table doesn't need is left empty, so nobody stands up under the cabinet.
  const heads = seats => kinds({ rules: [{ kind: 'overheads' }], floors: { main: f }, placements: [table({ seats })] }, 'overheads');
  assert.deepEqual(heads(5), []);
  assert.deepEqual(heads(undefined), ['t: the chair on the east end is under the cabinet (bottom at 60"), below 80" head room']);
  // A stool at a counter, used at breakfast, takes the floor behind it from the table's north chairs.
  const catalog = { bar: { label: 'Bar top', w: 60, d: 12, front: 'south', zone: true, mounted: { bottom: 35 }, counter: { overhang: 12 } },
    stool: { label: 'Stool', w: 16, d: 16, seat: 'counter', height: 26, activities: ['breakfast'] } };
  const withStool = act => kinds({ rules: [...rules, { kind: 'counter-seats' }], catalog,
    placements: [['c', 'bar', 100, 3], ['s', 'stool', 110, 10], ['t', 'table', 100, 60, 0, { seats: 6, activities: [act] }]] }, 'chairs');
  assert.deepEqual(withStool('dinner'), []);
  assert.deepEqual(withStool('breakfast'), ['t: room for 5 of 6 chairs (north side: the Stool\'s seat)']);
  // With one spot to spare, the table leaves the stool's spot empty and the stool keeps its floor.
  assert.deepEqual(kinds({ rules: [{ kind: 'counter-seats' }], catalog,
    placements: [['c', 'bar', 100, 3], ['s', 'stool', 110, 10], ['t', 'table', 100, 60, 0, { seats: 5, activities: ['breakfast'] }]] }, 'counter-seats'), []);
  // A round table seats one per `every` of its circumference.
  const round = { round: { label: 'Round', w: 48, d: 48, round: true, chairs: { size: 18, every: 24 } } };
  const m = F.load(require('./helpers.js').house({ catalog: round, placements: [['r', 'round', 100, 60]] }));
  const sides = F.chairsFor(F.pieces(m, 'A')[0]).map(c => c.side);
  assert.deepEqual(sides, ['north side', 'northeast side', 'southeast side', 'south side', 'southwest side', 'northwest side']);
});

test('visible-from-door wants a piece seen, or kept out of sight, from its room\'s entry door', () => {
  const inView = ['b', 'box', 290, 66], tucked = ['b', 'box', 244, 150];
  const most = { kind: 'visible-from-door', pieces: { ids: ['b'] }, max: 0.2 };
  const least = { kind: 'visible-from-door', pieces: { ids: ['b'] }, min: 0.5 };
  assert.deepEqual(kinds({ rules: [most], placements: [inView] }, 'visible-from-door'), ['b: 100% visible from the door (wants at most 20%)']);
  assert.deepEqual(kinds({ rules: [most], placements: [tucked] }, 'visible-from-door'), []);
  assert.deepEqual(kinds({ rules: [least], placements: [inView] }, 'visible-from-door'), []);
  assert.match(kinds({ rules: [least], placements: [tucked] }, 'visible-from-door')[0], /^b: only \d+% visible from the door \(wants at least 50%\)$/);
  assert.deepEqual(kinds({ rules: [{ ...most, uses: ['living'] }], placements: [inView] }, 'visible-from-door'), []);
  assert.equal(kinds({ rules: [{ ...most, rooms: ['bedroom'] }], placements: [inView] }, 'visible-from-door').length, 1);
});

test('routes: a way in from the entry door to each bed side, seat, table, and door, blaming what closes it', () => {
  const rule = { kind: 'routes', width: 24, rooms: ['bedroom'] };
  const bed = ['bed', 'bed', 270, 3];
  assert.deepEqual(kinds({ rules: [rule], placements: [bed] }, 'routes'), []);
  // A dresser just inside the door closes the way to both sides of the bed.
  assert.deepEqual(kinds({ rules: [rule], placements: [bed, ['d', 'box', 248, 66], ['x', 'box', 300, 150]] }, 'routes'),
    ["d: blocks the 24\" way from the door (inner) to the Bed's first side", "d: blocks the 24\" way from the door (inner) to the Bed's second side"]);
  // One side against a dresser by the wall.
  assert.deepEqual(kinds({ rules: [rule], placements: [bed, ['d', 'box', 333, 90]] }, 'routes'), ["d: blocks the 24\" way from the door (inner) to the Bed's second side"]);
  // The walk only has to come within its own width of a bed side (the side's room is open-sides' job);
  // `reach` makes that stricter.
  assert.deepEqual(kinds({ rules: [{ kind: 'routes', width: 30, rooms: ['bedroom'] }], placements: [bed] }, 'routes'), []);
  assert.equal(kinds({ rules: [{ kind: 'routes', width: 30, reach: 12, rooms: ['bedroom'] }], placements: [bed] }, 'routes').length, 2);
  // A counter stool faces its counter, so the way to it ends behind it.
  const counter = { bar2: { label: 'Bar top', w: 100, d: 12, front: 'south', mounted: { bottom: 35 }, counter: { overhang: 12 } },
    stool: { label: 'Stool', w: 16, d: 16, seat: 'counter', height: 26 } };
  assert.deepEqual(kinds({ rules: [{ ...rule, reach: 12 }], catalog: counter, placements: [['c', 'bar2', 250, 3], ['s', 'stool', 290, 6]] }, 'routes'), []);
  // A table's chairs stand in the way too, and the table is blamed for them.
  const wide = { kind: 'routes', width: 30, rooms: ['bedroom'] }, table = ['t', 'table', 280, 118];
  assert.deepEqual(kinds({ rules: [wide], placements: [['bed', 'bed', 270, 3], table] }, 'routes'), ["t: blocks the 30\" way from the door (inner) to the Bed's second side"]);
  assert.deepEqual(kinds({ rules: [wide], placements: [['bed', 'bed', 270, 3], ['t', 'table', 280, 118, 0, { seats: 1 }]] }, 'routes'), []);
  // A low overhead closes a route too.
  const low = floor();
  low.overheads = [{ a: [240, 0], b: [240, 180], depth: 30, bottom: 50 }];
  assert.ok(kinds({ rules: [rule], floors: { main: low }, placements: [bed] }, 'routes').length > 0);
});

test('access keeps the floor in front of a rack or drawers clear of furniture, but not of people or pushed-aside pieces', () => {
  const catalog = {
    rack: { label: 'Rack', w: 40, d: 20, access: 36, activities: ['lifting'] },
    dresser: { label: 'Dresser', w: 40, d: 18, access: true },
    pouf: { label: 'Pouf', w: 20, d: 20, movable: true, activities: ['tv'] },
  };
  const rules = [{ kind: 'access' }];
  const rack = ['k', 'rack', 100, 3, 180]; // against the north wall, facing south
  assert.deepEqual(reasonsOf(run({ rules, catalog, placements: [rack] }).results), []);
  assert.deepEqual(kinds({ rules, catalog, placements: [rack, ['b', 'box', 110, 30]] }, 'access'), ['b: blocks the access in front of the Rack', 'k: access blocked by Box']);
  assert.deepEqual(kinds({ rules, catalog, placements: [rack, ['b', 'box', 110, 62]] }, 'access'), []);
  // Open floor crosses it; a pouf pushed aside for lifting may sit in it, unless lifting and TV happen together.
  assert.deepEqual(kinds({ rules, catalog, placements: [rack, ['m', 'mat', 90, 25]] }, 'access'), []);
  assert.deepEqual(kinds({ rules, catalog, placements: [rack, ['p', 'pouf', 110, 25]] }, 'access'), []);
  assert.equal(kinds({ rules, catalog, placements: [rack, ['p', 'pouf', 110, 25]], extra: { together: [['lifting', 'tv']] } }, 'access').length, 2);
  // A piece that stays put blocks it even when it's used at other times.
  assert.equal(kinds({ rules, catalog, placements: [rack, ['b', 'box', 110, 25, 0, { activities: ['tv'] }]] }, 'access').length, 2);
  // Facing the wall, there's no room to open it; `true` means 30".
  assert.deepEqual(kinds({ rules, catalog, placements: [['d', 'dresser', 100, 3, 0]] }, 'access'), ['d: its 30" access in front hits a wall']);
  assert.deepEqual(F.accessZone(run({ catalog, placements: [['d', 'dresser', 100, 3, 180]] }).model, F.pieces(run({ catalog, placements: [['d', 'dresser', 100, 3, 180]] }).model, 'A')[0]).rect, { x: 100, y: 21, w: 40, h: 30 });
});

test('routes reach the front of a piece with an access zone', () => {
  const catalog = { dresser: { label: 'Dresser', w: 40, d: 18, access: 24 } };
  const rule = { kind: 'routes', width: 24, rooms: ['bedroom'] };
  const dresser = ['d', 'dresser', 300, 3, 180];
  assert.deepEqual(kinds({ rules: [rule], catalog, placements: [dresser] }, 'routes'), []);
  assert.deepEqual(kinds({ rules: [rule], catalog, placements: [dresser, ['b', 'box', 290, 40], ['c', 'box', 314, 40], ['e', 'box', 333, 40], ['f', 'box', 266, 40]] }, 'routes').length > 0, true);
});

test('every rule kind has a test above', () => {
  const src = require('fs').readFileSync(__filename, 'utf8');
  for (const kind of Object.keys(F.RULES)) assert.ok(src.includes(`kind: '${kind}'`), `no test uses rule kind ${kind}`);
});

test('every rule kind has a class, and only walls and solid overlaps are physical', () => {
  assert.deepEqual(Object.keys(F.RULE_CLASS).sort(), Object.keys(F.RULES).sort());
  assert.deepEqual(Object.keys(F.RULE_CLASS).filter(k => F.RULE_CLASS[k] === 'physical').sort(), ['inside-walls', 'no-overlap']);
});

test('a record of the house as it stands turns rule breaks into findings, and only the impossible into trace errors', () => {
  // A box in front of the west window and in the bedroom, where the household's rule says it doesn't go.
  const rules = [{ kind: 'not-in-front-of-window' }, { kind: 'room-forbids', pieces: { types: ['box'] }, rooms: ['living'] }, { kind: 'no-overlap' }];
  const record = placements => F.evaluate(F.load(house({ rules, options: { R: { title: 'As found', mode: 'as-is', placements } } })), 'R');
  const box = { id: 'b', type: 'box', floor: 'main', x: 3, y: 60, rot: 0 };
  // A wall nobody saw stays a note, neither a finding nor a trace error.
  assert.deepEqual(record([{ ...box, y: 3, x: 300, hidesWall: true }]).results.map(r => r.severity), ['note']);
  const shortfall = record([box]);
  assert.equal(shortfall.pass, true);
  assert.deepEqual(shortfall.results.map(r => [r.severity, r.class, r.was, r.message]), [
    ['finding', 'fit', 'conflict', 'Box: in front of a window'],
    ['finding', 'preference', 'conflict', "Box: doesn't belong in the living room"],
  ]);
  // Two solid pieces in one spot can't happen, so the trace or a measurement is wrong.
  const overlap = record([box, { id: 'c', type: 'bookcase', floor: 'main', x: 10, y: 66, rot: 0 }]);
  assert.equal(overlap.pass, false);
  const err = overlap.results.find(r => r.kind === 'no-overlap');
  assert.equal(err.severity, 'conflict');
  assert.equal(err.traceError, true);
  assert.equal(err.message, 'Box overlaps Bookcase (physically impossible; the trace or a measurement is wrong)');
  // A box on a workout mat is a fit problem, not an impossible one.
  const onMat = record([box, { id: 'm', type: 'mat', floor: 'main', x: 10, y: 66, rot: 0 }]);
  assert.equal(onMat.pass, true);
  assert.equal(onMat.results.find(r => r.kind === 'no-overlap').severity, 'finding');
  // The same layout as a plan fails as it always has.
  const plan = F.evaluate(F.load(house({ rules, placements: [['b', 'box', 3, 60]] })), 'A');
  assert.equal(plan.pass, false);
  assert.deepEqual(plan.results.map(r => [r.severity, r.message]), [['conflict', 'Box: in front of a window'], ['conflict', "Box: doesn't belong in the living room"]]);
});

test('a piece taller than the cabinet it stands under is impossible; too little head room is a finding', () => {
  const f = floor();
  f.overheads = [{ a: [0, 100], b: [0, 160], depth: 12, bottom: 54, label: 'wall cabinet' }];
  const rules = [{ kind: 'overheads' }];
  const record = (h, extra = {}) => F.evaluate(F.load(house({ rules, floors: { main: f }, options: { R: { title: 'As found', mode: 'as-is', placements: [{ id: 'b', type: 'box', floor: 'main', x: 3, y: 110, rot: 0, height: h, ...extra }] } } })), 'R');
  const tall = record(60);
  assert.deepEqual(tall.results.map(r => [r.severity, !!r.traceError]), [['conflict', true]]);
  assert.equal(record(30).pass, true);
  assert.deepEqual(record(null).results.map(r => r.severity), ['finding']);
});

test('an option\'s mode is plan or as-is, and a plan that extends a record is still a plan', () => {
  const opts = { R: { title: 'R', mode: 'as-is', placements: [{ id: 'b', type: 'box', floor: 'main', x: 3, y: 60, rot: 0 }] }, P: { title: 'P', extends: 'R' } };
  const m = F.load(house({ rules: [{ kind: 'not-in-front-of-window' }], options: opts }));
  assert.equal(m.options.P.mode, 'plan');
  assert.equal(F.evaluate(m, 'R').pass, true);
  assert.equal(F.evaluate(m, 'P').pass, false);
  assert.throws(() => F.load(house({ options: { R: { title: 'R', mode: 'record', placements: [] } } })), /option R: unknown mode "record"/);
  assert.throws(() => F.load(house({ rules: [{ kind: 'no-overlap', class: 'solid' }] })), /unknown class "solid"/);
  // A rule's own class wins over its kind's.
  const soft = F.load(house({ rules: [{ kind: 'no-overlap', class: 'fit' }], options: { R: { title: 'R', mode: 'as-is', placements: [['b', 'box', 3, 60], ['c', 'box', 10, 66]].map(([id, type, x, y]) => ({ id, type, floor: 'main', x, y, rot: 0 })) } } }));
  assert.equal(F.evaluate(soft, 'R').pass, true);
});
