'use strict';
// The placer: searches positions and turns for one or more pieces, keeps only layouts that add no conflict
// under any rule, and ranks them by preferences. Several pieces are placed one at a time with a beam search.
const F = require('./engine.js');

const PREFERENCES = ['far-from-door', 'hidden-from-door', 'near-outlet', 'against-wall'];

function conflictKey(r) { return `${r.rule}|${r.pieces.join(',')}|${r.message}`; }

function findRoom(model, id) {
  for (const fk of model.floorOrder) {
    const room = model.floors[fk].rooms.find(r => r.id === id);
    if (room) return { floor: fk, room };
  }
  return null;
}

// Grid positions plus positions flush against each wall or fixture, for one turn of a piece in a room.
function candidates(model, floor, room, w, h, step, extra) {
  const b = F.boundsOf(room.poly);
  const near = floor.obstacles.filter(o => o.x < b.x1 + 12 && o.x + o.w > b.x0 - 12 && o.y < b.y1 + 12 && o.y + o.h > b.y0 - 12);
  const axis = (lo, hi, size, edges) => {
    const out = new Set();
    for (let v = lo; v <= hi - size + 1e-9; v += step) out.add(Math.round(v * 100) / 100);
    for (const e of edges) for (const v of [e[0], e[1] - size]) if (v >= lo - 1 && v <= hi - size + 1) out.add(Math.round(v * 100) / 100);
    for (const v of extra) out.add(v);
    return [...out];
  };
  const xs = axis(b.x0, b.x1, w, near.map(o => [o.x + o.w, o.x]));
  const ys = axis(b.y0, b.y1, h, near.map(o => [o.y + o.h, o.y]));
  const out = [];
  for (const x of xs) for (const y of ys) out.push({ x, y });
  return out;
}

function insideRoom(room, r) {
  const k = 0.5;
  const pts = [[r.x + k, r.y + k], [r.x + r.w - k, r.y + k], [r.x + k, r.y + r.h - k], [r.x + r.w - k, r.y + r.h - k], [r.x + r.w / 2, r.y + r.h / 2]];
  return pts.every(p => F.pointInPoly(room.poly, p[0], p[1]));
}

function moved(model, p, c, toggles) {
  const [w, h] = F.dims(model, p.type, c.rot, toggles);
  return { ...p, rot: c.rot, cx: c.x + w / 2, cy: c.y + h / 2, w, h };
}

// Cheap checks on the moving piece alone, using only the rules that cover it.
function quickOk(model, floor, p, others, rules) {
  const r = F.rectOf(p);
  const covered = kind => rules.some(rule => rule.kind === kind && F.selects(p, rule.pieces) && !F.has(p, rule.except));
  if (covered('inside-walls') && floor.obstacles.some(o => F.overlap(r, o))) return false;
  if (covered('door-swings-clear') && floor.swings.some(o => F.overlap(r, o))) return false;
  const overlapRules = rules.filter(rule => rule.kind === 'no-overlap');
  for (const q of others) {
    if (p.share && q.share === p.share) continue;
    if (!F.overlap(r, F.rectOf(q))) continue;
    if (overlapRules.some(rule => F.selects(p, rule.pieces) && !F.has(p, rule.except) && F.selects(q, rule.pieces) && !F.has(q, rule.except))) return false;
  }
  const clearRules = rules.filter(rule => rule.kind === 'clearance' && F.selects(p, rule.pieces) && !F.has(p, rule.except));
  if (clearRules.length && p.spec.clear) {
    for (const z of F.clearanceZones(p)) {
      if (floor.obstacles.some(o => F.overlap(z, o)) || floor.swings.some(o => F.overlap(z, o))) return false;
      for (const q of others) {
        if (clearRules.some(rule => F.has(q, rule.ignore)) || F.has(q, p.spec.clear.allowOverlap)) continue;
        if (F.overlap(z, F.rectOf(q))) return false;
      }
    }
  }
  return true;
}

