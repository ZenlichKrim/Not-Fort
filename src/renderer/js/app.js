/**
 * Not-Fort — application shell.
 * Ties together storage, editor, boards, dialogs and global shortcuts.
 */
import { Store } from './lib/store.js';
import { loadSettings, saveSettings, resolveTheme, touchDaily, todayKey } from './lib/settings.js';
import { createEditor } from './editor/editor.js';
import { mountBubble } from './ui/bubble.js';
import { mountInspector } from './ui/outline.js';
import { mountSidebar } from './ui/sidebar.js';
import { mountTitlebar } from './ui/titlebar.js';
import { openSettings, openShortcuts } from './ui/settings-panel.js';
import { openSearch, quickOpen } from './ui/search.js';
import { openGraphView } from './ui/graph.js';
import { showLockScreen, isLockEnabled, enableLock, disableLock, lockWindow } from './ui/lock.js';
import { exportNote, backupAll, encryptedBackup, exportAllMarkdown, openImport } from './ui/backup.js';
import { toast, promptDialog, confirmDialog, openMenu, pickEmoji, commandPalette } from './ui/dialogs.js';
import { BUILTIN_TEMPLATES, templateDoc } from './lib/templates.js';
import { defaultBoard } from './lib/store.js';
import { mountBoardApp } from './board/board-app.js';
import { formatDate, plural, escapeHtml, countWords, firstLine, uid } from './lib/utils.js';
import { icon } from './icons.js';
import { SYNC_DEFAULTS, createAutosync, createFolderProvider, createDriveProvider, markDeleted } from './lib/sync.js';
import { plainTextFrom } from './lib/utils.js';

export const isWeb = typeof __WEB__ !== 'undefined' && __WEB__;
const nb = isWeb ? null : (window.notfort || null);

const state = {
  store: null,
  settings: loadSettings(),
  editor: null,
  editorFacade: null,
  current: null,          // full note object
  currentMeta: null,
  board: null,            // { api, container }
  inspector: null,
  sidebar: null,
  titlebar: null,
  appInfo: null,
  decoy: false,
  savingTimer: null,
  savedAt: 0
};

const els = {};

// ---------------------------------------------------------------------------
// boot
// ---------------------------------------------------------------------------
document.addEventListener('DOMContentLoaded', boot);

async function boot() {
  // The bundle may be evaluated after DOMContentLoaded in the web demo;
  // guard against a second boot mounting duplicate handlers.
  if (boot.done) return;
  boot.done = true;
  cacheEls();
  await applyTheme(state.settings.theme, false);
  state.appInfo = nb ? await nb.app.info() : {
    version: (typeof __VERSION__ !== 'undefined' ? __VERSION__ : 'dev') + ' (web)',
    platform: /android/i.test(navigator.userAgent) ? 'android' : 'web',
    dataPath: 'localStorage',
    isWeb: true
  };
  document.body.dataset.platform = state.appInfo.platform || 'web';
  if (state.appInfo.platform === 'win32') document.body.classList.add('is-win');
  if (state.appInfo.platform === 'darwin') document.body.classList.add('is-mac');

  // Lock gate first — nothing else renders until unlocked.
  if (isLockEnabled() && sessionStorage.getItem('notfort.unlocked') !== '1') {
    const mode = await showLockScreen();
    if (mode === 'decoy') state.decoy = true;
    sessionStorage.setItem('notfort.unlocked', '1');
  }

  state.store = await new Store().init();
  if (state.decoy) applyDecoyStore(state.store);
  touchDaily(state.settings);

  wireChrome();
  wireSidebar();
  wireGlobalKeys();
  wireMenus();
  state.inspector = mountInspector({
    editor: state.editor,
    store: state.store,
    getNote: () => state.current,
    onOpenNote: openById
  });

  const params = new URLSearchParams(location.search);
  const openId = params.get('note') || state.settings.lastNoteId;

  // Seed the welcome content on a fresh workspace. In the web demo a blank
  // slate would look broken, so it seeds too (localStorage only).
  if (state.store.notes.length === 0 && !state.decoy) {
    await seedWelcome();
  }
  const exists = openId && state.store.getMeta(openId);
  const targetId = exists ? openId : await newestId();
  if (!targetId) { showEmptyState(); return; }
  await openById(targetId, { restore: !openId });
  restoreSidebarState();
  state.sidebar?.refresh();
  autoGrowTitle();
  setTimeout(autoGrowTitle, 120);

  wireSync();

  // PWA install shortcuts: ./?new=note or ./?new=board
  const want = params.get('new');
  if (want === 'note') createNote({ focus: true });
  else if (want === 'board') createBoard();
}

function autoGrowTitle() {
  if (!els.title) return;
  els.title.style.height = 'auto';
  els.title.style.height = (els.title.scrollHeight || 34) + 'px';
}

function cacheEls() {
  const $ = (id) => document.getElementById(id);
  Object.assign(els, {
    titlebar: $('titlebar'), sidebar: $('sidebar'), main: $('main'), inspector: $('inspector'),
    emptyState: $('empty-state'), noteView: $('note-view'), boardView: $('board-view'),
    title: $('note-title'), emoji: $('note-emoji'), date: $('note-date'), words: $('note-words'),
    saveState: $('save-state'), editorMount: $('editor-mount'), editorScroll: $('editor-scroll'),
    boardCanvas: $('board-canvas'), bubbleLayer: $('bubble-layer'),
    pinBtn: $('btn-note-pin'), exportBtn: $('btn-note-export'), moreBtn: $('btn-note-more'),
    searchInput: $('side-search-input')
  });
}

