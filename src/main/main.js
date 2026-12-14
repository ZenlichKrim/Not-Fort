'use strict';
/**
 * Not-Fort — main process.
 * A calm, minimal, block-based notebook.
 */
const { app, BrowserWindow, ipcMain, shell, dialog, Menu, nativeTheme, clipboard, Notification, protocol, net } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const lan = require('./lan.js');

const APP_NAME = 'Not-Fort';
const isLinux = process.platform === 'linux';
app.setName(APP_NAME);
if (process.platform === 'win32') app.setAppUserModelId('com.zenlichkrim.notfort');

// Single instance: focus the existing window instead of spawning a second copy.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();

// ---------- user data ----------
const userData = () => app.getPath('userData');
const notesDir = () => path.join(userData(), 'notes');
const assetsDir = () => path.join(userData(), 'assets');
const cacheDir = () => path.join(userData(), 'web');
const settingsPath = () => path.join(userData(), 'settings.json');

function ensureDirs() {
  for (const d of [notesDir(), assetsDir(), cacheDir(), path.join(userData(), 'backups')]) {
    fs.mkdirSync(d, { recursive: true });
  }
}

// ---------- tiny persisted settings (main-side) ----------
function readSettings() {
  try { return JSON.parse(fs.readFileSync(settingsPath(), 'utf8')); } catch { return {}; }
}
function writeSettings(patch) {
  const s = { ...readSettings(), ...patch };
  try { fs.writeFileSync(settingsPath(), JSON.stringify(s, null, 2)); } catch {}
  return s;

}
/** Directory the user picked for cloud sync (persisted in app settings). */
function syncDir() {
  const configured = readSettings().syncFolder;
  if (!configured) throw new Error('Папка синхронизации не выбрана');
  return configured;
}
function safeName(name) {
  return String(name || 'vault.json').replace(/[^a-zA-Z0-9._-]/g, '_');
}

// ---------- window ----------
let mainWindow = null;
let windowState = { width: 1320, height: 860, x: undefined, y: undefined, maximized: false };

function createMainWindow() {
  const saved = readSettings().windowState;
  if (saved) windowState = { ...windowState, ...saved };

  const win = new BrowserWindow({
    width: windowState.width,
    height: windowState.height,
    x: windowState.x,
    y: windowState.y,
    minWidth: 780,
    minHeight: 520,
    show: false,
    title: APP_NAME,
    backgroundColor: '#ffffff',
    autoHideMenuBar: true,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 14 },
    icon: path.join(__dirname, '../../build/icon.png'),
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: true,
      webSecurity: true,
      backgroundThrottling: false
    }
  });

  loadApp(win);
  applyWindowTheme(win);

  if (windowState.maximized) win.maximize();
  win.once('ready-to-show', () => win.show());

  // Remember geometry.
  const saveState = () => {
    if (!win || win.isDestroyed()) return;
    const b = win.getBounds();
    writeSettings({
      windowState: { width: b.width, height: b.height, x: b.x, y: b.y, maximized: win.isMaximized() }
    });
  };
  win.on('close', saveState);
  win.on('resize', debounce(saveState, 500));
  win.on('move', debounce(saveState, 500));

  // External links open in the system browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    const current = win.webContents.getURL();
    if (url !== current && !url.startsWith('notfort://')) {
      e.preventDefault();
      if (/^https?:/i.test(url)) shell.openExternal(url);
    }
  });

  // Ctrl+wheel zoom is handled by renderer for note content; guard page zoom side effects.
  win.webContents.on('before-input-event', (event, input) => {
    if ((input.control || input.meta) && (input.key === '+' || input.key === '-' || input.key === '0') && input.type === 'keyDown') {
      // Allow default page zoom only with Shift; plain zoom belongs to blocks/board.
      if (!input.shift) event.preventDefault();
    }
  });

  win.on('closed', () => { if (mainWindow === win) mainWindow = null; });
  mainWindow = win;
  return win;
}

