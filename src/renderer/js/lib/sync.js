/**
 * Sync — one encrypted file in the user's own cloud folder, merged per note.
 *
 * There is no server to run: each device keeps working locally and every
 * snapshot is a single JSON file ("vault") that both devices can read.
 *
 * Two interchangeable providers ship built in:
 *   • Folder (desktop) — a Google Drive / OneDrive / iCloud / Dropbox folder
 *     that the OS already syncs. Zero setup, works fully offline, keeps the
 *     app's "no accounts, no network" promise.
 *   • Google Drive (web/PWA + desktop) — talks to Drive's REST API directly
 *     with an OAuth token the user pastes in. On a phone the PWA opens the
 *     vault straight from Drive, so edits made on the phone are on the
 *     computer a moment later.
 *
 * The vault is encrypted client-side with AES-256-GCM (PBKDF2, 310k rounds);
 * the provider only ever sees ciphertext.
 *
 * Merge model: per-note last-writer-wins on updatedAt, deletions are kept as
 * tombstones so a delete on one device is not resurrected by another.
 */
import { encryptText, decryptText } from './crypto.js';

const VAULT_VERSION = 1;
const FOLDER_VAULT_NAME = 'not-fort.vault.json';

export const SYNC_DEFAULTS = {
  enabled: false,
  provider: 'folder',       // 'folder' | 'gdrive'
  folderPath: '',           // desktop: absolute path of the synced folder
  driveFolderId: '',        // gdrive: id of the Not-Fort folder in Drive
  driveFileId: '',          // gdrive: id of the vault file
  passphraseHint: '',
  lastSyncAt: 0,
  status: 'idle',           // idle | syncing | error | offline
  statusText: '',
  deviceName: ''
};

/* ------------------------------------------------------------------ */
/* Vault payload                                                       */
/* ------------------------------------------------------------------ */

/** Collect the whole workspace into a plain, serialisable snapshot. */
export async function buildSnapshot(store, { deviceName = '' } = {}) {
  const notes = [];
  for (const meta of store.notes) {
    const full = await store.read(meta.id);
    if (full) notes.push(full);
  }
  return {
    app: 'Not-Fort',
    kind: 'vault',
    version: VAULT_VERSION,
    device: deviceName,
    generatedAt: Date.now(),
    folders: store.folders,
    templates: store.templates,
    notes,
    tombstones: loadTombstones()
  };
}

/**
 * Merge a remote snapshot into the local workspace.
 * Returns { added, updated, deleted, skipped } counts for the UI.
 */
export async function mergeSnapshot(store, remote, { applyDeletes = true } = {}) {
  const stats = { added: 0, updated: 0, deleted: 0, skipped: 0 };
  if (!remote || remote.kind !== 'vault') return stats;

  const tombstones = mergeTombstones(remote.tombstones || []);
  const remoteNotes = new Map((remote.notes || []).map(n => [n.id, n]));

  // 1. Incoming notes: newer updatedAt wins.
  for (const [id, rn] of remoteNotes) {
    if (!rn || !rn.id) { stats.skipped++; continue; }
    if (isDeleted(id, tombstones)) { stats.skipped++; continue; }
    const local = await store.read(id);
    if (!local) {
      await store.write({ ...rn });
      stats.added++;
    } else if ((rn.updatedAt || 0) > (local.updatedAt || 0)) {
      await store.write({ ...rn });
      stats.updated++;
    } else if ((rn.updatedAt || 0) < (local.updatedAt || 0)) {
      stats.skipped++;
    }
  }

  // 2. Notes deleted elsewhere disappear here too (unless edited later).
  if (applyDeletes) {
    for (const [id, ts] of Object.entries(tombstones)) {
      const local = await store.read(id);
      if (local && (local.updatedAt || 0) <= ts) {
        await store.remove(id);
        stats.deleted++;
      }
    }
  }

  // 3. Folders and templates: union by id.
  if (Array.isArray(remote.folders)) {
    const byId = new Map(store.folders.map(f => [f.id, f]));
    for (const f of remote.folders) if (f && f.id && !byId.has(f.id)) byId.set(f.id, f);
    store.folders = [...byId.values()];
    await store.saveFolders();
  }
  if (Array.isArray(remote.templates)) {
    const byId = new Map(store.templates.map(t => [t.id, t]));
    for (const t of remote.templates) if (t && t.id && !byId.has(t.id)) byId.set(t.id, t);
    store.templates = [...byId.values()];
    await store.saveTemplates();
  }

  store.sortNotes();
  return stats;
}