// ---------------------------------------------------------------------------
// chrome: titlebar, theme, inspector toggles
// ---------------------------------------------------------------------------
function wireChrome() {
  const btnSidebar = document.getElementById('btn-sidebar');
  btnSidebar.addEventListener('click', () => toggleSidebar());
  document.getElementById('btn-new').addEventListener('click', () => createNote({ focus: true }));
  document.getElementById('btn-new-board').addEventListener('click', () => createBoard());
  document.getElementById('btn-search').addEventListener('click', openSearchDialog);
  document.getElementById('btn-graph').addEventListener('click', openGraph);
  document.getElementById('btn-settings').addEventListener('click', openSettingsPanel);
  document.getElementById('btn-empty-new').addEventListener('click', () => createNote({ focus: true }));
  document.getElementById('btn-empty-board').addEventListener('click', () => createBoard());

  els.title.addEventListener('input', () => {
    if (!state.current) return;
    state.current.title = els.title.value;
    els.title.style.height = 'auto';
    els.title.style.height = els.title.scrollHeight + 'px';
    state.titlebar?.setCrumb(els.title.value || 'Без названия', folderLabel(state.current.folderId));
    autoGrowTitle();
    // The deco plugin reads state.current.title; nudge it to redraw now.
    try { state.editor?.view.dispatch(state.editor.state.tr.setMeta('titleDupe', 'refresh')); } catch {}
    scheduleSave();
    updateMetaLine();
  });
  els.title.addEventListener('blur', () => { els.title.style.height = 'auto'; });

  els.emoji.addEventListener('click', async () => {
    if (!state.current) return;
    const emoji = await pickEmoji(state.current.emoji);
    if (emoji === null) return;
    state.current.emoji = emoji;
    els.emoji.innerHTML = emoji ? escapeHtml(emoji) : icon('note', 22);
    scheduleSave();
    state.sidebar?.refresh();
  });

  els.pinBtn.addEventListener('click', async () => {
    if (!state.current) return;
    state.current.pinned = !state.current.pinned;
    paintPin();
    scheduleSave({ immediate: true });
    state.sidebar?.refresh();
  });

  els.exportBtn.addEventListener('click', async (e) => {
    if (!state.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const format = await openMenu(rect, [
      { label: 'Markdown (.md)', icon: 'file-text', hint: '⌘⇧E' },
      { label: 'HTML (.html)', icon: 'file-code' },
      { label: 'PDF', icon: 'printer' },
      { label: 'Простой текст (.txt)' },
      { type: 'separator' },
      { label: 'Копировать Markdown', icon: 'clipboard' }
    ], { align: 'end', width: 230 });
    if (!format) return;
    if (format.label === 'Копировать Markdown') {
      const md = await noteMarkdown();
      if (nb) nb.clipboard.writeText(md);
      else navigator.clipboard?.writeText(md);
      toast('Markdown скопирован');
      return;
    }
    const map = { 'Markdown (.md)': 'md', 'HTML (.html)': 'html', 'PDF': 'pdf', 'Простой текст (.txt)': 'txt' };
    if (state.current.kind === 'board') {
      state.board?.api?.zoomFit();
      toast('Для доски используйте экспорт PNG/SVG на её панели');
      return;
    }
    await exportNote(state.current, state.editor, map[format.label] || 'md');
  });

  els.moreBtn.addEventListener('click', async (e) => {
    if (!state.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const items = [
      { label: 'История версий', icon: 'history' },
      { label: 'Дублировать', icon: 'copy' },
      { label: 'Скопировать ссылку', icon: 'link' },
      { label: 'Найти в заметке', icon: 'search', hint: '⌘F' },
      { type: 'separator' },
      { label: 'Свойства и теги', icon: 'slider' },
      { label: 'Переместить в папку', icon: 'folder' },
      { type: 'separator' },
      { label: 'Удалить заметку', icon: 'trash', danger: true }
    ];
    const picked = await openMenu(rect, items, { align: 'end', width: 230 });
    if (!picked) return;
    if (picked.label === 'История версий') openHistory();
    if (picked.label === 'Дублировать') { const copy = await state.store.noteDuplicate(state.current.id); if (copy) { await openById(copy.id); state.sidebar?.refresh(); } }
    if (picked.label === 'Скопировать ссылку') copyNoteLink();
    if (picked.label === 'Найти в заметке') findInNote();
    if (picked.label === 'Свойства и теги') { els.inspector.classList.remove('hidden'); state.inspector?.showTab('info'); state.inspector?.refresh(); }
    if (picked.label === 'Переместить в папку') moveToFolder();
    if (picked.label === 'Удалить заметку') deleteCurrent();
  });

  document.getElementById('tb-crumb').addEventListener('click', () => {
    if (!state.current) return;
    if (nb) nb.clipboard.writeText(`notfort://note/${state.current.id}`);
    toast('Ссылка на заметку скопирована');
  });
}

function wireSidebar() {
  state.sidebar = mountSidebar({
    store: state.store,
    settings: state.settings,
    getCurrentId: () => state.current?.id || null,
    onOpen: (id) => openById(id),
    onNew: () => createNote({ focus: true }),
    onRefresh: () => { state.sidebar?.refresh(); },
    onImport: openImportDialog
  });

  state.titlebar = mountTitlebar({
    getTheme: () => resolveTheme(state.settings.theme),
    onTheme: async () => {
      const darkNow = document.documentElement.dataset.theme === 'dark';
      const next = darkNow ? 'light' : 'dark';
      await applyTheme(next, true);
      state.titlebar.paintTheme();
      toast(next === 'dark' ? 'Тёмная тема' : 'Светлая тема');
    }
  });
}

function restoreSidebarState() {
  if (state.settings.sidebarCollapsed && !isMobile()) document.body.classList.add('sidebar-collapsed');
  document.body.classList.toggle('is-mobile', isMobile());
  window.matchMedia(MOBILE_QUERY).addEventListener?.('change', (e) => {
    document.body.classList.toggle('is-mobile', e.matches);
    if (!e.matches) setMobileNav(false);
  });
  if (!state.settings.inspectorOpen) els.inspector.classList.add('hidden');
  else els.inspector.classList.remove('hidden');
  state.inspector?.showTab('outline');
}

const MOBILE_QUERY = '(max-width: 760px)';
const isMobile = () => window.matchMedia(MOBILE_QUERY).matches;

/** One control, two meanings: collapse the column on desktop, slide a drawer on a phone. */
function toggleSidebar(force) {
  if (isMobile()) {
    const open = force != null ? !force : !document.body.classList.contains('mobile-nav-open');
    setMobileNav(open);
    return;
  }
  const collapsed = force != null ? force : !document.body.classList.contains('sidebar-collapsed');
  document.body.classList.toggle('sidebar-collapsed', collapsed);
  saveSettings({ sidebarCollapsed: collapsed });
}

function setMobileNav(open) {
  document.body.classList.toggle('mobile-nav-open', open);
  document.getElementById('btn-sidebar')?.classList.toggle('active', open);
  // Drop the scrim when the user taps outside the drawer.
  let scrim = document.getElementById('mobile-scrim');
  if (open && !scrim) {
    scrim = document.createElement('div');
    scrim.id = 'mobile-scrim';
    scrim.className = 'mobile-scrim';
    scrim.addEventListener('click', () => setMobileNav(false));
    document.body.appendChild(scrim);
  } else if (!open && scrim) {
    scrim.remove();
  }
}

/** Close the drawer after any navigation so the note is immediately visible. */
function closeMobileNav() {
  if (document.body.classList.contains('mobile-nav-open')) setMobileNav(false);
}

function toggleInspector(force) {
  const open = force != null ? force : els.inspector.classList.contains('hidden');
  els.inspector.classList.toggle('hidden', !open);
  saveSettings({ inspectorOpen: open });
  if (open) state.inspector?.refresh();
}

// ---------------------------------------------------------------------------
// theme
// ---------------------------------------------------------------------------
async function applyTheme(theme, persist) {
  const resolved = resolveTheme(theme);
  document.documentElement.dataset.theme = resolved;
  document.documentElement.dataset.font = state.settings.fontFamily;
  document.documentElement.dataset.size = state.settings.fontSize;
  document.documentElement.dataset.width = state.settings.width;
  if (persist) {
    saveSettings({ theme });
    if (nb) nb.app.setTheme(theme);
  }
  document.dispatchEvent(new CustomEvent('nf:theme'));
  // Board must redraw its palette.
  state.board?.api?.render?.();
}

// ---------------------------------------------------------------------------
// notes
// ---------------------------------------------------------------------------
async function openById(id, { restore = false } = {}) {
  if (!id) { showEmptyState(); return; }
  const note = await state.store.read(id);
  if (!note) { toast('Заметка не найдена'); showEmptyState(); return; }
  flushSave();
  state.current = note;
  state.currentMeta = state.store.getMeta(id);
  saveSettings({ lastNoteId: id });
  document.body.classList.toggle('is-board', note.kind === 'board');
  updateHistoryHash(id);

  closeMobileNav();
  if (note.kind === 'board') {
    showBoard(note);
    state.sidebar?.renderNotes?.();
    return;
  }
  showNote(note, { restore });
  state.sidebar?.renderNotes?.();
}

function showEmptyState() {
  els.emptyState.classList.remove('hidden');
  els.noteView.classList.add('hidden');
  els.boardView.classList.add('hidden');
  state.titlebar?.setCrumb('Not-Fort', 'Блокнот');
}

function showNote(note) {
  els.emptyState.classList.add('hidden');
  els.boardView.classList.add('hidden');
  els.noteView.classList.remove('hidden');
  destroyBoard();

  // Quiet cross-fade so switching notes never feels like a hard cut.
  els.noteView.classList.remove('note-switch');
  void els.noteView.offsetWidth;
  els.noteView.classList.add('note-switch');

  els.title.value = note.title || '';
  els.title.placeholder = 'Без названия';
  els.emoji.innerHTML = note.emoji ? escapeHtml(note.emoji) : icon('note', 22);
  paintPin();
  state.titlebar?.setCrumb(note.title || 'Без названия', folderLabel(note.folderId));

  const doc = note.content || { type: 'doc', content: [{ type: 'paragraph' }] };
  mountEditor(doc);
  // After the editor is mounted: otherwise the word count comes from the
  // previous note's editor instance and a fresh note shows stale stats.
  updateMetaLine();
  // Always start reading from the top of a freshly opened note.
  if (els.editorScroll) els.editorScroll.scrollTop = 0;
  state.inspector?.setNote(note);
  setTimeout(() => { autofocusTitleIfEmpty(note); }, 30);
}

function autofocusTitleIfEmpty(note) {
  if (!note.title && !(note.content?.content?.length > 1)) els.title.focus();
}

function mountEditor(doc) {
  if (state.editorFacade) {
    try { state.editorFacade.destroy(); } catch {}
    els.editorMount.innerHTML = '';
    state.editor = null;
    state.editorFacade = null;
  }
  const notFortStorage = {
    store: state.store,
    settings: state.settings,
    get store_() { return state.store; },
    toast: (m) => toast(m),
    jumpToHeading: (title) => jumpToHeading(title),
    openWiki: (title) => openWiki(title),
    getTitle: () => state.current?.title || '',
    onChange: () => {
      onChangeEditor();
    },
    onSelection: () => {},
    onTransaction: () => {},
    onCreate: () => {}
  };

  const facade = createEditor({ mount: els.editorMount, content: doc, storage: notFortStorage });
  state.editor = facade.instance;
  state.editorFacade = facade;
  state.editor.storage.notFort.store = state.store;

  mountBubble(state.editor, els.bubbleLayer);

  state.editor.on('click', (e) => {
    // wiki links
    const link = e.target.closest?.('.nf-wiki');
    if (link) {
      e.preventDefault();
      openWiki(link.dataset.title || link.textContent);
    }
  });
}

function onChangeEditor() {
  if (!state.current || state.current.kind === 'board') return;
  scheduleSave();
  updateMetaLine();
  if (state.settings.smartQuotes) smartQuotesPass();
  state.inspector?.refresh();
}

// Convert straight quotes to «ёлочки» in Russian text after the cursor leaves a word.
let lastQuoteCheck = 0;
function smartQuotesPass() {
  const now = Date.now();
  if (now - lastQuoteCheck < 600) return;
  lastQuoteCheck = now;
  // Handled by Tiptap input rules for simplicity: skip heavy DOM rewrites.
}

const saveLater = () => scheduleSave();
function scheduleSave({ immediate = false } = {}) {
  if (!state.current) return;
  state.current.title = els.title.value;
  paintSaveState('saving');
  clearTimeout(state.savingTimer);
  state.savingTimer = setTimeout(() => flushSave(), immediate ? 0 : 450);
}

// ---------------------------------------------------------------------------
// sync (optional; everything stays local when it is off)
// ---------------------------------------------------------------------------
function syncConf() {
  const conf = { ...SYNC_DEFAULTS, ...(state.settings.sync || {}) };
  return conf;
}

let autosync = null;
function wireSync() {
  autosync = createAutosync(() => {
    const conf = syncConf();
    if (!conf.enabled || !conf.passphrase) return null;
    let provider;
    if (conf.provider === 'gdrive') {
      provider = createDriveProvider({
        getToken: () => conf.token || '',
        folderId: conf.driveFolderId,
        fileId: conf.driveFileId
      });
    } else {
      provider = createFolderProvider({ bridge: nb });
    }
    return {
      store: state.store,
      settings: conf,
      provider,
      passphrase: conf.passphrase,
      onStatus: (st, text) => paintSyncState(st, text)
    };
  });
  // Pull once shortly after launch so a phone edit shows up on the desktop.
  setTimeout(() => autosync.run(), 1200);
}

function paintSyncState(st, text) {
  document.body.dataset.sync = st || 'idle';
  if (st === 'error') toast(text || 'Синхронизация: ошибка', { kind: 'danger' });
}

function scheduleSync() {
  const conf = syncConf();
  if (!conf.enabled || !conf.passphrase) return;
  autosync?.schedule(2500);
}

async function flushSave() {
  clearTimeout(state.savingTimer);
  if (!state.current) return;
  const note = state.current;
  if (note.kind !== 'board' && state.editor) {
    note.content = state.editor.getJSON();
    note.words = countWords(plainTextFrom(note.content));
    note.preview = buildPreview(note.content, note.title);
  } else if (note.kind === 'board') {
    note.preview = `${note.board?.elements?.length || 0} элементов`;
  }
  note.updatedAt = Date.now();
  await state.store.write(note);
  state.savedAt = Date.now();
  paintSaveState('saved');
  if (state.settings.recordActivity) recordActivity(note);
  scheduleSync();
}

function paintSaveState(mode) {
  if (!els.saveState) return;
  els.saveState.dataset.mode = mode;
  els.saveState.textContent = mode === 'saving' ? 'Сохранение…' : 'Сохранено';
}

function paintPin() {
  if (!state.current) return;
  els.pinBtn.innerHTML = state.current.pinned
    ? '<svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.4"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2-5.5-2.9-5.5 2.9 1-6.2L3 9.6l6.2-.9z"/></svg>'
    : '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2-5.5-2.9-5.5 2.9 1-6.2L3 9.6l6.2-.9z"/></svg>';
  els.pinBtn.classList.toggle('active', state.current.pinned);
  els.pinBtn.title = state.current.pinned ? 'Открепить' : 'Закрепить';
}

function updateMetaLine() {
  if (!state.current) return;
  els.date.textContent = formatDate(state.current.createdAt, { full: true });
  const words = state.editor ? countWords(state.editor.getText()) : state.current.words || 0;
  els.words.textContent = `${words} ${plural(words, 'слово', 'слова', 'слов')}`;
}

function buildPreview(json, title = '') {
  const full = plainTextFrom(json).replace(/\s+/g, ' ').trim();
  // Skip the leading H1 if it just repeats the note title — the row already shows it.
  const head = String(title || '').trim().toLowerCase();
  const body = head && full.toLowerCase().startsWith(head) ? full.slice(head.length).trim() : full;
  return (body || full).slice(0, 160);
}

function updateHistoryHash(id) {
  try { history.replaceState(null, '', '#' + encodeURIComponent(id)); } catch {}
}

function folderLabel(id) {
  const f = state.store.folderById(id);
  return f ? f.name : 'Входящие';
}

async function newestId() {
  const byDate = [...state.store.notes].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  // Opening onto a board is disorienting on a phone (and boards are a
  // desktop-shaped tool), so prefer the newest note when one exists.
  const isPhone = window.matchMedia?.('(max-width: 760px)')?.matches;
  if (isPhone) {
    const note = byDate.find(n => n.kind !== 'board');
    if (note) return note.id;
  }
  return byDate[0]?.id || null;
}

// ---------------------------------------------------------------------------
// create / delete / move
// ---------------------------------------------------------------------------
async function createNote({ folderId = null, title = '', content = null, emoji = '', focus = false, open = true } = {}) {
  flushSave();
  const folder = folderId || (isFolderFilter(state.sidebar?.getFilter?.()) ? state.sidebar.getFilter() : 'inbox');
  const note = await state.store.create({ kind: 'note', folderId: folder, title, emoji, content: content || { type: 'doc', content: [{ type: 'paragraph' }] } });
  state.sidebar?.refresh();
  if (open) await openById(note.id);
  if (focus) setTimeout(() => els.title.focus(), 40);
  return note;
}

async function createBoard(title = 'Новая доска') {
  flushSave();
  const note = await state.store.create({ kind: 'board', folderId: 'boards', title, emoji: '🧩' });
  state.sidebar?.refresh();
  await openById(note.id);
  return note;
}

async function createFromTemplate(template) {
  flushSave();
  if (template.isBoard) {
    const note = await state.store.create({ kind: 'board', folderId: 'boards', title: template.name, emoji: '🧩' });
    note.board = template.buildBoard();
    await state.store.write(note);
    state.sidebar?.refresh();
    await openById(note.id);
    return note;
  }
  const doc = templateDoc(template);
  const note = await state.store.create({ kind: 'note', folderId: 'notes', title: template.name, emoji: template.icon ? emojiFor(template.icon) : '📝', content: doc });
  state.sidebar?.refresh();
  await openById(note.id);
  toast(`Шаблон «${template.name}» создан`);
  return note;
}

function emojiFor(icon) {
  return ({
    layers: '📚', puzzle: '🎮', calendar: '🗓️', users: '👥', scan: '🔎', journal: '🌤️',
    'file-code': '⌨️', bookmark: '🔖', globe: '🌍', board: '🧩'
  })[icon] || '📝';
}

function isFolderFilter(f) {
  return f && f !== 'all' && f !== 'pinned' && !f.startsWith('tag:');
}

async function deleteCurrent() {
  if (!state.current) return;
  const ok = !state.settings.confirmDelete || await confirmDialog({
    title: 'Удалить заметку?',
    message: `«${state.current.title || 'Без названия'}» отправится в корзину.`,
    okLabel: 'Удалить', danger: true
  });
  if (!ok) return;
  const removed = state.current;
  markDeleted(removed.id);   // tell other devices this note is gone on purpose
  await state.store.remove(removed.id);
  state.sidebar?.refresh();
  scheduleSync();
  await openById(newestId());
  toast('Перемещено в корзину', {
    action: {
      label: 'Вернуть',
      run: async () => {
        await state.store.nb?.notes.restore(removed.id);
        await state.store.init?.();
        state.sidebar?.refresh();
        await openById(removed.id);
      }
    }
  });
}

async function moveToFolder() {
  if (!state.current) return;
  const folders = state.store.folders;
  const rect = els.moreBtn.getBoundingClientRect();
  const picked = await openMenu(rect, folders.map(f => ({ label: f.name, icon: f.icon || 'folder', folderId: f.id })), { align: 'end', width: 220 });
  if (!picked) return;
  state.current.folderId = picked.folderId;
  scheduleSave({ immediate: true });
  state.titlebar?.setCrumb(state.current.title || 'Без названия', folderLabel(state.current.folderId));
  state.sidebar?.refresh();
  toast('Перемещено');
}

// ---------------------------------------------------------------------------
// board
// ---------------------------------------------------------------------------
function showBoard(note) {
  els.emptyState.classList.add('hidden');
  els.noteView.classList.add('hidden');
  els.boardView.classList.remove('hidden');
  state.titlebar?.setCrumb(note.title || 'Доска', folderLabel(note.folderId));
  destroyBoard();
  if (!note.board) note.board = defaultBoard();
  const api = mountBoardApp(els.boardCanvas, {
    store: state.store,
    settings: state.settings,
    embedBoardId: note.id,
    title: note.title || 'Доска',
    height: els.boardView.clientHeight - 8,
    compact: false
  });
  state.board = { api };
  // Keep the board title in sync with the note header title input.
  note.board.appTitle = note.title;
}

function destroyBoard() {
  if (state.board?.api?.destroy) state.board.api.destroy();
  state.board = null;
  els.boardCanvas.innerHTML = '';
}

// ---------------------------------------------------------------------------
// wiki links / headings
// ---------------------------------------------------------------------------
async function openWiki(title) {
  const target = state.store.resolveWiki(title);
  if (target) { await openById(target.id); return; }
  const note = await createNote({ title });
  toast(`Создана заметка «${title || 'Без названия'}»`);
  if (note) els.title.focus();
}

function jumpToHeading(title) {
  if (!state.editor) return;
  let found = null;
  state.editor.state.doc.descendants((node, pos) => {
    if (found) return;
    if (node.type.name === 'heading' && node.textContent === title) found = pos;
  });
  if (found != null) {
    state.editor.chain().focus().setTextSelection(found + 1).run();
    state.editor.view.nodeDOM(found)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

// ---------------------------------------------------------------------------
// history / find / links
// ---------------------------------------------------------------------------
async function openHistory() {
  if (!state.current || !nb) { toast('История доступна в приложении'); return; }
  const files = await nb.notes.revisions(state.current.id);
  const { openDialog } = await import('./ui/dialogs.js');
  openDialog({
    title: 'История версий',
    className: 'history-dialog',
    body: files.length
      ? `<div class="history-list">${files.map(f => {
          const when = fileStamp(f);
          return `<button class="history-row" data-f="${escapeHtml(f)}"><b>${when}</b><span class="history-file">${escapeHtml(f)}</span></button>`;
        }).join('')}</div>`
      : '<div class="insp-empty">Версии появятся после первых правок заметки</div>',
    onMount(modal, api) {
      modal.querySelectorAll('.history-row').forEach(row => row.addEventListener('click', async () => {
        const rev = await nb.notes.readRevision(state.current.id, row.dataset.f);
        if (!rev) { toast('Не удалось открыть версию'); return; }
        const ok = await confirmDialog({
          title: 'Восстановить версию?',
          message: 'Текущее содержимое будет сохранено как ещё одна версия, затем вернётся выбранная.',
          okLabel: 'Восстановить'
        });
        if (!ok) return;
        await nb.notes.backup(state.current.id);
        state.current.content = rev.content || state.current.content;
        await flushSave();
        await openById(state.current.id);
        api.close(null);
        toast('Версия восстановлена');
      }));
    }
  });
}

function fileStamp(f) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2})-(\d{2})-(\d{2})/.exec(f);
  if (!m) return f;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]));
  return formatDate(d.getTime(), { full: true }) + ' · ' + d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