function loadApp(win) {
  const index = path.join(__dirname, '../renderer-dist/index.html');
  if (fs.existsSync(index)) {
    win.loadFile(index);
  } else {
    win.loadFile(path.join(__dirname, '../renderer/index.html'));
    win.webContents.openDevTools({ mode: 'detach' });
  }
}

function applyWindowTheme(win) {
  const s = readSettings();
  const theme = s.theme || 'system';
  nativeTheme.themeSource = theme;
  const dark = theme === 'dark' || (theme === 'system' && nativeTheme.shouldUseDarkColors);
  try { win && win.setBackgroundColor(dark ? '#0d0e10' : '#ffffff'); } catch {}
}

function debounce(fn, ms) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

// ---------- app menu (enables native clipboard/undo shortcuts; visually hidden) ----------
function buildMenu() {
  const isMac = process.platform === 'darwin';
  const send = (channel, payload) => {
    const w = BrowserWindow.getFocusedWindow() || mainWindow;
    if (w) w.webContents.send(channel, payload);
  };
  const sep = { type: 'separator' };
  const template = [
    ...(isMac ? [{
      label: APP_NAME,
      submenu: [
        { role: 'about', label: 'О Not-Fort' },
        sep,
        { label: 'Настройки…', accelerator: 'CmdOrCtrl+,', click: () => send('menu:settings') },
        sep,
        { role: 'hide', label: 'Скрыть Not-Fort' },
        { role: 'hideOthers', label: 'Скрыть остальные' },
        { role: 'unhide', label: 'Показать всё' },
        sep,
        { role: 'quit', label: 'Завершить Not-Fort' }
      ]
    }] : []),
    {
      label: 'Файл',
      submenu: [
        { label: 'Новая заметка', accelerator: 'CmdOrCtrl+N', click: () => send('menu:new-note') },
        { label: 'Новая доска', accelerator: 'CmdOrCtrl+Shift+N', click: () => send('menu:new-board') },
        { label: 'Новая папка', accelerator: 'CmdOrCtrl+Shift+F', click: () => send('menu:new-folder') },
        sep,
        { label: 'Быстрый поиск', accelerator: 'CmdOrCtrl+P', click: () => send('menu:quick-open') },
        { label: 'Импорт заметок…', click: () => send('menu:import') },
        { label: 'Экспорт заметки…', accelerator: 'CmdOrCtrl+Shift+E', click: () => send('menu:export-note') },
        { label: 'Экспорт всех данных…', click: () => send('menu:export-all') },
        { label: 'Резервная копия всех данных…', click: () => send('menu:backup') },
        sep,
        { label: 'Восстановить из копии…', click: () => send('menu:restore') },
        ...(isMac ? [] : [{ label: 'Настройки…', accelerator: 'Ctrl+,', click: () => send('menu:settings') }, sep]),
        { label: 'Заблокировать (пароль)', accelerator: 'CmdOrCtrl+Shift+L', click: () => send('menu:lock') },
        { label: 'Заблокировать/разблокировать окно', accelerator: isMac ? 'Cmd+Ctrl+Q' : 'Alt+F4', click: () => send('menu:lock-window') },
        ...(isMac ? [] : [sep, { role: 'quit', label: 'Выход' }])
      ]
    },
    {
      label: 'Правка',
      submenu: [
        { role: 'undo', label: 'Отменить' },
        { role: 'redo', label: 'Повторить' },
        sep,
        { role: 'cut', label: 'Вырезать' },
        { role: 'copy', label: 'Копировать' },
        { role: 'paste', label: 'Вставить' },
        { role: 'pasteAndMatchStyle', label: 'Вставить без форматирования' },
        { role: 'delete', label: 'Удалить' },
        sep,
        { role: 'selectAll', label: 'Выделить всё' },
        sep,
        { label: 'Найти в заметке', accelerator: 'CmdOrCtrl+F', click: () => send('menu:find-in-note') }
      ]
    },
    {
      label: 'Вид',
      submenu: [
        { label: 'Переключить тему', accelerator: 'CmdOrCtrl+Shift+D', click: () => send('menu:toggle-theme') },
        { label: 'Сфокусированный режим', accelerator: 'CmdOrCtrl+Shift+Space', click: () => send('menu:focus-mode') },
        { label: 'Заметки / Блоки', accelerator: 'CmdOrCtrl+\\', click: () => send('menu:toggle-sidebar') },
        sep,
        { role: 'resetZoom', label: 'Сбросить масштаб' },
        { role: 'zoomIn', label: 'Увеличить' },
        { role: 'zoomOut', label: 'Уменьшить' },
        sep,
        { role: 'togglefullscreen', label: 'Полный экран' },
        ...(process.env.NOTFORT_DEV ? [sep, { role: 'toggleDevTools', label: 'Инструменты разработчика' }] : [])
      ]
    },
    {
      label: 'Окно',
      submenu: [
        { role: 'minimize', label: 'Свернуть' },
        { label: 'Развернуть', click: () => BrowserWindow.getFocusedWindow()?.maximize() },
        { role: 'close', label: 'Закрыть' }
      ]
    },
    {
      role: 'help',
      label: 'Справка',
      submenu: [
        { label: 'Горячие клавиши', accelerator: 'CmdOrCtrl+/', click: () => send('menu:shortcuts') },
        { label: 'Сайт проекта', click: () => shell.openExternal('https://github.com/ZenlichKrim/Not-Fort') },
        { label: 'Сделано с ♥ в Not-Fort', enabled: false }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------- security ----------
app.on('web-contents-created', (_e, contents) => {
  contents.on('will-attach-webview', (e) => e.preventDefault());
});

// ---------- IPC plumbing ----------
const handlers = {
  // Files and app paths ------------------------------------------------------
  'app:info': () => ({
    version: app.getVersion(),
    name: APP_NAME,
    platform: process.platform,
    dataPath: userData(),
    notesPath: notesDir(),
    isWeb: false
  }),
  'app:open-data-folder': () => shell.openPath(userData()),
  'app:show-in-folder': (_e, p) => shell.showItemInFolder(p),
  'app:reveal-asset': (_e, name) => {
    const p = resolveAsset(name);
    if (p) shell.showItemInFolder(p);
  },
  'app:set-theme': (_e, theme) => {
    writeSettings({ theme });
    nativeTheme.themeSource = theme;
    for (const w of BrowserWindow.getAllWindows()) applyWindowTheme(w);
    return nativeTheme.shouldUseDarkColors;
  },
  'app:set-menu-accelerators': () => true,

  // Notes --------------------------------------------------------------------
  'notes:list': () => listNotes(),
  'notes:read': (_e, id) => readNote(id),
  'notes:write': (_e, id, content) => writeNote(id, content),
  'notes:delete': (_e, id) => {
    const dir = notesDir();
    const p = path.join(dir, safeId(id) + '.json');
    trashNote(id, p);
    for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
      if (f.startsWith(safeId(id) + '.json.bak')) safeDelete(path.join(dir, f));
    }
    return true;
  },
  'notes:trash': () => listTrash(),
  'notes:restore': (_e, id) => restoreTrash(id),
  'notes:empty-trash': () => emptyTrash(),
  'notes:backup-note': (_e, id) => backupNote(id),

  // Workspace (folders, templates) --------------------------------------------
  'workspace:read': (_e, name) => readWorkspace(name),
  'workspace:write': (_e, name, data) => writeWorkspace(name, data),

  // Revision history ---------------------------------------------------------
  'notes:revisions': (_e, id) => listBackups(id),
  'notes:revision-read': (_e, id, file) => readRevision(id, file),

  // Assets -------------------------------------------------------------------
  'assets:save': async (_e, { data, ext, name }) => saveAsset(data, ext, name),
  'assets:save-from-path': (_e, filePath) => copyAssetFromPath(filePath),
  'assets:path': (_e, name) => resolveAsset(name),
  'assets:read': (_e, name) => readAssetDataUrl(name),

  // Dialogs ------------------------------------------------------------------
  'dialog:open-file': (_e, opts = {}) => dialog.showOpenDialog(mainWindow, {
    title: opts.title || 'Открыть файл',
    properties: ['openFile', ...(opts.multi ? ['multiSelections'] : [])],
    filters: opts.filters
  }).then(r => r.canceled ? [] : r.filePaths),
  'dialog:save-file': async (_e, { defaultName, filters, data, encoding }) => {
    const r = await dialog.showSaveDialog(mainWindow, {
      title: 'Сохранить',
      defaultPath: path.join(app.getPath('downloads'), defaultName || 'note.txt'),
      filters
    });
    if (r.canceled || !r.filePath) return { saved: false };
    await fsp.writeFile(r.filePath, encoding === 'base64' ? Buffer.from(data, 'base64') : data);
    return { saved: true, path: r.filePath };
  },
  // Sync folder: a directory the OS already mirrors (Drive/OneDrive/iCloud).
  'app:set-sync-folder': (_e, dir) => { writeSettings({ syncFolder: dir || '' }); return true; },
  'sync:pick-folder': async () => {
    const r = await dialog.showOpenDialog(mainWindow, {
      title: 'Выберите папку со синхронизацией',
      properties: ['openDirectory', 'createDirectory']
    });
    return r.canceled ? null : { path: r.filePaths[0] };
  },
  'sync:read': async (_e, { name }) => {
    const dir = syncDir();
    const file = path.join(dir, safeName(name));
    try {
      return { data: await fsp.readFile(file, 'utf8') };
    } catch (e) {
      return { error: e.code === 'ENOENT' ? 'missing' : e.message };
    }
  },
  'sync:write': async (_e, { name, data }) => {
    const dir = syncDir();
    const file = path.join(dir, safeName(name));
    try {
      await fsp.mkdir(dir, { recursive: true });
      const tmp = file + '.tmp';
      await fsp.writeFile(tmp, data, 'utf8');
      await fsp.rename(tmp, file);   // atomic-ish replace
      return { ok: true };
    } catch (e) {
      return { error: e.message };
    }
  },
  'dialog:read-file': async (_e, { path: filePath, encoding = 'utf8' }) => {
    try {
      const buf = await fsp.readFile(filePath);
      if (encoding === 'base64') return { data: buf.toString('base64') };
      return { data: buf.toString('utf8') };
    } catch (e) {
      return { error: e.message };
    }
  },
  'dialog:save-binary': async (_e, { defaultName, filters, data }) => {
    const r = await dialog.showSaveDialog(mainWindow, {
      title: 'Сохранить как',
      defaultPath: path.join(app.getPath('downloads'), defaultName || 'image.png'),
      filters
    });
    if (r.canceled || !r.filePath) return { saved: false };
    const b64 = String(data || '').replace(/^data:[^;]+;base64,/, '');
    await fsp.writeFile(r.filePath, Buffer.from(b64, 'base64'));
    return { saved: true, path: r.filePath };
  },

  // OS bridges ---------------------------------------------------------------
  'shell:open-external': (_e, url) => {
    if (/^(https?|mailto):/i.test(url)) return shell.openExternal(url);
    return false;
  },
  'shell:open-path': (_e, p) => shell.openPath(p),
  'clipboard:write-text': (_e, text) => { clipboard.writeText(String(text ?? '')); return true; },
  'clipboard:read-text': () => clipboard.readText(),
  'clipboard:write-image': (_e, dataUrl) => {
    const img = require('electron').nativeImage.createFromDataURL(dataUrl);
    clipboard.writeImage(img);
    return true;
  },
  'clipboard:write-html': (_e, { html, text }) => {
    clipboard.write({ html, text });
    return true;
  },
  'notify': (_e, { title, body }) => {
    if (Notification.isSupported()) new Notification({ title, body, silent: false }).show();
    return true;
  },
  // ---------- phone mode (LAN) ----------
  'lan:start': async () => {
    const root = path.join(__dirname, '..', 'renderer-dist');
    const res = await lan.start(root, 7373);
    saveLanSetting(true);
    return res;
  },
  'lan:stop': async () => { saveLanSetting(false); return lan.stop(); },
  'lan:status': () => ({ ...lan.status(), enabled: !!readAppSettings().lanEnabled }),

  'window:lock-now': () => { mainWindow?.webContents.send('menu:lock-window'); },

  // Printing / PDF -----------------------------------------------------------
  'print:note': async (_e, { html, title }) => {
    const w = new BrowserWindow({ show: false, width: 900, height: 1200 });
    const tmp = path.join(app.getPath('temp'), `notfort-print-${Date.now()}.html`);
    await fsp.writeFile(tmp, html, 'utf8');
    await w.loadFile(tmp);
    const pdfPath = path.join(app.getPath('downloads'), `${(title || 'Заметка').replace(/[\\/:*?"<>|]/g, '_')}.pdf`);
    const data = await w.webContents.printToPDF({ printBackground: true, pageSize: 'A4', margins: { marginType: 'default' } });
    await fsp.writeFile(pdfPath, data);
    w.destroy();
    await fsp.unlink(tmp).catch(() => {});
    shell.showItemInFolder(pdfPath);
    return { saved: true, path: pdfPath };
  }
};

for (const [channel, fn] of Object.entries(handlers)) {
  ipcMain.handle(channel, fn);
}

// ---------- notes storage helpers ----------
function safeId(id) {
  return String(id || '').replace(/[^a-zA-Z0-9_-]/g, '');
}

function listNotes() {
  const dir = notesDir();
  const out = [];
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    if (!f.endsWith('.json') || f.startsWith('_')) continue;
    const p = path.join(dir, f);
    try {
      const st = fs.statSync(p);
      const raw = fs.readFileSync(p, 'utf8');
      const meta = JSON.parse(raw);
      out.push({
        id: f.replace(/\.json$/, ''),
        title: meta.title || 'Без названия',
        emoji: meta.emoji || '',
        kind: meta.kind || 'note',
        folderId: meta.folderId ?? 'inbox',
        pinned: !!meta.pinned,
        tags: meta.tags || [],
        color: meta.color || '',
        createdAt: meta.createdAt,
        updatedAt: meta.updatedAt || st.mtimeMs,
        preview: meta.preview || '',
        words: meta.words || 0,
        size: st.size
      });
    } catch { /* skip corrupt notes */ }
  }
  return out;
}

/** Split a note file into its compact metadata object and the heavy content. */
function extractMeta(note) {
  return {
    title: note.title || 'Без названия',
    emoji: note.emoji || '',
    kind: note.kind || 'note',
    folderId: note.folderId ?? 'inbox',
    pinned: !!note.pinned,
    tags: note.tags || [],
    color: note.color || '',
    createdAt: note.createdAt,
    updatedAt: note.updatedAt || Date.now(),
    preview: note.preview || '',
    words: note.words || 0
  };
}

function readNote(id) {
  const p = path.join(notesDir(), safeId(id) + '.json');
  let raw;
  try { raw = fs.readFileSync(p, 'utf8'); }
  catch { try { raw = fs.readFileSync(p + '.bak', 'utf8'); } catch { return null; } }
  try { return JSON.parse(raw); } catch { try { return JSON.parse(fs.readFileSync(p + '.bak', 'utf8')); } catch { return null; } }
}

function writeNote(id, content) {
  const sid = safeId(id);
  if (!sid) throw new Error('bad note id');
  const dir = notesDir();
  const p = path.join(dir, sid + '.json');
  let note;
  try { note = typeof content === 'string' ? JSON.parse(content) : content; }
  catch { throw new Error('bad note payload'); }
  note.id = sid;
  note.updatedAt = Date.now();
  const meta = extractMeta(note);
  // Lightweight index used by the sidebar without reading full note bodies.
  const indexEntry = { ...meta, id: sid };
  writeAtomic(p, JSON.stringify(note));
  writeIndexEntry(sid, indexEntry);
  return indexEntry;
}

function writeAtomic(file, data) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, data);
  // Keep last known-good copy for crash recovery.
  try { if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bak'); } catch {}
  fs.renameSync(tmp, file);
}

let indexCache = null;
function indexPath() { return path.join(notesDir(), '_index.json'); }
function loadIndex() {
  if (indexCache) return indexCache;
  try { indexCache = JSON.parse(fs.readFileSync(indexPath(), 'utf8')); }
  catch { indexCache = null; rebuildIndex(); }
  return indexCache || {};
}
function rebuildIndex() {
  const map = {};
  const dir = notesDir();
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    if (!f.endsWith('.json') || f.startsWith('_')) continue;
    try {
      const note = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      const id = f.replace(/\.json$/, '');
      map[id] = { ...extractMeta(note), id };
    } catch {}
  }
  indexCache = map;
  try { fs.writeFileSync(indexPath(), JSON.stringify(map)); } catch {}
  return map;
}
function writeIndexEntry(id, entry) {
  const idx = loadIndex();
  idx[id] = entry;
  try { fs.writeFileSync(indexPath(), JSON.stringify(idx)); } catch {}
}