/* ------------------------------------------------------------------ */
/* Tombstones — deletions must survive a merge                         */
/* ------------------------------------------------------------------ */

const TOMB_KEY = 'notfort.sync.tombstones.v1';

export function loadTombstones() {
  try { return JSON.parse(localStorage.getItem(TOMB_KEY) || '{}') || {}; } catch { return {}; }
}

export function markDeleted(id) {
  const t = loadTombstones();
  t[id] = Date.now();
  try { localStorage.setItem(TOMB_KEY, JSON.stringify(t)); } catch {}
}

export function mergeTombstones(incoming) {
  const t = loadTombstones();
  for (const [id, ts] of Object.entries(incoming || {})) {
    if (!t[id] || ts > t[id]) t[id] = ts;
  }
  try { localStorage.setItem(TOMB_KEY, JSON.stringify(t)); } catch {}
  return t;
}

function isDeleted(id, tombstones = loadTombstones()) {
  return Boolean(tombstones[id]);
}

/* ------------------------------------------------------------------ */
/* Providers                                                           */
/* ------------------------------------------------------------------ */

/**
 * Folder provider: a directory the OS already mounts (Drive/OneDrive/iCloud).
 * Uses the Electron bridge when present, otherwise the File System Access API
 * (Chromium) which survives reloads through a stored directory handle.
 */
export function createFolderProvider({ bridge, fsHandle = null }) {
  let handle = fsHandle;
  return {
    id: 'folder',
    label: 'Папка в облаке',
    async ready() {
      if (bridge?.dialogs?.syncRead) return true;
      return Boolean(handle);
    },
    async connect({ pick = false } = {}) {
      if (bridge?.dialogs?.syncPickFolder) {
        const res = await bridge.dialogs.syncPickFolder();
        return res?.path ? { path: res.path } : null;
      }
      if ('showDirectoryPicker' in window) {
        handle = await window.showDirectoryPicker({ mode: 'readwrite', id: 'notfort-sync' });
        return { handle };
      }
      throw new Error('Папку можно выбрать только в приложении или Chromium-браузере');
    },
    attach(h) { handle = h; },
    async read() {
      if (bridge?.dialogs?.syncRead) {
        const res = await bridge.dialogs.syncRead({ name: FOLDER_VAULT_NAME });
        return res?.data || null;
      }
      if (!handle) return null;
      try {
        const fh = await handle.getFileHandle(FOLDER_VAULT_NAME);
        const file = await fh.getFile();
        return await file.text();
      } catch { return null; }
    },
    async write(text) {
      if (bridge?.dialogs?.syncWrite) {
        const res = await bridge.dialogs.syncWrite({ name: FOLDER_VAULT_NAME, data: text });
        if (res?.error) throw new Error(res.error);
        return true;
      }
      if (!handle) throw new Error('Папка не подключена');
      const fh = await handle.getFileHandle(FOLDER_VAULT_NAME, { create: true });
      const w = await fh.createWritable();
      await w.write(text);
      await w.close();
      return true;
    },
    async describe() { return handle?.name || ''; }
  };
}

/**
 * Google Drive provider: plain REST calls from the renderer.
 * `getToken()` returns a short-lived OAuth access token (scope drive.file),
 * so nothing is stored in the app besides the folder/file ids.
 */