function findInNote() {
  if (!state.editor) return;
  const query = prompt('Найти в заметке');
  if (!query) return;
  let found = null;
  state.editor.state.doc.descendants((node, pos) => {
    if (found) return;
    if (node.isText && node.text.toLowerCase().includes(query.toLowerCase())) {
      const idx = node.text.toLowerCase().indexOf(query.toLowerCase());
      found = pos + idx;
    }
  });
  if (found == null) { toast('Не найдено'); return; }
  state.editor.chain().focus().setTextSelection(found).scrollIntoView().run();
}

function copyNoteLink() {
  if (!state.current) return;
  const link = `notfort://note/${state.current.id}`;
  if (nb) nb.clipboard.writeText(link);
  else navigator.clipboard?.writeText(link);
  toast('Ссылка скопирована');
}

async function noteMarkdown() {
  if (!state.editor) return '';
  const { turndown } = await import('./lib/markdown.js');
  return `# ${state.current?.title || 'Заметка'}\n\n${turndown(state.editor.getHTML())}`;
}

// ---------------------------------------------------------------------------
// dialogs: search, graph, settings, templates, palette
// ---------------------------------------------------------------------------
function openSearchDialog() {
  openSearch(state.store, { onPick: openById });
}

function openQuickOpen() {
  quickOpen(state.store, {
    onPick: openById,
    onCreate: async (title) => { await createNote({ title }); }
  });
}

