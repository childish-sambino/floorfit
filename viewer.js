/*
 * floorfit viewer: draws a house file's options as SVG floor plans, lets you drag and turn pieces, compares
 * options side by side, and exports the moves. A classic script (global `FloorfitViewer`) so `floorfit build`
 * can inline it into one HTML file that opens from file://. Needs engine.js loaded first.
 */
(function (root) {
  'use strict';

  const DEFAULT_LABELS = {
    zone: 'Open floor zone',
    chairsNeeded: 'Seat needing a chair',
    chairNeeded: 'Seat you would need another chair for',
    grille: 'Low return grille',
    overhead: 'Wall cabinet, shelf, or hood overhead',
    unseen: 'Not filmed (outline only)',
    level: 'Step or level change',
    hiddenWall: 'Wall not seen (behind furniture)',
    newOutlet: 'New outlet needed',
    fan: 'Ceiling fan',
    clearance: 'Clearance zone',
    open: 'Open footprint',
    conflict: 'Conflict: wall, piece, door swing, window, or blocked zone',
    traceError: 'Trace error: something reality can\'t do, so the trace or a measurement is wrong',
    finding: 'Finding: where the house falls short of the rules',
    record: 'A record of the house as it stands. Red means a trace error; outlined pieces are findings, not things to fix.',
    sizes: 'Furniture sizes used',
    feedback: 'What works, what doesn\'t, what you\'d move...',
    copied: 'Copied to the clipboard. Paste it back to Claude.',
    copyByHand: 'Select all of this and copy it, then paste it back to Claude.',
  };

  function start(house, Floorfit) {
    const F = Floorfit || root.Floorfit;
    const model = F.load(house);
    const L = Object.assign({}, DEFAULT_LABELS, model.labels);
    const U = model.unit.view;               // visual sizes scale with the unit (1 for inches, 2.54 for cm)
    const SNAP = house.snap || model.unit.snap;
    const NS = 'http://www.w3.org/2000/svg';
    const toggleIds = model.toggles.map(t => t.id);
    const optionKeys = model.optionOrder;
    const sz = n => model.units === 'cm' ? `${n} cm` : `${n}"`;

    let store = loadStore();
    let current = store.current || optionKeys[0];
    if (current !== 'compare' && !model.options[current]) current = optionKeys[0];
    // A link like layout.html#compare or #B opens that view; ?<toggle> turns a toggle on.
    const hashKey = decodeURIComponent(location.hash.slice(1));
    if (hashKey === 'compare' || model.options[hashKey]) current = hashKey;
    for (const t of model.toggles) if (new RegExp('[?&]' + t.id + '(=|&|$)').test(location.search)) store[t.id] = true;

    function loadStore() {
      try { return JSON.parse(localStorage.getItem(model.storeKey)) || {}; } catch (e) { return {}; }
    }
    function saveStore() {
      try { localStorage.setItem(model.storeKey, JSON.stringify(store)); } catch (e) { /* storage blocked */ }
    }
    const on = id => { const t = model.toggles.find(x => x.id === id); return store[id] === undefined ? !!(t && t.default) : !!store[id]; };
    const toggles = () => Object.fromEntries(toggleIds.map(id => [id, on(id)]));
    const layerOn = layer => { const t = model.toggles.find(x => x.layer === layer); return t ? on(t.id) : true; };

    // Pieces the person moved, per option, as centers. Each move remembers where the house file put the piece
    // (`from`). When the house file later moves that piece, the old move is dropped so the new spot shows.
    function state(key) {
      store.pieces = store.pieces || {};
      const defs = Object.fromEntries(F.defaultPieces(model, key).map(p => [p.id, p]));
      store.pieces[key] = (store.pieces[key] || []).filter(s => !defs[s.id] || sameSpot(s.from, defs[s.id]));
      return store.pieces[key];
    }
    function sameSpot(a, b) {
      return !!a && Math.abs(a.cx - b.cx) < 0.5 && Math.abs(a.cy - b.cy) < 0.5 && F.normRot(a.rot) === F.normRot(b.rot);
    }
    function moveEntry(key, id) {
      const list = state(key);
      let s = list.find(x => x.id === id);
      if (!s) {
        const d = F.defaultPieces(model, key).find(p => p.id === id);
        s = { id, type: d.type, floor: d.floor, rot: d.rot, cx: d.cx, cy: d.cy, from: { cx: d.cx, cy: d.cy, rot: d.rot } };
        list.push(s);
      }
      return s;
    }
    const piecesOf = key => F.pieces(model, key, { toggles: toggles(), state: state(key) });
    function evaluation(key) { return F.evaluate(model, key, { toggles: toggles(), state: state(key) }); }

    // Per floor: conflicts and warnings per piece, walkways, and chairs.
    function floorStatus(ev, fk) {
      const fl = ev.floors[fk], bad = new Set(), reasons = {}, amber = new Map(), found = new Map();
      for (const r of fl.results) {
        if (r.severity === 'finding') {
          for (const [id, t] of Object.entries(r.reasons)) found.set(id, found.has(id) ? `${found.get(id)}, ${t}` : t);
        } else if (r.severity === 'conflict') {
          for (const [id, t] of Object.entries(r.reasons)) { bad.add(id); (reasons[id] = reasons[id] || new Set()).add(t); }
        } else if (r.kind !== 'walkway' && r.kind !== 'chairs') {
          for (const [id, t] of Object.entries(r.reasons)) amber.set(id, t);
        }
      }
      return { bad, reasons, amber, found, walkways: fl.walkways, chairs: fl.chairs };
    }

    function el(tag, attrs, parent) {
      const e = document.createElementNS(NS, tag);
      for (const k in attrs || {}) e.setAttribute(k, attrs[k]);
      if (parent) parent.appendChild(e);
      return e;
    }
    const poly = pts => pts.map(p => p.join(',')).join(' ');
    function floorWidth(fk, compare) {
      const floor = model.floors[fk], set = compare ? floor.compareWidth : floor.width;
      if (set) return set;
      const widest = Math.max(...model.floorOrder.map(k => model.floors[k].bounds.x1 - model.floors[k].bounds.x0));
      return Math.round((compare ? 440 : 900) * (floor.bounds.x1 - floor.bounds.x0) / widest);
    }
    function roomUse(key, room) { const o = model.options[key]; return (o.uses && o.uses[room.id]) || room.use; }
    const useOf = id => model.uses[id] || { label: id, color: '#eee' };

    // -------------------------------------------------------------------------
    // One floor as SVG
    // -------------------------------------------------------------------------
    function renderFloor(key, fk, opts) {
      const interactive = opts.interactive, width = opts.width;
      const floor = model.floors[fk], bb = floor.bounds, opt = model.options[key];
      // The footer sits beside the scale bar when there's room, or on its own line below it.
      const barEnd = bb.x0 + model.unit.scaleBar[0] + 36 * U;
      const footLow = !!(interactive && L.footer) && (bb.x0 + bb.x1) / 2 - L.footer.length * 10 * U * 0.22 < barEnd;
      const pad = 30 * U, bottom = (footLow ? 60 : 46) * U;
      const vbW = bb.x1 - bb.x0 + 2 * pad, vbH = bb.y1 - bb.y0 + pad + bottom;
      const svg = el('svg', { viewBox: `${bb.x0 - pad} ${bb.y0 - pad} ${vbW} ${vbH}`, width, height: Math.round(width * vbH / vbW) });
      const defs = el('defs', {}, svg);
      const hatch = el('pattern', { id: `hatch-${fk}-${key}-${interactive ? 'i' : 's'}`, width: 8 * U, height: 8 * U, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, defs);
      el('line', { x1: 0, y1: 0, x2: 0, y2: 8 * U, stroke: '#bbb', 'stroke-width': 1.5 * U }, hatch);

      const unseenHatch = el('pattern', { id: `unseen-${fk}-${key}-${interactive ? 'i' : 's'}`, width: 6 * U, height: 6 * U, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(-45)' }, defs);
      el('rect', { x: 0, y: 0, width: 6 * U, height: 6 * U, fill: '#f4f1ea' }, unseenHatch);
      el('line', { x1: 0, y1: 0, x2: 0, y2: 6 * U, stroke: '#c9bfa8', 'stroke-width': 1.2 * U }, unseenHatch);
      for (const room of floor.rooms) {
        const u = useOf(roomUse(key, room));
        // A room nobody filmed is traced from the outline only: hatched, and labeled so.
        el('polygon', { points: poly(room.poly), fill: room.unseen ? `url(#${unseenHatch.id})` : u.hatch ? `url(#${hatch.id})` : u.color, stroke: 'none' }, svg);
      }
      if (floor.image && floor.image.href && layerOn('image')) {
        const s = floor.trace.scale, [ox, oy] = floor.trace.origin;
        el('image', { href: floor.image.href, x: -ox * s, y: -oy * s, width: floor.image.width * s, height: floor.image.height * s, opacity: floor.image.opacity || 0.35, 'pointer-events': 'none' }, svg);
      }
      for (const f of floor.fixtures) {
        const r = f.rect, hearth = f.style === 'hearth';
        if (F.PLUMBING.includes(f.style)) { drawPlumbing(svg, f); continue; }
        el('rect', { x: r.x, y: r.y, width: r.w, height: r.h, fill: hearth ? '#c9a58a' : '#d9d9d4', stroke: '#999', 'stroke-width': 0.8 * U }, svg);
        if (f.stairs) {
          const step = 10 * U;
          if (f.stairs === 'h') for (let y = r.y + step; y < r.y + r.h; y += step) el('line', { x1: r.x, y1: y, x2: r.x + r.w, y2: y, stroke: '#999', 'stroke-width': 0.8 * U }, svg);
          else for (let x = r.x + step; x < r.x + r.w; x += step) el('line', { x1: x, y1: r.y, x2: x, y2: r.y + r.h, stroke: '#999', 'stroke-width': 0.8 * U }, svg);
        }
        if (f.label && f.label !== 'stairs' && interactive) {
          const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
          const t = el('text', { x: cx, y: cy + 3 * U, 'font-size': 8 * U, 'text-anchor': 'middle', fill: '#555', transform: hearth ? `rotate(-90 ${cx} ${cy})` : '' }, svg);
          t.textContent = f.label;
        }
      }
      for (const w of floor.walls) el('line', { x1: w.a[0], y1: w.a[1], x2: w.b[0], y2: w.b[1], stroke: '#2b2b2b', 'stroke-width': w.exterior ? model.wall.exterior : model.wall.interior, 'stroke-linecap': 'square' }, svg);
      for (const w of floor.windows) {
        el('line', { x1: w.a[0], y1: w.a[1], x2: w.b[0], y2: w.b[1], stroke: '#fff', 'stroke-width': 5 * U }, svg);
        el('line', { x1: w.a[0], y1: w.a[1], x2: w.b[0], y2: w.b[1], stroke: '#4a90c8', 'stroke-width': 1.6 * U }, svg);
      }
      for (const d of floor.doors) drawDoor(svg, d);
      // Level changes (a step, a sunken floor's edge): a heavy dashed line with its label.
      for (const l of floor.levels) {
        el('line', { x1: l.a[0], y1: l.a[1], x2: l.b[0], y2: l.b[1], stroke: '#7a5c2e', 'stroke-width': 2.5 * U, 'stroke-dasharray': `${2 * U} ${2 * U}` }, svg);
        if (l.label) {
          const t = el('text', { x: (l.a[0] + l.b[0]) / 2, y: (l.a[1] + l.b[1]) / 2 - 3 * U, 'font-size': 7 * U, 'text-anchor': 'middle', fill: '#7a5c2e', 'pointer-events': 'none' }, svg);
          t.textContent = l.label;
        }
      }
      for (const o of floor.openings) el('line', { x1: o.a[0], y1: o.a[1], x2: o.b[0], y2: o.b[1], stroke: '#999', 'stroke-width': U, 'stroke-dasharray': `${3 * U} ${3 * U}` }, svg);
      for (const c of F.fanCircles(model, floor)) {
        el('circle', { cx: c.cx, cy: c.cy, r: c.r, fill: 'none', stroke: '#9aa7b8', 'stroke-width': 0.7 * U, 'stroke-dasharray': `${2 * U} ${3 * U}`, opacity: 0.6, 'pointer-events': 'none' }, svg);
        el('circle', { cx: c.cx, cy: c.cy, r: 1.5 * U, fill: '#9aa7b8', opacity: 0.6, 'pointer-events': 'none' }, svg);
      }

      const ev = evaluation(key), st = floorStatus(ev, fk);
      const onFloor = piecesOf(key).filter(p => p.floor === fk);
      for (const p of onFloor) {
        if (p.spec.screen) {
          const tv = F.frontInfo(p), depth = 132 * U, spread = 70 * U;
          const P = (a, b) => [tv.face[0] + tv.perp[0] * a + tv.f[0] * b, tv.face[1] + tv.perp[1] * a + tv.f[1] * b];
          const room = F.roomAt(floor, tv.c[0], tv.c[1]);
          let clip = '';
          if (room) {
            const id = `tvclip-${key}-${fk}-${p.id}`;
            const cp = el('clipPath', { id }, svg);
            el('polygon', { points: poly(room.poly) }, cp);
            clip = `url(#${id})`;
          }
          el('polygon', { points: poly([P(-tv.half, 0), P(tv.half, 0), P(tv.half + spread, depth), P(-tv.half - spread, depth)]),
            fill: 'rgba(20,20,20,0.06)', stroke: 'rgba(20,20,20,0.15)', 'stroke-width': 0.6 * U, 'clip-path': clip, 'pointer-events': 'none' }, svg);
        }
        const zs = F.clearanceZones(p);
        if (zs.length) {
          const xs = zs.flatMap(z => [z.x, z.x + z.w]), ys = zs.flatMap(z => [z.y, z.y + z.h]);
          const zr = el('rect', { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys),
            fill: 'rgba(240,160,60,0.10)', stroke: '#d98a2b', 'stroke-width': U, 'stroke-dasharray': `${4 * U} ${3 * U}`, 'pointer-events': 'none' }, svg);
          el('title', {}, zr).textContent = p.spec.clear.label || `${p.spec.label}: ${p.spec.clear.name || 'clearance'}`;
        }
        const o = F.openFootprint(p);
        if (o) {
          const orr = el('rect', { x: o.x, y: o.y, width: o.w, height: o.h, fill: 'none', stroke: '#7a5c99', 'stroke-width': U, 'stroke-dasharray': `${6 * U} ${3 * U}`, 'pointer-events': 'none' }, svg);
          el('title', {}, orr).textContent = p.spec.opens.title || `${p.spec.label}: ${p.spec.opens.name || 'open'}`;
        }
      }
      // Walls nobody saw, behind pieces marked hidesWall: hatched, so a missing outlet there isn't read as none.
      for (const p of onFloor.filter(q => q.placement.hidesWall)) {
        const h = F.hiddenWall(p);
        const hw = el('rect', { x: h.x, y: h.y, width: h.w, height: h.h, fill: `url(#hatch-${fk}-${key}-${interactive ? 'i' : 's'})`, stroke: '#8a6d3b', 'stroke-width': 0.8 * U, 'stroke-dasharray': `${2 * U} ${2 * U}` }, svg);
        el('title', {}, hw).textContent = `${p.label}: wall not seen behind it`;
      }
      for (const c of st.chairs) {
        if (c.spare) continue;
        const r = el('rect', { x: c.x + U, y: c.y + U, width: c.w - 2 * U, height: c.h - 2 * U, rx: 2 * U, fill: c.bad ? '#f6c3c3' : c.owned ? '#cbbfae' : 'none',
          stroke: c.bad ? '#d22' : '#8a7a63', 'stroke-width': 0.8 * U, 'stroke-dasharray': c.owned ? '' : `${2 * U} ${2 * U}`, 'pointer-events': 'none' }, svg);
        el('title', {}, r).textContent = c.owned ? (L.chairOwned || `Chair ${sz(c.w)} x ${sz(c.h)} (one you own)`) : L.chairNeeded;
      }
      for (const w of st.walkways) {
        el('rect', { x: w.rect.x, y: w.rect.y, width: w.rect.w, height: w.rect.h, fill: 'none', stroke: w.bad ? '#d33' : '#2a8a3a', 'stroke-width': 1.5 * U, 'stroke-dasharray': `${6 * U} ${4 * U}`, 'pointer-events': 'none' }, svg);
        if (interactive) {
          const t = el('text', { x: w.rect.x + 4 * U, y: w.rect.y + 10 * U, 'font-size': 8 * U, fill: w.bad ? '#d33' : '#2a8a3a', 'pointer-events': 'none' }, svg);
          t.textContent = w.bad ? `${F.fmtLen(w.width, model.units)} walkway crosses ${w.why}` : `${F.fmtLen(w.width, model.units)} walkway`;
        }
      }
      // Screens last, so their bars and labels sit on top of a stand or a seat in front of them.
      for (const p of [...onFloor.filter(p => !p.spec.screen), ...onFloor.filter(p => p.spec.screen)]) drawPiece(svg, p, st.bad.has(p.id), st.reasons[p.id], interactive, st.amber.get(p.id), st.found.get(p.id));

      for (const room of floor.rooms) {
        if (!room.name) continue;
        const b = F.boundsOf(room.poly);
        const [lx, ly] = room.label || [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
        const big = !room.small;
        const fs = (interactive ? (big ? 12 : 9) : (big ? 15 : 0)) * U;
        if (!fs) continue;
        const g = el('g', { 'pointer-events': 'none', transform: room.vertical ? `rotate(-90 ${lx} ${ly})` : '' }, svg);
        let line = 0;
        const add = (txt, size, weight, color) => {
          const t = el('text', { x: lx, y: ly + line, 'font-size': size, 'font-weight': weight, 'text-anchor': 'middle', fill: color, stroke: '#fff', 'stroke-width': 3 * U, 'paint-order': 'stroke', 'stroke-linejoin': 'round' }, g);
          t.textContent = txt; line += size + 2 * U;
        };
        add(room.name, fs, 600, '#333');
        if (room.dims && interactive) add(room.dims, fs - 2 * U, 400, '#555');
        const note = opt.useNotes && opt.useNotes[room.id];
        if (note) add(note, fs - U, 700, '#7a3b00');
        if (room.unseen) add(L.notFilmed || 'not filmed', fs - 2 * U, 400, '#8a6d3b');
      }

      // Overheads: a hatched strip along the wall, with the bottom height on hover.
      for (const o of floor.overheads) {
        const r = o.rect, g = el('g', {}, svg), low = o.bottom < model.headClear;
        el('rect', { x: r.x, y: r.y, width: r.w, height: r.h, fill: `url(#${hatch.id})`, stroke: low ? '#b5651d' : '#999', 'stroke-width': 0.8 * U, 'stroke-dasharray': `${3 * U} ${2 * U}` }, g);
        el('title', {}, g).textContent = `${o.label || L.overhead}: bottom at ${F.fmtLen(o.bottom, model.units)}, ${F.fmtLen(o.depth, model.units)} deep${low ? ' (below head room)' : ''}`;
      }
      for (const gr of floor.grilles) {
        const off = 2 * U, g = el('g', {}, svg);
        el('line', { x1: gr.a[0] + gr.normal[0] * off, y1: gr.a[1] + gr.normal[1] * off, x2: gr.b[0] + gr.normal[0] * off, y2: gr.b[1] + gr.normal[1] * off, stroke: '#6f6f6f', 'stroke-width': 4 * U }, g);
        el('title', {}, g).textContent = gr.label + (gr.source ? ` (${gr.source})` : '');
      }
      if (layerOn('jacks')) for (const j of floor.jacks) drawJack(svg, j);

      const sx = bb.x0, sy = bb.y1 + 22 * U, [barLen, barLabel] = model.unit.scaleBar;
      el('line', { x1: sx, y1: sy, x2: sx + barLen, y2: sy, stroke: '#333', 'stroke-width': 2 * U }, svg);
      for (let i = 0; i <= 2; i++) el('line', { x1: sx + i * barLen / 2, y1: sy - 4 * U, x2: sx + i * barLen / 2, y2: sy + 4 * U, stroke: '#333', 'stroke-width': 1.5 * U }, svg);
      const st2 = el('text', { x: sx + barLen + 6 * U, y: sy + 4 * U, 'font-size': (interactive ? 11 : 16) * U, fill: '#333' }, svg); st2.textContent = barLabel;
      const nx = bb.x1 - 12 * U, ny = bb.y1 + 14 * U;
      el('path', { d: `M ${nx} ${ny - 16 * U} L ${nx - 6 * U} ${ny} L ${nx} ${ny - 4 * U} L ${nx + 6 * U} ${ny} Z`, fill: '#333' }, svg);
      const nt = el('text', { x: nx, y: ny + 14 * U, 'font-size': (interactive ? 11 : 16) * U, 'text-anchor': 'middle', fill: '#333' }, svg); nt.textContent = 'N';
      if (interactive && L.footer) {
        const ft = el('text', { x: (bb.x0 + bb.x1) / 2, y: bb.y1 + (footLow ? 44 : 26) * U, 'font-size': 10 * U, 'text-anchor': 'middle', fill: '#777' }, svg);
        ft.textContent = L.footer;
      }
      if (interactive) attachDrag(svg, key);
      return svg;
    }

    // Plumbing drawn the way floor plans draw it, inside the fixture's rect, backed onto the `back` wall
    // (north by default): a toilet's tank and bowl, a tub's rim and basin, a shower's X, and basins in a counter.
    function drawPlumbing(svg, f) {
      const r = f.rect, back = f.back || 'north', ns = back === 'north' || back === 'south';
      const len = ns ? r.w : r.h, dep = ns ? r.h : r.w;
      // (u along the wall, v out from it) to plan x and y.
      const at = (u, v) => back === 'north' ? [r.x + u, r.y + v] : back === 'south' ? [r.x + r.w - u, r.y + r.h - v]
        : back === 'west' ? [r.x + v, r.y + r.h - u] : [r.x + r.w - v, r.y + u];
      const line = { stroke: '#7d7d7d', 'stroke-width': 0.8 * U };
      const box = (u0, v0, u1, v1, attrs) => {
        const [x0, y0] = at(u0, v0), [x1, y1] = at(u1, v1);
        return el('rect', { x: Math.min(x0, x1), y: Math.min(y0, y1), width: Math.abs(x1 - x0), height: Math.abs(y1 - y0), ...line, ...attrs }, svg);
      };
      const oval = (u, v, ru, rv) => {
        const [cx, cy] = at(u, v);
        return el('ellipse', { cx, cy, rx: ns ? ru : rv, ry: ns ? rv : ru, fill: '#fff', ...line }, svg);
      };
      if (f.style === 'toilet') {
        const tank = Math.min(dep * 0.3, 9);
        box(len * 0.1, 0, len * 0.9, tank, { fill: '#fff', rx: 1.5 * U });
        oval(len / 2, tank + (dep - tank) / 2, len * 0.32, (dep - tank) / 2);
      } else if (f.style === 'tub') {
        box(0, 0, len, dep, { fill: '#fff' });
        const inset = Math.min(3, dep / 6);
        box(inset, inset, len - inset, dep - inset, { fill: '#f4f7f9', rx: Math.min(dep, len) * 0.3, ry: Math.min(dep, len) * 0.3 });
        oval(len * 0.12, dep / 2, 1.2, 1.2);
      } else if (f.style === 'shower') {
        box(0, 0, len, dep, { fill: '#f4f7f9' });
        const [x0, y0] = at(0, 0), [x1, y1] = at(len, dep), [x2, y2] = at(len, 0), [x3, y3] = at(0, dep);
        el('line', { x1: x0, y1: y0, x2: x1, y2: y1, ...line }, svg);
        el('line', { x1: x2, y1: y2, x2: x3, y2: y3, ...line }, svg);
      } else if (f.style === 'sink') {
        // A counter with `basins` bowls (1 by default) spread along it, a little toward the front.
        box(0, 0, len, dep, { fill: '#d9d9d4', stroke: '#999' });
        const n = Math.max(1, f.basins || 1), each = len / n;
        for (let i = 0; i < n; i++) oval(each * (i + 0.5), dep * 0.55, Math.min(each * 0.35, 9), Math.min(dep * 0.32, 7));
      }
    }

    function drawDoor(svg, d) {
      const [ax, ay] = d.a, [bx, by] = d.b;
      if (d.kind === 'overhead') {
        el('line', { x1: ax, y1: ay, x2: bx, y2: by, stroke: '#777', 'stroke-width': 2 * U, 'stroke-dasharray': `${8 * U} ${4 * U}` }, svg);
        if (d.label) { const t = el('text', { x: (ax + bx) / 2, y: ay + 14 * U, 'font-size': 9 * U, 'text-anchor': 'middle', fill: '#555' }, svg); t.textContent = d.label; }
        return;
      }
      if (d.kind === 'opening') return;
      const n0 = F.lineNormal(d.a, d.b);
      if (d.kind === 'bifold') {
        // A bifold, drawn half open: each set of two panels makes a V out from the door line.
        const m = [(ax + bx) / 2, (ay + by) / 2], sets = d.pair ? [[d.a, m], [d.b, m]] : [[d.a, d.b]];
        for (const [j, e] of sets) {
          const len = Math.hypot(e[0] - j[0], e[1] - j[1]), k = d.swing * len * 0.35;
          const peak = [(j[0] + e[0]) / 2 + n0[0] * k, (j[1] + e[1]) / 2 + n0[1] * k];
          const v = el('polyline', { points: `${j[0]},${j[1]} ${peak[0]},${peak[1]} ${e[0]},${e[1]}`, fill: 'none', stroke: '#888', 'stroke-width': 1.2 * U, class: 'bifold' }, svg);
          el('title', {}, v).textContent = `${d.label || d.id}: bifold`;
        }
        return;
      }
      if (d.kind === 'slider' || d.kind === 'pocket') {
        // A slider: two overlapping panels in the opening. A pocket door: one panel, dashed, half into the wall.
        const o = [n0[0] * 1.5 * U, n0[1] * 1.5 * U], mx = (ax + bx) / 2, my = (ay + by) / 2;
        if (d.kind === 'slider') {
          el('line', { x1: ax - o[0], y1: ay - o[1], x2: mx + (bx - ax) * 0.1 - o[0], y2: my + (by - ay) * 0.1 - o[1], stroke: '#888', 'stroke-width': 1.5 * U }, svg);
          el('line', { x1: mx - (bx - ax) * 0.1 + o[0], y1: my - (by - ay) * 0.1 + o[1], x2: bx + o[0], y2: by + o[1], stroke: '#888', 'stroke-width': 1.5 * U }, svg);
        } else el('line', { x1: ax - (bx - ax) * 0.5, y1: ay - (by - ay) * 0.5, x2: bx, y2: by, stroke: '#888', 'stroke-width': 1.5 * U, 'stroke-dasharray': `${4 * U} ${2 * U}` }, svg);
        return;
      }
      const n = [n0[0] * d.swing, n0[1] * d.swing];
      const leaves = d.kind === 'double' ? [[[ax, ay], [(ax + bx) / 2, (ay + by) / 2]], [[bx, by], [(ax + bx) / 2, (ay + by) / 2]]] : [[[ax, ay], [bx, by]]];
      for (const [h, o] of leaves) {
        const len = Math.hypot(o[0] - h[0], o[1] - h[1]);
        const leafEnd = [h[0] + n[0] * len, h[1] + n[1] * len];
        el('line', { x1: h[0], y1: h[1], x2: leafEnd[0], y2: leafEnd[1], stroke: '#888', 'stroke-width': 1.2 * U }, svg);
        const cross = (leafEnd[0] - h[0]) * (o[1] - h[1]) - (leafEnd[1] - h[1]) * (o[0] - h[0]);
        el('path', { d: `M ${leafEnd[0]} ${leafEnd[1]} A ${len} ${len} 0 0 ${cross > 0 ? 1 : 0} ${o[0]} ${o[1]}`, fill: 'none', stroke: '#aaa', 'stroke-width': 0.8 * U }, svg);
      }
    }

    function drawJack(svg, j) {
      const k = model.jackKinds[j.kind] || {}, g = el('g', {}, svg), x = j.x, y = j.y, s = U;
      const fill = k.fill || '#ffb300', stroke = k.stroke || '#7a5200';
      const shape = k.shape || 'square';
      if (shape === 'circle') el('circle', { cx: x, cy: y, r: 4 * s, fill, stroke, 'stroke-width': 0.8 * s }, g);
      else if (shape === 'diamond') el('path', { d: `M ${x} ${y - 5 * s} L ${x + 5 * s} ${y} L ${x} ${y + 5 * s} L ${x - 5 * s} ${y} Z`, fill, stroke, 'stroke-width': 0.8 * s }, g);
      else if (shape === 'ring') { el('circle', { cx: x, cy: y, r: 4 * s, fill, stroke, 'stroke-width': 0.8 * s }, g); el('circle', { cx: x, cy: y, r: 1.5 * s, fill: '#fff' }, g); }
      else if (shape === 'small-square') el('rect', { x: x - 3.5 * s, y: y - 3.5 * s, width: 7 * s, height: 7 * s, fill, stroke, 'stroke-width': 0.8 * s }, g);
      else {
        el('rect', { x: x - 4 * s, y: y - 4 * s, width: 8 * s, height: 8 * s, rx: 1.5 * s, fill, stroke, 'stroke-width': 0.8 * s }, g);
        if (k.dot) el('circle', { cx: x, cy: y, r: 1.6 * s, fill: stroke }, g);
      }
      if (j.inUse) el('rect', { x: x - 6 * s, y: y - 6 * s, width: 12 * s, height: 12 * s, rx: 2 * s, fill: 'none', stroke, 'stroke-width': s }, g);
      el('title', {}, g).textContent = (j.label || j.kind) + (j.source ? ` (${j.source})` : '');
    }

    function sizeText(spec) {
      const parts = [];
      for (const t of model.toggles) {
        const v = spec.variants && spec.variants[t.id];
        if (v) parts.push(`${v.w != null ? sz(v.w) : sz(spec.w)}${v.d != null ? ' x ' + sz(v.d) : ''} ${v.name || t.label.toLowerCase()}`);
      }
      return { base: `${sz(spec.w)} x ${sz(spec.d)}`, variants: parts };
    }

    function drawPiece(svg, p, isBad, why, interactive, amberWhy, foundWhy) {
      const s = p.spec, r = F.rectOf(p);
      const g = el('g', { class: interactive ? 'piece' : '', 'data-id': p.id }, svg);
      const zone = s.zone;
      const fill = isBad ? '#f6c3c3' : zone ? 'rgba(255,255,255,0.35)' : s.toBuy ? '#fff' : s.screen ? '#111' : s.fill || '#fffdf7';
      // A piece at a 45-degree angle is drawn turned; the rules use the square around it.
      const angled = p.rot % 90 !== 0, mx = r.x + r.w / 2, my = r.y + r.h / 2;
      if (angled) el('rect', { x: r.x, y: r.y, width: r.w, height: r.h, fill: 'none', stroke: '#bbb', 'stroke-width': 0.6 * U, 'stroke-dasharray': `${2 * U} ${2 * U}`, 'pointer-events': 'none' }, g);
      el(s.round ? 'ellipse' : 'rect', { ...(s.round ? { cx: mx, cy: my, rx: r.w / 2, ry: r.h / 2 }
        : angled ? { x: mx - s.w / 2, y: my - s.d / 2, width: s.w, height: s.d, rx: 1.5 * U, transform: `rotate(${p.rot} ${mx} ${my})` }
          : { x: r.x, y: r.y, width: r.w, height: r.h, rx: zone ? 0 : 1.5 * U }), fill, stroke: isBad ? '#d22' : zone ? '#c0392b' : s.screen ? '#111' : '#555',
        'stroke-width': (isBad ? 2 : s.screen ? (s.toBuy ? 1.5 : 3) : 1) * U, 'stroke-dasharray': zone ? `${5 * U} ${3 * U}` : s.toBuy ? `${3 * U} ${2 * U}` : '', 'fill-opacity': zone ? 1 : 0.92 }, g);
      // A finding in a record: a neutral outline, since nothing about it needs fixing in the trace.
      if (foundWhy && !isBad) el('rect', { x: r.x - 3 * U, y: r.y - 3 * U, width: r.w + 6 * U, height: r.h + 6 * U, rx: 2 * U, fill: 'none', stroke: '#5b7083', 'stroke-width': 1.5 * U, 'stroke-dasharray': `${1.5 * U} ${1.5 * U}`, class: 'finding' }, g);
      if (amberWhy && !isBad) el('rect', { x: r.x - 3 * U, y: r.y - 3 * U, width: r.w + 6 * U, height: r.h + 6 * U, rx: 2 * U, fill: 'none', stroke: '#e69500', 'stroke-width': 2 * U, 'stroke-dasharray': `${4 * U} ${2 * U}` }, g);
      if (s.folded) {
        const [fw, fh] = p.rot % 180 === 0 ? [s.folded.w, s.folded.d] : [s.folded.d, s.folded.w];
        el('rect', { x: r.x + (r.w - fw) / 2, y: r.y + (r.h - fh) / 2, width: fw, height: fh, fill: 'none', stroke: '#777', 'stroke-width': 0.8 * U, 'stroke-dasharray': `${3 * U} ${2 * U}`, 'pointer-events': 'none' }, g);
      }
      const st = sizeText(s);
      const base = `${p.label}: ${st.base}` + st.variants.map(v => ` (${v})`).join('') + (s.height ? `, ${sz(s.height)} tall` : '') + (s.est ? ' (est.)' : ' (measured)') + (s.note ? ` (${s.note})` : '');
      el('title', {}, g).textContent = base + (why ? ' | ' + [...why].join(', ') : '') + (amberWhy ? ' | ' + amberWhy : '') + (foundWhy ? ' | finding: ' + foundWhy : '') + (interactive ? ' | drag to move, click to rotate' : '');
      const vertical = r.h > r.w * 1.3;
      const longSide = vertical ? r.h : r.w, shortSide = vertical ? r.w : r.h;
      const label = p.label;
      if (s.screen) {
        // A screen's label goes beside it, not inside a thin bar.
        const fs = Math.min(interactive ? 10 * U : 0, (longSide + 20 * U) / (label.length * 0.55));
        if (fs >= 4 * U) {
          const f = F.facing(p), lx = r.x + r.w / 2 + f[0] * 10 * U, ly = r.y + r.h / 2 + f[1] * 10 * U;
          const t = el('text', { x: lx, y: ly, 'font-size': fs, 'font-weight': 700, 'text-anchor': 'middle', 'dominant-baseline': 'middle', fill: '#111',
            stroke: '#fff', 'stroke-width': 3 * U, 'paint-order': 'stroke', transform: vertical ? `rotate(-90 ${lx} ${ly})` : '', 'pointer-events': 'none' }, g);
          t.textContent = label;
        }
        return;
      }
      const fs = Math.min(interactive ? 9 * U : 12 * U, (longSide - 4 * U) / (label.length * 0.56), shortSide * 0.7);
      if (fs < 4 * U) return;
      const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
      const t = el('text', { x: cx, y: cy, 'font-size': fs, 'text-anchor': 'middle', 'dominant-baseline': 'middle', fill: zone ? '#a3301f' : '#222',
        transform: vertical ? `rotate(-90 ${cx} ${cy})` : '', 'pointer-events': 'none' }, g);
      t.textContent = label;
    }

    function attachDrag(svg, key) {
      let drag = null;
      const pt = e => { const m = svg.getScreenCTM().inverse(); const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(m); return [q.x, q.y]; };
      const entry = id => moveEntry(key, id);
      svg.addEventListener('pointerdown', e => {
        const g = e.target.closest('.piece'); if (!g) return;
        const p = piecesOf(key).find(x => x.id === g.dataset.id); if (!p) return;
        const [x, y] = pt(e);
        drag = { g, p, x0: x, y0: y, cx0: p.cx, cy0: p.cy, moved: 0 };
        try { svg.setPointerCapture(e.pointerId); } catch (err) { /* synthetic events have no live pointer */ }
        svg.appendChild(g);
      });
      svg.addEventListener('pointermove', e => {
        if (!drag) return;
        const [x, y] = pt(e);
        const dx = x - drag.x0, dy = y - drag.y0;
        drag.moved = Math.max(drag.moved, Math.hypot(dx, dy));
        const r = F.rectOf(drag.p);
        // Snap the corner to the grid.
        const nx = Math.round((drag.cx0 + dx - r.w / 2) / SNAP) * SNAP + r.w / 2;
        const ny = Math.round((drag.cy0 + dy - r.h / 2) / SNAP) * SNAP + r.h / 2;
        drag.g.setAttribute('transform', `translate(${nx - drag.cx0} ${ny - drag.cy0})`);
        drag.nx = nx; drag.ny = ny;
      });
      const end = () => {
        if (!drag) return;
        const s = entry(drag.p.id);
        if (drag.moved < 1.5 * U) {
          s.rot = (F.normRot(s.rot) + 90) % 360;
          const [w, h] = F.dims(model, drag.p.type, s.rot, toggles());
          s.cx = Math.round((s.cx - w / 2) / SNAP) * SNAP + w / 2;
          s.cy = Math.round((s.cy - h / 2) / SNAP) * SNAP + h / 2;
        } else if (drag.nx !== undefined) {
          s.cx = drag.nx; s.cy = drag.ny;
        }
        drag = null;
        saveStore();
        render();
      };
      svg.addEventListener('pointerup', end);
      svg.addEventListener('pointercancel', end);
    }

    // -------------------------------------------------------------------------
    // Page
    // -------------------------------------------------------------------------
    function span(html) { const s = document.createElement('span'); s.innerHTML = html; return s; }
    const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    function legend(mode) {
      const d = document.createElement('div'); d.className = 'legend';
      for (const [k, u] of Object.entries(model.uses)) {
        d.appendChild(span(`<i style="background:${u.hatch ? 'repeating-linear-gradient(45deg,#fff 0 3px,#ccc 3px 5px)' : u.color}"></i>${esc(u.label || k)}`));
      }
      const specs = Object.values(model.catalog);
      if (specs.some(s => s.zone)) d.appendChild(span(`<i style="border:1.5px dashed #c0392b;background:#fff"></i>${esc(L.zone)}`));
      const chairSpec = specs.find(s => s.chairs);
      if (chairSpec) d.appendChild(span(`<i style="background:#cbbfae;border-color:#8a7a63"></i>${esc(L.legendChairs || `Chair (${chairSpec.chairs.owned || 0} owned)`)} <i style="border:1px dashed #8a7a63;background:#fff"></i>${esc(L.chairsNeeded)}`));
      const parts = [];
      const used = new Set(model.floorOrder.flatMap(fk => model.floors[fk].jacks.map(j => j.kind)));
      for (const [id, k] of Object.entries(model.jackKinds)) {
        if (!k.legend || !used.has(id)) continue;
        const shape = k.shape || 'square';
        const style = shape === 'circle' ? 'border-radius:50%' : shape === 'diamond' ? 'transform:rotate(45deg) scale(.8)' : shape === 'ring' ? 'border-radius:50%' : '';
        parts.push(`<i style="background:${k.fill || '#ffb300'};border-color:${k.stroke || '#7a5200'};${style}"></i>${esc(k.legend)}`);
      }
      if (model.floorOrder.some(fk => model.floors[fk].overheads.length)) parts.push(`<i style="background:repeating-linear-gradient(45deg,#fff 0 3px,#bbb 3px 5px);border:1px dashed #b5651d"></i>${esc(L.overhead)}`);
      if (model.floorOrder.some(fk => model.floors[fk].grilles.length)) parts.push(`<i style="background:#6f6f6f;border-color:#6f6f6f;height:4px"></i>${esc(L.grille)}`);
      if (model.rules.some(r => r.kind === 'needs-outlet')) parts.push(`<i style="border:2px dashed #e69500;background:#fff"></i>${esc(L.newOutlet)}`);
      if (model.floorOrder.some(fk => model.floors[fk].fans.length)) parts.push(`<i style="border:1px dashed #9aa7b8;border-radius:50%;background:#fff"></i>${esc(L.legendFan || L.fan)}`);
      if (specs.some(s => s.clear)) parts.push(`<i style="border:1px dashed #d98a2b;background:#fdf1e2"></i>${esc(L.legendClearance || L.clearance)}`);
      if (specs.some(s => s.opens)) parts.push(`<i style="border:1px dashed #7a5c99;background:#fff"></i>${esc(L.legendOpen || L.open)}`);
      const anyFloor = test => model.floorOrder.some(fk => test(model.floors[fk]));
      if (anyFloor(f => f.rooms.some(r => r.unseen))) parts.push(`<i style="background:repeating-linear-gradient(-45deg,#f4f1ea 0 3px,#c9bfa8 3px 4px)"></i>${esc(L.unseen)}`);
      if (anyFloor(f => f.levels.length)) parts.push(`<i style="border:0;border-top:2px dashed #7a5c2e;height:0;margin-top:6px"></i>${esc(L.level)}`);
      if (Object.values(model.options).some(o => o.placements.some(p => p.hidesWall))) parts.push(`<i style="border:1px dashed #8a6d3b;background:repeating-linear-gradient(45deg,#fff 0 3px,#bbb 3px 4px)"></i>${esc(L.hiddenWall)}`);
      if (parts.length) d.appendChild(span(parts.join(' ')));
      if (mode === 'as-is') {
        d.appendChild(span(`<i style="background:#f6c3c3;border-color:#d22"></i>${esc(L.traceError)}`));
        d.appendChild(span(`<i style="border:1.5px dotted #5b7083;background:#fff"></i>${esc(L.finding)}`));
      } else d.appendChild(span(`<i style="background:#f6c3c3;border-color:#d22"></i>${esc(L.legendConflict || L.conflict)}`));
      return d;
    }

    function renderHeader() {
      document.title = house.pageTitle || model.title;
      document.getElementById('title').textContent = model.title;
      const controls = document.getElementById('controls');
      controls.innerHTML = '';
      for (const t of model.toggles) {
        const label = document.createElement('label'), box = document.createElement('input');
        box.type = 'checkbox'; box.id = 'toggle-' + t.id;
        box.onchange = e => { store[t.id] = e.target.checked; saveStore(); render(); };
        label.appendChild(box); label.appendChild(document.createTextNode(' ' + t.label));
        controls.appendChild(label);
      }
      const reset = document.createElement('button'); reset.id = 'reset'; reset.textContent = 'Reset this option';
      reset.onclick = () => { if (current === 'compare') return; store.pieces = store.pieces || {}; delete store.pieces[current]; saveStore(); render(); };
      const exp = document.createElement('button'); exp.id = 'export'; exp.textContent = 'Export feedback';
      exp.onclick = exportFeedback;
      controls.appendChild(reset); controls.appendChild(exp);
      document.getElementById('dlgClose').onclick = () => document.getElementById('dlg').close();
    }

    function renderTabs() {
      const tabs = document.getElementById('tabs');
      tabs.innerHTML = '';
      for (const k of [...optionKeys, 'compare']) {
        const b = document.createElement('button');
        b.textContent = k === 'compare' ? 'Compare all' : (model.options[k].tab || `Option ${k}`);
        if (k === current) b.className = 'on';
        b.onclick = () => { current = k; store.current = k; saveStore(); render(); };
        tabs.appendChild(b);
      }
      document.getElementById('reset').disabled = current === 'compare';
    }

    function render() {
      renderTabs();
      for (const t of model.toggles) document.getElementById('toggle-' + t.id).checked = on(t.id);
      const main = document.getElementById('main');
      main.innerHTML = '';
      main.appendChild(legend(current === 'compare' ? null : model.options[current].mode));
      if (current === 'compare') return renderCompare(main);
      const opt = model.options[current];
      const h = document.createElement('h2'); h.style.margin = '4px 0 2px'; h.style.fontSize = '17px'; h.textContent = opt.title || current; main.appendChild(h);
      if (opt.mode === 'as-is') { const rec = document.createElement('p'); rec.className = 'record'; rec.style.margin = '0 0 6px'; rec.style.fontStyle = 'italic'; rec.textContent = L.record; main.appendChild(rec); }
      if (opt.summary) { const sum = document.createElement('p'); sum.style.margin = '0 0 10px'; sum.style.maxWidth = '1500px'; sum.textContent = opt.summary; main.appendChild(sum); }
      const floors = document.createElement('div'); floors.className = 'floors';
      for (const fk of model.floorOrder) {
        const box = document.createElement('div'); box.className = 'floor';
        const t = document.createElement('h3'); t.textContent = model.floors[fk].title; box.appendChild(t);
        box.appendChild(renderFloor(current, fk, { interactive: true, width: floorWidth(fk, false) }));
        floors.appendChild(box);
      }
      main.appendChild(floors);
      const hint = document.createElement('p'); hint.className = 'hint';
      hint.textContent = L.hint || `Drag a piece to move it (snaps to ${sz(SNAP)}). Click a piece to rotate it 90°. Hover for its size. Moves are saved in this browser.`;
      main.appendChild(hint);

      const notes = document.createElement('div'); notes.className = 'notes';
      notes.innerHTML = `<div><h4>Works</h4><p></p></div><div><h4>Doesn't</h4><p></p></div>`;
      notes.children[0].querySelector('p').textContent = opt.works || '';
      notes.children[1].querySelector('p').textContent = opt.doesnt || '';
      for (const w of opt.warnings || []) { const d = document.createElement('div'); d.className = 'warn'; d.textContent = w; notes.appendChild(d); }
      const ev = evaluation(current);
      const outlets = ev.results.filter(r => r.kind === 'needs-outlet').map(r => r.detail);
      if (outlets.length) { const d = document.createElement('div'); d.className = 'warn'; d.textContent = `${L.newOutlet}: ${outlets.join('; ')}.`; notes.appendChild(d); }
      // Conflicts with no piece to mark (a bedroom with no window, a path with nothing to blame).
      const loose = ev.results.filter(r => r.severity === 'conflict' && !r.pieces.length).map(r => r.message);
      if (loose.length) { const d = document.createElement('div'); d.className = 'warn bad'; d.textContent = loose.join(' '); notes.appendChild(d); }
      const other = ev.results.filter(r => r.severity !== 'conflict' && r.severity !== 'finding' && !['needs-outlet', 'walkway', 'chairs'].includes(r.kind)).map(r => r.message);
      if (other.length) { const d = document.createElement('div'); d.className = 'warn'; d.textContent = other.join(' '); notes.appendChild(d); }
      const findings = ev.results.filter(r => r.severity === 'finding').map(r => r.message);
      if (findings.length) { const d = document.createElement('div'); d.className = 'finding'; d.textContent = `${L.finding}: ${findings.join(' ')}`; notes.appendChild(d); }
      const fb = document.createElement('div'); fb.className = 'feedback';
      fb.innerHTML = `<h4>Your feedback on option ${esc(current)}</h4>`;
      const ta = document.createElement('textarea');
      ta.placeholder = L.feedback;
      store.feedback = store.feedback || {};
      ta.value = store.feedback[current] || '';
      ta.oninput = () => { store.feedback[current] = ta.value; saveStore(); };
      fb.appendChild(ta); notes.appendChild(fb);
      main.appendChild(notes);
      main.appendChild(sizesTable());
    }

    function renderCompare(main) {
      const grid = document.createElement('div'); grid.className = 'compare';
      for (const k of optionKeys) {
        const opt = model.options[k];
        const card = document.createElement('div'); card.className = 'card';
        const h = document.createElement('h3'); h.textContent = opt.title || k; card.appendChild(h);
        const floors = document.createElement('div'); floors.className = 'floors';
        for (const fk of model.floorOrder) {
          const box = document.createElement('div'); box.className = 'floor';
          box.appendChild(renderFloor(k, fk, { interactive: false, width: floorWidth(fk, true) }));
          floors.appendChild(box);
        }
        card.appendChild(floors);
        const w = document.createElement('p'); w.innerHTML = '<b>Works:</b> '; w.appendChild(document.createTextNode(opt.works || '')); card.appendChild(w);
        const d = document.createElement('p'); d.innerHTML = '<b>Doesn\'t:</b> '; d.appendChild(document.createTextNode(opt.doesnt || '')); card.appendChild(d);
        const f = (store.feedback || {})[k];
        if (f) { const fp = document.createElement('p'); fp.innerHTML = '<b>Your notes:</b> '; fp.appendChild(document.createTextNode(f)); card.appendChild(fp); }
        card.style.cursor = 'pointer';
        card.onclick = () => { current = k; store.current = k; saveStore(); render(); };
        grid.appendChild(card);
      }
      main.appendChild(grid);
    }

    function sizesTable() {
      const d = document.createElement('details'); d.className = 'sizes';
      d.innerHTML = `<summary>${esc(L.sizes)}</summary>`;
      const t = document.createElement('table');
      t.innerHTML = '<tr><th>Piece</th><th>Width</th><th>Depth</th><th></th></tr>' + Object.values(model.catalog).map(s => {
        const st = sizeText(s);
        return `<tr><td>${esc(s.label)}</td><td>${sz(s.w)}${st.variants.map(v => ` (${esc(v)})`).join('')}</td><td>${sz(s.d)}</td><td>${s.est ? 'est.' : 'measured'}${s.note ? ' (' + esc(s.note) + ')' : ''}</td></tr>`;
      }).join('');
      d.appendChild(t);
      return d;
    }

    function exportFeedback() {
      const out = { house: model.id, exportedAt: new Date().toISOString(), units: model.units, toggles: toggles(), options: {} };
      for (const k of optionKeys) {
        const defs = Object.fromEntries(F.defaultPieces(model, k).map(p => [p.id, p]));
        const saved = (store.pieces || {})[k] || [];
        const moved = F.pieces(model, k, { toggles: toggles(), state: saved, everything: true }).filter(p => {
          const d = defs[p.id], s = saved.find(x => x.id === p.id);
          return s && (!d || d.cx !== p.cx || d.cy !== p.cy || d.rot !== p.rot);
        }).map(p => {
          const r = F.rectOf(p);
          return { id: p.id, piece: p.label, floor: p.floor, left: r.x, top: r.y, rot: p.rot };
        });
        out.options[k] = { title: model.options[k].title || k, feedback: (store.feedback || {})[k] || '', moved };
      }
      const text = JSON.stringify(out, null, 2);
      const dlg = document.getElementById('dlg');
      document.getElementById('dlgText').value = text;
      const msg = document.getElementById('dlgMsg');
      const fallback = () => {
        const ta = document.getElementById('dlgText'); ta.focus(); ta.select();
        let ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
        msg.textContent = ok ? L.copied : L.copyByHand;
      };
      dlg.showModal();
      if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(() => { msg.textContent = L.copied; }, fallback);
      else fallback();
    }

    renderHeader();
    render();
    return { model, render };
  }

  root.FloorfitViewer = { start };
}(typeof globalThis !== 'undefined' ? globalThis : this));