function trashNote(id, filePath) {
  const trash = path.join(userData(), 'trash');
  fs.mkdirSync(trash, { recursive: true });
  try {
    fs.copyFileSync(filePath, path.join(trash, safeId(id) + '.json'));
    fs.unlinkSync(filePath);
  } catch {}
  const idx = loadIndex();
  delete idx[id];
  try { fs.writeFileSync(indexPath(), JSON.stringify(idx)); } catch {}
}

function safeDelete(p) { try { fs.unlinkSync(p); } catch {} }

function listTrash() {
  const dir = path.join(userData(), 'trash');
  const out = [];
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    if (!f.endsWith('.json')) continue;
    try {
      const n = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      out.push({ id: f.replace(/\.json$/, ''), title: n.title || 'Без названия', emoji: n.emoji || '', deletedAt: n.updatedAt || fs.statSync(path.join(dir, f)).mtimeMs });
    } catch {}
  }
  return out.sort((a, b) => b.deletedAt - a.deletedAt);
}
function restoreTrash(id) {
  const trash = path.join(userData(), 'trash', safeId(id) + '.json');
  const note = JSON.parse(fs.readFileSync(trash, 'utf8'));
  const sid = safeId(id);
  note.updatedAt = Date.now();
  writeAtomic(path.join(notesDir(), sid + '.json'), JSON.stringify(note));
  writeIndexEntry(sid, { ...extractMeta(note), id: sid });
  safeDelete(trash);
  return { id: sid };
}
function emptyTrash() {
  const dir = path.join(userData(), 'trash');
  let count = 0;
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    safeDelete(path.join(dir, f)); count++;
  }
  return count;
}