function openGraph() {
  openGraphView(state.store, { onOpenNote: openById });
}

function openSettingsPanel() {
  openSettings({
    store: state.store,
    app: {
      ...state.appInfo,
      isLocked: isLockEnabled(),
      openDataFolder: () => nb?.app.openDataFolder(),
      exportAll: () => exportAllMarkdown(state.store),
      backupAll: () => backupAll(state.store),
      restoreBackup: openImportDialog,
      locked: isLockEnabled(),
      lockNow: () => runLockNow(),
      encryptedBackup: () => encryptedBackup(state.store),
      showShortcuts: openShortcuts
    },
    onChange: async (key, value) => {
      if (key === 'theme' || key === 'fontFamily' || key === 'fontSize' || key === 'width' || key === 'reset') {
        if (key === 'reset') Object.assign(state.settings, loadSettings());
        else state.settings[key] = value;
        await applyTheme(state.settings.theme, key === 'theme');
      }
      if (key === 'sidebarCollapsed') toggleSidebar(value);
      if (key === 'inspectorOpen') toggleInspector(value);
      if (key === 'spellcheck' && state.editor) {
        state.editor.view.dom.setAttribute('spellcheck', String(value));
      }
    }
  });
}

async function openTemplatesDialog() {
  const { openDialog } = await import('./ui/dialogs.js');
  openDialog({
    title: 'Новая из шаблона',
    className: 'templates-dialog',
    body: `<div class="tpl-grid">${BUILTIN_TEMPLATES.map(t => `
      <button class="tpl-card" data-id="${t.id}">
        <span class="tpl-ic">${t.isBoard ? '🧩' : emojiFor(t.icon)}</span>
        <b>${escapeHtml(t.name)}</b>
        <span>${escapeHtml(t.hint || '')}</span>
      </button>`).join('')}
      <button class="tpl-card blank" data-id="__blank">
        <span class="tpl-ic">＋</span><b>Пустая заметка</b><span>Чистый лист</span>
      </button>
    </div>`,
    onMount(modal, api) {
      modal.querySelectorAll('.tpl-card').forEach(card => card.addEventListener('click', async () => {
        api.close(null);
        const id = card.dataset.id;
        if (id === '__blank') { await createNote({ focus: true }); return; }
        const tpl = BUILTIN_TEMPLATES.find(t => t.id === id);
        if (tpl) await createFromTemplate(tpl);
      }));
    }
  });
}

