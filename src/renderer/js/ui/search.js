/**
 * Search — a global dialog with live full-text results and snippets.
 */
import { openDialog } from './dialogs.js';
import { formatDate, normalize, escapeHtml } from '../lib/utils.js';

export function openSearch(store, { initial = '', onPick } = {}) {
  let dlg;
  let results = [];
  let index = 0;
  dlg = openDialog({
    title: 'Поиск',
    className: 'search-dialog',
    body: `
      <div class="search-head">
        <input class="nf-input search-input" type="search" placeholder="Ищите по заголовкам и тексту…" value="${escapeHtml(initial)}" spellcheck="false">
        <div class="search-filters">
          <button class="chip active" data-kind="all">Всё</button>
          <button class="chip" data-kind="note">Заметки</button>
          <button class="chip" data-kind="board">Доски</button>
        </div>
      </div>
      <div class="search-results"></div>
      <div class="search-foot"></div>`,
    onMount(modal, api) {
      const input = modal.querySelector('.search-input');
      const list = modal.querySelector('.search-results');
      const foot = modal.querySelector('.search-foot');
      let kind = 'all';
      const cache = new Map();

      const load = async () => {
        // Lazy full-text bodies.
        const needed = store.notes.filter(n => !cache.has(n.id));
        await Promise.all(needed.map(async n => {
          try {
            const full = await store.read(n.id);
            const body = full?.kind === 'board' ? boardText(full.board) : bodyText(full?.content);
            cache.set(n.id, body);
          } catch { cache.set(n.id, ''); }
        }));
      };

      const run = async () => {
        await load();
        const q = normalize(input.value.trim());
        modal.querySelectorAll('[data-kind]').forEach(b => b.classList.toggle('active', b.dataset.kind === kind));
        if (!q) {
          results = store.notes
            .filter(n => kind === 'all' || n.kind === kind)
            .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
            .slice(0, 12)
            .map(n => ({ note: n, score: 0, snippet: n.preview || '' }));
        } else {
          results = [];
          for (const n of store.notes) {
            if (kind !== 'all' && n.kind !== kind) continue;
            const title = normalize(n.title || '');
            const body = normalize(cache.get(n.id) || '');
            let score = -1;
            if (title.includes(q)) score = 1000 - title.indexOf(q);
            else if (body.includes(q)) score = 500 - Math.min(400, body.indexOf(q) * 0.1);
            if (score < 0) continue;
            results.push({ note: n, score, snippet: makeSnippet(cache.get(n.id) || n.preview || '', q) });
          }
          results.sort((a, b) => b.score - a.score);
          results = results.slice(0, 30);
        }
        index = 0;
        render();
      };

      const render = () => {
        list.innerHTML = results.map((r, i) => `
          <button class="search-row ${i === index ? 'sel' : ''}" data-i="${i}">
            <span class="sr-emoji">${r.note.emoji || (r.note.kind === 'board' ? '🧩' : '📝')}</span>
            <span class="sr-body">
              <span class="sr-title">${escapeHtml(r.note.title || 'Без названия')}</span>
              <span class="sr-snippet">${r.snippet || '—'}</span>
            </span>
            <span class="sr-meta">${formatDate(r.note.updatedAt)}</span>
          </button>`).join('') || `<div class="search-empty">${input.value ? 'Ничего не найдено' : 'Начните вводить запрос'}</div>`;
        list.querySelectorAll('.search-row').forEach(btn => btn.addEventListener('click', () => pick(results[Number(btn.dataset.i)])));
        foot.textContent = input.value ? `${results.length} ${results.length === 1 ? 'результат' : 'результатов'}` : `${store.notes.length} заметок`;
      };

      const pick = (r) => {
        if (!r) return;
        api.close(null);
        onPick?.(r.note.id);
      };

      input.addEventListener('input', debounce(run, 60));
      input.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') { e.preventDefault(); index = Math.min(results.length - 1, index + 1); render(); list.querySelector('.sel')?.scrollIntoView({ block: 'nearest' }); }
        if (e.key === 'ArrowUp') { e.preventDefault(); index = Math.max(0, index - 1); render(); list.querySelector('.sel')?.scrollIntoView({ block: 'nearest' }); }
        if (e.key === 'Enter') { e.preventDefault(); pick(results[index]); }
      });
      modal.querySelectorAll('[data-kind]').forEach(b => b.addEventListener('click', () => { kind = b.dataset.kind; run(); }));
      run();
    }
  });
  return dlg;
}

