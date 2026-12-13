/**
 * Not-Fort — text utilities shared by editor, search, export and preview.
 */

const CYR_TO_LAT = { а:'a',б:'b',в:'v',г:'g',д:'d',е:'e',ё:'e',ж:'zh',з:'z',и:'i',й:'y',к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'h',ц:'ts',ч:'ch',ш:'sh',щ:'sch',ъ:'',ы:'y',ь:'',э:'e',ю:'yu',я:'ya' };

export function slugify(text, max = 64) {
  const lower = String(text || '').toLowerCase().trim();
  let out = '';
  for (const ch of lower) {
    if (/[a-z0-9]/.test(ch)) out += ch;
    else if (CYR_TO_LAT[ch] != null) out += CYR_TO_LAT[ch];
    else if (/[\s_\-–—]+/.test(ch)) out += '-';
    else if (out.endsWith('-')) continue;
  }
  out = out.replace(/-+/g, '-').replace(/^-|-$/g, '');
  return out.slice(0, max) || 'page';
}

export function plainTextFrom(node) {
  if (!node) return '';
  let out = '';
  const walk = (n) => {
    if (!n) return;
    if (n.type === 'text') out += n.text || '';
    else if (n.type === 'hardBreak') out += '\n';
    else if (n.content) {
      const block = /(paragraph|heading|listItem|blockquote|codeBlock|tableRow|taskItem)/.test(n.type);
      n.content.forEach(walk);
      if (block && n.type !== 'listItem' && n.type !== 'taskItem') out += '\n';
      else if (block) out += '\n';
    }
  };
  walk(node);
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

export function firstLine(node, max = 90) {
  const t = plainTextFrom(node).replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
}

export function countWords(text) {
  if (!text) return 0;
  return (String(text).match(/[\p{L}\p{N}][\p{L}\p{N}'’\-]*/gu) || []).length;
}

export function plural(n, one, few, many) {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}

export function formatDate(ts, opts = {}) {
  const d = new Date(ts);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1);
  const isYesterday = d.toDateString() === yesterday.toDateString();
  if (!opts.full) {
    if (sameDay) return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    if (isYesterday) return 'вчера';
  }
  const sameYear = d.getFullYear() === now.getFullYear();
  return d.toLocaleDateString('ru-RU', sameYear ? { day: 'numeric', month: 'long' } : { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatBytes(n) {
  if (!n) return '0 Б';
  const units = ['Б', 'КБ', 'МБ', 'ГБ'];
  let i = 0; let v = n;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  const shown = i === 0 ? Math.round(v) : (v === Math.round(v) ? String(v) : v.toFixed(1));
  return `${shown} ${units[i]}`;
}

/** Fuzzy subsequence match: returns a score (higher is better) or -1. */
export function fuzzyScore(query, text) {
  if (!query) return 0;
  const q = query.toLowerCase();
  const t = String(text || '').toLowerCase();
  if (!t) return -1;
  const direct = t.indexOf(q);
  if (direct >= 0) return 1000 - direct - (t.length - q.length) * 0.01;
  let ti = 0; let score = 0; let streak = 0;
  for (let qi = 0; qi < q.length; qi++) {
    if (q[qi] === ' ') { continue; }
    const found = t.indexOf(q[qi], ti);
    if (found === -1) return -1;
    streak = found === ti ? streak + 1 : 0;
    score += 10 + streak * 5 - (found - ti) * 0.2;
    ti = found + 1;
  }
  return score;
}

/** Extract wiki-style [[links]] from a string. */
export function extractWikiLinks(text) {
  const out = [];
  const re = /\[\[([^\]\n]{1,200})\]\]/g;
  let m;
  while ((m = re.exec(String(text || '')))) {
    const title = m[1].split('|')[0].trim();
    if (title) out.push(title);
  }
  return out;
}

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function debounce(fn, ms) {
  let t;
  const wrapped = (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  wrapped.cancel = () => clearTimeout(t);
  wrapped.flush = (...args) => { clearTimeout(t); fn(...args); };
  return wrapped;
}

export function throttle(fn, ms) {
  let last = 0; let timer = null; let lastArgs;
  return (...args) => {
    lastArgs = args;
    const now = Date.now();
    const wait = ms - (now - last);
    if (wait <= 0) { last = now; fn(...args); }
    else if (!timer) {
      timer = setTimeout(() => { timer = null; last = Date.now(); fn(...lastArgs); }, wait);
    }
  };
}

let idCounter = 0;
export function uid(prefix = 'n') {
  idCounter = (idCounter + 1) % 1000;
  return `${prefix}${Date.now().toString(36)}${idCounter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** Strip HTML to text (used for previews of HTML/imported content). */
export function htmlToText(html) {
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  return doc.body ? doc.body.textContent.replace(/\s+/g, ' ').trim() : '';
}

export function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

/** Case-insensitive, accent/diacritic-insensitive search normalizer. */
export function normalize(s) {
  return String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/ё/g, 'е');
}

export function formatHotkey(h) {
  const isMac = navigator.platform.toUpperCase().includes('MAC');
  return h.replace(/mod/gi, isMac ? '⌘' : 'Ctrl').replace(/shift/gi, isMac ? '⇧' : 'Shift').replace(/alt/gi, isMac ? '⌥' : 'Alt');
}
