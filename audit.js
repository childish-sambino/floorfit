'use strict';
// Cross-checks fixture notes (windows, overheads, outlets measured from photos) against a house file, room
// by room and wall by wall, and lists anything the house file is missing or has more than a tolerance off.
const F = require('./engine.js');

const KINDS = ['window', 'overhead', 'outlet', 'door', 'switch', 'control', 'thermostat', 'grille'];
// Kinds noted as a point (a plate on the wall, or a spot on an island or the floor) rather than a span.
const POINTS = ['outlet', 'switch', 'control', 'thermostat', 'grille'];
// What a free-text kind names, first match wins: "duplex plus jack" is an outlet, "alarm keypad" a control.
const KIND_WORDS = [['outlet', /outlet|duplex|receptacle/i], ['thermostat', /thermostat/i], ['switch', /switch|dimmer/i],
  ['control', /keypad|intercom|control|alarm/i], ['grille', /grille|register/i]];
const num = (...vals) => { for (const v of vals) if (v != null && v !== '') return Number(v); return null; };

// One note entry in the generic shape. Field names with an `_in` suffix are read too (`start_in`,
// `from_corner`, `bottom_in`), so notes kept in inches by hand need no conversion.
function normalize(e) {
  // A door's `kind` may be its type (single, double, slider, pocket, bifold or accordion, overhead, opening) instead.
  // A door survey's "overhead" means a garage door, not a wall cabinet.
  const surveyed = e.hinge_end != null || e.swings_into != null || e.hinge != null;
  const doorType = (String(e.type || e.door_type || (KINDS.includes(e.kind) && !surveyed ? '' : e.kind || '')).match(/^(single|double|slider|pocket|overhead|opening|bifold|accordion)/i) || [null, null])[1];
  const doorish = doorType || e.hinge != null || e.hinge_end != null || e.opensInto != null || e.opens_into != null || e.swings_into != null;
  // A free-text kind names an outlet when it says so ("duplex", "240V dryer outlet"); anything else that
  // isn't a window, overhead, or door (a switch, a jack, a grille) is left out of the audit.
  const named = typeof e.kind === 'string' && !KINDS.includes(e.kind) && !doorType ? ((KIND_WORDS.find(([, re]) => re.test(e.kind)) || [e.kind])[0]) : null;
  const kind = KINDS.includes(e.kind) && !surveyed ? e.kind : doorish ? 'door' : named || (e.sill != null || e.sill_in != null || e.head_in != null ? 'window'
    : e.bottom != null || e.bottom_in != null ? 'overhead' : 'outlet');
  const hingeText = String(e.hinge || e.hinge_end || '');
  const word = (hingeText.match(/\b(north|south|east|west)\b/i) || [])[1];
  const into = e.opensInto || e.opens_into || e.swings_into || null;
  const wallText = String(e.wall || '').trim();
  const wall = (wallText.match(/^[NSEW]/i) || [''])[0].toUpperCase();
  const fromText = String(e.from || e.from_corner || '');
  const corner = (fromText.match(/\b([NS][EW])\b/) || fromText.match(/^([NSEW])\b/) || [null, ''])[1];
  return {
    kind, floor: e.floor || null, room: e.room || '', wall, wallText, from: corner, fromText,
    start: num(e.start, e.start_in), end: num(e.end, e.end_in), point: Array.isArray(e.at) ? e.at.map(Number) : null,
    at: Array.isArray(e.at) ? null : num(e.at, e.at_in) != null ? num(e.at, e.at_in) : num(e.pos, e.pos_in),
    bottom: num(e.bottom, e.bottom_in), depth: num(e.depth, e.depth_in), label: e.label || null,
    hinge: word ? word[0].toUpperCase() : (hingeText.match(/^[NSEW]$/i) || [''])[0].toUpperCase() || null,
    opensInto: into && !/not verified|overhead|unknown/i.test(into) ? into : null,
    type: doorType ? (/accordion/i.test(doorType) ? 'bifold' : doorType.toLowerCase()) : null, id: e.id || null, unsure: /unsure/i.test(e.confidence || ''),
  };
}

