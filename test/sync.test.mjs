/**
 * Sync engine tests: the merge rules decide whether a phone edit survives a
 * desktop edit, and whether a deletion comes back from the dead.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const root = new URL('..', import.meta.url).pathname;
const src = fs.readFileSync(root + 'src/renderer/js/lib/sync.js', 'utf8');
const crypto = fs.readFileSync(root + 'src/renderer/js/lib/crypto.js', 'utf8');

// localStorage shim for tombstones
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear()
};

const body = src.replace(/^import .*$/gm, '');
const mod = await import('data:text/javascript,' + encodeURIComponent(
  crypto.replace(/^export /gm, '') + '\n' + body.replace(/^export /gm, '') +
  '\nexport { buildSnapshot, mergeSnapshot, markDeleted, loadTombstones, mergeTombstones, statsSummary, syncOnce, createFolderProvider };'
));

/** A tiny in-memory store that mimics the real one's surface. */
function makeStore(notes = []) {
  const map = new Map(notes.map(n => [n.id, { folders: [], templates: [], ...n }]));
  return {
    folders: [{ id: 'inbox', name: 'Входящие', parentId: null }],
    templates: [],
    get notes() { return [...map.values()].map(n => ({ id: n.id, updatedAt: n.updatedAt })); },
    async read(id) { return map.get(id) || null; },
    async write(note) { map.set(note.id, { ...note }); return note; },
    async remove(id) { map.delete(id); },
    async saveFolders() {},
    async saveTemplates() {},
    sortNotes() {},
    _map: map
  };
}

test('newer remote note wins, older local note is kept', async () => {
  const local = makeStore([{ id: 'a', title: 'Локальная', updatedAt: 100 }]);
  const remote = {
    kind: 'vault',
    notes: [
      { id: 'a', title: 'С телефона', updatedAt: 200 },
      { id: 'b', title: 'Новая', updatedAt: 150 }
    ],
    folders: [], templates: [], tombstones: {}
  };
  const stats = await mod.mergeSnapshot(local, remote);
  assert.equal(stats.added, 1, 'note b added');
  assert.equal(stats.updated, 1, 'note a updated');
  assert.equal((await local.read('a')).title, 'С телефона');
  assert.equal((await local.read('b')).title, 'Новая');
});

test('an older remote edit never overwrites a newer local one', async () => {
  const local = makeStore([{ id: 'a', title: 'Свежая правка', updatedAt: 900 }]);
  const remote = { kind: 'vault', notes: [{ id: 'a', title: 'Старьё', updatedAt: 100 }], folders: [], templates: [], tombstones: {} };
  const stats = await mod.mergeSnapshot(local, remote);
  assert.equal(stats.skipped, 1);
  assert.equal((await local.read('a')).title, 'Свежая правка');
});

test('deletion propagates and is not resurrected', async () => {
  const local = makeStore([{ id: 'gone', title: 'Удалённая', updatedAt: 100 }]);
  const remote = {
    kind: 'vault',
    notes: [],
    folders: [], templates: [],
    tombstones: { gone: 500 }
  };
  const stats = await mod.mergeSnapshot(local, remote);
  assert.equal(stats.deleted, 1);
  assert.equal(await local.read('gone'), null, 'note removed locally');
  assert.ok(mod.loadTombstones().gone, 'tombstone recorded');

  // Second merge with the same snaphot must not bring it back.
  const again = makeStore([{ id: 'gone', title: 'Удалённая', updatedAt: 100 }]);
  const st2 = await mod.mergeSnapshot(again, { ...remote, notes: [{ id: 'gone', title: 'Удалённая', updatedAt: 100 }] });
  assert.equal(st2.added, 0, 'tombstoned note is not re-added');
  assert.equal(await again.read('gone'), null);
});

test('local deletion marks a tombstone that other devices receive', () => {
  mod.markDeleted('x');
  const snap = mod.loadTombstones();
  assert.ok(snap.x > 0);
  const merged = mod.mergeTombstones({ x: 1, y: 5 });
  assert.equal(merged.x, snap.x, 'newer local tombstone kept');
  assert.equal(merged.y, 5, 'incoming tombstone added');
});

test('snapshot carries every note body, folders and templates', async () => {
  const local = makeStore([
    { id: 'a', title: 'A', updatedAt: 1, content: { type: 'doc' } },
    { id: 'b', title: 'B', updatedAt: 2, kind: 'board', board: { elements: [] } }
  ]);
  const snap = await mod.buildSnapshot(local, { deviceName: 'тест' });
  assert.equal(snap.kind, 'vault');
  assert.equal(snap.notes.length, 2);
  assert.equal(snap.device, 'тест');
  assert.ok(Array.isArray(snap.folders));
  assert.ok(snap.notes.every(n => n.title));
});

test('syncOnce encrypts the vault and round-trips through a fake provider', async () => {
  const local = makeStore([{ id: 'a', title: 'Секрет', updatedAt: 10 }]);
  const mem = { text: null };
  const provider = {
    id: 'mem',
    async read() { return mem.text; },
    async write(t) { mem.text = t; return true; }
  };
  const settings = { deviceName: 'тест' };
  const stats = await mod.syncOnce({ store: local, settings, provider, passphrase: 'пароль-123' });
  assert.equal(stats.added, 0);
  assert.ok(mem.text.includes('encrypted'), 'vault is encrypted at rest');
  assert.ok(!mem.text.includes('Секрет'), 'plaintext never leaves the device');

  // A second device with the same passphrase reads it back.
  const other = makeStore([]);
  const readStats = await mod.syncOnce({ store: other, settings, provider, passphrase: 'пароль-123' });
  assert.equal(readStats.added, 1);
  assert.equal((await other.read('a')).title, 'Секрет');
});

test('a wrong passphrase fails loudly instead of merging garbage', async () => {
  const local = makeStore([{ id: 'a', title: 'A', updatedAt: 1 }]);
  const mem = { text: null };
  const provider = { async read() { return mem.text; }, async write(t) { mem.text = t; return true; } };
  await mod.syncOnce({ store: local, settings: {}, provider, passphrase: 'верный' });
  await assert.rejects(
    () => mod.syncOnce({ store: local, settings: {}, provider, passphrase: 'неверный' }),
    /vault-unreadable/
  );
});

test('statsSummary is a short human string', () => {
  assert.equal(mod.statsSummary({ added: 2, updated: 1, deleted: 0, skipped: 9 }), '+2 ↻1');
  assert.equal(mod.statsSummary({ added: 0, updated: 0, deleted: 0, skipped: 0 }), 'Всё в порядке');
});