function backupNote(id) {
  const sid = safeId(id);
  const src = path.join(notesDir(), sid + '.json');
  if (!fs.existsSync(src)) return null;
  const dir = path.join(userData(), 'backups', sid);
  fs.mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.copyFileSync(src, dest);
  // Keep the 30 most recent revisions per note.
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort();
  while (files.length > 30) safeDelete(path.join(dir, files.shift()));
  return dest;
}

function listBackups(id) {
  const dir = path.join(userData(), 'backups', safeId(id));
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort().reverse();
}

// ---------- workspace files (folders, templates) ----------
const WORKSPACE_FILES = new Set(['folders', 'templates']);
function readWorkspace(name) {
  if (!WORKSPACE_FILES.has(name)) return null;
  try { return JSON.parse(fs.readFileSync(path.join(notesDir(), '_' + name + '.json'), 'utf8')); }
  catch { return null; }
}
function writeWorkspace(name, data) {
  if (!WORKSPACE_FILES.has(name)) return false;
  fs.mkdirSync(notesDir(), { recursive: true });
  writeAtomic(path.join(notesDir(), '_' + name + '.json'), JSON.stringify(data));
  return true;
}
function readRevision(id, file) {
  const dir = path.join(userData(), 'backups', safeId(id));
  const safeFile = path.basename(String(file || ''));
  if (!safeFile.endsWith('.json')) return null;
  try { return JSON.parse(fs.readFileSync(path.join(dir, safeFile), 'utf8')); } catch { return null; }
}

