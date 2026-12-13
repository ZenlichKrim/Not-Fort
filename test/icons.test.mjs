import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../src/renderer/js/icons.js', import.meta.url), 'utf8');
const body = src.replace('export const IconNames', 'const IconNames').replace('export function icon', 'function icon').replace('export function setIcon', 'function setIcon').replace('export default icon;', '');
const mod = await import('data:text/javascript,' + encodeURIComponent(body + '\nexport { IconNames, icon };'));

test('every icon path is well-formed', () => {
  for (const name of mod.IconNames) {
    const svg = mod.icon(name, 16);
    assert.match(svg, /^<svg[^>]*><path d="[^"]+"\/><\/svg>$/, name);
    assert.doesNotMatch(svg, /undefined|NaN/, name);
  }
});

test('unknown icons fall back gracefully', () => {
  assert.match(mod.icon('no-such-icon'), /<svg/);
});