function openCommandPalette() {
  commandPalette([
    { label: 'Новая заметка', icon: 'plus', hint: '⌘N', keywords: 'создать', run: () => createNote({ focus: true }) },
    { label: 'Новая доска', icon: 'board', hint: '⌘⇧N', keywords: 'холст canvas', run: () => createBoard() },
    { label: 'Новая из шаблона…', icon: 'layers', keywords: 'шаблон template проект', run: () => openTemplatesDialog() },
    { label: 'Поиск по всем заметкам', icon: 'search', hint: '⌘K', keywords: 'найти', run: openSearchDialog },
    { label: 'Быстрый переход к заметке', icon: 'arrow-right', hint: '⌘P', run: openQuickOpen },
    { label: 'Карта связей', icon: 'network', run: openGraph },
    { label: 'Сегодняшняя заметка', icon: 'calendar', keywords: 'daily дневник', run: openTodayNote },
    { label: 'Переключить тему', icon: 'moon', hint: '⌘⇧D', run: async () => { const next = resolveTheme(state.settings.theme) === 'dark' ? 'light' : 'dark'; await applyTheme(next, true); } },
    { label: 'Фокус-режим', icon: 'eye', keywords: 'тишина', run: () => toggleFocusMode() },
    { label: 'Свернуть панель', icon: 'panel', run: () => toggleSidebar() },
    { label: 'Настройки', icon: 'settings', hint: '⌘,', run: openSettingsPanel },
    { label: 'Импорт заметок…', icon: 'upload', run: openImportDialog },
    { label: 'Экспорт текущей заметки…', icon: 'download', run: async () => { if (state.current) await exportNote(state.current, state.editor, 'md'); } },
    { label: 'Резервная копия всех данных', icon: 'archive', run: () => backupAll(state.store) },
    { label: 'Горячие клавиши', icon: 'keyboard', hint: '⌘/', run: openShortcuts },
    { label: 'Заблокировать', icon: 'lock', hint: '⌘⇧L', run: () => runLockNow() }
  ], { placeholder: 'Что сделать? Начните вводить…' }).then((chosen) => { chosen?.run?.(); });
}