// How much of a footprint can be seen from outside a room's doorway, as someone in the next room or hall
// sees it with the door open. Sight lines run from points across the opening, 12, 30, and 48 in out from
// the doorway, to sample points on the footprint, and walls and the open door leaves block them. The
// fraction is the share of sample points any of those eyes can see. An outside door (nothing but outdoors
// beyond it) looks from just inside the threshold instead.
function doorEyes(floor, room, door) {
  const m = [(door.a[0] + door.b[0]) / 2, (door.a[1] + door.b[1]) / 2], horiz = Math.abs(door.b[1] - door.a[1]) < 0.01;
  let n = horiz ? [0, 1] : [1, 0];
  if (!F.pointInPoly(room.poly, m[0] + n[0] * 6, m[1] + n[1] * 6)) n = [-n[0], -n[1]];
  const along = t => [door.a[0] + (door.b[0] - door.a[0]) * t, door.a[1] + (door.b[1] - door.a[1]) * t];
  const at = (t, depth) => { const p = along(t); return [p[0] + n[0] * depth, p[1] + n[1] * depth]; };
  let eyes = [];
  for (const depth of [-12, -30, -48]) for (const t of [0.1, 0.5, 0.9]) eyes.push(at(t, depth));
  eyes = eyes.filter(e => F.roomAt(floor, e[0], e[1]) && !floor.wallRects.some(w => F.overlap({ x: e[0], y: e[1], w: 0.01, h: 0.01 }, w, 0)));
  if (!eyes.length) eyes = [0.1, 0.5, 0.9].map(t => at(t, 6));
  return { eyes, n };
}
function doorLeaves(door, n) {
  if (door.kind === 'overhead' || door.kind === 'opening') return [];
  const len = Math.hypot(door.b[0] - door.a[0], door.b[1] - door.a[1]);
  const hinges = door.kind === 'double' ? [[door.a, len / 2], [door.b, len / 2]] : [[door.a, len]];
  // Open, a leaf stands square to the wall at its hinge, on the side it swings to.
  const horiz = Math.abs(door.b[1] - door.a[1]) < 0.01, s = door.swing > 0 ? 1 : -1;
  const dir = horiz ? [0, s] : [s, 0];
  return hinges.map(([h, l]) => {
    const e = [h[0] + dir[0] * l, h[1] + dir[1] * l];
    return { x: Math.min(h[0], e[0]) - (horiz ? 1 : 0), y: Math.min(h[1], e[1]) - (horiz ? 0 : 1), w: Math.abs(e[0] - h[0]) + (horiz ? 2 : 0), h: Math.abs(e[1] - h[1]) + (horiz ? 0 : 2) };
  });
}
function visibleFraction(floor, room, door, r) {
  const { eyes, n } = doorEyes(floor, room, door);
  const blockers = floor.wallRects.map(w => ({ x: w.x + 0.05, y: w.y + 0.05, w: w.w - 0.1, h: w.h - 0.1 })).concat(doorLeaves(door, n));
  const nx = Math.max(3, Math.ceil(r.w / 6)), ny = Math.max(3, Math.ceil(r.h / 6));
  let seen = 0;
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const pt = [r.x + (i + 0.5) * r.w / nx, r.y + (j + 0.5) * r.h / ny];
    if (eyes.some(e => !blockers.some(w => F.segmentHitsRect(e, pt, w)))) seen++;
  }
  return seen / (nx * ny);
}

function outletKinds(model) {
  const rule = model.rules.find(r => r.kind === 'needs-outlet' && r.outlets && r.outlets.kinds);
  return rule ? rule.outlets.kinds : Object.keys(model.jackKinds).filter(k => /outlet/i.test(k)).concat(['outlet']);
}

function wallGap(floor, r) {
  let best = Infinity;
  for (const w of floor.wallRects) best = Math.min(best, F.rectGap(r, w));
  return best;
}

function prefValues(model, floor, room, door, p, prefer) {
  const r = F.rectOf(p), c = F.center(r), b = F.boundsOf(room.poly), diag = Math.hypot(b.x1 - b.x0, b.y1 - b.y0);
  const out = {};
  for (const pref of prefer) {
    if (pref === 'far-from-door') {
      out[pref] = door ? Math.min(1, Math.hypot(c[0] - (door.a[0] + door.b[0]) / 2, c[1] - (door.a[1] + door.b[1]) / 2) / diag) : 0;
    } else if (pref === 'hidden-from-door') {
      out[pref] = door ? 1 - visibleFraction(floor, room, door, r) : 0;
    } else if (pref === 'near-outlet') {
      const o = F.nearestOutlet(model, p, outletKinds(model));
      out[pref] = o ? 1 - Math.min(o.distance, 144) / 144 : 0;
    } else if (pref === 'against-wall') {
      out[pref] = 1 - Math.min(wallGap(floor, r), 48) / 48;
    }
  }
  return out;
}
const weightOf = i => 1 / Math.pow(2, i);

