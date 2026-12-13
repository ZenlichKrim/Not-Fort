/**
 * [[ ]] — autocomplete for links to other notes.
 * Typing "[[query" shows a live picker of matching notes; Enter links, Esc dismisses.
 */
import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { icon } from '../icons.js';

export const wikiKey = new PluginKey('wikiAutocomplete');

export const WikiAutocomplete = Extension.create({
  name: 'wikiAutocomplete',
  addOptions() { return { getStore: () => null }; },

  addProseMirrorPlugins() {
    const getStore = this.options.getStore;
    let popup = null;
    let active = -1;
    let results = [];
    let range = null;

    const close = () => {
      if (popup) { popup.remove(); popup = null; }
      active = -1; results = []; range = null;
    };

    const pick = (item) => {
      const editor = this.editor;
      if (!range) return;
      const { from, to } = range;
      try {
        editor.chain().focus().deleteRange({ from, to }).insertContent({ type: 'wikiLink', attrs: { title: item.title, label: '' } }).run();
      } catch {
        editor.chain().focus().deleteRange({ from, to }).insertContent(`[[${item.title}]]`).run();
      }
      // Convert surrounding leftover brackets typed before the popup appeared.
      close();
    };

    const draw = (view, coords) => {
      if (!popup) {
        popup = document.createElement('div');
        popup.className = 'wiki-popup';
        document.body.appendChild(popup);
      }
      popup.innerHTML = results.length
        ? results.map((r, i) => `
          <button class="wiki-item ${i === active ? 'sel' : ''}" data-i="${i}">
            <span class="wiki-emoji">${r.emoji || '📝'}</span>
            <span class="wiki-title">${escapeHtml(r.title || 'Без названия')}</span>
            <span class="wiki-hint">${r.kind === 'board' ? 'доска' : 'заметка'}</span>
          </button>`).join('')
        : `<div class="wiki-create"><span>＋ Создать заметку</span></div>`;
      popup.style.left = Math.min(coords.left, window.innerWidth - 320) + 'px';
      popup.style.top = coords.bottom + 8 + 'px';
      popup.querySelectorAll('.wiki-item').forEach(btn => {
        btn.addEventListener('mousedown', (e) => { e.preventDefault(); pick(results[Number(btn.dataset.i)]); });
        btn.addEventListener('mouseenter', () => {
          active = Number(btn.dataset.i);
          popup.querySelectorAll('.wiki-item').forEach((b, i) => b.classList.toggle('sel', i === active));
        });
      });
      const createBtn = popup.querySelector('.wiki-create');
      if (createBtn) createBtn.addEventListener('mousedown', (e) => {
        e.preventDefault();
        const query = popup.dataset.query || '';
        if (query && range) {
          this.editor.chain().focus().deleteRange(range).insertContent({ type: 'wikiLink', attrs: { title: query } }).run();
        }
        close();
      });
    };

    return [
      new Plugin({
        key: wikiKey,
        props: {
          handleKeyDown: (view, event) => {
            if (!popup) return false;
            if (event.key === 'Escape') { close(); return true; }
            if (event.key === 'ArrowDown') { active = (active + 1) % Math.max(1, results.length); draw(view, popup.getBoundingClientRect()); return true; }
            if (event.key === 'ArrowUp') { active = (active - 1 + Math.max(1, results.length)) % Math.max(1, results.length); draw(view, popup.getBoundingClientRect()); return true; }
            if (event.key === 'Enter' && results[active]) { event.preventDefault(); pick(results[active]); return true; }
            return false;
          }
        },
        view: () => ({
          update: (view) => {
            const sel = view.state.selection;
            if (!sel.empty) { close(); return; }
            const $pos = sel.$from;
            const textBefore = $pos.parent.textBetween(0, $pos.parentOffset, '\n', '\0');
            const m = /\[\[([^\[\]]{0,80})$/.exec(textBefore);
            if (!m) { close(); return; }
            const query = m[1];
            const from = $pos.pos - (textBefore.length - m.index);
            const to = $pos.pos;
            range = { from, to };
            const store = getStore();
            const all = store ? store.notes.filter(n => n.kind === 'note') : [];
            const q = query.trim().toLowerCase();
            results = all
              .filter(n => !q || String(n.title || '').toLowerCase().includes(q))
              .slice(0, 6);
            active = results.length ? 0 : -1;
            const coords = view.coordsAtPos(sel.from);
            draw(view, coords);
            popup.dataset.query = query;
          },
          destroy: close
        })
      })
    ];
  }
});

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
