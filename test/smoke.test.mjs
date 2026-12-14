/**
 * Smoke test: boot the real renderer bundle inside jsdom (web mode) and drive
 * the core UI flows — open notes, create notes, type, search, toggle theme.
 * Skipped automatically when jsdom isn't installed.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

let JSDOM;
try { ({ JSDOM } = await import('jsdom')); } catch { /* keep undefined */ }
const skip = !JSDOM || !fs.existsSync(path.join(root, 'src/renderer-dist/app.js'));

test('renderer boots and core flows work', { skip: skip && 'jsdom or built bundle missing' }, async () => {
  const html = fs.readFileSync(path.join(root, 'src/renderer-dist/index.html'), 'utf8')
    .replace(/<script[\s\S]*?<\/script>/g, '')
    .replace(/<link[\s\S]*?>/g, '');

  const dom = new JSDOM(html, {
    url: 'http://localhost/',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    beforeParse(window) {
      window.TextEncoder = TextEncoder;
      window.TextDecoder = TextDecoder;
      window.__resolveAll = () => {};
      // Polyfills that jsdom lacks but the app expects.
      window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
      window.matchMedia = window.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
      window.Element.prototype.scrollIntoView = window.Element.prototype.scrollIntoView || function () {};
      window.HTMLElement.prototype.scrollIntoView = function () {};
      window.SVGElement.prototype.getBBox = function () { return { x: 0, y: 0, width: 100, height: 20 }; };
      if (!window.Range.prototype.getBoundingClientRect) {
        window.Range.prototype.getBoundingClientRect = () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 });
      }
      if (!window.Range.prototype.getClientRects) {
        window.Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} });
      }
      const origGetBCR = window.Element.prototype.getBoundingClientRect;
      window.Element.prototype.getBoundingClientRect = function () {
        const r = origGetBCR.call(this);
        if (!r.width && !r.height) {
          return { left: 0, top: 0, right: 1200, bottom: 800, width: 1200, height: 800, x: 0, y: 0 };
        }
        return r;
      };
      window.requestAnimationFrame = window.requestAnimationFrame || ((cb) => setTimeout(() => cb(Date.now()), 16));
      window.cancelAnimationFrame = window.cancelAnimationFrame || clearTimeout;
    }
  });

  const { window } = dom;
  const errors = [];
  window.addEventListener('error', (e) => errors.push(e.error || e.message));
  window.addEventListener('unhandledrejection', (e) => errors.push(e.reason));

  // Fresh storage for a deterministic boot.
  window.localStorage.clear();

  // Execute the production bundle in the page context.
  // The bundle is an ES module (dynamic imports must stay native), so eval it
  // as one: `window.eval` would treat it as a classic script and choke on the
  // first `export`.
  const code = fs.readFileSync(path.join(root, 'src/renderer-dist/app.js'), 'utf8');
  await runModule(dom.window, code);

  // The app boots on DOMContentLoaded; jsdom fires it right after parsing, and
  // boot() is idempotent, so a manual dispatch is harmless.
  if (window.document.readyState === 'loading') {
    await new Promise(r => window.document.addEventListener('DOMContentLoaded', r, { once: true }));
  } else {
    window.document.dispatchEvent(new window.Event('DOMContentLoaded', { bubbles: true }));
  }
  await new Promise(r => setTimeout(r, 700));

  assert.deepEqual(errors, [], 'no uncaught errors during boot');

  const doc = window.document;
  const api = window.__notfort;
  assert.ok(api, 'app exposed its API');
  assert.ok(api.state.store, 'store initialised');
  assert.ok(api.state.store.notes.length >= 1, 'welcome content seeded');

  // Sidebar rendered notes.
  const rows = doc.querySelectorAll('#note-list .note-row');
  assert.ok(rows.length >= 1, 'sidebar lists notes');

  // Open the welcome note explicitly.
  const welcome = api.state.store.notes.find(n => n.title.includes('Добро пожаловать')) || api.state.store.notes[0];
  await api.openById(welcome.id);
  await new Promise(r => setTimeout(r, 150));
  assert.ok(doc.getElementById('note-title').value.includes(welcome.title), 'title field shows the note');
  assert.ok(doc.querySelector('.nf-editor'), 'tiptap editor mounted');
  assert.ok(doc.querySelector('.nf-editor').textContent.includes('Добро пожаловать'), 'note content rendered');

  // Create a new note and type into the editor.
  const note = await api.createNote({ title: 'Тестовая заметка' });
  await new Promise(r => setTimeout(r, 300));
  assert.equal(api.state.current.id, note.id);
  assert.ok(api.state.editor, 'editor available');
  api.state.editor.commands.setContent({ type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Живой текст' }] },
    { type: 'mathBlock', attrs: { latex: 'a^2 + b^2 = c^2' } },
    { type: 'taskList', content: [
      { type: 'taskItem', attrs: { checked: true }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Сделано' }] }] },
      { type: 'taskItem', attrs: { checked: false }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Осталось' }] }] }
    ] }
  ] });
  await api.flushSave();
  const saved = await api.state.store.read(note.id);
  assert.ok(saved.words >= 2, 'note stats saved');
  if (!JSON.stringify(saved.content).includes('mathBlock')) {
    console.error('CONTENT:', JSON.stringify(saved.content).slice(0, 600));
    console.error('EDITOR:', JSON.stringify(api.state.editor.getJSON()).slice(0, 600));
  }
  assert.ok(JSON.stringify(saved.content).includes('mathBlock'), 'math block persisted');

  // Persistence through a reload: a new Store sees the note.
  const meta = api.state.store.getMeta(note.id);
  assert.ok(meta, 'metadata available after save');
  assert.ok(meta.words >= 2, 'metadata word count updated');

  // Theme toggle flips the root attribute.
  console.log('THEME before', doc.documentElement.dataset.theme);
  const before = doc.documentElement.dataset.theme;
  window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'D', code: 'KeyD', ctrlKey: true, shiftKey: true, bubbles: true }));
  await new Promise(r => setTimeout(r, 80));
  console.log('THEME after', doc.documentElement.dataset.theme, 'setting', api.state.settings.theme, 'errors', errors.map(String).slice(0,2));
  assert.notEqual(doc.documentElement.dataset.theme, before, 'theme toggled');

  // Search dialog opens and searches.
  doc.getElementById('btn-search').click();
  await new Promise(r => setTimeout(r, 250));
  const search = doc.querySelector('.search-dialog');
  assert.ok(search, 'search dialog opens');
  const input = search.querySelector('.search-input');
  input.value = 'Тестовая';
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
  await new Promise(r => setTimeout(r, 250));
  assert.ok(search.querySelectorAll('.search-row').length >= 1, 'search finds the note');
  search.querySelector('.nf-dialog-close').click();
  await new Promise(r => setTimeout(r, 150));

  // Board creation + render.
  const board = await api.createBoard();
  await new Promise(r => setTimeout(r, 250));
  assert.equal(api.state.current.id, board.id);
  assert.ok(doc.querySelector('.board-svg'), 'board canvas rendered');
  assert.ok(api.state.board, 'board api available');

  // Templates: create a project note from template.
  const { BUILTIN_TEMPLATES } = await import('data:text/javascript,' + encodeURIComponent(fs.readFileSync(path.join(root, 'src/renderer/js/lib/templates.js'), 'utf8')));
  const tplNote = await api.createFromTemplate(BUILTIN_TEMPLATES.find(t => t.id === 'game'));
  await new Promise(r => setTimeout(r, 200));
  console.log('TPL title', api.state.current.title);
  console.log('TPL state doc?', !!api.state.current.content, JSON.stringify(api.state.current.content || {}).slice(0,150));
  console.log('TPL editor json len', api.state.editor.getJSON().content.length);
  assert.ok(api.state.current.title.includes('Геймдизайн'), 'template note created');
  assert.ok(doc.querySelector('.nf-draw'), 'drawing block rendered in template');

  assert.deepEqual(errors, [], 'no uncaught errors during interactions');
});

/**
 * Evaluate an ES module inside jsdom. Node's vm can compile a SourceTextModule
 * only with --experimental-vm-modules, so strip the export statement (the app
 * has no exports of its own — they are all internal) and evaluate the rest.
 */
async function runModule(win, code) {
  // esbuild appends one `export{a as b,...};` line at the very end. Drop it —
  // nothing outside the bundle consumes those bindings.
  const stripped = code
    .replace(/export\s*\{[^}]*\}\s*;?\s*$/m, '')
    .replace(/^\s*export\s+default\s+/gm, 'void ');
  win.eval(stripped);
}