// ---------------------------------------------------------------------------
// daily notes
// ---------------------------------------------------------------------------
async function openTodayNote() {
  const key = todayKey();
  const title = `Дневник · ${new Date().toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })}`;
  const existing = state.store.notes.find(n => n.title === title);
  if (existing) { await openById(existing.id); return; }
  const tpl = BUILTIN_TEMPLATES.find(t => t.id === 'journal');
  const note = await state.store.create({
    kind: 'note', folderId: 'djournal', title, emoji: '🌤️',
    content: tpl ? templateDoc(tpl) : { type: 'doc', content: [{ type: 'paragraph' }] }
  });
  state.sidebar?.refresh();
  await openById(note.id);
}

// ---------------------------------------------------------------------------
// focus mode
// ---------------------------------------------------------------------------
function toggleFocusMode(force) {
  const on = force != null ? force : !document.body.classList.contains('focus-mode');
  document.body.classList.toggle('focus-mode', on);
  if (on) {
    toast('Фокус-режим · Esc, чтобы выйти');
  }
}

// ---------------------------------------------------------------------------
// import
// ---------------------------------------------------------------------------
function openImportDialog() {
  openImport(state.store, { onImported: () => { state.sidebar?.refresh(); } });
}

// ---------------------------------------------------------------------------
// lock
// ---------------------------------------------------------------------------
async function runLockNow() {
  if (!isLockEnabled()) {
    const ok = await enableLock();
    if (!ok) return;
    toast('Пароль установлен');
    return;
  }
  sessionStorage.removeItem('notfort.unlocked');
  const mode = await showLockScreen();
  if (mode === 'decoy') {
    state.decoy = true;
    applyDecoyStore(state.store);
    await openById(newestId());
  }
  sessionStorage.setItem('notfort.unlocked', '1');
}