// A short plain description: the wall it's along (and how far off it), the corner, which way it faces, and
// the nearest outlet.
function describe(model, p) {
  const r = F.rectOf(p);
  const gaps = {};
  for (const name of Object.keys(F.DIRS)) gaps[name] = F.freeDistance(model, p, F.DIRS[name], [], null);
  const near = Object.keys(gaps).filter(d => gaps[d] <= 18).sort((a, b) => gaps[a] - gaps[b]);
  const long = r.w >= r.h ? ['north', 'south'] : ['east', 'west'];
  // The wall along a long side reads best ("east wall" for a piece running north-south against it).
  const main = near.find(d => long.includes(d)) || near[0];
  const parts = [];
  if (main) parts.push(`${main} wall${gaps[main] > 3 ? ` (${F.fmtDist(gaps[main], model.units)} off it)` : ''}`);
  const ns = ['north', 'south'].filter(d => gaps[d] <= 18).sort((a, b) => gaps[a] - gaps[b])[0];
  const ew = ['east', 'west'].filter(d => gaps[d] <= 18).sort((a, b) => gaps[a] - gaps[b])[0];
  if (ns && ew) parts.push(`${ns}${ew} corner`);
  if (!main) parts.push(`free-standing, ${F.fmtDist(Math.min(...Object.values(gaps)), model.units)} from the nearest wall`);
  parts.push(`facing ${F.compass(F.facing(p))}`);
  const o = F.nearestOutlet(model, p, outletKinds(model));
  if (o) parts.push(`${F.fmtDist(o.distance, model.units)} from an outlet`);
  return parts.join(', ');
}

/**
 * Search for spots for pieces in an option.
 *   opts.pieces: ids to place (a catalog type that isn't in the option is added as a new piece; needs opts.room)
 *   opts.free:   ids that may also move, in their own rooms
 *   opts.room:   room id for opts.pieces (default: each piece's current room)
 *   opts.prefer: preference names, most important first
 *   opts.top, opts.step, opts.beam, opts.toggles, opts.state
 */
