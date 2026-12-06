'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../engine.js');
const { place, visibleFraction } = require('../place.js');

// A 12 x 10 ft room with a hall along its south side. The door is near the room's southwest corner, hinged
// on its west jamb, and swings into the room.
function roomHouse(placements, extraCatalog = {}) {
  return {
    id: 'place-test', title: 'Place test',
    catalog: { cabinet: { label: 'Cabinet', w: 36, d: 18, tags: ['solid'] }, chest: { label: 'Chest', w: 48, d: 20, tags: ['solid'] }, ...extraCatalog },
    rules: [{ kind: 'inside-walls' }, { kind: 'door-swings-clear' }, { kind: 'door-approach', depth: 30 }, { kind: 'no-overlap' }],
    options: { A: { title: 'A', placements } },
    floors: { main: {
      rooms: [
        { id: 'room', name: 'Room', use: 'room', entry: 'door', poly: [[0, 0], [144, 0], [144, 120], [0, 120]] },
        { id: 'hall', name: 'Hall', use: 'hall', poly: [[0, 120], [144, 120], [144, 180], [0, 180]] },
      ],
      walls: { exterior: [[0, 0, 144, 0], [144, 0, 144, 180], [144, 180, 0, 180], [0, 180, 0, 0]], interior: [[0, 120, 12, 120], [44, 120, 144, 120]] },
      doors: [{ id: 'door', a: [12, 120], b: [44, 120], swing: -1 }],
      jacks: [{ x: 141.5, y: 60, kind: 'outlet', label: 'East outlet' }],
    } },
  };
}

test('hidden-from-door finds the corner the doorway can\'t see, and the far-from-door corner it can', () => {
  const model = F.load(roomHouse([]));
  const hidden = place(model, 'A', { pieces: ['cabinet'], room: 'room', prefer: ['hidden-from-door', 'far-from-door'], top: 3 });
  const best = hidden.results[0].pieces[0];
  assert.match(best.description, /southeast corner/);
  assert.equal(hidden.results[0].preferences.cabinet['hidden-from-door'], 1);
  // Without the hiding preference, the farthest spot is the northeast corner, in plain view.
  const far = place(model, 'A', { pieces: ['cabinet'], room: 'room', prefer: ['far-from-door'], top: 1 });
  assert.match(far.results[0].pieces[0].description, /northeast corner/);
  const fl = model.floors.main, room = fl.rooms[0], door = fl.doors[0];
  const rect = p => ({ x: p.x, y: p.y, w: p.rot % 180 ? 18 : 36, h: p.rot % 180 ? 36 : 18 });
  assert.ok(visibleFraction(fl, room, door, rect(far.results[0].pieces[0])) > 0.9);
  assert.equal(visibleFraction(fl, room, door, rect(best)), 0);
});

test('the placer\'s result passes every rule when checked', () => {
  // A window by the hidden corner rules out the spots there that rules the placer's quick checks skip.
  const h = roomHouse([]);
  h.floors.main.windows = [[144, 70, 144, 118]];
  h.catalog.cabinet.tags.push('tall');
  h.rules.push({ kind: 'not-in-front-of-window', pieces: { tags: ['tall'] } });
  const model = F.load(h);
  const res = place(model, 'A', { pieces: ['cabinet'], room: 'room', prefer: ['hidden-from-door', 'far-from-door'], top: 5 });
  assert.equal(res.results.length, 5);
  for (const r of res.results) {
    const p = r.pieces[0];
    const ev = F.evaluate(model, 'A', { state: [{ id: p.id, type: p.type, floor: p.floor, cx: p.cx, cy: p.cy, rot: p.rot }] });
    assert.equal(ev.pass, true, JSON.stringify(ev.results));
  }
});