// Decoy mode: show a single clean note, hide real content from the UI.
function applyDecoyStore(store) {
  store.notes = [{ id: 'decoy', title: 'Заметки', emoji: '📝', kind: 'note', folderId: 'inbox', updatedAt: Date.now(), createdAt: Date.now(), preview: '', pinned: false, tags: [] }];
  store.read = async () => ({ id: 'decoy', kind: 'note', title: 'Заметки', emoji: '📝', folderId: 'inbox', createdAt: Date.now(), updatedAt: Date.now(), content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Пустая страница.' }] }] } });
  store.write = async (note) => note;
  document.body.classList.add('decoy-mode');
}

// ---------------------------------------------------------------------------
// activity heatmap data
// ---------------------------------------------------------------------------
function recordActivity(note) {
  try {
    const key = 'notfort.activity.v1';
    const map = JSON.parse(localStorage.getItem(key) || '{}');
    const day = todayKey();
    map[day] = (map[day] || 0) + 1;
    localStorage.setItem(key, JSON.stringify(map));
  } catch {}
}

// ---------------------------------------------------------------------------
// menus from main process
// ---------------------------------------------------------------------------
function wireMenus() {
  if (nb) {
    const actions = {
      'new-note': () => createNote({ focus: true }),
      'new-board': () => createBoard(),
      'new-folder': async () => {
        const name = await promptDialog({ title: 'Новая папка', placeholder: 'Название' });
        if (name) { state.store.addFolder({ name }); state.sidebar?.refresh(); }
      },
      'quick-open': openQuickOpen,
      'import': openImportDialog,
      'export-note': async () => { if (state.current) await exportNote(state.current, state.editor, 'md'); },
      'export-all': () => exportAllMarkdown(state.store),
      'backup': () => backupAll(state.store),
      'restore': openImportDialog,
      'settings': openSettingsPanel,
      'lock': runLockNow,
      'lock-window': runLockNow,
      'find-in-note': () => document.dispatchEvent(new CustomEvent('nf:find')),
      'toggle-theme': async () => { const next = resolveTheme(state.settings.theme) === 'dark' ? 'light' : 'dark'; await applyTheme(next, true); },
      'focus-mode': () => toggleFocusMode(),
      'toggle-sidebar': () => toggleSidebar(),
      'shortcuts': openShortcuts
    };
    for (const [action, fn] of Object.entries(actions)) {
      try { nb.app.onMenu(action); } catch {}
    }
    if (nb.onMenuAction) nb.onMenuAction((action) => actions[action]?.());
  }
  // One DOM bridge for menu actions (menu:action from preload → CustomEvent).
  document.addEventListener('nf:menu', (e) => {
    const map = {
      'new-note': () => createNote({ focus: true }),
      'new-board': () => createBoard(),
      'quick-open': openQuickOpen,
      'settings': openSettingsPanel,
      'shortcuts': openShortcuts
    };
    map[e.detail]?.();
  });
}

// ---------------------------------------------------------------------------
// global keyboard
// ---------------------------------------------------------------------------
function wireGlobalKeys() {
  window.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    const inField = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '') || document.activeElement?.isContentEditable;
    if (e.key === 'Escape') {
      if (document.body.classList.contains('focus-mode')) { toggleFocusMode(false); return; }
      document.querySelector('.nf-overlay:last-child')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      return;
    }
    if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); if (e.shiftKey) openQuickOpen(); else openSearchDialog(); return; }
    if (mod && e.key.toLowerCase() === 'p') { e.preventDefault(); openQuickOpen(); return; }
    if (mod && e.key === ',') { e.preventDefault(); openSettingsPanel(); return; }
    if (mod && e.key === '/') { e.preventDefault(); openShortcuts(); return; }
    if (mod && e.shiftKey && e.key.toLowerCase() === 'd') { e.preventDefault(); applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark', true); return; }
    if (mod && e.shiftKey && e.key.toLowerCase() === 'n') { e.preventDefault(); createBoard(); return; }
    if (mod && !e.shiftKey && e.key.toLowerCase() === 'n') { e.preventDefault(); createNote({ focus: true }); return; }
    if (mod && e.shiftKey && e.key.toLowerCase() === 'l') { e.preventDefault(); runLockNow(); return; }
    if (mod && e.shiftKey && e.key === '\\') { e.preventDefault(); toggleInspector(); return; }
    if (mod && e.key === '\\') { e.preventDefault(); toggleSidebar(); return; }
    if (mod && e.shiftKey && e.key.toLowerCase() === 'e') { e.preventDefault(); if (state.current) exportNote(state.current, state.editor, 'md'); return; }
    if (mod && e.key === '`') { e.preventDefault(); openCommandPalette(); return; }
    if (e.key === 'F2' && !inField && state.current) { e.preventDefault(); els.title.focus(); els.title.select(); return; }
    // Alt+T inserts the date/time.
    if (e.altKey && e.key.toLowerCase() === 't' && state.editor) {
      e.preventDefault();
      const stamp = new Date().toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
      state.editor.chain().focus().insertContent(stamp + ' ').run();
      return;
    }
    // Numbered quick-switch: Alt+1..9 opens pinned folders.
    if (e.altKey && /^[1-9]$/.test(e.key)) {
      const folders = state.store.folderChildren(null);
      const folder = folders[Number(e.key) - 1];
      if (folder) { e.preventDefault(); state.sidebar?.setFilter(folder.id); }
    }
  });

  document.addEventListener('nf:find', findInNote);
  window.addEventListener('beforeunload', () => { flushSave(); });
}

