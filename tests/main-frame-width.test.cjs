/* eslint-env node */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const css = fs.readFileSync(path.join(root, 'css', 'ui-02-structural-layout.css'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

assert.match(css, /@media \(min-width: 768px\)[\s\S]*\.main-content\s*\{[\s\S]*padding-inline: clamp\(\.75rem, 1\.2vw, 1\.25rem\)/);
assert.match(css, /\.main-content > #viewContainer\s*\{[\s\S]*padding-inline: clamp\(\.75rem, 1\.2vw, 1\.25rem\)/);
const styles = [...html.matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*\bhref="css\/ui-02-structural-layout\.css\?v=(\d{10})"/g)];
assert.equal(styles.length, 1, 'Load the versioned structural stylesheet exactly once');
assert.ok(Number(styles[0][1]) >= 2026111901, 'Do not restore the pre-width-fix stylesheet');

console.log('main-frame-width: PASS');
