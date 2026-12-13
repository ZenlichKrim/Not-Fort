/**
 * Board picker — embed an existing board in a note, or create a new one.
 */
import { openDialog } from './dialogs.js';
import { escapeHtml } from '../lib/utils.js';

export function showBoardPicker(editor) {
  const store = editor.storage.notFort?.store;
  if (!store) return;
  const boards = store.notes.filter(n => n.kind === 'board');
  let dlg;
  dlg = openDialog({
    title: 'Вставить доску',
    className: 'board-picker',
    body: `
      <div class="bp-list">
        ${boards.length ? boards.map(b => `
          <button class="bp-row" data-id="${b.id}">
            <span class="bp-emoji">${b.emoji || '🧩'}</span>
            <span class="bp-name">${escapeHtml(b.title || 'Доска')}</span>
            <span class="bp-date">${new Date(b.updatedAt || Date.now()).toLocaleDateString('ru-RU')}</span>
          </button>`).join('') : '<div class="bp-empty">Пока нет досок — создайте первую</div>'}
      </div>`,
    footer: `<button class="btn ghost nf-cancel">Отмена</button><button class="btn primary nf-new">Новая доска</button>`,
    onMount(modal, api) {
      modal.querySelectorAll('.bp-row').forEach(btn => btn.addEventListener('click', () => {
        const board = boards.find(b => b.id === btn.dataset.id);
        editor.chain().focus().insertContent({
          type: 'boardEmbed',
          attrs: { boardId: btn.dataset.id, title: board.title, height: 560 }
        }).run();
        api.close(true);
      }));
      modal.querySelector('.nf-new').addEventListener('click', () => {
        editor.chain().focus().insertContent({
          type: 'boardEmbed', attrs: { boardId: '', title: 'Новая доска', height: 560 }
        }).run();
        api.close(true);
      });
      modal.querySelector('.nf-cancel').addEventListener('click', () => api.close(null));
    }
  });
  return dlg;
}