export function createDriveProvider({ getToken, folderId = '', fileId = '' }) {
  const API = 'https://www.googleapis.com/drive/v3';
  const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
  let folder = folderId;
  let file = fileId;

  const auth = async () => {
    const token = await getToken();
    if (!token) throw new Error('Нет доступа к Google Drive — нужно войти заново');
    return { authorization: `Bearer ${token}` };
  };

  async function ensureFolder() {
    if (folder) return folder;
    const headers = await auth();
    const q = encodeURIComponent(`name = 'Not-Fort' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`);
    const found = await fetch(`${API}/files?q=${q}&fields=files(id)`, { headers }).then(r => r.json());
    if (found.files?.length) { folder = found.files[0].id; return folder; }
    const created = await fetch(`${API}/files?fields=id`, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Not-Fort', mimeType: 'application/vnd.google-apps.folder' })
    }).then(r => r.json());
    folder = created.id;
    return folder;
  }

  return {
    id: 'gdrive',
    label: 'Google Drive',
    get folderId() { return folder; },
    get fileId() { return file; },
    async ready() { return Boolean(await getToken().catch(() => null)); },
    async connect() { folder = await ensureFolder(); return { folderId: folder }; },
    async read() {
      const headers = await auth();
      if (!file) {
        const fid = await ensureFolder();
        const q = encodeURIComponent(`name = 'vault.notfort' and '${fid}' in parents and trashed = false`);
        const list = await fetch(`${API}/files?q=${q}&fields=files(id)`, { headers }).then(r => r.json());
        if (!list.files?.length) return null;
        file = list.files[0].id;
      }
      const res = await fetch(`${API}/files/${file}?alt=media`, { headers });
      if (res.status === 404) { file = ''; return null; }
      if (!res.ok) throw new Error(`Drive: ${res.status}`);
      return await res.text();
    },
    async write(text) {
      const headers = await auth();
      if (!file) {
        const fid = await ensureFolder();
        const res = await fetch(`${UPLOAD}/files?uploadType=multipart&fields=id`, {
          method: 'POST',
          headers,
          body: multipart({ name: 'vault.notfort', parents: [fid] }, text)
        }).then(r => r.json());
        file = res.id;
        return true;
      }
      const res = await fetch(`${UPLOAD}/files/${file}?uploadType=media`, {
        method: 'PATCH',
        headers: { ...headers, 'content-type': 'application/json' },
        body: text
      });
      if (!res.ok) throw new Error(`Drive: ${res.status}`);
      return true;
    },
    async describe() { return folder ? `Google Drive · ${folder.slice(0, 6)}…` : ''; }
  };
}

function multipart(meta, body) {
  const boundary = 'notfort' + Math.random().toString(36).slice(2);
  return new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n`,
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${body}\r\n`,
    `--${boundary}--`
  ], { type: `multipart/related; boundary=${boundary}` });
}

/* ------------------------------------------------------------------ */
/* Engine                                                              */
/* ------------------------------------------------------------------ */

/**
 * One sync round: read remote → decrypt → merge both ways → write back.
 * Everything is best-effort: a failure never blocks editing and only sets
 * a status string the UI shows.
 */
export async function syncOnce({ store, settings, provider, passphrase, onStatus }) {
  const status = (s, text) => {
    settings.status = s;
    settings.statusText = text || '';
    onStatus?.(s, text);
  };
  const snapshot = await buildSnapshot(store, { deviceName: settings.deviceName });

  status('syncing', 'Читаю облако…');
  let remoteRaw = null;
  try {
    remoteRaw = await provider.read();
  } catch (e) {
    status('offline', 'Нет связи с облаком — работаю локально');
    throw e;
  }

  let remote = null;
  if (remoteRaw) {
    try {
      const parsed = JSON.parse(remoteRaw);
      // Encrypted vault: { v, salt, iv, data, encrypted: true }
      remote = parsed.encrypted ? JSON.parse(await decryptText(parsed, passphrase)) : parsed;
    } catch {
      status('error', 'Не удалось прочитать облачную копию (пароль?)');
      throw new Error('vault-unreadable');
    }
  }

  status('syncing', 'Сливаю изменения…');
  const stats = remote ? await mergeSnapshot(store, remote) : { added: 0, updated: 0, deleted: 0, skipped: 0 };

  // Rebuild after the merge so we push the union of both sides.
  const merged = await buildSnapshot(store, { deviceName: settings.deviceName });
  const payload = { encrypted: true, ...(await encryptText(JSON.stringify(merged), passphrase)) };

  status('syncing', 'Сохраняю…');
  await provider.write(JSON.stringify(payload));

  settings.lastSyncAt = Date.now();
  status('idle', statsSummary(stats));
  return stats;
}

export function statsSummary(s) {
  const bits = [];
  if (s.added) bits.push(`+${s.added}`);
  if (s.updated) bits.push(`↻${s.updated}`);
  if (s.deleted) bits.push(`−${s.deleted}`);
  return bits.length ? bits.join(' ') : 'Всё в порядке';
}

/** Debounced autosync so typing does not hammer the network. */
export function createAutosync(getConf) {
  let timer = null;
  let running = false;
  let queued = false;
  return {
    schedule(delay = 2500) {
      clearTimeout(timer);
      timer = setTimeout(() => this.run(), delay);
    },
    async run() {
      const conf = getConf();
      if (!conf?.provider || !conf?.passphrase) return;
      if (running) { queued = true; return; }
      running = true;
      try {
        await syncOnce(conf);
      } catch { /* status already reported */ }
      running = false;
      if (queued) { queued = false; this.schedule(400); }
    },
    stop() { clearTimeout(timer); }
  };
}
