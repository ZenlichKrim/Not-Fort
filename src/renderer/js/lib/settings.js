/**
 * Settings + workspace metadata persisted locally.
 * In Electron, notes live in files; in the web demo, localStorage.
 */
export const DEFAULT_SETTINGS = {
  theme: 'system',            // 'light' | 'dark' | 'system'
  fontSize: 'normal',         // 'compact' | 'normal' | 'large'
  fontFamily: 'sans',         // 'sans' | 'serif' | 'mono'
  width: 'comfortable',       // 'narrow' | 'comfortable' | 'wide'
  pageWidth: 760,
  spellcheck: true,
  autoPair: true,
  smartQuotes: true,
  focusMode: false,
  autoTimestamps: false,
  recordActivity: true,
  confirmDelete: true,
  lastNoteId: null,
  sort: 'updated',            // 'updated' | 'created' | 'title'
  sidebarCollapsed: false,
  inspectorOpen: true,
  onboardingDone: false,
  dailyNotesFolder: 'djournal',
  customTemplates: [],
  accent: 'ink',
  todayCount: 0,
  lastOpenDate: null,
  streak: 0
};

const KEY = 'notfort.settings.v1';
const isWeb = typeof __WEB__ !== 'undefined' && __WEB__;
export { isWeb };

let cache = null;

export function loadSettings() {
  if (cache) return cache;
  let raw = null;
  try { raw = localStorage.getItem(KEY); } catch {}
  let parsed = {};
  try { parsed = raw ? JSON.parse(raw) : {}; } catch {}
  cache = { ...DEFAULT_SETTINGS, ...parsed };
  return cache;
}

export function saveSettings(patch) {
  const s = loadSettings();
  Object.assign(s, patch);
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {}
  return s;
}

export function resetSettings() {
  cache = { ...DEFAULT_SETTINGS };
  try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch {}
  return cache;
}

/** Theme resolution, including 'system'. */
export function resolveTheme(theme) {
  if (theme === 'system') {
    const dark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    return dark ? 'dark' : 'light';
  }
  return theme === 'dark' ? 'dark' : 'light';
}

/** Daily notes & streak bookkeeping. */
export function touchDaily(settings = loadSettings()) {
  const today = new Date().toISOString().slice(0, 10);
  if (settings.lastOpenDate === today) return settings;
  const y = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const streak = settings.lastOpenDate === y ? (settings.streak || 0) + 1 : 1;
  return saveSettings({ lastOpenDate: today, streak, todayCount: 0 });
}

export function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
