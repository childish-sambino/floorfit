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
    in: { wall: { exterior: 6, interior: 4.5 }, snap: 3, fan: 26, scaleBar: [120, '10 ft'], view: 1, window: 24, headClear: 80, knee: 12, counterBottom: 34.5, standUp: 12, path: 30, access: 30, grille: 12, leaf: 4, doorstop: 4, stack: 3 },
    cm: { wall: { exterior: 15, interior: 11 }, snap: 5, fan: 66, scaleBar: [300, '3 m'], view: 2.54, window: 60, headClear: 203, knee: 30, counterBottom: 88, standUp: 30, path: 76, access: 76, grille: 30, leaf: 10, doorstop: 10, stack: 8 },
  };
  // North is up: y grows to the south.
  const DIRS = { north: [0, -1], east: [1, 0], south: [0, 1], west: [-1, 0] };

  // The unit normal of a wall-line segment: +y for one along x, +x for one along y, and for a diagonal, the
  // side toward +y. A door's `swing` and the sides of windows and overheads are measured along it.
  function lineNormal(a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
    let n = [-dy / len, dx / len];
    if (n[1] < -1e-9 || (Math.abs(n[1]) <= 1e-9 && n[0] < 0)) n = [-n[0], -n[1]];
    return [Math.abs(n[0]) < 1e-9 ? 0 : n[0], Math.abs(n[1]) < 1e-9 ? 0 : n[1]];
  }
  // The rectangle around a wall-line segment pushed `d0` to `d1` along its normal.
  function bandOf(a, b, d0, d1) {
    const n = lineNormal(a, b), pts = [d0, d1].flatMap(d => [[a[0] + n[0] * d, a[1] + n[1] * d], [b[0] + n[0] * d, b[1] + n[1] * d]]);
    const b0 = boundsOf(pts);
    return { x: b0.x0, y: b0.y0, w: b0.x1 - b0.x0, h: b0.y1 - b0.y0 };
  }
  // Jack kinds every house has, for what a photo audit finds besides outlets. A house's own entries win.
  const DEFAULT_JACKS = {
    switch: { noun: 'switch', shape: 'small-square', fill: '#fff', stroke: '#555', legend: 'Switch' },
    control: { noun: 'control', shape: 'small-square', fill: '#2e8b57', stroke: '#1d5c39', legend: 'Keypad, intercom, or other control' },
    thermostat: { noun: 'thermostat', shape: 'small-square', fill: '#2ecc71', stroke: '#1d7a45', legend: 'Thermostat' },
    grille: { noun: 'grille', shape: 'diamond', fill: '#999', stroke: '#555', legend: 'Grille or register' },
  };
  const COMPASS8 = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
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
  // A height: 61", 155 cm.
  function fmtHeight(n, units) { return units === 'cm' ? `${round1(n)} cm` : `${round1(n)}"`; }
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
  // Turn a vector clockwise by a rotation in degrees. A piece turned to a 45-degree angle faces the next
  // quarter turn clockwise as far as the rules go.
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
      uses: house.uses || {}, catalog: {}, rules: withDefaultRules(house).map((r, i) => ({ ...r, index: i })),
      headClear: house.headClear != null ? house.headClear : unit.headClear,
      kneeOverhang: house.kneeOverhang != null ? house.kneeOverhang : unit.knee,
      activities: house.activities || {}, together: (house.together || []).map(g => new Set(g)),
      toggles: house.toggles || [], jackKinds: { ...DEFAULT_JACKS, ...(house.jackKinds || {}) }, labels: house.labels || {},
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
      if (!MODES.includes(model.options[id].mode)) throw new Error(`option ${id}: unknown mode "${model.options[id].mode}" (plan or as-is)`);
      for (const p of model.options[id].placements) {
        if (!model.catalog[p.type]) throw new Error(`option ${id}: piece "${p.id}" has unknown type "${p.type}"`);
        if (!model.floors[p.floor]) throw new Error(`option ${id}: piece "${p.id}" is on unknown floor "${p.floor}"`);
      }
    }
    for (const rule of model.rules) {
      if (!RULES[rule.kind]) throw new Error(`rule ${rule.index}: unknown kind "${rule.kind}"`);
      if (rule.class != null && !CLASSES.includes(rule.class)) throw new Error(`rule ${rule.index}: unknown class "${rule.class}" (${CLASSES.join(', ')})`);
    }
    return model;
  }

  // Rules every house gets unless it has its own rule of that kind or turns the default off
  // ("defaultRules": { "windows": false }).
  function withDefaultRules(house) {
    const rules = (house.rules || []).slice(), off = house.defaultRules || {};
    if (off.windows !== false && !rules.some(r => r.kind === 'not-in-front-of-window')) {
      rules.push({ kind: 'not-in-front-of-window', id: 'windows', default: true });
    }
    if (off.access !== false && !rules.some(r => r.kind === 'access')) rules.push({ kind: 'access', id: 'access', default: true });
    if (off.grilles !== false && !rules.some(r => r.kind === 'fixture-clear' && r.grilles)) {
      rules.push({ kind: 'fixture-clear', id: 'grilles', grilles: true, default: true });
    }
    return rules;
  }
  // Whether two activities can happen at the same time: the same activity, or both in one `together` group.
  function together(model, a, b) {
    return a === b || model.together.some(g => g.has(a) && g.has(b));
  }
  // Two pieces whose open floor may overlap: both carry activities, and none of one's ever happens with
  // any of the other's. Furniture bodies are always there, so they never qualify.
  function neverTogether(model, p, q) {
    if (!p.activities.length || !q.activities.length) return false;
    return !p.activities.some(a => q.activities.some(b => together(model, a, b)));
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
      doors: (f.doors || []).map((d, i) => {
        // `a` is the hinge end from here on: `hinge: 'b'` swaps the ends.
        const [a, b] = d.hinge === 'b' ? [d.b, d.a] : [d.a, d.b];
        return { ...d, id: d.id || `door${i + 1}`, a: T(a[0], a[1]), b: T(b[0], b[1]), kind: d.kind || 'single', swing: d.swing || 1 };
      }),
      fixtures: (f.fixtures || []).map(x => {
        const [x1, y1] = T(x.rect[0], x.rect[1]), [x2, y2] = T(x.rect[2], x.rect[3]);
        return { ...x, rect: { x: x1, y: y1, w: x2 - x1, h: y2 - y1 } };
      }),
      openings: (f.openings || []).map(o => ({ ...o, a: T(o.a[0], o.a[1]), b: T(o.b[0], o.b[1]) })),
      fans: f.fans || [],
      jacks: f.jacks || [],
      grilles: f.grilles || [],
      overheads: (f.overheads || []).map(o => ({ ...o, a: T(o.a[0], o.a[1]), b: T(o.b[0], o.b[1]) })),
      levels: (f.levels || []).map(l => ({ ...l, a: T(l.a[0], l.a[1]), b: T(l.b[0], l.b[1]) })),
    };
    for (const x of floor.fixtures) {
      if (x.style != null && !FIXTURE_STYLES.includes(x.style)) throw new Error(`fixture ${x.label || x.id || ''}: unknown style "${x.style}" (one of ${FIXTURE_STYLES.join(', ')})`);
      if (x.back != null && !DIRS[x.back]) throw new Error(`fixture ${x.label || x.id || ''}: back "${x.back}" isn't north, east, south, or west`);
    }
    for (const d of floor.doors) {
      if (d.kind != null && !DOOR_KINDS.includes(d.kind)) throw new Error(`door ${d.id}: unknown kind "${d.kind}" (one of ${DOOR_KINDS.join(', ')})`);
      // `opensInto` (a room id) sets the swing: the leaf opens toward that room's side of the doorway.
      const m = [(d.a[0] + d.b[0]) / 2, (d.a[1] + d.b[1]) / 2], n = lineNormal(d.a, d.b);
      if (d.opensInto === 'outside') {
        // An outswing door: the leaf opens to the side with no room.
        const plus = roomAt(floor, m[0] + n[0] * 6, m[1] + n[1] * 6), minus = roomAt(floor, m[0] - n[0] * 6, m[1] - n[1] * 6);
        if (plus && minus) throw new Error(`door ${d.id} opens outside, but there are rooms on both sides`);
        d.swing = plus ? -1 : 1;
      } else if (d.opensInto) {
        const room = floor.rooms.find(r => r.id === d.opensInto);
        if (!room) throw new Error(`door ${d.id} opens into unknown room "${d.opensInto}"`);
        // A room can sit inside another one's outline (a closet traced inside the garage), so a side belongs to
        // the innermost room there.
        d.swing = roomAt(floor, m[0] + n[0] * 6, m[1] + n[1] * 6) === room ? 1 : -1;
      }
      if (d.hand) {
        // US handing: stand on the push side (the side the door opens away from), facing the door. A
        // right-hand door has its hinges on your right.
        if (d.hand !== 'left' && d.hand !== 'right') throw new Error(`door ${d.id}: hand must be "left" or "right"`);
        if (d.hinge) throw new Error(`door ${d.id} has both hinge and hand; give one`);
        const f = [n[0] * d.swing, n[1] * d.swing], right = [f[1] * -1, f[0]];
        const side = dot([d.a[0] - m[0], d.a[1] - m[1]], right) > 0 ? 'right' : 'left';
        if (side !== d.hand) [d.a, d.b] = [d.b, d.a];
      }
      const into = roomAt(floor, m[0] + n[0] * 6 * d.swing, m[1] + n[1] * 6 * d.swing);
      d.into = into ? into.id : null;
    }
    floor.wallRects = walls.flatMap(w => {
      const t = (w.exterior ? model.wall.exterior : model.wall.interior) / 2;
      const dx = w.b[0] - w.a[0], dy = w.b[1] - w.a[1], len = Math.hypot(dx, dy);
      if (Math.abs(dx) < 0.01 || Math.abs(dy) < 0.01) {
        return [{ x: Math.min(w.a[0], w.b[0]) - t, y: Math.min(w.a[1], w.b[1]) - t, w: Math.abs(dx) + 2 * t, h: Math.abs(dy) + 2 * t }];
      }
      // A diagonal wall is a chain of small squares along its line, each as wide across the line as the wall
      // is thick, so collisions stay rectangle against rectangle.
      const side = 2 * t / ((Math.abs(dx) + Math.abs(dy)) / len), n = Math.ceil(len / (side / 2));
      return Array.from({ length: n + 1 }, (_, i) => {
        const c = [w.a[0] + dx * i / n, w.a[1] + dy * i / n];
        return { x: c[0] - side / 2, y: c[1] - side / 2, w: side, h: side };
      });
    });
    floor.counters = floor.fixtures.filter(x => x.counter).map((x, i) => builtInCounter(model, x, i));
    // Walls and fixed fixtures (counters, stairs, a hearth): furniture can't overlap either. A counter you
    // sit at blocks only its cabinet, so a stool can tuck under its overhang.
    floor.obstacles = floor.wallRects.concat(floor.fixtures.map(x => x.body || x.rect));
    floor.swings = swingRects(floor, model.unit.stack);
    floor.rests = restRects(floor, model.unit.leaf);
    floor.bounds = boundsOf(floor.rooms.flatMap(r => r.poly));
    for (const o of floor.overheads) o.rect = overheadRect(floor, o);
    // The floor under a counter's overhang is an overhead at the top's underside: a stool fits under it, a
    // chair or a person standing doesn't.
    for (const c of floor.counters) floor.overheads.push({ rect: c.t.r, bottom: c.bottom, depth: c.spec.counter.overhang, label: `${c.label}'s overhang`, counter: true });
    return floor;
  }
  // A built-in counter people sit at (a peninsula or island with an overhang): `counter: { side, overhang,
  // bottom }` says which side of the fixture's rect the top runs past the cabinet, how far, and the height of
  // the top's underside. It seats counter stools the way a piece with `counter` does.
  function builtInCounter(model, x, i) {
    const c = x.counter, f = DIRS[c.side];
    if (!f) throw new Error(`fixture ${x.id || x.label || i + 1}: counter.side must be north, east, south, or west`);
    const r = x.rect, o = c.overhang || 0, label = x.label || 'counter';
    const strip = f[0] ? { x: f[0] > 0 ? r.x + r.w - o : r.x, y: r.y, w: o, h: r.h } : { x: r.x, y: f[1] > 0 ? r.y + r.h - o : r.y, w: r.w, h: o };
    x.body = f[0] ? { x: f[0] > 0 ? r.x : r.x + o, y: r.y, w: r.w - o, h: r.h } : { x: r.x, y: f[1] > 0 ? r.y : r.y + o, w: r.w, h: r.h - o };
    const mid = center(strip), half = f[0] ? r.h / 2 : r.w / 2;
    const t = { r: strip, f, c: mid, back: [mid[0] - f[0] * o / 2, mid[1] - f[1] * o / 2], face: [mid[0] + f[0] * o / 2, mid[1] + f[1] * o / 2], perp: [-f[1], f[0]], half };
    return { id: x.id || `counter${i + 1}`, label, builtIn: true, bottom: c.bottom != null ? c.bottom : model.unit.counterBottom, spec: { label, counter: { overhang: o } }, t };
  }

  function resolveOption(house, id, seen) {
    const o = house.options[id];
    if (!o) throw new Error(`unknown option "${id}"`);
    if (seen.includes(id)) throw new Error(`option "${id}" extends itself`);
    const own = { ...o };
    delete own.extends; delete own.remove; delete own.add;
    // An option's mode isn't inherited: a plan that starts from a record of the house is still a plan.
    own.mode = o.mode || 'plan';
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
  // Each swinging leaf's hinge, its latch end, and the way it opens. `a` is the hinge of a single door; a
  // pair hinges at both ends.
  function leavesOf(d) {
    if (!swings(d)) return [];
    const n0 = lineNormal(d.a, d.b), n = [n0[0] * d.swing, n0[1] * d.swing];
    const m = [(d.a[0] + d.b[0]) / 2, (d.a[1] + d.b[1]) / 2];
    return d.kind === 'double' ? [{ hinge: d.a, latch: m, n }, { hinge: d.b, latch: m, n }] : [{ hinge: d.a, latch: d.b, n }];
  }
  const rectAround = pts => { const b = boundsOf(pts); return { x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0 }; };
  // A leaf's sweep: the quarter circle from its hinge, as `bands` strips stepping in toward the hinge, so
  // the corner the leaf never reaches stays free and a wrong hinge side changes the result.
  function sweepRects(leaf, bands) {
    const { hinge: h, latch, n } = leaf, len = Math.hypot(latch[0] - h[0], latch[1] - h[1]), e = [(latch[0] - h[0]) / len, (latch[1] - h[1]) / len];
    const at = (u, v) => [h[0] + e[0] * u + n[0] * v, h[1] + e[1] * u + n[1] * v];
    const out = [];
    for (let i = 0; i < bands; i++) {
      const v0 = len * i / bands, v1 = len * (i + 1) / bands, u = Math.sqrt(len * len - v0 * v0);
      out.push(rectAround([at(0, v0), at(u, v0), at(0, v1), at(u, v1)]));
    }
    return out;
  }
  // Where an open leaf rests flat along the wall on its hinge side, `depth` out from the wall. A wall that
  // turns the corner before the leaf's full width stops it there, so the strip ends where the room does,
  // or where a closet traced inside it begins.
  function restRect(leaf, depth, floor) {
    const { hinge: h, latch, n } = leaf, len = Math.hypot(latch[0] - h[0], latch[1] - h[1]), e = [(latch[0] - h[0]) / len, (latch[1] - h[1]) / len];
    const k = Math.min(depth / 2, 2), off = t => [h[0] - e[0] * t + n[0] * k, h[1] - e[1] * t + n[1] * k];
    const room = floor && roomAt(floor, ...off(0.5));
    let t = len;
    if (room) for (let s = 1; s <= len; s++) if (roomAt(floor, ...off(s)) !== room) { t = s - 1; break; }
    if (t <= 0) return null;
    return rectAround([h, [h[0] - e[0] * t, h[1] - e[1] * t], [h[0] + n[0] * depth, h[1] + n[1] * depth], [h[0] - e[0] * t + n[0] * depth, h[1] - e[1] * t + n[1] * depth]]);
  }
  // A door zone (its approach, sweep, or folds) stays in the room on its side of the
  // door, the innermost room just past the door line as roomAt resolves it, so it never reaches through a
  // wall into the next room. Marching out from the door line at points across the zone's width, the zone
  // ends where the first of them leaves that room. A zone deeper than a shallow closet ends at the
  // closet's back wall. With no room on that side (outdoors), or on a diagonal door, it stands as it is.
  function clipToRoom(floor, d, n, z) {
    if (!z || (n[0] && n[1])) return z;
    const m = [(d.a[0] + d.b[0]) / 2, (d.a[1] + d.b[1]) / 2];
    const room = roomAt(floor, m[0] + n[0] * 6, m[1] + n[1] * 6);
    if (!room) return z;
    const across = n[0] !== 0, sign = across ? n[0] : n[1], line = across ? m[0] : m[1];
    const far = sign > 0 ? (across ? z.x + z.w : z.y + z.h) : (across ? z.x : z.y), reach = (far - line) * sign;
    const s0 = across ? z.y : z.x, s1 = across ? z.y + z.h : z.x + z.w, k = Math.max(2, Math.ceil((s1 - s0) / 6));
    const at = (s, t) => (across ? [line + sign * t, s] : [s, line + sign * t]);
    let limit = reach;
    for (let i = 0; i <= k; i++) {
      const s = Math.min(s1 - 0.5, Math.max(s0 + 0.5, s0 + (s1 - s0) * i / k));
      // A room traced to the wall's inner face starts a little past the door line; start counting there.
      let entered = false;
      for (let t = 0.5; t < limit; t += 1) {
        const inRoom = roomAt(floor, ...at(s, t)) === room;
        if (inRoom) entered = true;
        else if (entered) { limit = t - 0.5; break; }
      }
    }
    if (limit >= reach) return z;
    if (limit <= 0) return null;
    const end = line + sign * limit;
    if (across) return sign > 0 ? { ...z, w: end - z.x } : { ...z, x: end, w: z.x + z.w - end };
    return sign > 0 ? { ...z, h: end - z.y } : { ...z, y: end, h: z.y + z.h - end };
  }
  // Each door's approach zones, `depth` out on both sides, clipped to the room on each side.
  function approachRects(floor, d, depth) {
    floor.approach = floor.approach || new Map();
    const key = `${d.id}:${depth}`;
    if (!floor.approach.has(key)) {
      const n = lineNormal(d.a, d.b), back = [-n[0], -n[1]];
      floor.approach.set(key, [clipToRoom(floor, d, n, bandOf(d.a, d.b, 0, depth)), clipToRoom(floor, d, back, bandOf(d.a, d.b, -depth, 0))].filter(z => z && z.w > 0 && z.h > 0));
    }
    return floor.approach.get(key);
  }
  function swingRects(floor, stack) {
    const out = [];
    const keep = (d, n, r) => { const c = clipToRoom(floor, d, n, r); if (c && c.w > 0 && c.h > 0) out.push({ ...c, door: d.id }); };
    for (const d of floor.doors) for (const leaf of leavesOf(d)) for (const r of sweepRects(leaf, 4)) keep(d, leaf.n, r);
    for (const d of floor.doors) {
      const n0 = lineNormal(d.a, d.b);
      for (const r of foldRects(d, stack)) keep(d, [n0[0] * d.swing, n0[1] * d.swing], r);
    }
    return out;
  }
  // A bifold folds as it opens: each set of two panels (one set pivoting at `a`, or a pair meeting in the
  // middle) sweeps about half its own width out from the door line, and folded, stacks `stack` wide at its
  // jamb, as deep as a panel.
  function foldRects(d, stack) {
    if (d.kind !== 'bifold') return [];
    const n0 = lineNormal(d.a, d.b), n = [n0[0] * d.swing, n0[1] * d.swing], m = [(d.a[0] + d.b[0]) / 2, (d.a[1] + d.b[1]) / 2];
    const sets = d.pair ? [[d.a, m], [d.b, m]] : [[d.a, d.b]];
    const out = [];
    for (const [j, e] of sets) {
      const len = Math.hypot(e[0] - j[0], e[1] - j[1]), depth = len / 2, u = [(e[0] - j[0]) / len, (e[1] - j[1]) / len];
      const at = (s, t) => [j[0] + u[0] * s + n[0] * t, j[1] + u[1] * s + n[1] * t];
      out.push({ ...rectAround([at(0, 0), at(len, 0), at(0, depth), at(len, depth)]), fold: 'sweep' });
      out.push({ ...rectAround([at(0, 0), at(Math.min(stack, len), 0), at(0, depth), at(Math.min(stack, len), depth)]), fold: 'stack' });
    }
    return out;
  }
  function restRects(floor, depth) {
    const out = [];
    for (const d of floor.doors) for (const leaf of leavesOf(d)) { const r = restRect(leaf, depth, floor); if (r) out.push({ ...r, door: d.id }); }
    return out;
  }
  const DOOR_KINDS = ['single', 'double', 'bifold', 'slider', 'pocket', 'overhead', 'opening'];
  // Fixture styles: a hearth, and plumbing the viewer draws with plan symbols.
  const PLUMBING = ['toilet', 'sink', 'tub', 'shower'];
  const FIXTURE_STYLES = ['hearth'].concat(PLUMBING);
  // Doors with a leaf that swings: not overhead doors, open doorways, sliders, pocket doors, or bifolds.
  function swings(d) { return !['overhead', 'opening', 'slider', 'pocket', 'bifold'].includes(d.kind); }
  function windowRects(floor, depth) {
    return floor.windows.map(w => bandOf(w.a, w.b, -depth, depth));
  }
  // The floor strip under a wall-mounted overhead: `depth` out from its wall segment, on the side `normal`
  // points to, or else the side a room is on.
  function overheadRect(floor, o) {
    let n = o.normal;
    if (!n) {
      const m = [(o.a[0] + o.b[0]) / 2, (o.a[1] + o.b[1]) / 2], k = (o.depth || 0) / 2 + 3;
      n = lineNormal(o.a, o.b);
      if (!roomAt(floor, m[0] + n[0] * k, m[1] + n[1] * k)) n = [-n[0], -n[1]];
    }
    const xs = [o.a[0], o.b[0], o.a[0] + n[0] * o.depth, o.b[0] + n[0] * o.depth];
    const ys = [o.a[1], o.b[1], o.a[1] + n[1] * o.depth, o.b[1] + n[1] * o.depth];
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  }
  // The windows on a room's edge: the room is on one side of the window's midpoint.
  function windowsOf(floor, room) {
    return floor.windows.concat(floor.doors.filter(d => d.kind === 'slider')).filter(w => {
      const m = [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2], n = lineNormal(w.a, w.b);
      return [8, -8].some(k => pointInPoly(room.poly, m[0] + n[0] * k, m[1] + n[1] * k));
    });
  }
  // The innermost room at a point: when outlines nest (a closet inside the garage), the smallest one.
  function roomAt(floor, x, y) {
    let best = null, bestArea = Infinity;
    for (const rm of floor.rooms) {
      if (!pointInPoly(rm.poly, x, y)) continue;
      const area = polyArea(rm.poly);
      if (area < bestArea) { best = rm; bestArea = area; }
    }
    return best;
  }
  function polyArea(pts) {
    let s = 0;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) s += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]);
    return Math.abs(s) / 2;
  }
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
      const m = [(d.a[0] + d.b[0]) / 2, (d.a[1] + d.b[1]) / 2], n = lineNormal(d.a, d.b);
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
    return footprint(w, d, rot);
  }
  // The rect a piece takes at a turn: its own size, or for a 45-degree angle, the square around it.
  function footprint(w, d, rot) {
    const r = normRot(rot);
    if (r % 90 !== 0) { const b = (w + d) / Math.SQRT2; return [b, b]; }
    return r % 180 === 0 ? [w, d] : [d, w];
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
      if (rot % 45 !== 0) throw new Error(`placement ${p.id}: rot must be a multiple of 45`);
      const [w0, d0] = footprint(s.w, s.d, rot);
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
      label: pl.label || spec.label, share: pl.share || '', activities: [...new Set([...(spec.activities || []), ...(pl.activities || [])])],
      height: pl.height != null ? pl.height : spec.height,
      tags: new Set([...(spec.tags || []), ...(pl.tags || [])]), placement: pl,
    };
  }
  const rectOf = p => ({ x: p.cx - p.w / 2, y: p.cy - p.h / 2, w: p.w, h: p.h });
  function facing(p) { return turn(DIRS[p.spec.front] || DIRS.north, p.rot); }
  // The strip of wall behind a piece, 6 in deep past its back.
  function hiddenWall(p) {
    const f = facing(p);
    return edgeBand(rectOf(p), [-f[0], -f[1]], 6, 0);
  }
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
  // The floor in front of a piece you reach into or stand at (drawers, shelves, a rack): `access` deep
  // (true means the unit's default), across the piece's front. Its activity is the piece's own.
  function accessZone(model, p) {
    const a = p.placement.access != null ? p.placement.access : p.spec.access;
    if (!a) return null;
    const depth = a === true ? model.unit.access : typeof a === 'number' ? a : (a.depth || model.unit.access);
    return { rect: edgeBand(rectOf(p), facing(p), depth, 0), depth, name: (a && a.name) || 'access' };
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
  // Chairs around a table from the catalog's `chairs`: one at each end and one per `every` along each long
  // side, or for a `round` table, one per `every` of its circumference, evenly spaced from the north.
  function chairsFor(p) {
    const c = p.spec.chairs;
    if (!c) return [];
    const size = c.size, owned = p.placement.chairsOwned != null ? p.placement.chairsOwned : (c.owned || 0);
    const r = rectOf(p);
    const out = [];
    if (p.spec.round) {
      const R = Math.min(r.w, r.h) / 2 + size / 2, cx = r.x + r.w / 2, cy = r.y + r.h / 2;
      const n = Math.max(1, Math.floor(Math.PI * Math.min(r.w, r.h) / c.every));
      for (let i = 0; i < n; i++) {
        const a = -Math.PI / 2 + 2 * Math.PI * i / n, away = [Math.cos(a), Math.sin(a)];
        out.push({ x: cx + away[0] * R - size / 2, y: cy + away[1] * R - size / 2, side: `${COMPASS8[Math.round((Math.atan2(away[1], away[0]) + Math.PI / 2) / (Math.PI / 4) + 8) % 8]} side`, away });
      }
    } else {
      const alongX = r.w >= r.h, L = alongX ? r.w : r.h, n = Math.max(1, Math.floor(L / c.every));
      const endA = alongX ? { x: r.x - size, y: r.y + r.h / 2 - size / 2, side: 'west end', away: [-1, 0] } : { x: r.x + r.w / 2 - size / 2, y: r.y - size, side: 'north end', away: [0, -1] };
      const endB = alongX ? { x: r.x + r.w, y: r.y + r.h / 2 - size / 2, side: 'east end', away: [1, 0] } : { x: r.x + r.w / 2 - size / 2, y: r.y + r.h, side: 'south end', away: [0, 1] };
      out.push(endA, endB);
      for (let i = 0; i < n; i++) {
        const k = (alongX ? r.x : r.y) + L * (i + 0.5) / n - size / 2;
        if (alongX) { out.push({ x: k, y: r.y - size, side: 'north side', away: [0, -1] }); out.push({ x: k, y: r.y + r.h, side: 'south side', away: [0, 1] }); }
        else { out.push({ x: r.x - size, y: k, side: 'west side', away: [-1, 0] }); out.push({ x: r.x + r.w, y: k, side: 'east side', away: [1, 0] }); }
      }
    }
    return out.map((q, i) => ({ x: q.x, y: q.y, w: size, h: size, side: q.side, away: q.away, owned: i < owned, table: p.id }));
  }
  // How many chairs a table has to seat: the placement's `seats`, else the catalog's `chairs.seats`. With
  // no count, every chair position has to be open.
  function seatsOf(p) {
    if (p.placement.seats != null) return p.placement.seats;
    return p.spec.chairs && p.spec.chairs.seats != null ? p.spec.chairs.seats : null;
  }
  // A chair and the room behind it to stand up in.
  function chairBand(ch, up) {
    const r = { x: ch.x, y: ch.y, w: ch.w, h: ch.h }, a = ch.away;
    return { x: Math.min(r.x, r.x + a[0] * up), y: Math.min(r.y, r.y + a[1] * up), w: r.w + Math.abs(a[0]) * up, h: r.h + Math.abs(a[1]) * up };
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
  // What breaking a rule means. `physical`: something reality can't do (two solid pieces in one spot, a
  // piece through a wall or fixture or across a step, a piece taller than the cabinet it stands under). In a
  // record of a house as it stands, that's a trace or measurement error. `fit`: the room doesn't work well
  // (a blocked door swing, window, access zone, or way through, no outlet). `preference`: the household's
  // own rules. A rule's `class` in the house file overrides its kind's.
  const RULE_CLASS = {
    'inside-walls': 'physical', 'no-overlap': 'physical',
    'door-swings-clear': 'fit', 'door-approach': 'fit', 'not-in-front-of-window': 'fit', access: 'fit', 'bedroom-has-window': 'fit',
    clearance: 'fit', 'open-footprint': 'fit', 'near-fixture': 'fit', 'on-fixture': 'fit', 'fixture-clear': 'fit', 'needs-outlet': 'fit',
    reachable: 'fit', routes: 'fit', overheads: 'fit', 'counter-seats': 'fit', walkway: 'fit', chairs: 'fit',
    faces: 'preference', between: 'preference', 'same-room': 'preference', 'floor-only': 'preference', 'room-allows': 'preference',
    'room-forbids': 'preference', 'open-sides': 'preference', 'in-room': 'preference', 'one-per-room': 'preference',
    'distinct-screens': 'preference', spread: 'preference', exists: 'preference', 'visible-from-door': 'preference',
    'same-across-options': 'preference', cluster: 'preference',
  };
  const CLASSES = ['physical', 'fit', 'preference'];
  const MODES = ['plan', 'as-is'];
  const TRACE_ERROR = 'physically impossible; the trace or a measurement is wrong';

  function makeCtx(model, option, floorKey, all, every, toggles, allOptions) {
    const floor = model.floors[floorKey];
    const list = all.filter(p => p.floor === floorKey);
    const roomCache = new Map();
    const ctx = {
      model, option, floorKey, floor, list, all, every, toggles, units: model.units,
      obstacles: floor.obstacles, swings: floor.swings,
      faced: new Map(), usedBy: new Map(), walkways: [], chairs: [], short: [], results: [], seen: new Set(), allOptions,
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
    const reasons = (extra && extra.reasons) || (p ? { [p.id]: reason } : {});
    const message = (extra && extra.message) || (p ? `${p.label}: ${reason}` : reason);
    const key = `${rule.index}|${subjects.map(s => s.id).join(',')}|${message}`;
    if (ctx.seen.has(key)) return;
    ctx.seen.add(key);
    ctx.results.push({
      severity: rule.severity || DEFAULT_SEVERITY[rule.kind] || 'conflict', rule: rule.id || rule.kind, kind: rule.kind, class: classOf(rule, extra),
      floor: ctx.floorKey, pieces: subjects.map(s => s.id), reasons, message, ...(extra && extra.detail ? { detail: extra.detail } : {}),
    });
  }
  // A result's class: the house's `class` for the rule, or else the kind's, unless the kind says this one
  // result is (or isn't) physically impossible (two pieces overlapping when one is open floor; a piece
  // standing under a cabinet it's taller than).
  function classOf(rule, extra) {
    if (rule.class) return rule.class;
    const cls = RULE_CLASS[rule.kind];
    if (!extra || extra.physical == null) return cls;
    return extra.physical ? 'physical' : cls === 'physical' ? 'fit' : cls;
  }
  // In a record of the house as it stands (`mode: "as-is"`), a physical conflict is a trace error, and
  // every other result is a finding: where the house falls short of the rules, not something to fix.
  function asIs(results) {
    for (const r of results) {
      if (r.severity === 'note') continue;
      if (r.class === 'physical') {
        r.severity = 'conflict'; r.traceError = true;
        r.message = `${r.message} (${TRACE_ERROR})`;
        for (const id of Object.keys(r.reasons)) r.reasons[id] = `${r.reasons[id]} (trace error)`;
      } else { r.was = r.severity; r.severity = 'finding'; }
    }
  }
  const fill = (template, vars) => template.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? vars[k] : m));

  // Evaluate an option. Options: { toggles, state }, where state is the option's moved pieces.
  // Every table's chairs. A table with a seat count uses that many open positions and leaves the rest
  // spare; an open position also needs head room to stand up in and has to stay out of a counter seat's
  // floor while both are in use.
  function placeChairs(ctx) {
    const up = ctx.model.unit.standUp;
    const low = lowOverheads(ctx);
    const counters = counterSeatZones(ctx);
    for (const p of ctx.list) {
      const seats = seatsOf(p);
      const list = chairsFor(p).map(ch => {
        const why = [];
        if (ctx.obstacles.some(w => overlap(ch, w))) why.push('a wall');
        if (ctx.swings.some(w => overlap(ch, w))) why.push('a door swing');
        const q = ctx.list.find(o => o.id !== ch.table && overlap(ch, rectOf(o)));
        if (q) why.push(q.spec.label);
        if (seats != null) {
          const hit = low.find(o => overlap(chairBand(ch, up), o.rect));
          if (hit) why.push(hit.counter ? `the ${hit.label}` : 'a low overhead');
          for (const z of counters) if (!apart(ctx.model, p, z.seat) && overlap(ch, z.rect)) why.push(`the ${z.seat.spec.label}'s seat`);
        }
        return { ...ch, why: [...new Set(why)].join(', ') };
      });
      if (seats == null) { for (const ch of list) ctx.chairs.push({ ...ch, bad: !!ch.why }); continue; }
      const open = list.filter(ch => !ch.why).slice(0, seats);
      for (const ch of list) ctx.chairs.push({ ...ch, bad: false, spare: !open.includes(ch) });
      if (open.length < seats) ctx.short.push({ table: p.id, seats, open: open.length, blocked: list.filter(ch => ch.why) });
    }
  }
  // Two pieces whose activities never happen at the same time (an empty list counts as any time).
  function apart(model, p, q) {
    return !!(p.activities.length && q.activities.length && !p.activities.some(a => q.activities.some(b => together(model, a, b))));
  }
  // The counters a counter-seats rule seats people at: pieces with `counter`, plus the floor's built-in ones
  // unless the rule picks counters by tag.
  function countersFor(ctx, rule) {
    return ctx.list.filter(p => (rule.counters ? selects(p, rule.counters) : true) && p.spec.counter)
      .concat(rule.counters ? [] : ctx.floor.counters || []);
  }
  // The floor each counter seat needs, under every counter-seats rule.
  function counterSeatZones(ctx) {
    const out = [];
    for (const rule of ctx.model.rules) {
      if (rule.kind !== 'counter-seats') continue;
      const counters = countersFor(ctx, rule);
      for (const s of ctx.list.filter(p => (rule.pieces ? selects(p, rule.pieces) : true) && p.spec.seat === 'counter')) {
        const at = counterFor(s, counters, rule.reach != null ? rule.reach : 4);
        if (at) out.push({ seat: s, rect: seatedZone(ctx, rule, s, at) });
      }
    }
    return out;
  }

  function evaluate(model, optionId, opts) {
    opts = opts || {};
    const toggles = toggleState(model, opts.toggles);
    const option = model.options[optionId];
    if (!option) throw new Error(`unknown option "${optionId}"`);
    const all = opts.pieces || pieces(model, optionId, { toggles, state: opts.state });
    const every = pieces(model, optionId, { toggles, state: opts.state, everything: true });
    // The placer evaluates in plan mode even on a record, so it never places a piece where a rule says no.
    const mode = opts.mode || option.mode;
    const out = { option: optionId, title: option.title, mode, toggles, pass: true, results: [], floors: {} };
    for (const fk of opts.floors || model.floorOrder) {
      const ctx = makeCtx(model, option, fk, all, every, toggles, opts.allOptions);
      // Facing comes first: what each piece faces feeds the screen and outlet rules.
      for (const p of ctx.list) for (const rule of model.rules) if (rule.kind === 'faces' && selects(p, rule.pieces)) faces(ctx, rule, p);
      placeChairs(ctx);
      for (const rule of model.rules) if (rule.kind === 'walkway') walkwayRects(ctx, rule);
      for (const rule of model.rules) if (rule.kind !== 'faces') RULES[rule.kind](ctx, rule);
      // Pieces marked `hidesWall` stood against a wall nobody could see, so the notes say nothing about it.
      for (const p of ctx.list) {
        if (!p.placement.hidesWall) continue;
        ctx.results.push({ severity: 'note', rule: 'hidden-wall', kind: 'hidden-wall', floor: fk, pieces: [p.id], reasons: { [p.id]: 'the wall behind it wasn\'t seen' },
          message: `${p.label}: wall not seen behind it, so an outlet or other fixture there may be missing from the notes` });
      }
      if (mode === 'as-is') asIs(ctx.results);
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
        const r = rectOf(p);
        if (ctx.obstacles.some(w => overlap(r, w))) emit(ctx, rule, [p], rule.reason || 'hits a wall or fixture');
        // A step or sunken edge: people walk over it, but nothing may stand across it.
        const inner = { x: r.x + 0.5, y: r.y + 0.5, w: r.w - 1, h: r.h - 1 };
        const step = ctx.floor.levels.find(l => segmentHitsRect(l.a, l.b, inner));
        if (step) emit(ctx, rule, [p], rule.reason || `straddles ${step.label ? 'the ' + step.label : 'a level change'}`);
      }
    },
    'door-swings-clear'(ctx, rule) {
      for (const p of ctx.select(rule.pieces, rule.except)) {
        if (ctx.swings.some(w => overlap(rectOf(p), w))) emit(ctx, rule, [p], rule.reason || 'blocks a door swing');
        // Where the open leaf rests along the wall, only something under doorstop height may stand.
        const low = rule.doorstop != null ? rule.doorstop : ctx.model.unit.doorstop;
        if (rule.rests !== false && !p.spec.zone && !(p.height != null && p.height <= low)
          && ctx.floor.rests.some(w => overlap(rectOf(p), w))) emit(ctx, rule, [p], rule.reason || 'stands where a door rests open against the wall');
      }
    },
    'door-approach'(ctx, rule) {
      const depth = rule.depth != null ? rule.depth : 36;
      for (const d of ctx.floor.doors) {
        if (d.kind === 'overhead' || (rule.doors && !rule.doors.includes(d.id))) continue;
        const zones = approachRects(ctx.floor, d, depth);
        // Open floor zones are walkable, so they don't block a doorway.
        for (const p of ctx.select(rule.pieces, rule.except)) {
          if (!p.spec.zone && zones.some(z => overlap(rectOf(p), z))) emit(ctx, rule, [p], rule.reason || `blocks the way through ${d.label ? 'the ' + d.label : 'a door'} (${d.id})`);
        }
      }
    },
    'not-in-front-of-window'(ctx, rule) {
      const depth = rule.depth != null ? rule.depth : ctx.model.unit.window;
      // A glass slider is glazing too, unless the rule says `sliders: false`.
      const wins = windowRects(ctx.floor, depth).concat(rule.sliders === false ? [] : ctx.floor.doors.filter(d => d.kind === 'slider').map(d => bandOf(d.a, d.b, -depth, depth)));
      // Open floor zones aren't furniture, so they may sit in front of a window. So may a piece marked
      // `allowUnderWindow` (in the catalog or the placement) or one the rule's `allowUnderWindow` selects.
      for (const p of ctx.select(rule.pieces, rule.except)) {
        if (p.spec.zone || p.spec.allowUnderWindow || p.placement.allowUnderWindow || has(p, rule.allowUnderWindow)) continue;
        if (wins.some(w => overlap(rectOf(p), w))) emit(ctx, rule, [p], rule.reason || 'in front of a window');
      }
    },
    access(ctx, rule) {
      for (const p of ctx.select(rule.pieces, rule.except)) {
        const z = accessZone(ctx.model, p);
        if (!z) continue;
        if (ctx.obstacles.some(w => overlap(z.rect, w))) emit(ctx, rule, [p], `its ${ctx.len(z.depth)} ${z.name} in front hits a wall`);
        // People, walkways, and open floor may cross it. A movable piece may sit in it when it's pushed aside
        // for this piece's activity (their activities never happen together). Furniture bodies may not.
        for (const q of ctx.list) {
          if (q === p || q.spec.zone || q.spec.mounted || has(q, rule.ignore) || fitsUnder(q, p)) continue;
          if (isMovable(q) && neverTogether(ctx.model, p, q)) continue;
          if (overlap(z.rect, rectOf(q))) emit(ctx, rule, [q, p], null, {
            reasons: { [q.id]: `blocks the ${z.name} in front of the ${p.spec.label}`, [p.id]: `${z.name} blocked by ${q.spec.label}` },
            message: `${q.label} blocks the ${ctx.len(z.depth)} ${z.name} in front of the ${p.label}` });
        }
      }
    },
    'bedroom-has-window'(ctx, rule) {
      const uses = rule.uses || ['bedroom'];
      for (const room of ctx.floor.rooms) {
        if (!uses.includes(ctx.useOf(room)) || windowsOf(ctx.floor, room).length) continue;
        const name = room.name || room.id;
        emit(ctx, rule, [], null, { message: rule.reason ? fill(rule.reason, { room: name }) : `${name} (${room.id}): no window traced; a bedroom needs an egress window, so one is probably missing` });
      }
    },
    'no-overlap'(ctx, rule) {
      const list = ctx.select(rule.pieces, rule.except);
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        if (a.share && a.share === b.share) continue; // used at different times
        // Open floor may share space with open floor, or with a piece that gets pushed aside, when their
        // activities never happen together.
        if ((a.spec.zone || b.spec.zone) && (a.spec.zone || isMovable(a)) && (b.spec.zone || isMovable(b)) && neverTogether(ctx.model, a, b)) continue;
        if (fitsUnder(a, b) || fitsUnder(b, a)) continue;
        if (overlap(rectOf(a), rectOf(b))) {
          // Open floor isn't solid: furniture on a play rug or a workout mat is a fit problem, not an impossible one.
          emit(ctx, rule, [a, b], null, { reasons: { [a.id]: 'overlaps ' + b.spec.label, [b.id]: 'overlaps ' + a.spec.label }, message: `${a.label} overlaps ${b.label}`, physical: !a.spec.zone && !b.spec.zone });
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
            if (q === p || has(q, rule.ignore) || has(q, c.allowOverlap) || fitsUnder(q, p)) continue;
            if (q.spec.zone && neverTogether(ctx.model, p, q)) continue;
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
      for (const p of ctx.select(rule.pieces, rule.except)) {
        const r = rectOf(p);
        if (rule.grilles) {
          // Open floor isn't furniture, and a mounted piece hangs above a low grille, so neither blocks one.
          if (p.spec.zone || p.spec.mounted) continue;
          const depth = rule.depth != null ? rule.depth : ctx.model.unit.grille;
          if (ctx.floor.grilles.some(g => overlap(r, grilleStrip(g, depth)))) emit(ctx, rule, [p], rule.reason || 'blocks a low return grille');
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
        // A wall nobody saw (behind a piece that hides it) may have an outlet the notes couldn't record.
        const hidden = ctx.list.filter(q => q !== p && q.placement.hidesWall && ctx.roomOf(q) === room).map(q => q.label);
        const unseen = hidden.length ? ` (the wall behind the ${hidden.join(' and the ')} wasn't seen)` : '';
        emit(ctx, rule, [p], reason, { detail, message: `${p.label}: ${base} ${where}; ${none}${unseen}`.replace(/\s+;/, ';') });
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
    reachable(ctx, rule) {
      if (rule.floor && rule.floor !== ctx.floorKey) return;
      const W = rule.width != null ? rule.width : 28;
      const area = rule.area ? { x0: rule.area[0], y0: rule.area[1], x1: rule.area[2], y1: rule.area[3] } : ctx.floor.bounds;
      const inArea = r => r.x < area.x1 && r.x + r.w > area.x0 && r.y < area.y1 && r.y + r.h > area.y0;
      const movable = ctx.list.filter(p => !p.spec.zone && !has(p, rule.ignore) && inArea(rectOf(p)));
      const fixed = ctx.obstacles.concat(lowOverheads(ctx).map(o => o.rect)).filter(inArea);
      const from = rule.from.at;
      const missing = blockers => rule.to.filter(t => !pathExists(area, W, rule.step || 3, fixed.concat(blockers.map(rectOf)), from, t.at));
      const lost = missing(movable);
      if (!lost.length) return;
      const len = ctx.len(W);
      for (const t of lost) {
        // Blame the pieces whose removal alone opens the path; if none does, blame the walls.
        const blame = movable.filter(p => !missing(movable.filter(q => q !== p)).includes(t));
        const what = rule.reason || `blocks the ${len} path from ${rule.from.name || 'the start'} to ${t.name || 'its goal'}`;
        if (blame.length) for (const p of blame) emit(ctx, rule, [p], what);
        else emit(ctx, rule, [], null, { message: `No ${len} path from ${rule.from.name || 'the start'} to ${t.name || 'its goal'}` });
      }
    },
    routes(ctx, rule) {
      const W = rule.width != null ? rule.width : ctx.model.unit.path, step = rule.step || 3;
      const low = lowOverheads(ctx).map(o => o.rect);
      for (const room of ctx.floor.rooms) {
        if (rule.rooms && !rule.rooms.includes(room.id)) continue;
        if (rule.uses && !rule.uses.includes(ctx.useOf(room))) continue;
        const entry = entryDoor(ctx.floor, room);
        if (!entry || entry.kind === 'overhead') continue;
        const inside = (x, y) => pointInPoly(room.poly, x, y);
        const b = boundsOf(room.poly), area = { x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 };
        const mine = ctx.list.filter(p => ctx.roomOf(p) === room);
        const movable = mine.filter(p => !p.spec.zone && !has(p, rule.ignore));
        const goals = routeGoals(ctx, rule, room, entry, mine, W);
        if (!goals.length) continue;
        const start = doorInside(entry, room, W / 2 + 2);
        const fixed = ctx.obstacles.concat(low).filter(r => overlap(r, { x: area.x0, y: area.y0, w: area.x1 - area.x0, h: area.y1 - area.y0 }, 0));
        // A table stands with its chairs around it, except the spots it leaves empty.
        const shape = p => [rectOf(p), ...ctx.chairs.filter(ch => ch.table === p.id && !ch.spare)];
        const walk = blockers => walkFrom(area, W, step, fixed.concat(blockers.flatMap(shape)), start, inside);
        // The walk has to come within `reach` of a goal (its width by default): the last step into a bed
        // side or a drawer front is that piece's own clearance rule's job.
        const near = rule.reach != null ? rule.reach : W;
        const reachesGoal = (reach, g) => g.points.some(pt => reach(pt, near));
        const all = walk(movable);
        const lost = goals.filter(g => !reachesGoal(all, g));
        if (!lost.length) continue;
        const len = ctx.len(W), from = entry.label ? `the ${entry.label}` : `the door (${entry.id})`;
        for (const g of lost) {
          const blame = movable.filter(p => !g.of.includes(p) && reachesGoal(walk(movable.filter(q => q !== p)), g));
          const what = `blocks the ${len} way from ${from} to ${g.name}`;
          if (blame.length) for (const p of blame) emit(ctx, rule, [p], what);
          else emit(ctx, rule, g.of.slice(0, 1), `no ${len} way from ${from} to ${g.name}`);
        }
      }
    },
    'visible-from-door'(ctx, rule) {
      for (const p of ctx.select(rule.pieces, rule.except)) {
        const room = ctx.roomOf(p);
        if (!room || ((rule.rooms || rule.uses) && !roomMatches(ctx, rule, room))) continue;
        const door = rule.door ? ctx.floor.doors.find(d => d.id === rule.door) : entryDoor(ctx.floor, room);
        if (!door) continue;
        const v = visibleFraction(ctx.floor, room, door, rectOf(p)), pct = Math.round(v * 100);
        if (rule.min != null && v < rule.min) emit(ctx, rule, [p], rule.reason || `only ${pct}% visible from the door (wants at least ${Math.round(rule.min * 100)}%)`);
        if (rule.max != null && v > rule.max) emit(ctx, rule, [p], rule.reason || `${pct}% visible from the door (wants at most ${Math.round(rule.max * 100)}%)`);
      }
    },
    overheads(ctx, rule) {
      const clear = rule.headClear != null ? rule.headClear : ctx.model.headClear;
      const heads = ctx.floor.overheads.map(o => ({ rect: o.rect, bottom: o.bottom, label: o.label || 'overhead cabinet', counter: !!o.counter }))
        .concat(ctx.list.filter(p => p.spec.mounted).map(p => ({ rect: rectOf(p), bottom: p.spec.mounted.bottom, label: p.label, piece: p, counter: !!p.spec.counter })));
      const hgt = n => fmtHeight(n, ctx.model.units);
      const at = h => `the ${h.label} (bottom at ${hgt(h.bottom)})`;
      const zones = headZones(ctx, rule);
      for (const h of heads) {
        // Nothing stands under an overhead unless it's lower than the overhead's bottom.
        for (const p of ctx.select(rule.pieces, rule.except)) {
          if (p === h.piece || p.spec.zone || p.spec.mounted || !overlap(rectOf(p), h.rect)) continue;
          if (p.height == null) emit(ctx, rule, [p], `under ${at(h)}, and its height isn't known`);
          else if (p.height >= h.bottom) emit(ctx, rule, [p], `${hgt(p.height)} tall, under ${at(h)}`, { physical: true });
        }
        if (h.bottom >= clear) continue;
        // Where people stand up, walk, or work out, an overhead lower than headClear is a head strike.
        for (const z of zones) {
          if (z.owner === h.piece || !overlap(z.rect, h.rect)) continue;
          // A counter top is no head strike; what it stops is standing up or pushing a chair back under it.
          const why = h.counter ? 'too low to stand up or push a chair back under' : `below ${hgt(clear)} head room`;
          emit(ctx, rule, z.owner ? [z.owner] : [], `${z.what} is under ${at(h)}, ${why}`);
        }
      }
    },
    'counter-seats'(ctx, rule) {
      const knee = rule.kneeOverhang != null ? rule.kneeOverhang : ctx.model.kneeOverhang;
      const counters = countersFor(ctx, rule);
      for (const s of ctx.list.filter(p => (rule.pieces ? selects(p, rule.pieces) : true) && p.spec.seat === 'counter')) {
        const at = counterFor(s, counters, rule.reach != null ? rule.reach : 4);
        if (!at) { emit(ctx, rule, [s], 'not pulled up to a counter edge'); continue; }
        const o = at.c.spec.counter.overhang || 0;
        if (o < knee) emit(ctx, rule, [s], `needs a ${ctx.len(knee)} overhang for knees; the ${at.c.label} has ${ctx.len(o)}`);
        const z = seatedZone(ctx, rule, s, at);
        const why = [];
        if (ctx.obstacles.some(w => overlap(z, w))) why.push('a wall');
        if (ctx.swings.some(w => overlap(z, w))) why.push('a door swing');
        for (const q of ctx.list) {
          if (q === s || q === at.c || q.spec.zone || q.spec.mounted || q.spec.seat === 'counter') continue;
          if (overlap(z, rectOf(q))) why.push(q.label);
        }
        // Chairs at a table used at the same time (an empty activity list counts as any time).
        for (const ch of ctx.chairs) {
          const t = ctx.list.find(p => p.id === ch.table);
          if (!ch.spare && !(t && apart(ctx.model, t, s)) && overlap(z, ch)) why.push(`a chair at the ${t ? t.label : 'table'}`);
        }
        if (why.length) emit(ctx, rule, [s], `needs ${ctx.len(rule.seated != null ? rule.seated : 36)} clear behind the counter edge (${[...new Set(why)].join(', ')})`);
      }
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
      for (const s of ctx.short) {
        const t = ctx.list.find(p => p.id === s.table);
        if (!selects(t, rule.pieces)) continue;
        const why = [...new Set(s.blocked.map(ch => `${ch.side}: ${ch.why}`))].join('; ');
        emit(ctx, rule, [t], `room for ${s.open} of ${s.seats} chairs (${why})`);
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

  // Whether a person `width` wide can walk from `a` to `b` inside `area` without touching any rect in
  // `blocked`: a search over a grid of `step` cells, each free when a width-wide square centered on it is clear.
  // Overheads lower than head room (a counter's overhang among them): places nobody can walk under.
  function lowOverheads(ctx) {
    const clear = ctx.model.headClear;
    return ctx.floor.overheads.filter(o => o.bottom < clear);
  }
  // A piece that hangs above the floor (`mounted`) with another piece short enough to fit under it.
  function fitsUnder(top, p) {
    return !!(top.spec.mounted && !p.spec.mounted && p.height != null && p.height < top.spec.mounted.bottom);
  }
  function isSeat(p) { return p.tags.has('seat') || !!p.spec.seat; }
  function isMovable(p) { return !!(p.spec.movable || p.placement.movable); }
  // Where people stand up, walk, or move: seats and the room to stand up in front of them, chairs at
  // tables and the room behind them, walkway bands, open floor zones, clearance zones, and anything
  // stood on (a treadmill deck).
  function headZones(ctx, rule) {
    const up = rule.standUp != null ? rule.standUp : ctx.model.unit.standUp, out = [];
    for (const p of ctx.list) {
      if (p.spec.mounted) continue;
      if (isSeat(p) && p.spec.seat !== 'counter' && (!rule.seats || selects(p, rule.seats))) out.push({ owner: p, rect: edgeBand(rectOf(p), facing(p), up, 0), what: `the room to stand up from the ${p.spec.label}` }, { owner: p, rect: rectOf(p), what: `the ${p.spec.label}` });
      if (p.spec.zone && (!rule.zones || selects(p, rule.zones))) out.push({ owner: p, rect: rectOf(p), what: `the ${p.spec.label}` });
      if (has(p, rule.standOn)) out.push({ owner: p, rect: rectOf(p), what: `the ${p.spec.label}` });
      // Zero-width side zones only test that a piece's sides are clear of walls; nobody stands in them.
      for (const z of clearanceZones(p)) if (z.w >= 1 && z.h >= 1) out.push({ owner: p, rect: z, what: `the ${p.spec.clear.name || 'clearance'}` });
    }
    for (const ch of ctx.chairs) {
      if (ch.spare) continue;
      out.push({ owner: ctx.list.find(p => p.id === ch.table), rect: chairBand(ch, up), what: `the chair on the ${ch.side}` });
    }
    for (const w of ctx.walkways) out.push({ owner: ctx.list.find(p => p.id === w.piece), rect: w.rect, what: `the ${ctx.len(w.width)} walkway` });
    return out;
  }
  // The counter whose front edge a counter seat is pulled up to: within `reach` of the edge, along it.
  function counterFor(s, counters, reach) {
    const r = rectOf(s);
    for (const c of counters) {
      const t = c.t || frontInfo(c), edge = t.face;
      const gap = dot([edge[0] - center(r)[0], edge[1] - center(r)[1]], t.f);
      const half = dot([r.w / 2, r.h / 2], [Math.abs(t.f[0]), Math.abs(t.f[1])]);
      // The seat's near side is at most `reach` past the edge, and it may tuck partly under the top.
      const out = -gap - half;
      if (out > reach || -gap < -half) continue;
      if (offCenter(t, r) > t.half) continue;
      return { c, t };
    }
    return null;
  }
  // The floor a counter seat needs: `seated` out from the counter edge, as wide as the seat (or `every`).
  function seatedZone(ctx, rule, s, at) {
    const depth = rule.seated != null ? rule.seated : 36, r = rectOf(s), f = at.t.f;
    const width = Math.max(rule.every || 24, Math.abs(f[0]) ? r.h : r.w);
    const c = center(r), along = [Math.abs(f[1]), Math.abs(f[0])];
    const e = at.t.face, mid = [e[0] * Math.abs(f[0]) + c[0] * along[0], e[1] * Math.abs(f[1]) + c[1] * along[1]];
    const far = [mid[0] + f[0] * depth, mid[1] + f[1] * depth];
    const x0 = Math.min(mid[0], far[0]) - along[0] * width / 2, y0 = Math.min(mid[1], far[1]) - along[1] * width / 2;
    return { x: x0, y: y0, w: Math.abs(far[0] - mid[0]) + along[0] * width, h: Math.abs(far[1] - mid[1]) + along[1] * width };
  }
  // A point `k` inside a room from a door's midpoint.
  function doorInside(door, room, k) {
    const m = [(door.a[0] + door.b[0]) / 2, (door.a[1] + door.b[1]) / 2];
    let n = lineNormal(door.a, door.b);
    if (!pointInPoly(room.poly, m[0] + n[0] * 6, m[1] + n[1] * 6)) n = [-n[0], -n[1]];
    return [m[0] + n[0] * k, m[1] + n[1] * k];
  }
  // What a room's routes must reach: its other doors, each seat's front, each bed's long sides, and a side
  // of each table. A goal with several points is reached when any of them is.
  function routeGoals(ctx, rule, room, entry, mine, W) {
    const out = [], out12 = 12;
    for (const d of doorsOf(ctx.floor, room)) {
      if (d === entry || d.kind === 'overhead') continue;
      out.push({ name: d.label ? `the ${d.label}` : `the door (${d.id})`, points: [doorInside(d, room, W / 2 + 2)], of: [] });
    }
    for (const p of mine) {
      if (has(p, rule.ignore)) continue;
      const r = rectOf(p), c = center(r);
      if (selects(p, rule.beds || { tags: ['bed'] })) {
        const z = sideZones(p, W / 2, 0);
        // Anywhere along a side will do: its middle and both ends.
        const along = q => (q.w > q.h ? [[q.x + 6, q.y + q.h / 2], [q.x + q.w / 2, q.y + q.h / 2], [q.x + q.w - 6, q.y + q.h / 2]]
          : [[q.x + q.w / 2, q.y + 6], [q.x + q.w / 2, q.y + q.h / 2], [q.x + q.w / 2, q.y + q.h - 6]]);
        z.sides.forEach((q, i) => out.push({ name: `the ${p.spec.label}'s ${i ? 'second' : 'first'} side`, points: along(q), of: [p] }));
      } else if (p.spec.chairs) {
        const pts = [[c[0], r.y - out12], [c[0], r.y + r.h + out12], [r.x - out12, c[1]], [r.x + r.w + out12, c[1]]];
        out.push({ name: `the ${p.spec.label}`, points: pts, of: [p] });
      } else if (accessZone(ctx.model, p)) {
        out.push({ name: `the front of the ${p.spec.label}`, points: [center(accessZone(ctx.model, p).rect)], of: [p] });
      } else if (isSeat(p) && (!rule.seats || selects(p, rule.seats))) {
        // In front of the seat, or just past either end of its front (people step in around a coffee table).
        // A counter stool faces the counter, so people come to it from behind.
        const f = p.spec.seat === 'counter' ? facing(p).map(v => -v) : facing(p), d = (Math.abs(f[0]) ? r.w : r.h) / 2 + out12, side = (Math.abs(f[0]) ? r.h : r.w) / 2 + out12, perp = [-f[1], f[0]];
        const front = [c[0] + f[0] * d, c[1] + f[1] * d], edge = [c[0] + f[0] * (d - out12), c[1] + f[1] * (d - out12)];
        out.push({ name: `the ${p.spec.label}`, points: [front, [edge[0] + perp[0] * side, edge[1] + perp[1] * side], [edge[0] - perp[0] * side, edge[1] - perp[1] * side]], of: [p] });
      }
    }
    return out;
  }

  // Walking from `start` inside `area` for someone `width` wide, around the `blocked` rects, on a grid of
  // `step` cells; with `inside`, only cells whose centers it accepts. Returns a test for whether a point is
  // reached (each point snaps to the nearest open cell within half a width), or one that always says no.
  function walkFrom(area, width, step, blocked, start, inside) {
    const nx = Math.max(1, Math.ceil((area.x1 - area.x0) / step)), ny = Math.max(1, Math.ceil((area.y1 - area.y0) / step));
    const half = width / 2;
    const free = new Int8Array(nx * ny).fill(-1);
    const isFree = (i, j) => {
      const k = j * nx + i;
      if (free[k] < 0) {
        const cx = area.x0 + (i + 0.5) * step, cy = area.y0 + (j + 0.5) * step;
        const sq = { x: cx - half, y: cy - half, w: width, h: width };
        free[k] = (inside && !inside(cx, cy)) || blocked.some(r => overlap(sq, r, 0.01)) ? 0 : 1;
      }
      return free[k] === 1;
    };
    const cell = p => [Math.min(nx - 1, Math.max(0, Math.floor((p[0] - area.x0) / step))), Math.min(ny - 1, Math.max(0, Math.floor((p[1] - area.y0) / step)))];
    const near = (p, radius) => {
      const [ci, cj] = cell(p), r = Math.ceil((radius != null ? radius : half) / step);
      let best = null;
      for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
        const i = ci + di, j = cj + dj;
        if (i < 0 || j < 0 || i >= nx || j >= ny || !isFree(i, j)) continue;
        const d = di * di + dj * dj;
        if (!best || d < best[2]) best = [i, j, d];
      }
      return best;
    };
    // The start may sit tight in a doorway: take the nearest open cell within half a width and two cells.
    const s = near(start, half + 2 * step);
    if (!s) return () => false;
    const seen = new Uint8Array(nx * ny), queue = [s[1] * nx + s[0]];
    seen[queue[0]] = 1;
    for (let q = 0; q < queue.length; q++) {
      const k = queue[q], i = k % nx, j = (k - i) / nx;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ni = i + di, nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= nx || nj >= ny) continue;
        const nk = nj * nx + ni;
        if (seen[nk] || !isFree(ni, nj)) continue;
        seen[nk] = 1;
        queue.push(nk);
      }
    }
    // A point counts as reached when the walk comes within `radius` of it (half a width by default).
    return (p, radius) => {
      const [ci, cj] = cell(p), r = Math.ceil((radius != null ? radius : half) / step);
      for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
        const i = ci + di, j = cj + dj;
        if (i >= 0 && j >= 0 && i < nx && j < ny && seen[j * nx + i] && (di * di + dj * dj) * step * step <= (radius != null ? radius : half) ** 2 + step * step) return true;
      }
      return false;
    };
  }
  function pathExists(area, width, step, blocked, a, b) { return walkFrom(area, width, step, blocked, a)(b); }

  // ---------------------------------------------------------------------------
  // Sight lines from a doorway
  // ---------------------------------------------------------------------------
  // How much of a footprint can be seen from outside a room's doorway, as someone in the next room or hall
  // sees it with the door open. Sight lines run from points across the opening, 12, 30, and 48 in out from
  // the doorway, to sample points on the footprint, and walls and the open door leaves block them. The
  // fraction is the share of sample points any of those eyes can see. An outside door (nothing but outdoors
  // beyond it) looks from just inside the threshold instead.
  function doorEyes(floor, room, door) {
    const m = [(door.a[0] + door.b[0]) / 2, (door.a[1] + door.b[1]) / 2];
    let n = lineNormal(door.a, door.b);
    if (!pointInPoly(room.poly, m[0] + n[0] * 6, m[1] + n[1] * 6)) n = [-n[0], -n[1]];
    const along = t => [door.a[0] + (door.b[0] - door.a[0]) * t, door.a[1] + (door.b[1] - door.a[1]) * t];
    const at = (t, depth) => { const p = along(t); return [p[0] + n[0] * depth, p[1] + n[1] * depth]; };
    let eyes = [];
    for (const depth of [-12, -30, -48]) for (const t of [0.1, 0.5, 0.9]) eyes.push(at(t, depth));
    eyes = eyes.filter(e => roomAt(floor, e[0], e[1]) && !floor.wallRects.some(w => overlap({ x: e[0], y: e[1], w: 0.01, h: 0.01 }, w, 0)));
    if (!eyes.length) eyes = [0.1, 0.5, 0.9].map(t => at(t, 6));
    return { eyes, n };
  }
  function doorLeaves(door, n) {
    if (!swings(door)) return [];
    const len = Math.hypot(door.b[0] - door.a[0], door.b[1] - door.a[1]);
    const hinges = door.kind === 'double' ? [[door.a, len / 2], [door.b, len / 2]] : [[door.a, len]];
    // Open, a leaf stands square to the wall at its hinge, on the side it swings to.
    const n0 = lineNormal(door.a, door.b), s = door.swing > 0 ? 1 : -1, dir = [n0[0] * s, n0[1] * s];
    return hinges.map(([h, l]) => {
      const e = [h[0] + dir[0] * l, h[1] + dir[1] * l], r = rectAround([h, e]);
      return { x: r.x - 1, y: r.y - 1, w: r.w + 2, h: r.h + 2 };
    });
  }
  function visibleFraction(floor, room, door, r) {
    const { eyes, n } = doorEyes(floor, room, door);
    const blockers = floor.wallRects.map(w => ({ x: w.x + 0.05, y: w.y + 0.05, w: w.w - 0.1, h: w.h - 0.1 })).concat(doorLeaves(door, n));
    const nx = Math.max(3, Math.ceil(r.w / 6)), ny = Math.max(3, Math.ceil(r.h / 6));
    let seen = 0;
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      const pt = [r.x + (i + 0.5) * r.w / nx, r.y + (j + 0.5) * r.h / ny];
      if (eyes.some(e => !blockers.some(w => segmentHitsRect(e, pt, w)))) seen++;
    }
    return seen / (nx * ny);
  }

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
    DOOR_KINDS, PLUMBING, FIXTURE_STYLES, RULE_CLASS, lineNormal, footprint, hiddenWall, foldRects, approachRects, clipToRoom, clearanceZones, accessZone, leavesOf, restRects, openFootprint, chairsFor, sideZones, swingRects, windowRects, grilleStrip, fanCircles, roomAt, roomById,
    doorsOf, entryDoor, swings, nearestOutlet, freeDistance, selects, has, jackMatches, jackNoun, normRot, turn,
    overlap, rectGap, center, corners, pointInPoly, segmentHitsRect, pathExists, walkFrom, edgeBand, boundsOf, compass, wallName,
    visibleFraction, windowsOf, overheadRect, together, neverTogether, counterFor, seatedZone, isSeat,
    fmtLen, fmtDist, fmtHeight, round1, article, RULES,
  };
}));
