'use strict';
// The viewer, drawn into a small stand-in DOM: what it marks for unseen rooms, level changes, hidden walls,
// angled pieces, round tables, and doors on a diagonal wall.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { house, floor } = require('./helpers.js');

function fakeDom() {
  const byId = new Map();
  const make = tag => {
    const e = {
      tagName: tag, attrs: {}, children: [], style: {}, textContent: '', innerHTML: '', classList: { add() {}, remove() {}, toggle() {} },
      setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'id') this.id = String(v); }, getAttribute(k) { return this.attrs[k]; },
      appendChild(c) { this.children.push(c); return c; }, addEventListener() {}, close() {}, showModal() {}, focus() {}, select() {},
      querySelector() { return make('p'); },
    };
    // Markup set as innerHTML isn't parsed; a few blank children stand in for what it would have made.
    Object.defineProperty(e, 'innerHTML', { get() { return this._html || ''; }, set(v) { this._html = v; this.children = v ? [make('div'), make('div'), make('div')] : []; } });
    return e;
  };
  const document = {
    title: '', createElementNS: (ns, tag) => make(tag), createElement: make, createTextNode: t => ({ tagName: '#text', textContent: t, children: [] }),
    getElementById: id => { if (!byId.has(id)) byId.set(id, make('div')); return byId.get(id); },
    execCommand: () => false,
  };
  return { document, byId };
}
const all = (e, out = []) => { out.push(e); for (const c of e.children || []) all(c, out); return out; };