function place(model, optionId, opts) {
  opts = opts || {};
  const toggles = F.toggleState(model, opts.toggles);
  const prefer = opts.prefer || [];
  for (const p of prefer) if (!PREFERENCES.includes(p)) throw new Error(`unknown preference "${p}" (use ${PREFERENCES.join(', ')})`);
  const step = opts.step || model.unit.snap;
  const beamWidth = opts.beam || 48;
  const top = opts.top || 5;
  const target = opts.room ? findRoom(model, opts.room) : null;
  if (opts.room && !target) throw new Error(`no room "${opts.room}"`);

  const extraState = [];
  const existing = F.pieces(model, optionId, { toggles, state: opts.state });
  for (const id of opts.pieces) {
    if (existing.some(p => p.id === id)) continue;
    if (!model.catalog[id]) throw new Error(`option ${optionId} has no piece "${id}", and it isn't a catalog type`);
    if (!target) throw new Error(`placing a new "${id}" needs --room`);
    const b = F.boundsOf(target.room.poly);
    extraState.push({ id, type: id, floor: target.floor, rot: 0, cx: (b.x0 + b.x1) / 2, cy: (b.y0 + b.y1) / 2 });
  }
  const base = F.pieces(model, optionId, { toggles, state: (opts.state || []).concat(extraState) });
  const byId = new Map(base.map(p => [p.id, p]));
  for (const id of opts.free || []) if (!byId.has(id)) throw new Error(`option ${optionId} has no piece "${id}" to free`);

  const isNew = new Set(extraState.map(s => s.id));
  const placeIds = opts.pieces.slice();
  const freeIds = (opts.free || []).filter(id => !placeIds.includes(id));
  const area = id => byId.get(id).w * byId.get(id).h;
  const order = [...placeIds.sort((a, b) => area(b) - area(a)), ...freeIds.sort((a, b) => area(b) - area(a))];
  const movingSet = new Set(order);
  const plan = order.map(id => {
    const p = byId.get(id);
    const where = placeIds.includes(id) && target ? target : { floor: p.floor, room: F.roomAt(model.floors[p.floor], ...F.center(F.rectOf(p))) };
    if (!where.room) throw new Error(`piece "${id}" isn't in a room; pass --room`);
    if (where.floor !== p.floor) p.floor = where.floor;
    return { id, p, floor: where.floor, room: where.room, door: F.entryDoor(model.floors[where.floor], where.room), scored: placeIds.includes(id) };
  });
  const floors = [...new Set(plan.map(s => s.floor))];

  // Conflicts already in the option don't count against a spot; the pieces being placed are out of it.
  const baseList = base.filter(p => !isNew.has(p.id));
  const baseEval = F.evaluate(model, optionId, { toggles, pieces: baseList, floors });
  const baseKeys = new Set(baseEval.results.filter(r => r.severity === 'conflict').map(conflictKey));
  const fixed = base.filter(p => !movingSet.has(p.id));

  const diagOf = room => { const b = F.boundsOf(room.poly); return Math.hypot(b.x1 - b.x0, b.y1 - b.y0); };
  let searched = 0, passing = 0;
  let beam = [{ placed: [], score: 0, detail: {} }];
  plan.forEach((s, k) => {
    const last = k === plan.length - 1;
    const floor = model.floors[s.floor];
    const next = [];
    for (const state of beam) {
      const others = fixed.concat(state.placed).filter(q => q.floor === s.floor);
      let cands = [];
      for (const rot of [0, 90, 180, 270]) {
        const [w, h] = F.dims(model, s.p.type, rot, toggles);
        const keep = !isNew.has(s.id) && rot === s.p.rot ? [F.rectOf(s.p)] : [];
        for (const c of candidates(model, floor, s.room, w, h, step, [])) {
          searched++;
          const q = moved(model, s.p, { x: c.x, y: c.y, rot }, toggles);
          if (!insideRoom(s.room, F.rectOf(q)) || !quickOk(model, floor, q, others, model.rules)) continue;
          cands.push(q);
        }
        for (const r of keep) {
          const q = moved(model, s.p, { x: r.x, y: r.y, rot }, toggles);
          if (quickOk(model, floor, q, others, model.rules)) cands.push(q);
        }
      }
      // Free pieces: one spot per foot-square cell and turn, nearest to where they are first.
      if (!s.scored) {
        const home = F.center(F.rectOf(s.p));
        cands.sort((a, b) => Math.hypot(a.cx - home[0], a.cy - home[1]) - Math.hypot(b.cx - home[0], b.cy - home[1]));
        const cells = new Set();
        cands = cands.filter(q => { const k = `${q.rot}:${Math.round(q.cx / 12)}:${Math.round(q.cy / 12)}`; if (cells.has(k)) return false; cells.add(k); return true; });
        cands = cands.slice(0, opts.perState || 400);
      }
      for (const q of cands) {
        const placed = state.placed.concat(q);
        const list = fixed.concat(placed);
        const ev = F.evaluate(model, optionId, { toggles, pieces: list, floors });
        const placedIds = new Set(placed.map(x => x.id));
        const fresh = ev.results.filter(r => r.severity === 'conflict' && !baseKeys.has(conflictKey(r)) && (last || r.pieces.some(id => placedIds.has(id))));
        if (fresh.length) continue;
        let score = state.score;
        const detail = { ...state.detail };
        if (s.scored) {
          const v = prefValues(model, floor, s.room, s.door, q, prefer);
          detail[s.id] = v;
          prefer.forEach((pref, i) => { score += weightOf(i) * v[pref]; });
        } else {
          const home = F.center(F.rectOf(s.p));
          score -= 0.1 * Math.min(1, Math.hypot(q.cx - home[0], q.cy - home[1]) / diagOf(s.room));
        }
        if (last) passing++;
        next.push({ placed, score, detail, evaluation: last ? ev : null });
      }
    }
    next.sort((a, b) => b.score - a.score);
    // Keep the beam spread out: one state per spot (within a foot) and turn of the pieces placed so far.
    // The final list differs in where the requested pieces go; each shows the best spots for the free ones.
    beam = last ? distinct(next, top, new Set(placeIds)) : spread(distinct(next, next.length, null), beamWidth, new Set(placeIds));
  });

  const results = beam.map(st => ({
    score: Math.round(st.score * 1000) / 1000,
    preferences: st.detail,
    pieces: st.placed.map(q => {
      const s = model.catalog[q.type], [w0, d0] = F.normRot(q.rot) % 180 === 0 ? [s.w, s.d] : [s.d, s.w];
      return { id: q.id, type: q.type, floor: q.floor, x: F.round1(q.cx - w0 / 2), y: F.round1(q.cy - d0 / 2), rot: q.rot, cx: q.cx, cy: q.cy, description: describe(model, q) };
    }),
    evaluation: st.evaluation,
  }));
  return {
    option: optionId, prefer, searched, passing, results,
    rooms: plan.map(s => ({ piece: s.id, room: s.room.id, roomName: s.room.name || s.room.id, entry: s.door ? s.door.id : null })),
  };
}

// Keep the beam from filling up with one spot for the requested pieces: at most two states share a spot
// (the same turn, within about 2 ft), so ties spread across the room.
function spread(states, n, scored) {
  const per = 2, count = new Map(), out = [];
  for (const st of states) {
    const key = st.placed.filter(q => scored.has(q.id)).map(q => `${q.id}:${q.rot}:${Math.round(q.cx / 24)}:${Math.round(q.cy / 24)}`).join('|');
    if ((count.get(key) || 0) >= per) continue;
    count.set(key, (count.get(key) || 0) + 1);
    out.push(st);
    if (out.length >= n) break;
  }
  return out;
}

function distinct(states, n, only) {
  const out = [];
  for (const st of states) {
    const clash = out.some(o => o.placed.every((q, i) => {
      if (only && !only.has(q.id)) return true;
      const p = st.placed[i];
      return p && p.rot === q.rot && Math.abs(p.cx - q.cx) <= 12 && Math.abs(p.cy - q.cy) <= 12;
    }));
    if (!clash) out.push(st);
    if (out.length >= n) break;
  }
  return out;
}

module.exports = { place, describe, visibleFraction, PREFERENCES };