function findRoom(model, n) {
  const want = n.room.toLowerCase();
  for (const fk of n.floor ? [n.floor] : model.floorOrder) {
    const floor = model.floors[fk];
    if (!floor) continue;
    const room = floor.rooms.find(r => r.id.toLowerCase() === want || (r.name || '').toLowerCase() === want
      || (r.aliases || []).some(a => a.toLowerCase() === want));
    if (room) return { floor: fk, room };
  }
  return null;
}

// The room's walls facing `wall` (N, S, E, W): the polygon edges with the room on their inner side, the
// longest first (a bay's face, not the short jogs beside it), then the one farthest that way. The first is
// the wall a note is measured on. When `corner` names an end (NW on a north wall), the rest are only the
// stretches that reach that side of the room, for a wall that runs in two (a north wall jogged by a bath).
function wallEdges(room, wall, corner) {
  const pts = room.poly, out = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] }[wall];
  if (!out) return [];
  const found = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const horiz = Math.abs(a[1] - b[1]) < 0.01, vert = Math.abs(a[0] - b[0]) < 0.01;
    if ((out[1] && !horiz) || (out[0] && !vert)) continue;
    const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (!F.pointInPoly(pts, m[0] - out[0] * 3, m[1] - out[1] * 3)) continue;
    const reach = out[0] ? m[0] * out[0] : m[1] * out[1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const h = !!out[1];
    found.push({ horiz: h, line: h ? a[1] : a[0], lo: h ? Math.min(a[0], b[0]) : Math.min(a[1], b[1]), hi: h ? Math.max(a[0], b[0]) : Math.max(a[1], b[1]), out, len, reach });
  }
  found.sort((p, q) => (Math.abs(p.len - q.len) > 0.01 ? q.len - p.len : q.reach - p.reach));
  if (found.length < 2) return found;
  const side = String(corner || '').toUpperCase().replace(wall, '');
  const span = found[0].horiz ? pts.map(p => p[0]) : pts.map(p => p[1]);
  const min = Math.min(...span), max = Math.max(...span);
  const reaches = e => (/[WN]/.test(side) ? e.lo <= min + 0.01 : /[ES]/.test(side) ? e.hi >= max - 0.01 : false);
  return [found[0]].concat(found.slice(1).filter(reaches));
}

// Inches along the wall from the named corner (or end) to a coordinate, and back.
function fromEnd(edge, corner) {
  const c = corner || '';
  return edge.horiz ? (c.includes('E') ? 'hi' : 'lo') : (c.includes('S') ? 'hi' : 'lo');
}
const toCoord = (edge, end, d) => (end === 'hi' ? edge.hi - d : edge.lo + d);
const toInches = (edge, end, v) => (end === 'hi' ? edge.hi - v : v - edge.lo);