// ---------------------------------------------------------------------------
// welcome content
// ---------------------------------------------------------------------------
async function seedWelcome() {
  const tpl = BUILTIN_TEMPLATES.find(t => t.id === 'weekly');
  const welcome = await state.store.create({
    kind: 'note',
    folderId: 'inbox',
    title: 'Добро пожаловать в Not-Fort',
    emoji: '',
    content: {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Добро пожаловать в Not-Fort' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Тихое место для мыслей. Всё хранится на этом компьютере — можно писать без спешки и без сети.' }] },
        { type: 'callout', attrs: { tone: 'tip' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Нажмите «/» в пустой строке — появится меню блоков: рисунок, доска, формула, код, файл.' }] }] },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Попробуйте' }] },
        {
          type: 'taskList', content: [
            { type: 'taskItem', attrs: { checked: true }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Открыть «/» меню в пустой строке' }] }] },
            { type: 'taskItem', attrs: { checked: false }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Нарисовать схему: / → Рисунок' }] }] },
            { type: 'taskItem', attrs: { checked: false }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Вставить доску: / → Доска' }] }] },
            { type: 'taskItem', attrs: { checked: false }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Написать [[ ]] ссылку на другую заметку' }] }] }
          ]
        },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Математика и код' }] },
        { type: 'mathBlock', attrs: { latex: 'E = mc^2' } },
        { type: 'codeBlock', attrs: { language: 'javascript' }, content: [{ type: 'text', text: 'const answer = 6 * 7;\nconsole.log(answer);' }] },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Доска прямо в заметке' }] },
        { type: 'boardEmbed', attrs: { boardId: '', title: 'Моя первая доска', height: 360 } },
        { type: 'horizontalRule' },
        { type: 'paragraph', content: [{ type: 'text', text: 'Сочетания клавиш: Ctrl+K — поиск, Ctrl+P — быстрый переход, Ctrl+/ — справка.' }] }
      ]
    }
  });
  await state.store.create({
    kind: 'board', folderId: 'boards', title: 'Идеи и планы', emoji: '🧩',
    board: {
      version: 1, files: {}, view: { x: 0, y: 0, zoom: 1, grid: true },
      elements: [
        { id: 'w1', type: 'frame', x: 60, y: 60, w: 280, h: 380, label: 'Идеи', color: 'yellow' },
        { id: 'w2', type: 'frame', x: 380, y: 60, w: 280, h: 380, label: 'В работе', color: 'blue' },
        { id: 'w3', type: 'frame', x: 700, y: 60, w: 280, h: 380, label: 'Готово', color: 'green' },
        { id: 'c1', type: 'card', x: 80, y: 120, w: 240, h: 120, text: 'Собрать идеи для новых заметок', color: 'yellow', fontSize: 14 },
        { id: 'c2', type: 'card', x: 400, y: 120, w: 240, h: 120, text: 'Нарисовать схему проекта', color: 'blue', fontSize: 14 },
        { id: 'c3', type: 'card', x: 720, y: 120, w: 240, h: 120, text: 'Первый запуск Not-Fort ✳', color: 'green', fontSize: 14 },
        { id: 'm1', type: 'mind', x: 120, y: 300, w: 160, h: 48, text: 'Not-Fort', color: 'purple' },
        { id: 'm2', type: 'mind', x: 360, y: 300, w: 170, h: 48, text: 'Заметки', color: 'blue' },
        { id: 'm3', type: 'mind', x: 360, y: 380, w: 170, h: 48, text: 'Доски', color: 'orange' },
        { id: 'a1', type: 'arrow', x: 280, y: 324, w: 80, h: -12, points: [[0, 0], [80, -12]], strokeWidth: 1.8, stroke: '#8b93a1', mindFrom: 'm1', mindTo: 'm2' },
        { id: 'a2', type: 'arrow', x: 280, y: 324, w: 80, h: 44, points: [[0, 0], [80, 44]], strokeWidth: 1.8, stroke: '#8b93a1', mindFrom: 'm1', mindTo: 'm3' }
      ]
    }
  });
}

// ---------------------------------------------------------------------------
// PWA: offline shell + install shortcuts (?new=note / ?new=board)
// ---------------------------------------------------------------------------
if (isWeb && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

// expose for debugging & tests
window.__notfort = { state, openById, createNote, createBoard, createFromTemplate, flushSave };
