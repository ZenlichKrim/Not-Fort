import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const root = new URL('../src/renderer/js/', import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, root), 'utf8');

function inlineUtils(src) {
  const u = read('lib/utils.js').replace(/^export (function|class|const|let)/gm, '$1');
  return src
    .replace(/import\s*\{[^}]*\}\s*from\s*'[^']*utils\.js';?/g, '')
    + "\n" + u.replace(/import[^;]+;/g, '') + `\nexport { escapeHtml };`;
}

function loadAsModule(p, names) {
  const src = read(p).replace(/^export (function|class|const|let)/gm, '$1');
  return import('data:text/javascript,' + encodeURIComponent(src + `\nexport { ${names.join(', ')} };`));
}

function loadWithUtils(p, names) {
  let src = read(p).replace(/^export (function|class|const|let)/gm, '$1');
  src = src.replace(/import\s*\{[^}]*\}\s*from\s*'[^']*utils\.js';?/g, '');
  const utils = read('lib/utils.js').replace(/^export (function|class|const|let)/gm, '$1');
  return import('data:text/javascript,' + encodeURIComponent(utils + '\n' + src + `\nexport { ${names.join(', ')} };`));
}

test('calculator evaluates arithmetic and units', async () => {
  const m = await loadAsModule('blocks/calc.js', ['evaluateLine', 'convertUnits']);
  assert.equal(m.evaluateLine('2 + 2 * 5').value, 12);
  assert.equal(m.evaluateLine('(3 + 4) / 2').value, 3.5);
  assert.equal(m.evaluateLine('200 * 10%').value, 20);
  assert.equal(m.evaluateLine('hello world'), null);
  assert.equal(m.evaluateLine('100 / 0'), null);
  assert.equal(m.convertUnits('12 км в м').value, 12000);
});

test('mermaid-lite renders a flow chart from a tiny DSL', async () => {
  const m = await loadWithUtils('blocks/mermaid-lite.js', ['renderMermaid']);
  const svg = m.renderMermaid('flowchart LR\n  Идея --> Прототип\n  Прототип -->|тест| Запуск', { theme: 'light' });
  assert.match(svg, /^<svg/);
  assert.match(svg, /Идея/);
  assert.match(svg, /Прототип/);
  assert.match(svg, /Запуск/);
  assert.match(svg, /тест/);
  assert.match(svg, /<marker/);
});

test('task progress counts task items', async () => {
  const m = await loadAsModule('lib/tasks.js', ['taskProgress']);
  const doc = { type: 'doc', content: [
    { type: 'taskList', content: [
      { type: 'taskItem', attrs: { checked: true }, content: [] },
      { type: 'taskItem', attrs: { checked: false }, content: [] }
    ] }
  ] };
  assert.deepEqual(m.taskProgress(doc), { done: 1, total: 2 });
});

test('stats count words and tasks', async () => {
  const m = await loadAsModule('blocks/stats.js', ['noteStats', 'checklistStats']);
  const s = m.noteStats('Первый абзац текста. Второе предложение!\n\nЕщё абзац');
  assert.equal(s.words, 7);
  assert.ok(s.readSeconds >= 0);
  const checks = m.checklistStats({ type: 'doc', content: [{ type: 'taskItem', attrs: { checked: true }, content: [] }] });
  assert.equal(checks.done, 1);
});

test('templates produce valid docs with every node type declared', async () => {
  // Templates reference nodes; import them and check structure.
  const m = await loadAsModule('lib/templates.js', ['BUILTIN_TEMPLATES', 'templateDoc']);
  assert.ok(m.BUILTIN_TEMPLATES.length >= 8);
  const gameTpl = m.BUILTIN_TEMPLATES.find(t => t.id === 'game');
  const doc = m.templateDoc(gameTpl);
  assert.equal(doc.type, 'doc');
  assert.ok(doc.content.length > 8);
  const types = new Set();
  const walk = (n) => { types.add(n.type); (n.content || []).forEach(walk); };
  walk(doc);
  assert.ok(types.has('heading'));
  assert.ok(types.has('table'));
  assert.ok(types.has('draw'));
  assert.ok(types.has('codeBlock'));
});

test('every editor node type used in templates is registered', async () => {
  const editorsrc = read('editor/nodes.js') + read('editor/mermaid-node.js');
  const registered = new Set();
  for (const m of editorsrc.matchAll(/name:\s*'([a-zA-Z]+)'/g)) registered.add(m[1]);
  // Standard Tiptap nodes + our custom list
  for (const t of ['paragraph', 'heading', 'bulletList', 'orderedList', 'listItem', 'taskList', 'taskItem', 'blockquote', 'codeBlock', 'horizontalRule', 'table', 'tableRow', 'tableCell', 'tableHeader', 'image', 'hardBreak', 'text']) registered.add(t);
  const tpl = read('lib/templates.js');
  const used = new Set([...tpl.matchAll(/type:\s*'([a-zA-Z]+)'/g)].map(m => m[1]));
  used.add('folder');
  for (const t of used) {
    if (['doc', 'file', 'folder'].includes(t)) continue;
    // board element types, not editor nodes:
    if (t === 'frame' || t === 'card') continue;
    assert.ok(registered.has(t), `template uses unregistered node type: ${t}`);
  }
});