function draw(h) {
  const { document, byId } = fakeDom();
  const ctx = { document, location: { hash: '', search: '' }, localStorage: { getItem: () => null, setItem() {} }, navigator: {}, window: {}, console };
  vm.createContext(ctx);
  ctx.globalThis = ctx;
  for (const f of ['engine.js', 'viewer.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), ctx, { filename: f });
  ctx.FloorfitViewer.start(h);
  return all(byId.get('main'));
}

test('the viewer hatches unseen rooms and hidden walls, draws steps, turns angled pieces, and rounds round tables', () => {
  const f = floor();
  f.rooms[1].unseen = true;
  f.levels = [{ a: [120, 0], b: [120, 180], label: 'step down' }];
  f.walls.interior.push([300, 100, 340, 140]);
  f.doors.push({ id: 'diag', a: [300, 100], b: [325, 125], swing: 1 });
  f.doors.push({ id: 'fold', a: [360, 140], b: [360, 176], kind: 'bifold', pair: true, swing: -1, label: 'Closet bifold' });
  f.jacks.push({ x: 2.5, y: 100, kind: 'switch', label: 'Switch' });
  const nodes = draw(house({
    catalog: { round: { label: 'Round table', w: 48, d: 48, round: true } },
    placements: [['b', 'box', 30, 3, 180, { hidesWall: true }], ['c', 'bookcase', 60, 60, 45], ['r', 'round', 140, 60]],
    floors: { main: f },
  }));
  const texts = nodes.filter(n => n.tagName === 'text').map(n => n.textContent);
  assert.ok(texts.includes('not filmed'), 'unseen room labeled');
  assert.ok(nodes.some(n => n.tagName === 'polygon' && /^url\(#unseen-/.test(n.attrs.fill || '')), 'unseen room hatched');
  assert.ok(texts.includes('step down'), 'level change labeled');
  assert.ok(nodes.some(n => n.tagName === 'title' && n.textContent === 'Box: wall not seen behind it'), 'hidden wall marked');
  assert.ok(nodes.some(n => n.tagName === 'rect' && /^rotate\(45 /.test(n.attrs.transform || '')), 'angled piece turned');
  assert.ok(nodes.some(n => n.tagName === 'ellipse'), 'round table drawn round');
  // The diagonal door's leaf swings off the wall line, not along an axis.
  const leaf = nodes.find(n => n.tagName === 'line' && n.attrs.x1 === '300' && n.attrs.y1 === '100' && n.attrs.stroke === '#888');
  assert.ok(leaf && Number(leaf.attrs.x2) < 300 && Number(leaf.attrs.y2) > 100, 'diagonal door leaf');
  // A bifold pair: a V for each set, folding into the room.
  const folds = nodes.filter(n => n.tagName === 'polyline' && n.attrs.class === 'bifold');
  assert.equal(folds.length, 2, 'bifold sets drawn');
  assert.ok(folds.every(n => Number(n.attrs.points.split(' ')[1].split(',')[0]) < 360), 'bifold folds into the room');
  const legend = nodes.map(n => n._html || '').join(' ');
  assert.match(legend, /Not filmed/);
  assert.match(legend, /Step or level change/);
  assert.match(legend, /Wall not seen/);
  // Built-in jack kinds show in the legend only when the house has one.
  assert.match(legend, /Switch/);
  assert.doesNotMatch(legend, /Thermostat/);
});

test('a record of the house says so, outlines findings in a neutral color, and keeps red for trace errors', () => {
  const nodes = draw(house({
    rules: [{ kind: 'not-in-front-of-window' }, { kind: 'no-overlap' }],
    options: { R: { title: 'As found', mode: 'as-is', placements: [
      { id: 'b', type: 'box', floor: 'main', x: 3, y: 60, rot: 0 },
      { id: 'c', type: 'bookcase', floor: 'main', x: 100, y: 3, rot: 0 }, { id: 'd', type: 'bookcase', floor: 'main', x: 110, y: 6, rot: 0 }] } },
  }));
  assert.ok(nodes.some(n => n.className === 'record' && /as it stands/.test(n.textContent)), 'record line under the title');
  const outlined = nodes.filter(n => n.tagName === 'rect' && n.attrs.class === 'finding');
  assert.equal(outlined.length, 1, 'the box in front of the window is outlined as a finding');
  const fills = nodes.filter(n => n.tagName === 'rect' && n.attrs.fill === '#f6c3c3');
  assert.equal(fills.length, 2, 'only the two overlapping bookcases are red');
  const legend = nodes.map(n => n._html || '').join(' ');
  assert.match(legend, /Trace error/);
  assert.match(legend, /Finding: where the house falls short/);
  assert.doesNotMatch(legend, /Conflict: wall/);
  assert.ok(nodes.some(n => n.className === 'finding' && /in front of a window/.test(n.textContent)), 'findings listed under the plan');
});

test('plumbing fixtures draw as plan symbols backed onto their wall, and an unknown style fails to load', () => {
  const f = floor();
  f.fixtures = [
    { rect: [300, 2.25, 320, 30], style: 'toilet', label: 'Toilet' },
    { rect: [337.75, 100, 357.75, 160], style: 'tub', back: 'east' },
    { rect: [250, 140, 286, 177.75], style: 'shower', back: 'south' },
    { rect: [250, 2.25, 310, 24], style: 'sink', basins: 2 },
  ];
  const nodes = draw(house({ floors: { main: f } }));
  const ovals = nodes.filter(n => n.tagName === 'ellipse');
  // The toilet's bowl sits in front of its tank, away from the north wall.
  const bowl = ovals.find(n => Number(n.attrs.cx) === 310);
  assert.ok(bowl && Number(bowl.attrs.cy) > 2.25 + 9, 'toilet bowl in front of the tank');
  // The tub against the east wall runs north-south, with its drain at the north end.
  assert.ok(nodes.some(n => n.tagName === 'rect' && n.attrs.rx && Number(n.attrs.height) > Number(n.attrs.width)), 'tub basin along the wall');
  // The shower's X is two diagonals across it.
  assert.equal(nodes.filter(n => n.tagName === 'line' && [n.attrs.x1, n.attrs.x2].sort().join() === '250,286').length, 2, 'shower X');
  // A double vanity has two bowls.
  assert.equal(ovals.filter(n => Number(n.attrs.cy) < 24 && Number(n.attrs.cx) >= 250 && Number(n.attrs.cx) <= 310 && n !== bowl).length, 2, 'two sink basins');
  // Symbols speak for themselves, so plumbing isn't labeled.
  assert.ok(!nodes.some(n => n.tagName === 'text' && n.textContent === 'Toilet'));
  f.fixtures = [{ rect: [300, 0, 320, 30], style: 'bidet' }];
  assert.throws(() => require('../engine.js').load(house({ floors: { main: f } })), /unknown style "bidet"/);
});
