/*
 * floorfit engine: loads a house file, lays out an option's furniture, and checks it against the house's rules.
 * Pure functions, no DOM. A classic script so the built viewer works from file://: in Node it's module.exports,
 * in a browser it's the global `Floorfit`.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Floorfit = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Units and directions
  // ---------------------------------------------------------------------------
  const UNITS = {
    in: { wall: { exterior: 6, interior: 4.5 }, snap: 3, fan: 26, scaleBar: [120, '10 ft'], view: 1 },
    cm: { wall: { exterior: 15, interior: 11 }, snap: 5, fan: 66, scaleBar: [300, '3 m'], view: 2.54 },
  };
  // North is up: y grows to the south.
  const DIRS = { north: [0, -1], east: [1, 0], south: [0, 1], west: [-1, 0] };

  function compass(v) {
    if (Math.abs(v[0]) > Math.abs(v[1])) return v[0] > 0 ? 'east' : 'west';
    return v[1] > 0 ? 'south' : 'north';
  }
  // The wall a screen hangs on, from the way it faces.
  function wallName(f) { return f[0] < 0 ? 'east' : f[0] > 0 ? 'west' : f[1] < 0 ? 'south' : 'north'; }

  // A length in plain words: 30", 4 ft, 76 cm.
  function fmtLen(n, units) {
    if (units === 'cm') return `${round1(n)} cm`;
    if (n >= 48 && n % 12 === 0) return `${n / 12} ft`;
    return `${round1(n)}"`;
  }
  // A measured distance: 7 in, 3 ft 2 in, 85 cm.
  function fmtDist(n, units) {
    if (units === 'cm') return `${Math.round(n)} cm`;
    const total = Math.round(n);
    if (total < 12) return `${total} in`;
    const ft = Math.floor(total / 12), inch = total % 12;
    return inch ? `${ft} ft ${inch} in` : `${ft} ft`;
  }
  function round1(n) { return Math.round(n * 10) / 10; }
  function article(noun) { return (/^[aeiou]/i.test(noun) ? 'an ' : 'a ') + noun; }

  // ---------------------------------------------------------------------------
  // Geometry. Rects are { x, y, w, h } with x, y the top-left (north-west) corner.
  // ---------------------------------------------------------------------------
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
  const center = r => [r.x + r.w / 2, r.y + r.h / 2];
  const corners = r => [[r.x, r.y], [r.x + r.w, r.y], [r.x, r.y + r.h], [r.x + r.w, r.y + r.h]];
  function overlap(a, b, tol = 0.5) {
    return a.x + tol < b.x + b.w && b.x + tol < a.x + a.w && a.y + tol < b.y + b.h && b.y + tol < a.y + a.h;
  }
  const rectGap = (a, b) => Math.max(0, a.x - (b.x + b.w), b.x - (a.x + a.w), a.y - (b.y + b.h), b.y - (a.y + a.h));
  function pointInPoly(pts, x, y) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  // Turn a vector clockwise by a rotation in degrees (a multiple of 90).
  function turn(v, rot) {
    let out = v;
    for (let i = 0; i < normRot(rot) / 90; i++) out = [-out[1], out[0]];
    return out;
  }
  function normRot(rot) { return (((rot || 0) % 360) + 360) % 360; }
  // The strip beyond one edge of a rect, `depth` deep, widened by `extra` at both ends.
  function edgeBand(r, dir, depth, extra) {
    if (dir[1] > 0) return { x: r.x - extra, y: r.y + r.h, w: r.w + 2 * extra, h: depth };
    if (dir[1] < 0) return { x: r.x - extra, y: r.y - depth, w: r.w + 2 * extra, h: depth };
    if (dir[0] > 0) return { x: r.x + r.w, y: r.y - extra, w: depth, h: r.h + 2 * extra };
    return { x: r.x - depth, y: r.y - extra, w: depth, h: r.h + 2 * extra };
  }
  // Whether segment p-q passes through the inside of rect r (Liang-Barsky).
  function segmentHitsRect(p, q, r) {
    let t0 = 0, t1 = 1;
    const dx = q[0] - p[0], dy = q[1] - p[1];
    const checks = [[-dx, p[0] - r.x], [dx, r.x + r.w - p[0]], [-dy, p[1] - r.y], [dy, r.y + r.h - p[1]]];
    for (const [pp, qq] of checks) {
      if (pp === 0) { if (qq <= 0) return false; continue; }
      const t = qq / pp;
      if (pp < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; }
    }
    return t1 - t0 > 1e-9;
  }
  function boundsOf(points) {
    const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
    return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  }

  // ---------------------------------------------------------------------------
  // Loading a house file
  // ---------------------------------------------------------------------------
  function load(house) {
    if (!house || typeof house !== 'object') throw new Error('house file must be a JSON object');
    for (const key of ['id', 'floors', 'catalog', 'options']) if (!house[key]) throw new Error(`house file is missing "${key}"`);
    const units = house.units || 'in';
    if (!UNITS[units]) throw new Error(`units must be "in" or "cm", not "${units}"`);
    const unit = UNITS[units];
    const model = {
      house, id: house.id, version: house.version || 1, title: house.title || house.id, units, unit,
      storeKey: `${house.id}-layout-v${house.version || 1}`,
      uses: house.uses || {}, catalog: {}, rules: (house.rules || []).map((r, i) => ({ ...r, index: i })),
      toggles: house.toggles || [], jackKinds: house.jackKinds || {}, labels: house.labels || {},
      wall: { ...unit.wall, ...(house.wallThickness || {}) },
      floors: {}, floorOrder: Object.keys(house.floors), options: {}, optionOrder: Object.keys(house.options),
    };
    for (const [type, spec] of Object.entries(house.catalog)) {
      if (!(spec.w > 0) || !(spec.d > 0)) throw new Error(`catalog "${type}" needs a positive w and d`);
      model.catalog[type] = { front: 'north', tags: [], ...spec, type, label: spec.label || type };
    }
    for (const fk of model.floorOrder) model.floors[fk] = loadFloor(model, fk, house.floors[fk]);
    for (const id of model.optionOrder) model.options[id] = resolveOption(house, id, []);
    for (const id of model.optionOrder) {
      for (const p of model.options[id].placements) {
        if (!model.catalog[p.type]) throw new Error(`option ${id}: piece "${p.id}" has unknown type "${p.type}"`);
        if (!model.floors[p.floor]) throw new Error(`option ${id}: piece "${p.id}" is on unknown floor "${p.floor}"`);
      }
    }
    for (const rule of model.rules) if (!RULES[rule.kind]) throw new Error(`rule ${rule.index}: unknown kind "${rule.kind}"`);
    return model;
  }

  function loadFloor(model, key, f) {
    const tr = f.trace || {}, s = tr.scale == null ? 1 : tr.scale, [ox, oy] = tr.origin || [0, 0];
    // Traced coordinates (rooms, walls, windows, doors, fixtures, openings, label points) convert to house units.
    const T = (x, y) => [(x - ox) * s, (y - oy) * s];
    const walls = [];
    for (const [kind, list] of [['exterior', (f.walls || {}).exterior || []], ['interior', (f.walls || {}).interior || []]]) {
      for (const w of list) walls.push({ a: T(w[0], w[1]), b: T(w[2], w[3]), exterior: kind === 'exterior' });
    }
    const floor = {
      key, title: f.title || key, trace: { scale: s, origin: [ox, oy] }, image: f.image || null,
      width: f.width, compareWidth: f.compareWidth,
      rooms: (f.rooms || []).map(r => ({ ...r, poly: r.poly.map(p => T(p[0], p[1])), label: r.label ? T(r.label[0], r.label[1]) : null })),
      walls,
      windows: (f.windows || []).map(w => ({ a: T(w[0], w[1]), b: T(w[2], w[3]) })),
      doors: (f.doors || []).map((d, i) => ({ ...d, id: d.id || `door${i + 1}`, a: T(d.a[0], d.a[1]), b: T(d.b[0], d.b[1]), kind: d.kind || 'single', swing: d.swing || 1 })),
      fixtures: (f.fixtures || []).map(x => {
        const [x1, y1] = T(x.rect[0], x.rect[1]), [x2, y2] = T(x.rect[2], x.rect[3]);
        return { ...x, rect: { x: x1, y: y1, w: x2 - x1, h: y2 - y1 } };
      }),
      openings: (f.openings || []).map(o => ({ ...o, a: T(o.a[0], o.a[1]), b: T(o.b[0], o.b[1]) })),
      fans: f.fans || [],
      jacks: f.jacks || [],
      grilles: f.grilles || [],
    };
    floor.wallRects = walls.map(w => {
      const t = (w.exterior ? model.wall.exterior : model.wall.interior) / 2;
      return { x: Math.min(w.a[0], w.b[0]) - t, y: Math.min(w.a[1], w.b[1]) - t, w: Math.abs(w.b[0] - w.a[0]) + 2 * t, h: Math.abs(w.b[1] - w.a[1]) + 2 * t };
    });
    // Walls and fixed fixtures (counters, stairs, a hearth): furniture can't overlap either.
    floor.obstacles = floor.wallRects.concat(floor.fixtures.map(x => x.rect));
    floor.swings = swingRects(floor);
    floor.bounds = boundsOf(floor.rooms.flatMap(r => r.poly));
    return floor;
  }

  function resolveOption(house, id, seen) {
    const o = house.options[id];
    if (!o) throw new Error(`unknown option "${id}"`);
    if (seen.includes(id)) throw new Error(`option "${id}" extends itself`);
    const own = { ...o };
    delete own.extends; delete own.remove; delete own.add;
    if (!o.extends) return { id, ...own, uses: o.uses || {}, useNotes: o.useNotes || {}, warnings: o.warnings || [], placements: o.placements || [] };
    const base = resolveOption(house, o.extends, seen.concat(id));
    const drop = new Set([...(o.remove || []), ...(o.add || []).map(p => p.id)]);
    return {
      ...base, ...own, id, base: o.extends,
      uses: { ...base.uses, ...(o.uses || {}) }, useNotes: { ...base.useNotes, ...(o.useNotes || {}) },
      warnings: o.warnings || base.warnings,
      placements: base.placements.filter(p => !drop.has(p.id)).concat(o.add || []),
    };
  }

  // ---------------------------------------------------------------------------
  // Floor geometry
  // ---------------------------------------------------------------------------
  function swingRects(floor) {
    const out = [];
    for (const d of floor.doors) {
      if (d.kind === 'overhead' || d.kind === 'opening') continue;
      const [ax, ay] = d.a, [bx, by] = d.b;
      const horiz = Math.abs(by - ay) < 0.01;
      const leaves = d.kind === 'double' ? [[ax, ay, (ax + bx) / 2, (ay + by) / 2], [(ax + bx) / 2, (ay + by) / 2, bx, by]] : [[ax, ay, bx, by]];
      for (const [x1, y1, x2, y2] of leaves) {
        const len = Math.hypot(x2 - x1, y2 - y1);
        if (horiz) out.push({ x: Math.min(x1, x2), y: d.swing > 0 ? y1 : y1 - len, w: len, h: len, door: d.id });
        else out.push({ x: d.swing > 0 ? x1 : x1 - len, y: Math.min(y1, y2), w: len, h: len, door: d.id });
      }
    }
    return out;
  }
  function windowRects(floor, depth) {
    return floor.windows.map(w => {
      const [x1, y1] = w.a, [x2, y2] = w.b;
      return { x: Math.min(x1, x2) - (x1 === x2 ? depth : 0), y: Math.min(y1, y2) - (y1 === y2 ? depth : 0), w: Math.abs(x2 - x1) + (x1 === x2 ? 2 * depth : 0), h: Math.abs(y2 - y1) + (y1 === y2 ? 2 * depth : 0) };
    });
  }
  function roomAt(floor, x, y) { return floor.rooms.find(rm => pointInPoly(rm.poly, x, y)); }
  function roomById(floor, id) { return floor.rooms.find(r => r.id === id); }
  function grilleStrip(gr, d) {
    const xs = [gr.a[0], gr.b[0], gr.a[0] + gr.normal[0] * d, gr.b[0] + gr.normal[0] * d];
    const ys = [gr.a[1], gr.b[1], gr.a[1] + gr.normal[1] * d, gr.b[1] + gr.normal[1] * d];
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  }
  function fanCircles(model, floor) {
    return floor.fans.map(f => {
      let cx, cy;
      if (f.at) [cx, cy] = f.at;
      else {
        const b = boundsOf(roomById(floor, f.room).poly);
        cx = (b.x0 + b.x1) / 2; cy = (b.y0 + b.y1) / 2;
      }
      return { cx, cy, r: f.radius || model.unit.fan, room: f.room, vaulted: !!f.vaulted };
    });
  }
  // A door on a room's edge: one side of its midpoint is inside the room.
  function doorsOf(floor, room) {
    return floor.doors.filter(d => {
      const m = [(d.a[0] + d.b[0]) / 2, (d.a[1] + d.b[1]) / 2], horiz = Math.abs(d.b[1] - d.a[1]) < 0.01;
      const n = horiz ? [0, 1] : [1, 0];
      return [6, -6].some(k => pointInPoly(room.poly, m[0] + n[0] * k, m[1] + n[1] * k));
    });
  }
  // The doorway people enter a room through: the room's `entry` door, or the first door on its edge.
  function entryDoor(floor, room) {
    if (room.entry) return floor.doors.find(d => d.id === room.entry) || null;
    return doorsOf(floor, room).find(d => d.kind !== 'overhead') || null;
  }

  // ---------------------------------------------------------------------------
  // Pieces
  // ---------------------------------------------------------------------------
  function toggleState(model, given) {
    const out = {};
    for (const t of model.toggles) out[t.id] = given && given[t.id] !== undefined ? !!given[t.id] : !!t.default;
    return out;
  }
  // Width and depth as placed: catalog size, toggle variants, then rotation.
  function dims(model, type, rot, toggles) {
    const s = model.catalog[type];
    let w = s.w, d = s.d;
    for (const t of model.toggles) {
      const v = s.variants && s.variants[t.id];
      if (v && toggles && toggles[t.id]) { if (v.w != null) w = v.w; if (v.d != null) d = v.d; }
    }
    return normRot(rot) % 180 === 0 ? [w, d] : [d, w];
  }
  // An option's pieces where it places them: centers, so rotating and resizing stay put.
  // The result is cached on the model and shared: treat it as read-only.
  function defaultPieces(model, optionId) {
    const option = model.options[optionId];
    if (!option) throw new Error(`unknown option "${optionId}"`);
    model.defaultsCache = model.defaultsCache || {};
    if (model.defaultsCache[optionId]) return model.defaultsCache[optionId];
    return (model.defaultsCache[optionId] = option.placements.map(p => {
      const s = model.catalog[p.type], rot = normRot(p.rot);
      const [w0, d0] = rot % 180 === 0 ? [s.w, s.d] : [s.d, s.w];
      return { id: p.id, type: p.type, floor: p.floor, rot, cx: p.x + w0 / 2, cy: p.y + d0 / 2 };
    }));
  }
  // Full piece objects for an option: placement attributes, tags, current size, and any moves in `state`
  // (a list of { id, cx, cy, rot, floor } as the viewer stores them). Pieces whose catalog entry is
  // `onlyWith` a toggle drop out while the toggle is off, unless `everything` is set.
  function pieces(model, optionId, opts) {
    opts = opts || {};
    const toggles = toggleState(model, opts.toggles);
    const option = model.options[optionId];
    const moved = new Map((opts.state || []).map(s => [s.id, s]));
    const out = [];
    const defaults = defaultPieces(model, optionId);
    option.placements.forEach((pl, i) => {
      const spec = model.catalog[pl.type];
      if (!opts.everything && spec.onlyWith && !toggles[spec.onlyWith]) return;
      const base = defaults[i], m = moved.get(pl.id);
      out.push(hydrate(model, pl, m ? { ...base, ...pick(m, ['cx', 'cy', 'rot', 'floor']) } : base, toggles));
    });
    for (const m of opts.state || []) {
      // A piece added outside the option's placements (the placer can add one from the catalog).
      if (!option.placements.some(p => p.id === m.id) && m.type && model.catalog[m.type]) {
        out.push(hydrate(model, { id: m.id, type: m.type, floor: m.floor }, { ...m, rot: normRot(m.rot) }, toggles));
      }
    }
    return out;
  }
  function pick(o, keys) { const r = {}; for (const k of keys) if (o[k] !== undefined) r[k] = o[k]; return r; }
  function hydrate(model, pl, pos, toggles) {
    const spec = model.catalog[pl.type];
    const rot = normRot(pos.rot);
    const [w, h] = dims(model, pl.type, rot, toggles);
    return {
      id: pl.id, type: pl.type, floor: pos.floor || pl.floor, rot, cx: pos.cx, cy: pos.cy, w, h, spec,
      label: pl.label || spec.label, share: pl.share || '', activities: pl.activities || [],
      tags: new Set([...(spec.tags || []), ...(pl.tags || [])]), placement: pl,
    };
  }
  const rectOf = p => ({ x: p.cx - p.w / 2, y: p.cy - p.h / 2, w: p.w, h: p.h });
  function facing(p) { return turn(DIRS[p.spec.front] || DIRS.north, p.rot); }
  // Where a piece faces from: its back plane, front plane, center, and half its width. Uses the catalog size.
  function frontInfo(p) {
    const r = rectOf(p), f = facing(p), c = center(r), d = p.spec.d / 2;
    return { p, r, f, c, back: [c[0] - f[0] * d, c[1] - f[1] * d], face: [c[0] + f[0] * d, c[1] + f[1] * d], perp: [-f[1], f[0]], half: p.spec.w / 2 };
  }
  // How far a rect's near edge is out from a piece's back plane, and how far its center is off that piece's center line.
  const aheadOf = (t, r) => Math.min(...corners(r).map(q => dot([q[0] - t.back[0], q[1] - t.back[1]], t.f)));
  const offCenter = (t, r) => { const c = center(r); return Math.abs(dot([c[0] - t.c[0], c[1] - t.c[1]], t.perp)); };

  // Clearance zones from the catalog's `clear`: behind the back, along both sides, and in front.
  function clearanceZones(p) {
    const c = p.spec.clear;
    if (!c) return [];
    const r = rectOf(p), f = facing(p), b = [-f[0], -f[1]], perp = [-f[1], f[0]], side = c.side || 0;
    const out = [];
    if (c.back) out.push(edgeBand(r, b, c.back, side));
    // A side of 0 still checks the piece's two side edges.
    if (c.side != null) { out.push(edgeBand(r, perp, side, 0)); out.push(edgeBand(r, [-perp[0], -perp[1]], side, 0)); }
    if (c.front) out.push(edgeBand(r, f, c.front, side));
    return out;
  }
  // The footprint when a piece opens up (a sofa bed), `depth` from its back toward its front.
  function openFootprint(p) {
    const o = p.spec.opens;
    if (!o) return null;
    const r = rectOf(p), f = facing(p), D = o.depth;
    if (f[1] > 0) return { x: r.x, y: r.y, w: r.w, h: D };
    if (f[1] < 0) return { x: r.x, y: r.y + r.h - D, w: r.w, h: D };
    if (f[0] < 0) return { x: r.x + r.w - D, y: r.y, w: D, h: r.h };
    return { x: r.x, y: r.y, w: D, h: r.h };
  }
  // Chairs around a table from the catalog's `chairs`: one at each end and one per `every` along each long side.
  function chairsFor(p) {
    const c = p.spec.chairs;
    if (!c) return [];
    const size = c.size, owned = p.placement.chairsOwned != null ? p.placement.chairsOwned : (c.owned || 0);
    const r = rectOf(p);
    const alongX = r.w >= r.h, L = alongX ? r.w : r.h, n = Math.max(1, Math.floor(L / c.every));
    const out = [];
    const endA = alongX ? { x: r.x - size, y: r.y + r.h / 2 - size / 2, side: 'west end' } : { x: r.x + r.w / 2 - size / 2, y: r.y - size, side: 'north end' };
    const endB = alongX ? { x: r.x + r.w, y: r.y + r.h / 2 - size / 2, side: 'east end' } : { x: r.x + r.w / 2 - size / 2, y: r.y + r.h, side: 'south end' };
    out.push(endA, endB);
    for (let i = 0; i < n; i++) {
      const k = (alongX ? r.x : r.y) + L * (i + 0.5) / n - size / 2;
      if (alongX) { out.push({ x: k, y: r.y - size, side: 'north side' }); out.push({ x: k, y: r.y + r.h, side: 'south side' }); }
      else { out.push({ x: r.x - size, y: k, side: 'west side' }); out.push({ x: r.x + r.w, y: k, side: 'east side' }); }
    }
    return out.map((q, i) => ({ x: q.x, y: q.y, w: size, h: size, side: q.side, owned: i < owned, table: p.id }));
  }
  // The four strips around a piece for open-sides rules: back (4 deep), both sides, and front.
  function sideZones(p, side, front) {
    const r = rectOf(p), f = facing(p), h = [-f[0], -f[1]];
    if (h[1] !== 0) return {
      back: { x: r.x + 2, y: h[1] < 0 ? r.y - 4 : r.y + r.h, w: r.w - 4, h: 4 },
      sides: [{ x: r.x - side, y: r.y, w: side, h: r.h }, { x: r.x + r.w, y: r.y, w: side, h: r.h }],
      front: { x: r.x, y: h[1] < 0 ? r.y + r.h : r.y - front, w: r.w, h: front } };
    return {
      back: { x: h[0] < 0 ? r.x - 4 : r.x + r.w, y: r.y + 2, w: 4, h: r.h - 4 },
      sides: [{ x: r.x, y: r.y - side, w: r.w, h: side }, { x: r.x, y: r.y + r.h, w: r.w, h: side }],
      front: { x: h[0] < 0 ? r.x + r.w : r.x - front, y: r.y, w: front, h: r.h } };
  }

  // ---------------------------------------------------------------------------
  // Selectors: { tags, notTags, ids, types, activities }. Every listed criterion must hold; `tags` and
  // `activities` match when the piece has any of them. An empty selector matches every piece.
  // ---------------------------------------------------------------------------
  function selects(p, sel) {
    if (!sel) return true;
    if (sel.ids && !sel.ids.includes(p.id)) return false;
    if (sel.types && !sel.types.includes(p.type)) return false;
    if (sel.tags && !sel.tags.some(t => p.tags.has(t))) return false;
    if (sel.notTags && sel.notTags.some(t => p.tags.has(t))) return false;
    if (sel.activities && !sel.activities.some(a => p.activities.includes(a))) return false;
    return true;
  }
  // For optional selectors (exceptions, ignores): no selector matches nothing.
  const has = (p, sel) => !!sel && selects(p, sel);
  function jackMatches(j, sel) {
    if (!sel) return true;
    if (sel.id && j.id !== sel.id) return false;
    if (sel.kinds && !sel.kinds.includes(j.kind)) return false;
    if (sel.inUse != null && !!j.inUse !== sel.inUse) return false;
    return true;
  }
  function jackNoun(model, kind) { const k = model.jackKinds[kind]; return (k && k.noun) || kind; }

  // ---------------------------------------------------------------------------
  // Evaluation
  // ---------------------------------------------------------------------------
  const DEFAULT_SEVERITY = { 'needs-outlet': 'warning', chairs: 'warning' };

  function makeCtx(model, option, floorKey, all, every, toggles, allOptions) {
    const floor = model.floors[floorKey];
    const list = all.filter(p => p.floor === floorKey);
    const roomCache = new Map();
    const ctx = {
      model, option, floorKey, floor, list, all, every, toggles, units: model.units,
      obstacles: floor.obstacles, swings: floor.swings,
      faced: new Map(), usedBy: new Map(), walkways: [], chairs: [], results: [], seen: new Set(), allOptions,
      rect: rectOf,
      roomOf(p) {
        if (!roomCache.has(p)) { const c = center(rectOf(p)); roomCache.set(p, roomAt(model.floors[p.floor], c[0], c[1])); }
        return roomCache.get(p);
      },
      roomAt: (x, y) => roomAt(floor, x, y),
      useOf: room => (option.uses && option.uses[room.id]) || room.use,
      select: (sel, except) => list.filter(p => selects(p, sel) && !has(p, except)),
      len: n => fmtLen(n, model.units),
    };
    return ctx;
  }

  function emit(ctx, rule, subjects, reason, extra) {
    const p = subjects[0];
    const reasons = (extra && extra.reasons) || { [p.id]: reason };
    const message = (extra && extra.message) || `${p.label}: ${reason}`;
    const key = `${rule.index}|${subjects.map(s => s.id).join(',')}|${message}`;
    if (ctx.seen.has(key)) return;
    ctx.seen.add(key);
    ctx.results.push({
      severity: rule.severity || DEFAULT_SEVERITY[rule.kind] || 'conflict', rule: rule.id || rule.kind, kind: rule.kind,
      floor: ctx.floorKey, pieces: subjects.map(s => s.id), reasons, message, ...(extra && extra.detail ? { detail: extra.detail } : {}),
    });
  }
  const fill = (template, vars) => template.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? vars[k] : m));

  // Evaluate an option. Options: { toggles, state }, where state is the option's moved pieces.
  function evaluate(model, optionId, opts) {
    opts = opts || {};
    const toggles = toggleState(model, opts.toggles);
    const option = model.options[optionId];
    if (!option) throw new Error(`unknown option "${optionId}"`);
    const all = opts.pieces || pieces(model, optionId, { toggles, state: opts.state });
    const every = pieces(model, optionId, { toggles, state: opts.state, everything: true });
    const out = { option: optionId, title: option.title, toggles, pass: true, results: [], floors: {} };
    for (const fk of opts.floors || model.floorOrder) {
      const ctx = makeCtx(model, option, fk, all, every, toggles, opts.allOptions);
      // Facing comes first: what each piece faces feeds the screen and outlet rules.
      for (const p of ctx.list) for (const rule of model.rules) if (rule.kind === 'faces' && selects(p, rule.pieces)) faces(ctx, rule, p);
      for (const p of ctx.list) for (const ch of chairsFor(p)) {
        const why = [];
        if (ctx.obstacles.some(w => overlap(ch, w))) why.push('a wall');
        if (ctx.swings.some(w => overlap(ch, w))) why.push('a door swing');
        const q = ctx.list.find(o => o.id !== ch.table && overlap(ch, rectOf(o)));
        if (q) why.push(q.spec.label);
        ctx.chairs.push({ ...ch, bad: why.length > 0, why: why.join(', ') });
      }
      for (const rule of model.rules) if (rule.kind === 'walkway') walkwayRects(ctx, rule);
      for (const rule of model.rules) if (rule.kind !== 'faces') RULES[rule.kind](ctx, rule);
      out.floors[fk] = { results: ctx.results, walkways: ctx.walkways, chairs: ctx.chairs, faced: ctx.faced, usedBy: ctx.usedBy };
      out.results.push(...ctx.results);
    }
    out.pass = !out.results.some(r => r.severity === 'conflict');
    return out;
  }

  function faces(ctx, rule, p) {
    const r = rectOf(p), c = center(r), room = ctx.roomOf(p);
    const min = rule.min != null ? rule.min : 0, max = rule.max != null ? rule.max : Infinity;
    const targets = ctx.list.filter(q => q !== p && selects(q, rule.target)).map(frontInfo);
    let hit;
    if (rule.measure === 'center') {
      if (!room) return;
      const here = rule.sameRoom ? targets.filter(t => ctx.roomAt(t.c[0], t.c[1]) === room) : targets;
      if (!here.length && rule.onlyIfTarget) return;
      const f = facing(p), cos = Math.cos((rule.maxAngle != null ? rule.maxAngle : 35) * Math.PI / 180);
      hit = here.find(t => {
        const v = [t.c[0] - c[0], t.c[1] - c[1]], dist = Math.hypot(v[0], v[1]);
        return dist >= min && dist <= max && dot(v, f) / dist >= cos;
      });
    } else {
      const maxOff = rule.maxOffCenter != null ? rule.maxOffCenter : Infinity;
      hit = targets.find(t => {
        if (rule.opposed && !(dot(t.f, facing(p)) < -0.9)) return false;
        const d = aheadOf(t, r);
        if (d < min || d > max || offCenter(t, r) > maxOff) return false;
        if (!rule.clearBetween) return true;
        // Flush against the target's front counts; otherwise nothing may stand in the gap.
        if (d - dot([t.face[0] - t.back[0], t.face[1] - t.back[1]], t.f) <= 0.5) return true;
        const a = [t.face[0] + t.perp[0] * t.half, t.face[1] + t.perp[1] * t.half];
        const b = [t.back[0] + t.f[0] * d - t.perp[0] * t.half, t.back[1] + t.f[1] * d - t.perp[1] * t.half];
        const gap = { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) };
        return !ctx.list.some(q => q !== p && q !== t.p && !has(q, rule.clearBetween.ignore) && !(p.share && q.share === p.share) && overlap(gap, rectOf(q)));
      });
    }
    if (!hit) {
      const name = rule.targetName || 'screen';
      emit(ctx, rule, [p], rule.reason || (rule.measure === 'center'
        ? `doesn't face the ${name} from ${ctx.len(min)} to ${ctx.len(max)}`
        : `isn't right in front of ${article(name)}`));
      return;
    }
    ctx.faced.set(p.id, hit.p.id);
    if (rule.activity) ctx.usedBy.set(hit.p.id, [...(ctx.usedBy.get(hit.p.id) || []), rule.activity]);
  }

  function walkwayRects(ctx, rule) {
    const W = rule.width;
    for (const t of ctx.select(rule.pieces)) {
      const r = rectOf(t);
      const rect = { x: r.x - W, y: r.y - W, w: r.w + 2 * W, h: r.h + 2 * W };
      const whys = [];
      if (ctx.obstacles.some(w => overlap(rect, w))) whys.push('a wall');
      if (ctx.swings.some(w => overlap(rect, w))) whys.push('a door swing');
      if (ctx.list.some(p => p !== t && overlap(rect, rectOf(p)))) whys.push('furniture');
      ctx.walkways.push({ piece: t.id, rule: rule.index, width: W, rect, bad: whys.length > 0, why: whys.join(', ') });
    }
  }

  // Whether an outlet serves a piece. A wall-mounted screen needs one on its own wall within `reach` of its
  // edges; anything else needs one within `standoff` of an edge and `reach` along it. Only outlets on the
  // piece's side of a wall count.
  function hasOutlet(ctx, p, screen, rule) {
    const reach = rule.reach != null ? rule.reach : 72, standoff = rule.standoff != null ? rule.standoff : 18;
    const pc = center(rectOf(p)), home = ctx.roomAt(pc[0], pc[1]);
    const outlets = ctx.floor.jacks.filter(j => jackMatches(j, rule.outlets) && jackRoom(ctx.floor, j, pc) === home);
    if (screen) {
      return outlets.some(j => Math.abs(dot([j.x - screen.back[0], j.y - screen.back[1]], screen.f)) <= 3
        && Math.abs(dot([j.x - screen.c[0], j.y - screen.c[1]], screen.perp)) <= screen.half + reach
        && ctx.roomAt(j.x + screen.f[0] * 6, j.y + screen.f[1] * 6) === ctx.roomAt(screen.c[0], screen.c[1]));
    }
    const r = rectOf(p);
    return outlets.some(j =>
      (j.x <= r.x + 1 && r.x - j.x <= standoff && j.y >= r.y - reach && j.y <= r.y + r.h + reach) ||
      (j.x >= r.x + r.w - 1 && j.x - (r.x + r.w) <= standoff && j.y >= r.y - reach && j.y <= r.y + r.h + reach) ||
      (j.y <= r.y + 1 && r.y - j.y <= standoff && j.x >= r.x - reach && j.x <= r.x + r.w + reach) ||
      (j.y >= r.y + r.h - 1 && j.y - (r.y + r.h) <= standoff && j.x >= r.x - reach && j.x <= r.x + r.w + reach));
  }
  // The screen whose wall an outlet rule measures against, for pieces that plug in through a screen.
  function outletScreen(ctx, p, rule) {
    if (has(p, rule.wallMounted)) return frontInfo(p);
    if (rule.via === 'faces') {
      const t = ctx.list.find(q => q.id === ctx.faced.get(p.id));
      if (t && has(t, rule.wallMounted)) return frontInfo(t);
    }
    return null;
  }

  // The room an outlet serves: the room it sits in, or, for one traced right on a room's edge, the room 4 in
  // from it toward the point `toward`.
  function jackRoom(floor, j, toward) {
    const own = roomAt(floor, j.x, j.y);
    if (own) return own;
    const v = [toward[0] - j.x, toward[1] - j.y], d = Math.hypot(v[0], v[1]) || 1;
    return roomAt(floor, j.x + v[0] / d * 4, j.y + v[1] / d * 4);
  }

  // Whether a back strip is against walls or fixtures: touching any at all, or, with `coverage` (0 to 1), along
  // at least that share of its length.
  function backAgainstWall(ctx, strip, coverage) {
    const hits = ctx.obstacles.filter(w => overlap(strip, w, -0.5));
    if (!coverage) return hits.length > 0;
    const alongX = strip.w >= strip.h, lo = alongX ? strip.x : strip.y, len = alongX ? strip.w : strip.h;
    const spans = hits.map(w => alongX ? [Math.max(lo, w.x), Math.min(lo + len, w.x + w.w)] : [Math.max(lo, w.y), Math.min(lo + len, w.y + w.h)])
      .filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0]);
    let covered = 0, end = lo;
    for (const [a, b] of spans) { if (b > end) { covered += b - Math.max(a, end); end = b; } }
    return covered >= coverage * len - 1e-9;
  }

  function roomName(room) { return room ? (room.name || room.id).toLowerCase() : ''; }
  function roomMatches(ctx, rule, room) {
    if (!room) return false;
    return (rule.rooms && rule.rooms.includes(room.id)) || (rule.uses && rule.uses.includes(ctx.useOf(room)));
  }

  // ---------------------------------------------------------------------------
  // The rule catalog. Each kind reads only its parameters from the house file.
  // ---------------------------------------------------------------------------
  const RULES = {
    'inside-walls'(ctx, rule) {
      for (const p of ctx.select(rule.pieces, rule.except)) {
        if (ctx.obstacles.some(w => overlap(rectOf(p), w))) emit(ctx, rule, [p], rule.reason || 'hits a wall or fixture');
      }
    },
    'door-swings-clear'(ctx, rule) {
      for (const p of ctx.select(rule.pieces, rule.except)) {
        if (ctx.swings.some(w => overlap(rectOf(p), w))) emit(ctx, rule, [p], rule.reason || 'blocks a door swing');
      }
    },
    'door-approach'(ctx, rule) {
      const depth = rule.depth != null ? rule.depth : 36;
      for (const d of ctx.floor.doors) {
        if (d.kind === 'overhead' || (rule.doors && !rule.doors.includes(d.id))) continue;
        const horiz = Math.abs(d.b[1] - d.a[1]) < 0.01;
        const lo = horiz ? Math.min(d.a[0], d.b[0]) : Math.min(d.a[1], d.b[1]), len = Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]);
        const zones = [-1, 1].map(s => horiz
          ? { x: lo, y: s > 0 ? d.a[1] : d.a[1] - depth, w: len, h: depth }
          : { x: s > 0 ? d.a[0] : d.a[0] - depth, y: lo, w: depth, h: len });
        // Open floor zones are walkable, so they don't block a doorway.
        for (const p of ctx.select(rule.pieces, rule.except)) {
          if (!p.spec.zone && zones.some(z => overlap(rectOf(p), z))) emit(ctx, rule, [p], rule.reason || `blocks the way through ${d.label ? 'the ' + d.label : 'a door'} (${d.id})`);
        }
      }
    },
    'not-in-front-of-window'(ctx, rule) {
      const wins = windowRects(ctx.floor, rule.depth != null ? rule.depth : 10);
      for (const p of ctx.select(rule.pieces, rule.except)) {
        if (wins.some(w => overlap(rectOf(p), w))) emit(ctx, rule, [p], rule.reason || 'in front of a window');
      }
    },
    'no-overlap'(ctx, rule) {
      const list = ctx.select(rule.pieces, rule.except);
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        if (a.share && a.share === b.share) continue; // used at different times
        if (overlap(rectOf(a), rectOf(b))) {
          emit(ctx, rule, [a, b], null, { reasons: { [a.id]: 'overlaps ' + b.spec.label, [b.id]: 'overlaps ' + a.spec.label }, message: `${a.label} overlaps ${b.label}` });
        }
      }
    },
    clearance(ctx, rule) {
      for (const p of ctx.select(rule.pieces, rule.except)) {
        const c = p.spec.clear;
        if (!c) continue;
        const name = c.name || 'clearance';
        for (const z of clearanceZones(p)) {
          if (ctx.obstacles.some(w => overlap(z, w))) emit(ctx, rule, [p], `${name} hits a wall`);
          if (ctx.swings.some(w => overlap(z, w))) emit(ctx, rule, [p], `${name} crosses a door swing`);
          for (const q of ctx.list) {
            if (q === p || has(q, rule.ignore) || has(q, c.allowOverlap)) continue;
            if (overlap(z, rectOf(q))) emit(ctx, rule, [p, q], `${name} blocked by ${q.spec.label}`);
          }
        }
      }
    },
    'open-footprint'(ctx, rule) {
      for (const p of ctx.select(rule.pieces, rule.except)) {
        const o = openFootprint(p);
        if (!o) continue;
        const name = p.spec.opens.name || 'open footprint';
        if (ctx.obstacles.some(w => overlap(o, w))) emit(ctx, rule, [p], `${name} hits a wall`);
        for (const q of ctx.list) {
          if (q === p || q.spec.zone || q.share || has(q, rule.ignore) || has(q, p.spec.opens.allowOverlap)) continue;
          if (overlap(o, rectOf(q))) emit(ctx, rule, [p, q], `${name} blocked by ${q.spec.label}`);
        }
      }
    },
    faces() { /* evaluated first, piece by piece, in evaluate() */ },
    between(ctx, rule) {
      const [lo, hi] = rule.gap;
      const maxOff = rule.maxOffCenter != null ? rule.maxOffCenter : Infinity;
      for (const p of ctx.select(rule.pieces)) {
        const r = rectOf(p), c = center(r);
        const ok = ctx.list.some(q => {
          if (q === p || !selects(q, rule.from)) return false;
          const sr = rectOf(q), f = facing(q), sc = center(sr), half = (Math.abs(f[0]) ? sr.w : sr.h) / 2;
          const front = [sc[0] + f[0] * half, sc[1] + f[1] * half];
          const gap = Math.min(...corners(r).map(k => dot([k[0] - front[0], k[1] - front[1]], f)));
          if (!(gap >= lo && gap <= hi && Math.abs(dot([c[0] - sc[0], c[1] - sc[1]], [-f[1], f[0]])) <= maxOff)) return false;
          if (!rule.to) return true;
          // The far piece must sit beyond this one, along the same line.
          const far = Math.max(...corners(r).map(k => dot([k[0] - front[0], k[1] - front[1]], f)));
          return ctx.list.some(t => t !== p && t !== q && selects(t, rule.to) && dot([center(rectOf(t))[0] - front[0], center(rectOf(t))[1] - front[1]], f) > far);
        });
        if (!ok) emit(ctx, rule, [p], rule.reason || `not centered ${ctx.len(lo)} to ${ctx.len(hi)} in front of ${article(rule.fromName || 'its partner piece')}`);
      }
    },
    'same-room'(ctx, rule) {
      for (const p of ctx.select(rule.pieces)) {
        const room = ctx.roomOf(p);
        if (!ctx.list.some(q => q !== p && selects(q, rule.with) && ctx.roomOf(q) === room)) {
          emit(ctx, rule, [p], rule.reason || `not in the same room as ${article(rule.withName || 'its partner piece')}`);
        }
      }
    },
    'floor-only'(ctx, rule) {
      if (rule.floors.includes(ctx.floorKey)) return;
      const names = rule.floors.map(f => (ctx.model.floors[f] || {}).title || f).join(' or ');
      for (const p of ctx.select(rule.pieces)) emit(ctx, rule, [p], rule.reason || `belongs on the ${names.toLowerCase()}`);
    },
    'room-allows'(ctx, rule) {
      for (const p of ctx.list) {
        const room = ctx.roomOf(p);
        if (roomMatches(ctx, rule, room) && !selects(p, rule.allow)) emit(ctx, rule, [p], rule.reason || `doesn't belong in the ${roomName(room)}`);
      }
    },
    'room-forbids'(ctx, rule) {
      for (const p of ctx.select(rule.pieces)) {
        const room = ctx.roomOf(p);
        if (roomMatches(ctx, rule, room)) emit(ctx, rule, [p], rule.reason || `doesn't belong in the ${roomName(room)}`);
      }
    },
    'near-fixture'(ctx, rule) {
      const jacks = ctx.floor.jacks.filter(j => jackMatches(j, rule.fixtures));
      const noun = jackNoun(ctx.model, (rule.fixtures && rule.fixtures.kinds && rule.fixtures.kinds[0]) || 'fixture');
      for (const p of ctx.select(rule.pieces)) {
        const r = rectOf(p);
        if (!jacks.some(j => rectGap(r, { x: j.x, y: j.y, w: 0, h: 0 }) <= rule.within)) {
          emit(ctx, rule, [p], rule.reason || `more than ${ctx.len(rule.within)} from ${article(noun)}`);
        }
      }
    },
    'on-fixture'(ctx, rule) {
      const jack = ctx.floor.jacks.find(j => jackMatches(j, rule.fixture));
      if (!jack) return;
      const ds = rule.depthSlack || 0, ws = rule.widthSlack || 0;
      for (const p of ctx.select(rule.pieces)) {
        const r = rectOf(p), f = facing(p);
        const [sx, sy] = f[0] !== 0 ? [ds, ws] : [ws, ds];
        if (jack.x < r.x - sx || jack.x > r.x + r.w + sx || jack.y < r.y - sy || jack.y > r.y + r.h + sy) {
          emit(ctx, rule, [p], rule.reason || `not in front of the ${jack.name || jackNoun(ctx.model, jack.kind)}`);
        }
      }
    },
    'fixture-clear'(ctx, rule) {
      for (const p of ctx.select(rule.pieces)) {
        const r = rectOf(p);
        if (rule.grilles) {
          if (ctx.floor.grilles.some(g => overlap(r, grilleStrip(g, rule.depth != null ? rule.depth : 6)))) emit(ctx, rule, [p], rule.reason || 'blocks a low return grille');
        } else {
          const box = rule.box != null ? rule.box : 12;
          const j = ctx.floor.jacks.find(k => jackMatches(k, rule.jacks) && overlap(r, { x: k.x - box / 2, y: k.y - box / 2, w: box, h: box }));
          if (j) emit(ctx, rule, [p], rule.reason || `covers ${article(jackNoun(ctx.model, j.kind))}${j.inUse ? " that's in use" : ''}`);
        }
      }
    },
    'needs-outlet'(ctx, rule) {
      for (const p of ctx.select(rule.pieces, rule.except)) {
        const screen = outletScreen(ctx, p, rule);
        if (hasOutlet(ctx, p, screen, rule)) continue;
        const room = ctx.roomOf(p), noun = jackNoun(ctx.model, (rule.outlets && rule.outlets.kinds && rule.outlets.kinds[0]) || 'outlet');
        const base = rule.reason || `new ${noun} needed`;
        const detail = `${p.spec.label}, ${roomName(room)}${screen ? ', ' + wallName(screen.f) + ' wall' : ''}`;
        const reason = `${base} (${detail})`;
        const where = `${room ? 'in the ' + roomName(room) : ''}${screen ? ` on the ${wallName(screen.f)} wall` : ''}`;
        const reach = ctx.len(rule.reach != null ? rule.reach : 72);
        const none = screen ? `none on that wall within ${reach} of the screen` : `none within ${reach}`;
        emit(ctx, rule, [p], reason, { detail, message: `${p.label}: ${base} ${where}; ${none}`.replace(/\s+;/, ';') });
      }
    },
    'open-sides'(ctx, rule) {
      const side = rule.side || 0, front = rule.front || 0;
      for (const p of ctx.select(rule.pieces)) {
        const z = sideZones(p, side, front);
        const blocked = q => ctx.obstacles.some(w => overlap(q, w)) || ctx.list.some(o => o !== p && !has(o, rule.ignore) && overlap(q, rectOf(o)));
        if (rule.backToWall !== false && !backAgainstWall(ctx, z.back, rule.backCoverage)) emit(ctx, rule, [p], `${rule.backName || 'back'} not against a wall`);
        if (side && z.sides.some(blocked)) emit(ctx, rule, [p], `needs ${ctx.len(side)} open on both long sides`);
        if (front && blocked(z.front)) emit(ctx, rule, [p], `needs ${ctx.len(front)} at the ${rule.frontName || 'front'}`);
      }
    },
    'in-room'(ctx, rule) {
      for (const p of ctx.select(rule.pieces)) {
        const room = ctx.roomOf(p);
        if (!room || room.id !== rule.room) {
          const want = (ctx.floor.rooms.find(r => r.id === rule.room) || {}).name || rule.room;
          emit(ctx, rule, [p], rule.reason || `not in the ${String(want).toLowerCase()}`);
        }
      }
    },
    'one-per-room'(ctx, rule) {
      for (const p of ctx.select(rule.pieces)) {
        const room = ctx.roomOf(p);
        if (ctx.list.some(q => q !== p && selects(q, rule.pieces) && ctx.roomOf(q) === room)) {
          emit(ctx, rule, [p], rule.reason || `shares a room with another ${rule.name || p.spec.label}`);
        }
      }
    },
    'distinct-screens'(ctx, rule) {
      for (const t of ctx.list) {
        if (!t.activities.includes(rule.activity)) continue;
        const uses = (ctx.usedBy.get(t.id) || []).filter(a => !rule.notWith || rule.notWith.includes(a));
        if (uses.length) emit(ctx, rule, [t], fill(rule.reason || `the ${rule.activity} screen is also the {with} screen`, { with: uses.join(' and ') }));
      }
    },
    spread(ctx, rule) {
      const rooms = new Set(ctx.all.filter(q => selects(q, rule.pieces)).map(q => q.floor + ':' + (ctx.roomOf(q) || {}).id));
      if (rooms.size >= (rule.minRooms || 2)) return;
      for (const p of ctx.select(rule.pieces)) emit(ctx, rule, [p], rule.reason || `needs another ${p.spec.label} in a different room`);
    },
    exists(ctx, rule) {
      if (ctx.every.some(q => selects(q, rule.select))) return;
      for (const p of ctx.select(rule.blame)) emit(ctx, rule, [p], rule.reason || 'no piece in this option fills a required role');
    },
    walkway(ctx, rule) {
      for (const w of ctx.walkways) {
        if (w.rule !== rule.index || !w.bad) continue;
        const t = ctx.list.find(p => p.id === w.piece);
        emit(ctx, rule, [t], `${ctx.len(w.width)} walkway crosses ${w.why}`);
      }
    },
    chairs(ctx, rule) {
      for (const ch of ctx.chairs) {
        if (!ch.bad) continue;
        const t = ctx.list.find(p => p.id === ch.table);
        if (!selects(t, rule.pieces)) continue;
        emit(ctx, rule, [t], `no room for the chair on the ${ch.side} (${ch.why})`);
      }
    },
    'same-across-options'(ctx, rule) {
      const others = ctx.model.optionOrder.filter(o => o !== ctx.option.id);
      for (const p of ctx.select(rule.pieces)) {
        for (const o of others) {
          const d = defaultPieces(ctx.model, o).find(q => q.id === p.id);
          if (!d) continue;
          if (d.floor !== p.floor || Math.abs(d.cx - p.cx) > 0.01 || Math.abs(d.cy - p.cy) > 0.01 || normRot(d.rot) !== p.rot) {
            emit(ctx, rule, [p], rule.reason ? fill(rule.reason, { option: o }) : `placed differently than in option ${o}`);
            break;
          }
        }
      }
    },
    cluster(ctx, rule) {
      const reasons = rule.reasons || {};
      const anchor = ctx.list.find(q => selects(q, rule.anchor));
      const banned = ctx.list.filter(q => has(q, rule.forbidRoomsWith)).map(q => ctx.roomOf(q));
      const anchorName = anchor ? anchor.spec.label : (rule.anchorName || 'anchor');
      for (const p of ctx.select(rule.pieces)) {
        const r = rectOf(p), room = ctx.roomOf(p);
        if (!room || (rule.forbidRooms || []).includes(room.id) || (rule.forbidUses || []).includes(ctx.useOf(room)) || banned.includes(room)) {
          emit(ctx, rule, [p], reasons.room || `not in a room this group is allowed in`);
        }
        if (!anchor || ctx.roomOf(anchor) !== room) emit(ctx, rule, [p], reasons.sameRoom || `not in the same room as the ${anchorName}`);
        else if (p !== anchor && rectGap(r, rectOf(anchor)) > (rule.touch != null ? rule.touch : 1)) emit(ctx, rule, [p], reasons.touch || `doesn't touch the ${anchorName}`);
        if (rule.clearOfWalkways && ctx.walkways.some(w => w.piece !== p.id && overlap(r, w.rect))) emit(ctx, rule, [p], reasons.walkway || 'sits in a walkway');
      }
    },
  };

  // ---------------------------------------------------------------------------
  // Measurements for reports and the placer
  // ---------------------------------------------------------------------------
  // The nearest outlet (by a rule's outlet kinds) on the piece's side of the wall, and how far it is.
  function nearestOutlet(model, p, kinds) {
    const floor = model.floors[p.floor], r = rectOf(p), pc = center(r), home = roomAt(floor, pc[0], pc[1]);
    let best = null;
    for (const j of floor.jacks) {
      if (kinds && !kinds.includes(j.kind)) continue;
      if (jackRoom(floor, j, pc) !== home) continue;
      const gap = rectGap(r, { x: j.x, y: j.y, w: 0, h: 0 });
      if (!best || gap < best.distance) best = { jack: j, distance: gap };
    }
    return best;
  }
  // Free distance from a piece's edge in a direction to the nearest wall, fixture, or other piece.
  function freeDistance(model, p, dir, list, ignore) {
    const floor = model.floors[p.floor], r = rectOf(p);
    const probe = edgeBand(r, dir, 10000, 0);
    let best = Infinity;
    const consider = q => {
      if (!overlap(probe, q, 0.01)) return;
      const d = dir[1] > 0 ? q.y - (r.y + r.h) : dir[1] < 0 ? r.y - (q.y + q.h) : dir[0] > 0 ? q.x - (r.x + r.w) : r.x - (q.x + q.w);
      if (d >= -0.5 && d < best) best = Math.max(0, d);
    };
    floor.obstacles.forEach(consider);
    for (const q of list) if (q !== p && q.floor === p.floor && !(ignore && ignore(q))) consider(rectOf(q));
    return best;
  }

  return {
    UNITS, DIRS, load, evaluate, pieces, defaultPieces, toggleState, dims, rectOf, facing, frontInfo,
    clearanceZones, openFootprint, chairsFor, sideZones, swingRects, windowRects, grilleStrip, fanCircles, roomAt, roomById,
    doorsOf, entryDoor, nearestOutlet, freeDistance, selects, has, jackMatches, jackNoun, normRot, turn,
    overlap, rectGap, center, corners, pointInPoly, segmentHitsRect, edgeBand, boundsOf, compass, wallName,
    fmtLen, fmtDist, round1, article, RULES,
  };
}));
