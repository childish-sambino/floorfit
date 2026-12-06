#!/usr/bin/env node
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const F = require('./engine.js');
const { place, PREFERENCES } = require('./place.js');
const { buildHtml } = require('./build.js');
const { formatJson } = require('./format.js');
const { audit, formatAudit } = require('./audit.js');
const { frames, MissingTool } = require('./frames.js');

const HELP = `floorfit: lay furniture out on a floor plan and check it against rules.

Usage:
  floorfit check <house.json> [--option ID ...] [--moves export.json] [--toggle ID ...] [--json]
  floorfit place <house.json> --option ID --piece ID [--piece ID ...] [--room ROOM] [--free ID,ID]
                 [--prefer ${PREFERENCES.join('|')} ...] [--top N] [--step N] [--toggle ID ...] [--save NEW_ID] [--json]
  floorfit build <house.json> [-o out.html]
  floorfit shot  <house.json> --option ID|compare -o out.png [--toggle ID ...] [--width 1600] [--height 1500]
  floorfit audit <house.json> --fixtures notes.json [notes.json ...] [--tolerance N] [--independent] [--json]
  floorfit frames <video> -o <dir> [--fps 6] [--per 0.5] [--no-sheets] [--json]

check exits 1 when any checked option has a conflict. audit exits 1 when a noted fixture is missing,
off by more than the tolerance, or in a room the house file doesn't have.`;

class UsageError extends Error {}

function parseArgs(argv) {
  const args = { _: [], option: [], piece: [], free: [], prefer: [], toggle: [], fixtures: [] };
  const multi = new Set(['option', 'piece', 'free', 'prefer', 'toggle', 'fixtures']);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-o') { args.out = argv[++i]; continue; }
    if (a === '-h' || a === '--help') { args.help = true; continue; }
    if (!a.startsWith('--')) { args._.push(a); continue; }
    const key = a.slice(2);
    if (key === 'json' || key === 'independent' || key === 'no-sheets') { args[key === 'no-sheets' ? 'noSheets' : key] = true; continue; }
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) throw new UsageError(`${a} needs a value`);
    i++;
    if (multi.has(key)) {
      args[key].push(...value.split(',').map(s => s.trim()).filter(Boolean));
      // --prefer and --fixtures take several values in a row.
      while ((key === 'prefer' || key === 'fixtures') && argv[i + 1] && !argv[i + 1].startsWith('-')) args[key].push(argv[++i]);
    } else args[key] = value;
  }
  return args;
}