function houseItems(model, fk, kind) {
  const floor = model.floors[fk];
  if (kind === 'window') return floor.windows.map((w, i) => ({ a: w.a, b: w.b, ref: `window ${i + 1}` }));
  // A counter's overhang is drawn as an overhead too, but notes only list wall-hung ones.
  if (kind === 'overhead') return floor.overheads.filter(o => !o.counter).map((o, i) => ({ a: o.a, b: o.b, bottom: o.bottom, depth: o.depth, rect: o.rect, ref: o.label || `overhead ${i + 1}` }));
  if (kind === 'door') return floor.doors.map(d => ({ a: d.a, b: d.b, door: d, ref: d.id }));
  const jacks = floor.jacks.map((j, index) => ({ a: [j.x, j.y], b: [j.x, j.y], ref: j.label || j.kind, index, kind: j.kind }));
  if (kind === 'grille') return jacks.filter(j => /grille|vent/i.test(j.kind)).concat(floor.grilles.map((g, i) => ({ a: g.a, b: g.b, ref: g.label || `grille ${i + 1}` })));
  const want = { outlet: /outlet/i, switch: /switch/i, thermostat: /thermostat/i, control: /control|keypad|intercom/i }[kind];
  return jacks.filter(j => want.test(j.kind));
}
// A house item's extent along a wall, or null when it isn't on that wall's line.
function along(edge, item, slack) {
  const [a, b] = [item.a, item.b];
  if (edge.horiz) {
    if (Math.abs(a[1] - edge.line) > slack || Math.abs(b[1] - edge.line) > slack) return null;
    return [Math.min(a[0], b[0]), Math.max(a[0], b[0])];
  }
  if (Math.abs(a[0] - edge.line) > slack || Math.abs(b[0] - edge.line) > slack) return null;
  return [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
}

// Audits the notes. Options: tolerance (12 in or 30 cm by default), slack (how far off the wall line a
// traced item may sit and still count as on it; 12 in or 30 cm), heightTolerance (3 in or 8 cm).
function audit(model, entries, opts) {
  opts = opts || {};
  const cm = model.units === 'cm';
  const tol = opts.tolerance != null ? opts.tolerance : (cm ? 30 : 12);
  const slack = opts.slack != null ? opts.slack : (cm ? 30 : 12);
  const hTol = opts.heightTolerance != null ? opts.heightTolerance : (cm ? 8 : 3);
  const out = [], groups = new Map();
  for (const raw of entries) {
    const n = normalize(raw);
    const name = n.label || `${n.room} ${n.wallText || n.wall} ${n.kind}`;
    const item = { note: raw, kind: n.kind, name };
    if (!KINDS.includes(n.kind)) { out.push({ ...item, status: 'skipped', detail: `unknown kind "${n.kind}"` }); continue; }
    // A door with the house file's id is compared directly: its type, swing, and hinge end.
    if (n.kind === 'door' && (n.id || !n.room)) {
      const fks = n.floor ? [n.floor] : model.floorOrder;
      const fk = fks.find(k => model.floors[k] && model.floors[k].doors.some(d => d.id === n.id));
      const label = n.label || `door ${n.id || '(no id)'}${raw.room_a ? ` (${raw.room_a}${raw.room_b ? ' to ' + raw.room_b : ''})` : ''}`;
      if (!fk) { out.push({ ...item, name: label, status: 'missing', detail: n.id ? `no door "${n.id}" in the house file` : 'not in the house file' }); continue; }
      const d = model.floors[fk].doors.find(x => x.id === n.id);
      const diffs = doorDiffs(model, { n, floor: fk }, d);
      const checked = n.type || n.opensInto || n.hinge;
      out.push({ ...item, name: label, floor: fk, status: diffs.length ? 'off' : checked && !n.unsure ? 'ok' : 'unverified',
        detail: diffs.length ? diffs.join('; ') : checked ? `${d.kind}, opens into ${d.into || 'nowhere'}` : 'nothing in the notes to compare' });
      continue;
    }
    const where = findRoom(model, n);
    if (!where) { out.push({ ...item, status: 'unknown-room', detail: `no room "${n.room}" (give the room an id, name, or alias that matches)` }); continue; }
    // A point off the walls (an island outlet, a floor box): the nearest of its kind in that room.
    if (n.point && POINTS.includes(n.kind)) {
      const near = cm ? 90 : 36;
      const items = houseItems(model, where.floor, n.kind).filter(h => F.pointInPoly(where.room.poly, ...h.a))
        .map(h => ({ h, d: Math.hypot(h.a[0] - n.point[0], h.a[1] - n.point[1]) })).sort((a, b) => a.d - b.d);
      const best = items[0] && items[0].d <= near ? items[0] : null;
      const at = `notes (${n.point.map(F.round1).join(', ')})`;
      out.push({ ...item, floor: where.floor, room: where.room.id, wall: null, at: [n.point, n.point], offBy: best ? best.d : undefined,
        matched: best ? { ref: best.h.ref, index: best.h.index } : undefined,
        status: !best ? 'missing' : best.d > tol ? 'off' : 'ok',
        detail: best ? `house (${best.h.a.map(F.round1).join(', ')}); ${at}${best.d > tol ? `, ${F.round1(best.d)} in off` : ''}` : `${at}; nothing traced there` });
      continue;
    }
    const edges = wallEdges(where.room, n.wall, n.from);
    let edge = edges[0];
    if (!edge) { out.push({ ...item, status: 'skipped', detail: `no ${n.wall || '?'} wall to measure on` }); continue; }
    // A position measured from a landmark ("the nook opening", "the built-in's west end") can't be placed
    // on the wall; reading it from the wall's default end would put it somewhere else.
    if (n.fromText.trim() && !n.from) { out.push({ ...item, status: 'skipped', detail: `measured from ${n.fromText.trim()}, not a corner; give its distance from a corner` }); continue; }
    const span = n.start != null && n.end != null ? [n.start, n.end] : POINTS.includes(n.kind) && n.at != null ? [n.at, n.at] : null;
    if (!span) { out.push({ ...item, status: 'skipped', detail: 'no position along the wall' }); continue; }
    // Match on the main wall; when nothing is traced there, on another stretch that reaches the named corner.
    const matchOn = e => {
      const edge = e, end = fromEnd(edge, n.from);
      const c0 = toCoord(edge, end, span[0]), c1 = toCoord(edge, end, span[1]);
      const lo = Math.min(c0, c1), hi = Math.max(c0, c1);
      let best = null;
      const cands = [];
      // A plate is a point, so one a little past the tolerance is still the same one, just off.
      const near = POINTS.includes(n.kind) && span[0] === span[1] ? Math.max(tol, cm ? 90 : 36) : tol;
      for (const h of houseItems(model, where.floor, n.kind)) {
        // An overhead belongs to the room its strip reaches into (two rooms can share a wall line).
        if (h.rect && !F.pointInPoly(where.room.poly, ...F.center(h.rect))) continue;
        const ext = along(edge, h, slack);
        if (!ext) continue;
        const gap = Math.max(lo - ext[1], ext[0] - hi, 0);
        if (gap > near) continue;
        cands.push({ h, ext });
      }
      // Several traced items inside one noted span (two sidelites noted as one) count as their union.
      const inside = cands.filter(c => c.ext[0] >= lo - tol && c.ext[1] <= hi + tol);
      if (inside.length > 1) cands.push({ h: { ...inside[0].h, ref: inside.map(c => c.h.ref).join('+') }, ext: [Math.min(...inside.map(c => c.ext[0])), Math.max(...inside.map(c => c.ext[1]))] });
      for (const { h, ext } of cands) {
        // The closest match: both ends near, and for an overhead, the bottom too.
        const score = -(Math.abs(ext[0] - lo) + Math.abs(ext[1] - hi)) - (h.bottom != null && n.bottom != null ? Math.abs(h.bottom - n.bottom) : 0);
        if (!best || score > best.score) best = { h, ext, score };
      }
      return { edge, end, lo, hi, best };
    };
    let m = matchOn(edges[0]);
    for (const e of edges.slice(1)) { if (m.best) break; const t = matchOn(e); if (t.best) m = t; }
    edge = m.edge;
    const { end, lo, hi, best } = m;
    const fromName = `${n.from || (end === 'hi' ? (edge.horiz ? 'E' : 'S') : (edge.horiz ? 'W' : 'N'))}`;
    const fmt = (a, b) => (a === b ? `${F.round1(a)}` : `${F.round1(a)}-${F.round1(b)}`);
    const point = c => (edge.horiz ? [c, edge.line] : [edge.line, c]);
    const entry = { ...item, floor: where.floor, room: where.room.id, wall: n.wall, from: fromName, span, lo, hi, n, edge, end, at: [point(lo), point(hi)], inward: edge.out.map(v => (v ? -v : 0)) };
    if (!best) { out.push({ ...entry, status: 'missing', detail: `notes ${fmt(span[0], span[1])} in from ${fromName}; nothing traced there` }); continue; }
    entry.match = best;
    const key = `${where.floor}|${n.kind}|${best.h.ref}|${best.ext.join(',')}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(entry);
    out.push(entry);
  }
  // Notes that one traced item covers together (overhead runs traced as one piece) are compared as a whole.
  for (const list of groups.values()) {
    const lo = Math.min(...list.map(e => e.lo)), hi = Math.max(...list.map(e => e.hi));
    const { ext, h } = list[0].match, edge = list[0].edge, end = list[0].end;
    const dLo = Math.abs(ext[0] - lo), dHi = Math.abs(ext[1] - hi);
    const houseIn = [toInches(edge, end, ext[0]), toInches(edge, end, ext[1])].sort((a, b) => a - b);
    const both = list.length > 1 ? ` (one traced ${list[0].kind} covers ${list.length} in the notes)` : '';
    // Windows side by side are separate windows with wall between them, so tracing them as one is off.
    const merged = list.length > 1 && list[0].kind === 'window';
    const heights = [];
    for (const e of list) {
      if (e.kind === 'door') heights.push(...doorDiffs(model, e, h.door));
      if (e.kind !== 'overhead') continue;
      if (e.n.bottom != null && h.bottom != null && Math.abs(e.n.bottom - h.bottom) > hTol) heights.push(`bottom ${F.round1(h.bottom)} vs ${e.n.bottom} in the notes`);
      if (e.n.depth != null && h.depth != null && Math.abs(e.n.depth - h.depth) > hTol) heights.push(`depth ${F.round1(h.depth)} vs ${e.n.depth} in the notes`);
    }
    for (const e of list) {
      const off = Math.max(dLo, dHi);
      const where = `house ${F.round1(houseIn[0])}-${F.round1(houseIn[1])} in from ${e.from}; notes ${F.round1(e.span[0])}-${F.round1(e.span[1])}`;
      if (off > tol || heights.length || merged) {
        e.status = 'off';
        e.detail = `${where}${off > tol ? `, ${F.round1(off)} in off` : ''}${heights.length ? `; ${heights.join(', ')}` : ''}`
          + (merged ? `; one traced window covers ${list.length} in the notes, so trace each with the wall between` : both);
      } else {
        e.status = 'ok';
        e.detail = `${where}${both}`;
      }
      e.offBy = off;
    }
  }
  // `at` is the noted span's ends on the wall line, `inward` points into the room, and `matched` is the
  // traced item compared (its index in the floor's list, for outlets).
  return out.map(e => ({ status: e.status, kind: e.kind, name: e.name, floor: e.floor, room: e.room, wall: e.wall, detail: e.detail, offBy: e.offBy,
    at: e.at, inward: e.inward, matched: e.matched || (e.match ? { ref: e.match.h.ref, index: e.match.h.index } : undefined) }));
}

// How a noted door differs from the traced one: its type, the room it opens into, and its hinge end.
function doorDiffs(model, e, d) {
  const out = [], n = e.n;
  if (n.type && n.type !== d.kind) out.push(`${d.kind} in the house file, ${n.type} in the notes`);
  const folds = d.kind === 'bifold';
  if (n.opensInto && (F.swings(d) || folds)) {
    const want = findRoom(model, { room: n.opensInto, floor: e.floor });
    if (!want) out.push(`notes say it opens into "${n.opensInto}", which isn't a room`);
    else if (want.room.id !== d.into) out.push(`opens into ${d.into || 'nowhere'} in the house file, ${want.room.id} in the notes`);
  }
  if (n.hinge && (F.swings(d) || (folds && !d.pair)) && d.kind !== 'double') {
    const horiz = Math.abs(d.b[1] - d.a[1]) < 0.01;
    const end = horiz ? (d.a[0] < d.b[0] ? 'W' : 'E') : (d.a[1] < d.b[1] ? 'N' : 'S');
    if (end !== n.hinge) out.push(`hinged at the ${end} end in the house file, the ${n.hinge} end in the notes`);
  }
  return out;
}

function formatAudit(results) {
  const lines = results.map(r => `  ${r.status.padEnd(12)} ${r.name}: ${r.detail}`);
  const count = s => results.filter(r => r.status === s).length;
  lines.push(`${count('ok')} ok, ${count('off')} off, ${count('missing')} missing, ${count('unknown-room')} in unknown rooms, ${count('unverified')} unverified, ${count('skipped')} skipped.`);
  return lines.join('\n') + '\n';
}

// The main wall facing `wall`, or null.
const wallEdge = (room, wall) => wallEdges(room, wall)[0] || null;

module.exports = { audit, formatAudit, normalize, wallEdge, wallEdges };
