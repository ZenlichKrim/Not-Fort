import test from 'node:test';
import assert from 'node:assert/strict';

const src = (await import('node:fs')).readFileSync(new URL('../src/renderer/js/lib/utils.js', import.meta.url), 'utf8');
const mod = await import('data:text/javascript,' + encodeURIComponent(src));

test('slugify transliterates Russian titles', () => {
  assert.equal(mod.slugify('Проект «Ветер» v2'), 'proekt-veter-v2');
  assert.equal(mod.slugify('  Hello   World  '), 'hello-world');
  assert.equal(mod.slugify(''), 'page');
});

test('plainTextFrom walks a Tiptap doc', () => {
  const doc = { type: 'doc', content: [
    { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Заголовок' }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'Первый абзац.' }] },
    { type: 'taskList', content: [
      { type: 'taskItem', attrs: { checked: false }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Задача' }] }] }
    ] }
  ] };
  const text = mod.plainTextFrom(doc);
  assert.match(text, /Заголовок/);
  assert.match(text, /Первый абзац/);
  assert.match(text, /Задача/);
});

test('countWords handles Russian + numbers', () => {
  assert.equal(mod.countWords('Привет мир'), 2);
  assert.equal(mod.countWords('Числа 12 и 3,5 работают'), 6);
  assert.equal(mod.countWords(''), 0);
});

test('fuzzyScore prefers prefix matches', () => {
  assert.ok(mod.fuzzyScore('про', 'Проект') > mod.fuzzyScore('про', 'Мой проект'));
  assert.equal(mod.fuzzyScore('xyz', 'Проект'), -1);
});

test('extractWikiLinks finds all links', () => {
  const links = mod.extractWikiLinks('Смотри [[Идеи]] и [[План|план проекта]] и снова [[Идеи]]');
  assert.deepEqual(links, ['Идеи', 'План', 'Идеи']);
});

test('formatBytes is human readable', () => {
  assert.equal(mod.formatBytes(0), '0 Б');
  assert.equal(mod.formatBytes(999), '999 Б');
  assert.equal(mod.formatBytes(1024), '1 КБ');
  assert.equal(mod.formatBytes(1536), '1.5 КБ');
  assert.equal(mod.formatBytes(1048576 * 3), '3 МБ');
});

test('normalize folds case and ё', () => {
  assert.equal(mod.normalize('Ёлки-Палки'), 'елки-палки');
});

test('plural picks the right Russian ending', () => {
  assert.equal(mod.plural(1, 'слово', 'слова', 'слов'), 'слово');
  assert.equal(mod.plural(3, 'слово', 'слова', 'слов'), 'слова');
  assert.equal(mod.plural(11, 'слово', 'слова', 'слов'), 'слов');
  assert.equal(mod.plural(21, 'слово', 'слова', 'слов'), 'слово');
});
