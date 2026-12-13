import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../src/renderer/js/icons.js', import.meta.url), 'utf8');
const body = src.replace('export const IconNames', 'const IconNames').replace('export function icon', 'function icon').replace('export function setIcon', 'function setIcon').replace('export default icon;', '');
const mod = await import('data:text/javascript,' + encodeURIComponent(body + '\nexport { IconNames, icon };'));

test('every icon path is well-formed', () => {
  for (const name of mod.IconNames) {
    const svg = mod.icon(name, 16);
    // Either a plain path, or path + dot circles (Lucide "h.01" glyphs).
    assert.match(svg, /^<svg[^>]*>(<path d="[^"]+"\/>|<circle [^>]+\/>)+<\/svg>$/, name);
    assert.doesNotMatch(svg, /undefined|NaN/, name);
  }
});

test('dot glyphs render as visible circles, not invisible hairlines', () => {
  for (const name of ['more', 'dots', 'grip', 'list', 'grid-dots']) {
    const svg = mod.icon(name, 14);
    assert.match(svg, /<circle [^>]*r="1\.4"[^>]*fill="currentColor"/, `${name} should have filled dots`);
    assert.doesNotMatch(svg, /h\.01/, `${name} should not keep zero-length strokes`);
  }
});

test('unknown icons fall back gracefully', () => {
  assert.match(mod.icon('no-such-icon'), /<svg/);
});
