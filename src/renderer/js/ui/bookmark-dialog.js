/**
 * Bookmark block composer: URL + title, pasted straight into the page.
 */
import { openDialog } from './dialogs.js';
import { escapeHtml } from '../lib/utils.js';

export function openBookmarkDialog(editor) {
  return openDialog({
    title: 'Закладка на сайт',
    body: `
      <label class="nf-field"><span>Ссылка</span>
        <input class="nf-input bk-url" type="url" placeholder="https://example.com" value="https://" spellcheck="false"></label>
      <label class="nf-field"><span>Название</span>
        <input class="nf-input bk-title" type="text" placeholder="Название сайта"></label>`,
    footer: `<button class="btn ghost nf-cancel">Отмена</button><button class="btn primary nf-primary">Добавить</button>`,
    onMount(modal, api) {
      const url = modal.querySelector('.bk-url');
      const title = modal.querySelector('.bk-title');
      modal.querySelector('.nf-primary').addEventListener('click', () => {
        const u = url.value.trim();
        if (!u || u === 'https://') { api.close(null); return; }
        editor.chain().focus().insertContent({
          type: 'bookmark',
          attrs: { url: u, title: title.value.trim() || hostOf(u), description: '', image: '' }
        }).run();
        api.close(true);
      });
      modal.querySelector('.nf-cancel').addEventListener('click', () => api.close(null));
      url.addEventListener('input', () => { if (!title.value) title.placeholder = hostOf(url.value) || 'Название сайта'; });
    }
  });
}

function hostOf(u) {
  try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; }
}
