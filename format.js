'use strict';
// JSON for house files: anything that fits on one line within `width` stays on one line, so placements,
// walls, and points read as rows instead of towers of brackets.

function formatJson(value, width = 120) {
  return fmt(value, '', 0, width);
}

// `col` is the column the value starts at; `indent` is the indent of the line it starts on.
function fmt(value, indent, col, width) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value === undefined ? null : value);
  const flat = spaced(value);
  if (col + flat.length <= width) return flat;
  const inner = indent + '  ';
  if (Array.isArray(value)) {
    if (!value.length) return '[]';
    return '[\n' + value.map(v => inner + fmt(v, inner, inner.length, width)).join(',\n') + '\n' + indent + ']';
  }
  const keys = Object.keys(value).filter(k => value[k] !== undefined);
  if (!keys.length) return '{}';
  return '{\n' + keys.map(k => {
    const head = inner + JSON.stringify(k) + ': ';
    return head + fmt(value[k], inner, head.length, width);
  }).join(',\n') + '\n' + indent + '}';
}

// One-line JSON with a space after colons and commas, for readability.
function spaced(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value === undefined ? null : value);
  if (Array.isArray(value)) return '[' + value.map(spaced).join(', ') + ']';
  const keys = Object.keys(value).filter(k => value[k] !== undefined);
  if (!keys.length) return '{}';
  return '{ ' + keys.map(k => JSON.stringify(k) + ': ' + spaced(value[k])).join(', ') + ' }';
}

module.exports = { formatJson };
