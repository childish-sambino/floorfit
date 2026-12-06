'use strict';
// Fails when a file git tracks (or would track) contains a term from the deny-list file named by
// FLOORFIT_DENYLIST: one term per line, # for comments. A failure names the file, the line, and the term's
// number, never the term. Skips, and says so, when the variable is unset.
//
// Run: FLOORFIT_DENYLIST=/path/to/denylist.txt node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const REPO = path.join(__dirname, '..');

function termsFrom(file) {
  return fs.readFileSync(file, 'utf8').split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#'));
}

// Case-insensitive, whole words, and any run of spaces, hyphens, or underscores stands for any other.
function pattern(term) {
  const body = term.split(/[\s_-]+/).filter(Boolean).map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\s_-]+');
  return new RegExp(`(?<![A-Za-z0-9])${body}(?![A-Za-z0-9])`, 'i');
}

function repoFiles(repo) {
  return execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: repo }).toString().split('\0').filter(Boolean);
}

// [file, line number, 1-based term number] for each matching line. Binary files are skipped.
function findHits(root, files, patterns) {
  const hits = [];
  for (const name of files) {
    const full = path.join(root, name);
    let st;
    try { st = fs.lstatSync(full); } catch (e) { continue; }
    if (!st.isFile()) continue;
    const buf = fs.readFileSync(full);
    if (buf.includes(0)) continue;
    buf.toString('utf8').split('\n').forEach((line, i) => {
      patterns.forEach((re, n) => { if (re.test(line)) hits.push([name, i + 1, n + 1]); });
    });
  }
  return hits;
}

test('a planted term is found whatever its spacing or case, and only as a whole word', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'floorfit-privacy-'));
  fs.writeFileSync(path.join(dir, 'a.md'), 'Lives on Elm-Street.\nA cask of oak.\nOAK\nElm_street again\nOakland and Elmwood Street\n');
  const hits = findHits(dir, ['a.md'], ['Elm Street', 'Oak'].map(pattern));
  assert.deepEqual(hits, [['a.md', 1, 1], ['a.md', 2, 2], ['a.md', 3, 2], ['a.md', 4, 1]]);
});

const listFile = process.env.FLOORFIT_DENYLIST;
test('no tracked file carries a deny-listed term', { skip: listFile ? false : 'FLOORFIT_DENYLIST is not set, so this checks nothing' }, () => {
  const terms = termsFrom(listFile);
  assert.ok(terms.length > 0, `${listFile} has no terms`);
  const hits = findHits(REPO, repoFiles(REPO), terms.map(pattern));
  assert.deepEqual(hits, [], hits.map(([f, l, n]) => `${f}:${l}: deny-list term #${n}`).join('\n'));
});

module.exports = { pattern, findHits };
