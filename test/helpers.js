'use strict';
// A small synthetic house for tests: a living room (0-240 by 0-180 in) and a bedroom (240-360), a front door
// on the living room's south wall, a door between the rooms, a west window, a few outlets, and a grille.
const F = require('../engine.js');

const CATALOG = {
  box: { label: 'Box', w: 24, d: 24, tags: ['solid'] },
  bookcase: { label: 'Bookcase', w: 30, d: 12, tags: ['bookcase', 'solid'] },
  tv: { label: 'TV', w: 40, d: 3, front: 'south', screen: true, tags: ['screen', 'wall-mounted'] },
  bed: { label: 'Bed', w: 60, d: 80, front: 'south', tags: ['bed'] },
  seat: { label: 'Seat', w: 40, d: 30, front: 'south', tags: ['seat'] },
  sofa: { label: 'Sofa', w: 84, d: 36, front: 'south', tags: ['sofa'], opens: { depth: 80, name: 'open bed', allowOverlap: { tags: ['ottoman'] } } },
  ottoman: { label: 'Ottoman', w: 40, d: 20, tags: ['ottoman'] },
  mat: { label: 'Mat', w: 60, d: 30, zone: true, tags: ['mat'] },
  rig: { label: 'Rig', w: 30, d: 60, tags: ['rig'] },
  runner: { label: 'Runner', w: 30, d: 70, tags: ['runner'], clear: { back: 48, side: 12, name: 'safety zone', allowOverlap: { tags: ['mat'] } } },
  washer: { label: 'Washer', w: 27, d: 30, front: 'south', tags: ['washer'] },
  fridge: { label: 'Fridge', w: 22, d: 24, tags: ['fridge'] },
  table: { label: 'Table', w: 60, d: 36, tags: ['table'], chairs: { size: 18, every: 24, owned: 4 }, variants: { leaf: { w: 84 } } },
  rug: { label: 'Rug', w: 48, d: 48, zone: true, tags: ['craft', 'rug'] },
  cart: { label: 'Cart', w: 16, d: 16, tags: ['craft'] },
};

function floor() {
  return {
    title: 'Main floor',
    rooms: [
      { id: 'living', name: 'Living room', use: 'living', poly: [[0, 0], [240, 0], [240, 180], [0, 180]] },
      { id: 'bedroom', name: 'Bedroom', use: 'bedroom', entry: 'inner', poly: [[240, 0], [360, 0], [360, 180], [240, 180]] },
    ],
    walls: {
      exterior: [[0, 0, 360, 0], [360, 0, 360, 180], [360, 180, 136, 180], [100, 180, 0, 180], [0, 180, 0, 0]],
      interior: [[240, 0, 240, 60], [240, 96, 240, 180]],
    },
    windows: [[0, 40, 0, 120]],
    doors: [
      { id: 'front', a: [100, 180], b: [136, 180], swing: -1 },
      { id: 'inner', a: [240, 60], b: [240, 96], swing: 1 },
    ],
    jacks: [
      { x: 2.5, y: 150, kind: 'outlet', label: 'West outlet' },
      { x: 120, y: 2.5, kind: 'outlet', inUse: true, label: 'North outlet (in use)' },
      { x: 242.5, y: 30, kind: 'outlet', label: 'Bedroom outlet by the shared wall' },
      { id: 'washer-box', name: 'washer box', x: 357.5, y: 150, kind: 'water', label: 'Washer box' },
    ],
    grilles: [{ a: [237.5, 130], b: [237.5, 150], normal: [-1, 0], label: 'Grille' }],
  };
}

// A house with `rules` and one option "A" holding `placements` ([id, type, x, y, rot, extra] rows or objects).
// The default window and grille rules are off here so each rule's test sees only its own rule; pass
// `defaultRules` to turn them back on.
function house({ rules = [], placements = [], catalog = {}, options = null, floors = null, toggles = [], units, defaultRules = { windows: false, grilles: false }, extra = {} } = {}) {
  const rows = placements.map(toPlacement);
  return {
    id: 'test-house', version: 1, title: 'Test house', units, defaultRules, ...extra,
    toggles,
    uses: { living: { label: 'Living', color: '#9cc5ee' }, bedroom: { label: 'Bedroom', color: '#dfe4ea' } },
    jackKinds: { outlet: { noun: 'outlet' }, water: { noun: 'water hookup' } },
    catalog: { ...CATALOG, ...catalog },
    rules,
    options: options || { A: { title: 'A', placements: rows } },
    floors: floors || { main: floor() },
  };
}
function toPlacement(p) {
  if (!Array.isArray(p)) return { floor: 'main', rot: 0, ...p };
  const [id, type, x, y, rot = 0, extra = {}] = p;
  return { id, type, floor: 'main', x, y, rot, ...extra };
}

// Results of one rule kind for option A.
function run(spec, opts = {}) {
  const model = F.load(house(spec));
  const ev = F.evaluate(model, opts.option || 'A', opts);
  return { model, ev, results: ev.results.filter(r => !opts.kind || r.kind === opts.kind) };
}
const reasonsOf = results => results.flatMap(r => Object.entries(r.reasons).map(([id, t]) => `${id}: ${t}`));

module.exports = { house, run, reasonsOf, floor, CATALOG, toPlacement };