/** Quick switcher: notes only, title-only, super fast. */
export function quickOpen(store, { onPick, onCreate } = {}) {
  let index = 0;
  let list = [];
  return openDialog({
    title: 'Быстрый переход',
    className: 'quick-dialog',
    body: `<input class="nf-input quick-input" placeholder="Название заметки или доски…" spellcheck="false">
           <div class="quick-results"></div>`,
    onMount(modal, api) {
      const input = modal.querySelector('.quick-input');
      const box = modal.querySelector('.quick-results');
      const render = () => {
        const q = normalize(input.value.trim());
        const notes = store.notes
          .filter(n => !q || normalize(n.title || '').includes(q) || (n.tags || []).some(t => normalize(t).includes(q)))
          .slice(0, 10);
        list = notes;
        index = Math.min(index, Math.max(0, notes.length - 1));
        box.innerHTML = notes.map((n, i) => `
          <button class="quick-row ${i === index ? 'sel' : ''}" data-i="${i}">
            <span class="qr-emoji">${n.emoji || (n.kind === 'board' ? '🧩' : '📝')}</span>
            <span class="qr-title">${escapeHtml(n.title || 'Без названия')}</span>
            <span class="qr-kind">${n.kind === 'board' ? 'доска' : 'заметка'}</span>
          </button>`).join('') +
          (input.value.trim() ? `<button class="quick-row create" data-create="1"><span class="qr-emoji">＋</span><span class="qr-title">Создать «${escapeHtml(input.value.trim())}»</span></button>` : '');
        box.querySelectorAll('.quick-row[data-i]').forEach(b => b.addEventListener('click', () => {
          api.close(null); onPick?.(notes[Number(b.dataset.i)].id);
        }));
        box.querySelector('[data-create]')?.addEventListener('click', () => {
          api.close(null); onCreate?.(input.value.trim());
        });
      };
      input.addEventListener('input', () => { index = 0; render(); });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') { e.preventDefault(); index = Math.min(list.length - 1, index + 1); render(); }
        if (e.key === 'ArrowUp') { e.preventDefault(); index = Math.max(0, index - 1); render(); }
        if (e.key === 'Enter') {
          e.preventDefault();
          if (list[index]) { api.close(null); onPick?.(list[index].id); }
          else if (input.value.trim()) { api.close(null); onCreate?.(input.value.trim()); }
        }
      });
      render();
    }
  });
}

function bodyText(content) {
  if (!content) return '';
  const parts = [];
  const walk = (n) => {
    if (!n) return;
    if (n.type === 'text') parts.push(n.text || '');
    else if (n.type === 'wikiLink') parts.push(`[[${n.attrs?.title || ''}]]`);
    else if (n.attrs?.text) parts.push(n.attrs.text);
    else if (n.attrs?.label) parts.push(n.attrs.label);
    else if (n.attrs?.code) parts.push(n.attrs.code);
    else if (n.attrs?.latex) parts.push(n.attrs.latex);
    else if (n.attrs?.data) {
      try { parts.push(flattenTree(JSON.parse(decodeURIComponent(n.attrs.data)))); } catch {}
    }
    if (n.content) n.content.forEach(walk);
  };
  walk(content);
  return parts.join(' ');
}

function flattenTree(nodes) {
  if (!Array.isArray(nodes)) return '';
  return nodes.map(n => (n.text || '') + ' ' + flattenTree(n.children)).join(' ');
}

function boardText(board) {
  if (!board?.elements) return '';
  return board.elements.map(e => e.text || e.label || '').join(' ');
}

function makeSnippet(text, q) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  const i = normalize(t).indexOf(q);
  if (i < 0) return escapeHtml(t.slice(0, 100));
  const start = Math.max(0, i - 40);
  const chunk = t.slice(start, start + 120);
  const before = escapeHtml(chunk.slice(0, Math.max(0, i - start)));
  const hit = escapeHtml(chunk.slice(Math.max(0, i - start), Math.max(0, i - start) + q.length));
  const after = escapeHtml(chunk.slice(Math.max(0, i - start) + q.length));
  return `${start > 0 ? '…' : ''}${before}<mark>${hit}</mark>${after}`;
}

function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}