test('--free lets another piece move out of the way', () => {
  // A 5 x 6.7 ft closet: the chest across its middle leaves no room for a 36 x 24 cabinet.
  const h = roomHouse([{ id: 'chest', type: 'chest', floor: 'main', x: 6, y: 26, rot: 0 }], { cabinet: { label: 'Cabinet', w: 36, d: 24, tags: ['solid'] } });
  h.floors.main.rooms[0].poly = [[0, 0], [60, 0], [60, 80], [0, 80]];
  h.floors.main.rooms[1].poly = [[0, 80], [60, 80], [60, 140], [0, 140]];
  h.floors.main.walls = { exterior: [[0, 0, 60, 0], [60, 0, 60, 140], [60, 140, 0, 140], [0, 140, 0, 0]], interior: [[0, 80, 12, 80], [44, 80, 60, 80]] };
  h.floors.main.doors = [{ id: 'door', a: [12, 80], b: [44, 80], swing: -1 }];
  const model = F.load(h);
  const stuck = place(model, 'A', { pieces: ['cabinet'], room: 'room', prefer: ['far-from-door'] });
  assert.equal(stuck.results.length, 0);
  const freed = place(model, 'A', { pieces: ['cabinet'], room: 'room', free: ['chest'], prefer: ['far-from-door'] });
  assert.ok(freed.results.length > 0);
  const best = freed.results[0];
  const chest = best.pieces.find(p => p.id === 'chest');
  assert.notDeepEqual([chest.x, chest.y], [6, 26]);
  const state = best.pieces.map(p => ({ id: p.id, type: p.type, floor: p.floor, cx: p.cx, cy: p.cy, rot: p.rot }));
  assert.equal(F.evaluate(model, 'A', { state }).pass, true);
});

test('an unknown preference is an error', () => {
  const model = F.load(roomHouse([]));
  assert.throws(() => place(model, 'A', { pieces: ['cabinet'], room: 'room', prefer: ['cozy'] }), /unknown preference "cozy"/);
});

test('the house\'s warning and preference rules steer the ranking ahead of --prefer', () => {
  const h = roomHouse([]);
  h.floors.main.windows = [[80, 0, 144, 0]];
  h.defaultRules = { windows: false };
  const rect = p => ({ x: p.x, y: p.y, w: p.rot % 180 ? 18 : 36, h: p.rot % 180 ? 36 : 18 });
  const inFront = p => rect(p).y < 10 && rect(p).x + rect(p).w > 80;
  const far = place(F.load(h), 'A', { pieces: ['cabinet'], room: 'room', prefer: ['far-from-door'], top: 1 });
  assert.ok(inFront(far.results[0].pieces[0]), 'without the rule, the farthest spot is under the window');
  h.rules.push({ kind: 'not-in-front-of-window', severity: 'warning' });
  const model = F.load(h);
  const res = place(model, 'A', { pieces: ['cabinet'], room: 'room', prefer: ['far-from-door'], top: 1 });
  const best = res.results[0];
  assert.equal(best.preferences.cabinet.rules, undefined);
  assert.ok(!inFront(best.pieces[0]));
  // A preference-level rule steers too.
  h.rules[h.rules.length - 1].severity = 'preference';
  const soft = place(F.load(h), 'A', { pieces: ['cabinet'], room: 'room', prefer: ['far-from-door'], top: 1 });
  assert.ok(!inFront(soft.results[0].pieces[0]));
});

test('a piece that starts out breaking a rule has to land somewhere that doesn\'t', () => {
  const h = roomHouse([{ id: 'cabinet', type: 'cabinet', floor: 'main', x: 100, y: 3, rot: 0 }]);
  h.floors.main.windows = [[80, 0, 144, 0]];
  h.rules.push({ kind: 'not-in-front-of-window' });
  const model = F.load(h);
  assert.equal(F.evaluate(model, 'A').pass, false);
  const res = place(model, 'A', { pieces: ['cabinet'], prefer: ['far-from-door'], top: 3 });
  assert.ok(res.results.length > 0);
  for (const r of res.results) {
    const p = r.pieces[0];
    assert.equal(F.evaluate(model, 'A', { state: [{ id: p.id, type: p.type, floor: p.floor, cx: p.cx, cy: p.cy, rot: p.rot }] }).pass, true);
  }
});

test('on a record of the house, the placer still keeps a new piece out of every rule\'s way', () => {
  const h = roomHouse([]);
  h.options.A.mode = 'as-is';
  // A window by the hidden corner, under a rule the placer's quick checks skip, so only the full check sees it.
  h.floors.main.windows = [[144, 70, 144, 118]];
  h.catalog.cabinet.tags.push('tall');
  h.rules.push({ kind: 'not-in-front-of-window', pieces: { tags: ['tall'] } });
  const model = F.load(h);
  // Every spot it offers, not just the best few, which would avoid the window anyway as a lesser problem.
  const res = place(model, 'A', { pieces: ['cabinet'], room: 'room', prefer: ['hidden-from-door', 'far-from-door'], top: 400 });
  assert.ok(res.results.length > 0);
  for (const r of res.results) {
    const p = r.pieces[0];
    assert.equal(F.evaluate(model, 'A', { mode: 'plan', state: [{ id: p.id, type: p.type, floor: p.floor, cx: p.cx, cy: p.cy, rot: p.rot }] }).pass, true);
  }
});