function readHouse(file) {
  if (!file) throw new UsageError('give a house file');
  let house;
  try { house = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { throw new UsageError(`can't read ${file}: ${e.message}`); }
  return house;
}

function toggleArgs(model, ids) {
  const out = {};
  for (const id of ids) {
    if (!model.toggles.some(t => t.id === id)) throw new UsageError(`no toggle "${id}" (have ${model.toggles.map(t => t.id).join(', ') || 'none'})`);
    out[id] = true;
  }
  return out;
}

// A viewer "Export feedback" file as per-option state. Positions in it are top-left corners under the
// toggles it was exported with, so the centers come from those sizes.
function movesFrom(model, exported) {
  const togg = exported.toggles || (exported.tableExtended != null ? { extended: !!exported.tableExtended } : {});
  const t = F.toggleState(model, togg);
  const out = {};
  for (const [key, o] of Object.entries(exported.options || {})) {
    if (!model.options[key]) continue;
    const defs = F.defaultPieces(model, key);
    out[key] = [];
    for (const m of o.moved || []) {
      const d = defs.find(p => p.id === m.id);
      if (!d) continue;
      const rot = F.normRot(m.rot != null ? m.rot : d.rot);
      const [w, h] = F.dims(model, d.type, rot, t);
      const left = m.left != null ? m.left : m.left_in, top = m.top != null ? m.top : m.top_in;
      out[key].push({ id: m.id, rot, cx: left + w / 2, cy: top + h / 2 });
    }
  }
  return out;
}

function outletLines(model, ev, pieces) {
  const lines = [];
  const rules = model.rules.filter(r => r.kind === 'needs-outlet');
  for (const p of pieces) {
    const rule = rules.find(r => F.selects(p, r.pieces) && !F.has(p, r.except));
    if (!rule) continue;
    const o = F.nearestOutlet(model, p, rule.outlets && rule.outlets.kinds);
    lines.push({ floor: p.floor, piece: p.id, label: p.label, distance: o ? o.distance : null, outlet: o ? (o.jack.label || o.jack.kind) : null });
  }
  return lines;
}

function clearanceLines(model, pieces) {
  const lines = [];
  const clearRule = model.rules.find(r => r.kind === 'clearance');
  for (const p of pieces) {
    const f = F.facing(p), b = [-f[0], -f[1]], perp = [-f[1], f[0]], np = [-perp[0], -perp[1]];
    const free = (dir, ignore) => F.freeDistance(model, p, dir, pieces, ignore);
    if (p.spec.clear && clearRule && F.selects(p, clearRule.pieces)) {
      const c = p.spec.clear;
      const ignore = q => F.has(q, clearRule.ignore) || F.has(q, c.allowOverlap);
      const parts = [];
      if (c.back) parts.push(`${F.fmtLen(c.back, model.units)} behind (has ${fmtFree(free(b, ignore), model)})`);
      if (c.front) parts.push(`${F.fmtLen(c.front, model.units)} in front (has ${fmtFree(free(f, ignore), model)})`);
      if (c.side) parts.push(`${F.fmtLen(c.side, model.units)} at each side (has ${fmtFree(free(perp, ignore), model)} and ${fmtFree(free(np, ignore), model)})`);
      lines.push({ floor: p.floor, piece: p.id, label: p.label, text: `${c.name || 'clearance'}: ${parts.join(', ')}` });
    }
    const sideRule = model.rules.find(r => r.kind === 'open-sides' && F.selects(p, r.pieces));
    if (sideRule) {
      const ignore = q => F.has(q, sideRule.ignore);
      const parts = [];
      if (sideRule.side) parts.push(`${F.fmtLen(sideRule.side, model.units)} at each side (has ${fmtFree(free(perp, ignore), model)} and ${fmtFree(free(np, ignore), model)})`);
      if (sideRule.front) parts.push(`${F.fmtLen(sideRule.front, model.units)} at the ${sideRule.frontName || 'front'} (has ${fmtFree(free(f, ignore), model)})`);
      lines.push({ floor: p.floor, piece: p.id, label: p.label, text: `needs ${parts.join(', ')}` });
    }
  }
  return lines;
}
const fmtFree = (n, model) => (n === Infinity ? 'open' : F.fmtDist(n, model.units));

function check(args) {
  const house = readHouse(args._[1]);
  const model = F.load(house);
  const toggles = toggleArgs(model, args.toggle);
  const keys = args.option.length ? args.option : model.optionOrder;
  for (const k of keys) if (!model.options[k]) throw new UsageError(`no option "${k}" (have ${model.optionOrder.join(', ')})`);
  let moves = {};
  if (args.moves) {
    let exported;
    try { exported = JSON.parse(fs.readFileSync(args.moves, 'utf8')); } catch (e) { throw new UsageError(`can't read ${args.moves}: ${e.message}`); }
    moves = movesFrom(model, exported);
  }
  const report = { house: model.id, toggles: F.toggleState(model, toggles), options: [] };
  for (const key of keys) {
    const state = moves[key];
    const ev = F.evaluate(model, key, { toggles, state });
    const pieces = F.pieces(model, key, { toggles, state });
    report.options.push({
      id: key, title: model.options[key].title || key, mode: ev.mode, pass: ev.pass, moved: (state || []).map(s => s.id),
      results: ev.results.map(r => ({ severity: r.severity, class: r.class, ...(r.traceError ? { traceError: true } : {}), ...(r.was ? { was: r.was } : {}),
        rule: r.rule, kind: r.kind, floor: r.floor, pieces: r.pieces, message: r.message })),
      outlets: outletLines(model, ev, pieces), clearances: clearanceLines(model, pieces),
    });
  }
  if (args.json) process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  else process.stdout.write(formatCheck(model, report));
  return report.options.every(o => o.pass) ? 0 : 1;
}

function formatCheck(model, report) {
  const out = [];
  const on = model.toggles.filter(t => !t.layer && report.toggles[t.id]).map(t => t.label);
  if (on.length) out.push(`Toggles on: ${on.join(', ')}`);
  for (const o of report.options) {
    out.push(`${o.pass ? 'PASS' : 'FAIL'}  ${o.title}${o.moved.length ? `  (with ${o.moved.length} moved: ${o.moved.join(', ')})` : ''}`);
    if (o.mode === 'as-is') out.push('  A record of the house as it stands: a trace error is something reality can\'t do, so the trace or a measurement is wrong.');
    for (const fk of model.floorOrder) {
      const results = o.results.filter(r => r.floor === fk);
      const outlets = o.outlets.filter(l => l.floor === fk), clear = o.clearances.filter(l => l.floor === fk);
      if (!results.length && !outlets.length && !clear.length) continue;
      out.push(`  ${model.floors[fk].title}`);
      for (const r of results.filter(x => x.severity === 'conflict')) out.push(`    ${r.traceError ? 'trace error' : 'conflict '} ${r.message}`);
      for (const r of results.filter(x => x.severity === 'warning')) out.push(`    warning   ${r.message}`);
      for (const r of results.filter(x => x.severity === 'preference')) out.push(`    prefer    ${r.message}`);
      for (const r of results.filter(x => x.severity === 'note')) out.push(`    note      ${r.message}`);
      for (const l of outlets) out.push(`    outlet    ${l.label}: ${l.distance == null ? 'no outlet on its side of the wall' : `nearest is ${F.fmtDist(l.distance, model.units)} away (${l.outlet})`}`);
      for (const l of clear) out.push(`    clearance ${l.label}: ${l.text}`);
      const findings = results.filter(x => x.severity === 'finding');
      if (findings.length) {
        out.push('    Findings: where the house falls short of the rules');
        for (const r of findings) out.push(`      ${r.message}`);
      }
    }
  }
  const failed = report.options.filter(o => !o.pass).length;
  out.push(`${report.options.length - failed} of ${report.options.length} options pass.`);
  return out.join('\n') + '\n';
}

function placeCmd(args) {
  const file = args._[1];
  const house = readHouse(file);
  const model = F.load(house);
  if (args.option.length !== 1) throw new UsageError('place needs one --option');
  if (!args.piece.length) throw new UsageError('place needs at least one --piece');
  const key = args.option[0];
  if (!model.options[key]) throw new UsageError(`no option "${key}"`);
  for (const p of args.prefer) if (!PREFERENCES.includes(p)) throw new UsageError(`unknown preference "${p}" (use ${PREFERENCES.join(', ')})`);
  const toggles = toggleArgs(model, args.toggle);
  const top = args.top ? Number(args.top) : 5;
  const started = Date.now();
  const res = place(model, key, { pieces: args.piece, free: args.free, room: args.room, prefer: args.prefer, top, toggles, step: args.step ? Number(args.step) : undefined });
  const seconds = (Date.now() - started) / 1000;
  if (args.json) {
    process.stdout.write(JSON.stringify({ ...res, results: res.results.map(r => ({ ...r, evaluation: undefined })), seconds }, null, 2) + '\n');
  } else {
    const out = [];
    for (const r of res.rooms) out.push(`${r.piece}: in ${r.roomName}${r.entry ? `, entry door "${r.entry}"` : ', no entry door found'}`);
    out.push(`Option ${key}, preferring ${res.prefer.join(', ') || 'nothing in particular'}. Tried ${res.searched} spots in ${seconds.toFixed(1)} s; ${res.passing} full layouts added no conflict.`);
    if (!res.results.length) out.push('No spot passes every rule.');
    res.results.forEach((r, i) => {
      const prefs = Object.entries(r.preferences).map(([id, v]) => `${id}: ` + Object.entries(v).map(([k, n]) => `${k} ${Math.round(n * 100)}%`).join(', ')).join('; ');
      out.push(`${i + 1}. score ${r.score}${prefs ? `  (${prefs})` : ''}`);
      for (const p of r.pieces) out.push(`   ${p.id}: x ${p.x}, y ${p.y}, rot ${p.rot}. ${cap(p.description)}.`);
      const warns = r.evaluation ? r.evaluation.results.filter(x => x.severity === 'warning' && x.pieces.some(id => r.pieces.some(p => p.id === id))) : [];
      for (const w of warns) out.push(`   warning: ${w.message}`);
    });
    process.stdout.write(out.join('\n') + '\n');
  }
  if (args.save && res.results.length) {
    const best = res.results[0];
    if (house.options[args.save]) throw new UsageError(`option "${args.save}" already exists`);
    house.options[args.save] = {
      extends: key,
      title: `${args.save}. ${model.options[key].title || key}, with ${best.pieces.map(p => p.id).join(' and ')} placed by floorfit`,
      summary: `Option ${key} with ${best.pieces.map(p => `${p.id} at ${p.description}`).join('; ')}.`,
      add: best.pieces.map(p => {
        const pl = (model.options[key].placements.find(x => x.id === p.id)) || { id: p.id, type: p.type, floor: p.floor };
        return { ...pl, floor: p.floor, x: p.x, y: p.y, rot: p.rot };
      }),
    };
    fs.writeFileSync(file, formatJson(house) + '\n');
    if (!args.json) process.stdout.write(`Saved the best layout as option ${args.save} in ${file}.\n`);
  }
  return 0;
}
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

function buildCmd(args) {
  const file = args._[1];
  const house = readHouse(file);
  const out = args.out || file.replace(/\.json$/i, '') + '.html';
  fs.writeFileSync(out, buildHtml(house, { baseDir: path.dirname(path.resolve(file)) }));
  process.stdout.write(`Wrote ${out}\n`);
  return 0;
}

function findChrome() {
  const candidates = [process.env.FLOORFIT_CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
  return candidates.find(c => c && fs.existsSync(c)) || null;
}

function shotCmd(args) {
  const file = args._[1];
  const house = readHouse(file);
  const model = F.load(house);
  if (args.option.length !== 1) throw new UsageError('shot needs one --option (or --option compare)');
  const key = args.option[0];
  if (key !== 'compare' && !model.options[key]) throw new UsageError(`no option "${key}"`);
  if (!args.out) throw new UsageError('shot needs -o out.png');
  const on = Object.keys(toggleArgs(model, args.toggle));
  const query = on.length ? '?' + on.map(encodeURIComponent).join('&') : '';
  const chrome = findChrome();
  if (!chrome) { process.stdout.write('Google Chrome isn\'t installed (or set FLOORFIT_CHROME), so no screenshot was taken.\n'); return 0; }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'floorfit-shot-'));
  try {
    const html = path.join(dir, 'page.html');
    fs.writeFileSync(html, buildHtml(house, { baseDir: path.dirname(path.resolve(file)) }));
    const out = path.resolve(args.out);
    const r = spawnSync(chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--user-data-dir=${path.join(dir, 'profile')}`,
      `--window-size=${args.width || 1600},${args.height || 1500}`, '--virtual-time-budget=3000', `--screenshot=${out}`, `file://${html}${query}#${encodeURIComponent(key)}`], { encoding: 'utf8' });
    if (r.status !== 0 || !fs.existsSync(out)) throw new Error(`Chrome failed: ${(r.stderr || '').trim().split('\n').slice(-3).join(' ')}`);
    process.stdout.write(`Wrote ${args.out}\n`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return 0;
}

function auditCmd(args) {
  const file = args._[1];
  const model = F.load(readHouse(file));
  if (!args.fixtures.length) throw new UsageError('audit needs --fixtures with at least one notes file');
  const entries = [];
  for (const f of args.fixtures) {
    const data = readHouse(f);
    const list = Array.isArray(data) ? data : data.fixtures || Object.values(data).find(Array.isArray);
    if (!Array.isArray(list)) throw new UsageError(`${f} should be a list of fixtures, or { "fixtures": [...] }`);
    entries.push(...list);
  }
  const results = audit(model, entries, { tolerance: args.tolerance != null ? Number(args.tolerance) : undefined });
  // Notes and a trace made from the same photos agree by construction; only an independent source (a tape,
  // a plan, the person's review) shows they're right.
  const warning = args.independent ? null : 'These notes and the trace came from the same photos and video, so a match shows they agree, not that they\'re right. '
    + 'Check them against a tape measure, a plan, or the person\'s review, and pass --independent when the notes come from one of those.';
  if (args.json) process.stdout.write(JSON.stringify({ house: model.id, independent: !!args.independent, warning, results }, null, 2) + '\n');
  else process.stdout.write(`Audit of ${entries.length} noted fixtures against ${path.basename(file)}\n` + formatAudit(results) + (warning ? `\n${warning}\n` : ''));
  return results.some(r => ['off', 'missing', 'unknown-room'].includes(r.status)) ? 1 : 0;
}

function framesCmd(args) {
  const video = args._[1];
  if (!video) throw new UsageError('frames needs a video');
  if (!args.out) throw new UsageError('frames needs -o <dir>');
  let res;
  try {
    res = frames(video, args.out, { fps: args.fps ? Number(args.fps) : undefined, per: args.per ? Number(args.per) : undefined, sheets: !args.noSheets });
  } catch (e) {
    if (e instanceof MissingTool) { process.stderr.write(`floorfit: ${e.message}\n`); return 2; }
    throw e;
  }
  if (args.json) process.stdout.write(JSON.stringify(res, null, 2) + '\n');
  else {
    process.stdout.write(`${path.basename(video)}: ${res.duration ? res.duration.toFixed(1) + ' s, ' : ''}${res.portrait ? 'portrait' : 'landscape'}${res.rotation ? ` (turned ${res.rotation} degrees)` : ''}${res.hdr ? ', HDR' : ''}\n`);
    process.stdout.write(`Scored ${res.frames} frames at ${res.fps} fps; kept the sharpest of each ${res.per} s: ${res.kept.length} in ${args.out}, listed in sharpest.csv`
      + `${res.sheets.length ? `, with ${res.sheets.length} contact sheet${res.sheets.length > 1 ? 's' : ''}` : ''}.\n`);
  }
  return 0;
}

function main(argv) {
  let args;
  try {
    args = parseArgs(argv);
    if (args.help || !args._.length) { process.stdout.write(HELP + '\n'); return args.help ? 0 : 2; }
    const cmd = args._[0];
    if (cmd === 'check') return check(args);
    if (cmd === 'place') return placeCmd(args);
    if (cmd === 'build') return buildCmd(args);
    if (cmd === 'shot') return shotCmd(args);
    if (cmd === 'audit') return auditCmd(args);
    if (cmd === 'frames') return framesCmd(args);
    throw new UsageError(`unknown command "${cmd}"`);
  } catch (e) {
    process.stderr.write(`floorfit: ${e.message}\n`);
    if (!(e instanceof UsageError) && process.env.FLOORFIT_DEBUG) process.stderr.write(e.stack + '\n');
    return e instanceof UsageError ? 2 : 1;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { main, parseArgs, movesFrom };
