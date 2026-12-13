/**
 * Store — the single source of truth for notes, folders and templates.
 * Electron: one JSON file per note in userData/notes (atomic writes, .bak recovery).
 * Web demo: localStorage, with the same API surface.
 */
import { isWeb } from './settings.js';
import { uid } from './utils.js';

const LS = {
  notes: 'notfort.web.notes.v1',
  order: 'notfort.web.order.v1'
};

function bridge() {
  return (typeof window !== 'undefined' && window.notfort) || null;
}

// ---------------------------------------------------------------------------
// Web storage driver (demo / tests)
// ---------------------------------------------------------------------------
const webDriver = {
  readAll() {
    try { return JSON.parse(localStorage.getItem(LS.notes) || '{}'); } catch { return {}; }
  },
  writeAll(map) {
    try { localStorage.setItem(LS.notes, JSON.stringify(map)); } catch (e) { console.warn('storage full', e); }
  }
};

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------
export class Store {
  constructor() {
    this.notes = [];       // metadata list (sorted by updatedAt desc)
    this.folders = [];
    this.templates = [];
    this.opened = new Map(); // id -> full note object
    this.nb = bridge();
  }

  async init() {
    if (this.nb && !isWeb) {
      const [notes, folders, templates] = await Promise.all([
        this.nb.notes.list(),
        this.nb.workspace.read('folders'),
        this.nb.workspace.read('templates')
      ]);
      this.notes = notes || [];
      this.folders = Array.isArray(folders) ? folders : defaultFolders();
      this.templates = Array.isArray(templates) ? templates : [];
      if (!folders) await this.nb.workspace.write('folders', this.folders);
    } else {
      const map = webDriver.readAll();
      this.notes = Object.values(map).map(n => metaOf(n));
      this.folders = defaultFolders();
      try {
        const f = localStorage.getItem('notfort.web.folders.v1');
        if (f) this.folders = JSON.parse(f);
      } catch {}
    }
    this.sortNotes();
    return this;
  }

  sortNotes(sort = 'updated') {
    const cmp = {
      updated: (a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.updatedAt || 0) - (a.updatedAt || 0),
      created: (a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.createdAt || 0) - (a.createdAt || 0),
      title: (a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || String(a.title).localeCompare(String(b.title), 'ru')
    }[sort] || (() => 0);
    this.notes.sort(cmp);
  }

  getMeta(id) { return this.notes.find(n => n.id === id) || null; }

  async read(id) {
    if (this.opened.has(id)) return this.opened.get(id);
    let note;
    if (this.nb && !isWeb) {
      note = await this.nb.notes.read(id);
    } else {
      const map = webDriver.readAll();
      note = map[id] || null;
    }
    if (note) this.opened.set(id, note);
    return note;
  }

  /** Persist a note (full object). Updates metadata list in place. */
  async write(note) {
    note.updatedAt = Date.now();
    const meta = metaOf(note);
    const idx = this.notes.findIndex(n => n.id === note.id);
    if (idx >= 0) this.notes[idx] = meta;
    else this.notes.push(meta);
    this.opened.set(note.id, note);
    if (this.nb && !isWeb) {
      await this.nb.notes.write(note.id, JSON.stringify(note));
    } else {
      const map = webDriver.readAll();
      map[note.id] = note;
      webDriver.writeAll(map);
    }
    return meta;
  }

  async create({ kind = 'note', folderId = 'inbox', title = '', emoji = '', content = null, board = null } = {}) {
    const now = Date.now();
    const id = uid(kind === 'board' ? 'b' : 'n');
    const note = {
      id,
      kind,
      title: title || '',
      emoji: emoji || (kind === 'board' ? '🧩' : '📝'),
      folderId,
      createdAt: now,
      updatedAt: now,
      pinned: false,
      tags: [],
      preview: '',
      words: 0,
      content: content || undefined,
      board: board || (kind === 'board' ? defaultBoard() : undefined)
    };
    await this.write(note);
    return note;
  }

  async remove(id) {
    this.opened.delete(id);
    this.notes = this.notes.filter(n => n.id !== id);
    if (this.nb && !isWeb) await this.nb.notes.remove(id);
    else {
      const map = webDriver.readAll();
      delete map[id];
      webDriver.writeAll(map);
    }
  }

  async trash() {
    if (this.nb && !isWeb) return this.nb.notes.trash();
    return [];
  }
  async restore(id) {
    if (this.nb && !isWeb) {
      await this.nb.notes.restore(id);
      this.notes = await this.nb.notes.list();
      return;
    }
  }

  async saveFolders() {
    if (this.nb && !isWeb) await this.nb.workspace.write('folders', this.folders);
    else {
      try { localStorage.setItem('notfort.web.folders.v1', JSON.stringify(this.folders)); } catch {}
    }
  }

  async saveTemplates() {
    if (this.nb && !isWeb) await this.nb.workspace.write('templates', this.templates);
  }

  // ----- folder helpers -----
  folderChildren(parentId = null) {
    return this.folders.filter(f => (f.parentId || null) === parentId);
  }
  folderById(id) { return this.folders.find(f => f.id === id) || null; }
  addFolder({ name, parentId = null, icon = 'folder' }) {
    const f = { id: uid('f'), name: name || 'Папка', parentId, icon, createdAt: Date.now() };
    this.folders.push(f);
    this.saveFolders();
    return f;
  }
  removeFolder(id) {
    const ids = new Set([id]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const f of this.folders) {
        if (f.parentId && ids.has(f.parentId) && !ids.has(f.id)) { ids.add(f.id); changed = true; }
      }
    }
    this.folders = this.folders.filter(f => !ids.has(f.id));
    for (const n of this.notes) if (ids.has(n.folderId)) n.folderId = 'inbox';
    this.saveFolders();
  }
  renameFolder(id, name) {
    const f = this.folderById(id);
    if (f) { f.name = name; this.saveFolders(); }
  }

