'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../engine.js');
const { house, run, floor } = require('./helpers.js');

test('load rejects unknown piece types, floors, and rule kinds', () => {
  assert.throws(() => F.load(house({ placements: [['x', 'nope', 0, 0]] })), /unknown type "nope"/);
  assert.throws(() => F.load(house({ placements: [{ id: 'x', type: 'box', floor: 'attic', x: 0, y: 0 }] })), /unknown floor "attic"/);
  assert.throws(() => F.load(house({ rules: [{ kind: 'feng-shui' }] })), /unknown kind "feng-shui"/);
  assert.throws(() => F.load({ id: 'x', floors: {}, catalog: {} }), /missing "options"/);
});

test('an option that extends another drops removed and replaced pieces, appends its own, and merges uses', () => {
  const options = {
    A: { title: 'A', uses: { living: 'living', bedroom: 'bedroom' }, warnings: ['w'], placements: [
      { id: 'a', type: 'box', floor: 'main', x: 10, y: 10 }, { id: 'b', type: 'box', floor: 'main', x: 50, y: 10 }, { id: 'c', type: 'box', floor: 'main', x: 90, y: 10 }] },
    B: { extends: 'A', title: 'B', uses: { living: 'office' }, remove: ['c'], add: [{ id: 'a', type: 'box', floor: 'main', x: 10, y: 100 }] },
  };
  const model = F.load(house({ options }));
  const b = model.options.B;
  assert.deepEqual(b.placements.map(p => p.id), ['b', 'a']);
  assert.deepEqual(b.uses, { living: 'office', bedroom: 'bedroom' });
  assert.deepEqual(b.warnings, ['w']);
  assert.equal(b.title, 'B');
});

test('a toggle variant resizes a piece around its center, and onlyWith pieces come and go', () => {
  const catalog = { stools: { label: 'Stools', w: 40, d: 20, zone: true, onlyWith: 'stools' } };
  const toggles = [{ id: 'leaf', label: 'Leaf' }, { id: 'stools', label: 'Stools' }];
  const model = F.load(house({ catalog, toggles, placements: [['t', 'table', 90, 70], ['s', 'stools', 10, 10]] }));
  const off = F.pieces(model, 'A'), on = F.pieces(model, 'A', { toggles: { leaf: true, stools: true } });
  assert.deepEqual(off.map(p => p.id), ['t']);
  assert.deepEqual(on.map(p => p.id), ['t', 's']);
  const [a, b] = [off[0], on[0]];
  assert.equal(a.cx, b.cx);
  assert.deepEqual([F.rectOf(a).x, F.rectOf(a).w], [90, 60]);
  assert.deepEqual([F.rectOf(b).x, F.rectOf(b).w], [78, 84]);
});

test('facing turns clockwise with rotation from the catalog front', () => {
  const model = F.load(house({ placements: [['a', 'seat', 0, 0, 0], ['b', 'seat', 0, 0, 90], ['c', 'box', 0, 0, 90], ['d', 'box', 0, 0, 270]] }));
  const f = id => F.compass(F.facing(F.pieces(model, 'A').find(p => p.id === id)));
  assert.deepEqual(['a', 'b', 'c', 'd'].map(f), ['south', 'west', 'east', 'west']);
});

test('traced coordinates convert with the floor scale and origin; jacks stay in house units', () => {
  const h = house();
  h.floors.main.trace = { scale: 0.5, origin: [10, 20] };
  h.floors.main.rooms[0].poly = [[10, 20], [490, 20], [490, 380], [10, 380]];
  const model = F.load(h);
  assert.deepEqual(model.floors.main.rooms[0].poly, [[0, 0], [240, 0], [240, 180], [0, 180]]);
  assert.deepEqual(model.floors.main.jacks[0], h.floors.main.jacks[0]);
});

test('a rule can be made a warning, which does not fail the option', () => {
  const placements = [['a', 'box', 50, 50], ['b', 'box', 60, 60]];
  assert.equal(run({ rules: [{ kind: 'no-overlap' }], placements }).ev.pass, false);
  const soft = run({ rules: [{ kind: 'no-overlap', severity: 'warning' }], placements });
  assert.equal(soft.ev.pass, true);
  assert.equal(soft.results[0].severity, 'warning');
});

test('lengths read in the house unit', () => {
  assert.deepEqual([F.fmtLen(30, 'in'), F.fmtLen(48, 'in'), F.fmtLen(72, 'in'), F.fmtLen(76, 'cm')], ['30"', '4 ft', '6 ft', '76 cm']);
  assert.deepEqual([F.fmtDist(7, 'in'), F.fmtDist(38, 'in'), F.fmtDist(85.4, 'cm')], ['7 in', '3 ft 2 in', '85 cm']);
  const cm = F.load(house({ units: 'cm', rules: [{ kind: 'walkway', pieces: { tags: ['table'] }, width: 90 }], placements: [['t', 'table', 5, 70]] }));
  assert.equal(cm.wall.exterior, 15);
  assert.match(F.evaluate(cm, 'A').results[0].message, /90 cm walkway/);
});

test('the viewer store key comes from the house id and version', () => {
  const h = house();
  h.version = 7;
  assert.equal(F.load(h).storeKey, 'test-house-layout-v7');
});

test('the schema lists exactly the engine\'s door kinds, and a misspelled kind fails to load', () => {
  const schema = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'schema', 'house.schema.json'), 'utf8'));
  assert.deepEqual([...schema.$defs.floor.properties.doors.items.properties.kind.enum].sort(), [...F.DOOR_KINDS].sort());
  const f = floor();
  f.doors[1].kind = 'bi-fold';
  assert.throws(() => F.load(house({ floors: { main: f } })), /door inner: unknown kind "bi-fold"/);
});

test('the schema lists exactly the engine\'s rule kinds', () => {
  const schema = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'schema', 'house.schema.json'), 'utf8'));
  assert.deepEqual([...schema.$defs.rule.properties.kind.enum].sort(), Object.keys(F.RULES).sort());
});
