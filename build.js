'use strict';
// Builds one self-contained HTML file: the engine, the viewer, the styles, and the house data inlined, so it
// opens by double-click from file://.
const fs = require('fs');
const path = require('path');

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.webp': 'image/webp' };

// Inline each floor's background image as a data URI, so the page has no outside files.
function withImages(house, baseDir) {
  const out = JSON.parse(JSON.stringify(house));
  for (const floor of Object.values(out.floors || {})) {
    const img = floor.image;
    if (!img || !img.path || img.href) continue;
    const file = path.resolve(baseDir, img.path);
    const mime = MIME[path.extname(file).toLowerCase()];
    if (!mime) throw new Error(`floor image ${img.path}: unsupported type`);
    img.href = `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`;
  }
  return out;
}

const script = src => src.replace(/<\/script/gi, '<\\/script');
const json = value => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const escHtml = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function buildHtml(house, opts) {
  opts = opts || {};
  const dir = __dirname;
  const engine = fs.readFileSync(path.join(dir, 'engine.js'), 'utf8');
  const viewer = fs.readFileSync(path.join(dir, 'viewer.js'), 'utf8');
  const css = fs.readFileSync(path.join(dir, 'viewer.css'), 'utf8');
  // Load once here so a broken house file fails the build instead of the page.
  require('./engine.js').load(house);
  const data = withImages(house, opts.baseDir || process.cwd());
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escHtml(house.pageTitle || house.title || house.id)}</title>
<style>
${css}</style>
</head>
<body>
<header>
  <h1 id="title"></h1>
  <div class="tabs" id="tabs"></div>
  <div class="controls" id="controls"></div>
</header>
<main id="main"></main>
<dialog id="dlg">
  <p id="dlgMsg"></p>
  <textarea id="dlgText" readonly></textarea>
  <p><button id="dlgClose">Close</button></p>
</dialog>
<script>
${script(engine)}</script>
<script>
${script(viewer)}</script>
<script>
FloorfitViewer.start(${json(data)});
</script>
</body>
</html>
`;
}

module.exports = { buildHtml };