// ---------- assets ----------
const EXT_MIME = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  svg: 'image/svg+xml', avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', flac: 'audio/flac', opus: 'audio/opus',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
  pdf: 'application/pdf', zip: 'application/zip', json: 'application/json', txt: 'text/plain',
  md: 'text/markdown', csv: 'text/csv', ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2'
};

function extOf(name) {
  const m = /\.([a-z0-9]+)$/i.exec(String(name || ''));
  return m ? m[1].toLowerCase() : 'bin';
}

function assetName(ext, original) {
  const h = crypto.randomBytes(8).toString('hex');
  const base = (original ? String(original).replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9а-яА-ЯёЁ _-]/g, '').slice(0, 40).trim().replace(/\s+/g, '-') : '');
  return h + (base ? '-' + base : '') + '.' + ext;
}

async function saveAsset(data, ext, name) {
  const e = (ext || 'png').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'bin';
  if (!EXT_MIME[e]) {
    // Store unknown types but keep a safe generic ext.
  }
  const file = assetName(e, name);
  const dest = path.join(assetsDir(), file);
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(String(data).replace(/^data:[^;]+;base64,/, ''), 'base64');
  await fsp.mkdir(assetsDir(), { recursive: true });
  await fsp.writeFile(dest, buf);
  return { name: file, size: buf.length, ext: e };
}