  notesIn(folderId, { filter = 'all', query = '' } = {}) {
    let list = this.notes;
    if (filter === 'trash') return [];
    if (filter === 'pinned') list = list.filter(n => n.pinned);
    else if (filter === 'note' || filter === 'board') list = list.filter(n => n.kind === filter);
    else if (filter === 'starred') list = list.filter(n => n.pinned);
    if (query) {
      const q = query.toLowerCase().replace(/ё/g, 'е');
      list = list.filter(n =>
        String(n.title || '').toLowerCase().replace(/ё/g, 'е').includes(q) ||
        String(n.preview || '').toLowerCase().replace(/ё/g, 'е').includes(q) ||
        (n.tags || []).some(t => t.toLowerCase().includes(q))
      );
    }
    if (filter !== 'all' && filter !== 'pinned' && filter !== 'note' && filter !== 'board' && filter !== 'starred') {
      if (filter.startsWith('tag:')) {
        const tag = filter.slice(4).toLowerCase();
        list = list.filter(n => (n.tags || []).some(t => t.toLowerCase() === tag));
      } else {
        list = list.filter(n => n.folderId === filter);
      }
    }
    return list;
  }

  // ----- metadata mutations (fast, no full body reads) -----
  async notePin(id, pinned) {
    const note = await this.read(id);
    if (!note) return;
    note.pinned = pinned;
    await this.write(note);
  }
  async noteRename(id, title) {
    const note = await this.read(id);
    if (!note) return;
    note.title = title;
    await this.write(note);
  }
  async noteTagAdd(id, tag) {
    const note = await this.read(id);
    if (!note) return;
    note.tags = [...new Set([...(note.tags || []), tag])];
    await this.write(note);
  }
  async noteTagRemove(id, tag) {
    const note = await this.read(id);
    if (!note) return;
    note.tags = (note.tags || []).filter(t => t !== tag);
    await this.write(note);
  }
  async noteDuplicate(id) {
    const note = await this.read(id);
    if (!note) return null;
    const copy = JSON.parse(JSON.stringify(note));
    copy.id = uid(copy.kind === 'board' ? 'b' : 'n');
    copy.title = `${copy.title || 'Без названия'} — копия`;
    copy.createdAt = Date.now();
    copy.updatedAt = Date.now();
    copy.pinned = false;
    await this.write(copy);
    return copy;
  }

  // ----- tags -----
  allTags() {
    const map = new Map();
    for (const n of this.notes) for (const t of n.tags || []) map.set(t, (map.get(t) || 0) + 1);
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }

  // ----- wiki links -----
  resolveWiki(title) {
    const t = String(title || '').trim().toLowerCase();
    return this.notes.find(n => String(n.title || '').trim().toLowerCase() === t) || null;
  }

  backlinksFor(note) {
    const titles = new Set([String(note.title || '').trim().toLowerCase()].filter(Boolean));
    for (const link of (note._links || [])) titles.add(String(link).trim().toLowerCase());
    const out = [];
    for (const n of this.notes) {
      if (n.id === note.id) continue;
      const preview = String(n.preview || '').toLowerCase();
      for (const t of titles) {
        if (t && preview.includes(`[[${t}`)) { out.push(n); break; }
      }
    }
    return out;
  }
}

// ---------------------------------------------------------------------------
export function metaOf(note) {
  return {
    id: note.id,
    title: note.title || 'Без названия',
    emoji: note.emoji || '',
    kind: note.kind || 'note',
    folderId: note.folderId ?? 'inbox',
    pinned: !!note.pinned,
    tags: note.tags || [],
    createdAt: note.createdAt,
    updatedAt: note.updatedAt || Date.now(),
    preview: note.preview || '',
    words: note.words || 0
  };
}

export function defaultFolders() {
  return [
    { id: 'inbox', name: 'Входящие', parentId: null, icon: 'inbox', locked: true },
    { id: 'notes', name: 'Заметки', parentId: null, icon: 'notes' },
    { id: 'boards', name: 'Доски', parentId: null, icon: 'board' },
    { id: 'djournal', name: 'Дневник', parentId: null, icon: 'journal' }
  ];
}

export function defaultBoard() {
  return {
    version: 1,
    elements: [],
    files: {},
    view: { x: 0, y: 0, zoom: 1, theme: 'auto', grid: true }
  };
}