async function copyAssetFromPath(filePath) {
  const stat = await fsp.stat(filePath).catch(() => null);
  if (!stat || !stat.isFile()) return null;
  const ext = extOf(filePath);
  const file = assetName(ext, path.basename(filePath));
  const dest = path.join(assetsDir(), file);
  await fsp.mkdir(assetsDir(), { recursive: true });
  await fsp.copyFile(filePath, dest);
  return { name: file, size: stat.size, ext, origin: path.basename(filePath) };
}

function resolveAsset(name) {
  const clean = path.basename(String(name || ''));
  const p = path.join(assetsDir(), clean);
  return fs.existsSync(p) ? p : null;
}

function readAssetDataUrl(name) {
  const p = resolveAsset(name);
  if (!p) return null;
  const ext = extOf(p);
  const mime = EXT_MIME[ext] || 'application/octet-stream';
  return `data:${mime};base64,` + fs.readFileSync(p).toString('base64');
}

// Custom protocol: notfort-asset://<filename> served straight from userData/assets,
// so notes stay tiny (they reference attachments by name).
protocol.registerSchemesAsPrivileged([
  { scheme: 'notfort-asset', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }
]);

function registerAssetProtocol() {
  protocol.handle('notfort-asset', (request) => {
    try {
      const url = new URL(request.url);
      const name = decodeURIComponent(url.hostname || url.pathname.replace(/^\/+/, ''));
      const p = resolveAsset(name);
      if (!p) return new Response('Not found', { status: 404 });
      return net.fetch(pathToFileURL(p).toString());
    } catch {
      return new Response('Bad request', { status: 400 });
    }
  });
}

// ---------- small settings helpers (phone mode) ----------
function settingsFile() {
  return path.join(app.getPath('userData'), 'workspace', 'app.json');
}
function readAppSettings() {
  try { return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) || {}; } catch { return {}; }
}
function saveLanSetting(on) {
  try {
    const f = settingsFile();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const data = readAppSettings();
    data.lanEnabled = !!on;
    fs.writeFileSync(f, JSON.stringify(data, null, 2), 'utf8');
  } catch (e) { console.warn('[lan] settings', e); }
}

// ---------- lifecycle ----------
app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(() => {
  ensureDirs();
  registerAssetProtocol();
  buildMenu();
  createMainWindow();
  // Phone mode survives restarts: if it was on when the app closed, bring it
  // back up so the printed address keeps working.
  if (readAppSettings().lanEnabled) {
    lan.start(path.join(__dirname, '..', 'renderer-dist'), 7373).catch((e) => console.warn('[lan] restore', e));
  }
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on('before-quit', () => { lan.stop(); });

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

process.on('uncaughtException', (err) => {
  console.error('[main] uncaught', err);
});
