/**
 * Sidebar — folders, filters, note list with pinning, tags and inline rename.
 */
import { icon } from '../icons.js';
import { formatDate, plural, escapeHtml } from '../lib/utils.js';
import { openMenu, promptDialog, confirmDialog, toast } from './dialogs.js';

export function mountSidebar({ store, settings, onOpen, onNew, onRefresh, getCurrentId }) {
  const folderList = document.getElementById('folder-list');
  const noteList = document.getElementById('note-list');
  const quickSearch = document.getElementById('side-search-input');
  const filtersEl = document.getElementById('side-filters');
  const countEl = document.getElementById('note-count');
  const trashBtn = document.getElementById('btn-trash');
  const importBtn = document.getElementById('btn-import-note');

  let filter = 'all';
  let query = '';
  let trashMode = false;

  const refresh = () => {
    renderFolders();
    renderNotes();
  };

  function renderFolders() {
    const tags = store.allTags().slice(0, 6);
    const children = store.folderChildren(null);
    const countFor = (id) => store.notes.filter(n => n.folderId === id).length;
    folderList.innerHTML = `
      <div class="folder-row ${filter === 'all' ? 'active' : ''}" data-folder="all">
        ${icon('inbox', 15)}<span>Все заметки</span><b>${store.notes.length}</b>
      </div>
      <div class="folder-row ${filter === 'pinned' ? 'active' : ''}" data-folder="pinned">
        ${icon('star', 15)}<span>Избранное</span><b>${store.notes.filter(n => n.pinned).length || ''}</b>
      </div>
      <div class="folder-label">Папки <button class="folder-add" title="Новая папка">${icon('plus', 13)}</button></div>
      ${children.map(f => `
        <div class="folder-row ${filter === f.id ? 'active' : ''}" data-folder="${f.id}">
          ${icon(f.icon || 'folder', 15)}<span>${escapeHtml(f.name)}</span>
          <b>${countFor(f.id) || ''}</b>
          ${f.locked ? '' : `<button class="folder-more" data-more-folder="${f.id}" title="Ещё">${icon('more', 13)}</button>`}
        </div>`).join('')}
      ${tags.length ? `<div class="folder-label">Теги</div>${tags.map(([tag, count]) => `
        <div class="folder-row tag-row ${filter === 'tag:' + tag ? 'active' : ''}" data-folder="tag:${escapeHtml(tag)}">
          ${icon('tag', 14)}<span>${escapeHtml(tag)}</span><b>${count}</b>
        </div>`).join('')}` : ''}
    `;
    folderList.querySelectorAll('[data-folder]').forEach(row => row.addEventListener('click', (e) => {
      if (e.target.closest('[data-more-folder]')) return;
      filter = row.dataset.folder;
      trashMode = false;
      refresh();
    }));
    folderList.querySelector('.folder-add')?.addEventListener('click', async (e) => {
      e.stopPropagation();
      const name = await promptDialog({ title: 'Новая папка', placeholder: 'Название папки', okLabel: 'Создать' });
      if (!name) return;
      store.addFolder({ name });
      refresh();
    });
    folderList.querySelectorAll('[data-more-folder]').forEach(btn => btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const id = btn.dataset.moreFolder;
      const f = store.folderById(id);
      const rect = btn.getBoundingClientRect();
      const picked = await openMenu(rect, [
        { label: 'Переименовать', icon: 'pen', hint: 'F2' },
        { label: 'Удалить папку', icon: 'trash', danger: true }
      ], { align: 'end', width: 190 });
      if (!picked) return;
      if (picked.label === 'Переименовать') {
        const name = await promptDialog({ title: 'Переименовать папку', value: f.name, okLabel: 'Сохранить' });
        if (name) { store.renameFolder(id, name); refresh(); }
      }
      if (picked.label === 'Удалить папку') {
        const ok = await confirmDialog({ title: `Удалить «${f.name}»?`, message: 'Заметки останутся, но переедут во «Входящие».', okLabel: 'Удалить', danger: true });
        if (ok) { store.removeFolder(id); if (filter === id) filter = 'all'; refresh(); }
      }
    }));
  }

  function renderNotes() {
    if (trashMode) { renderTrash(); return; }
    const list = store.notesIn(filter, { filter: ['all', 'pinned', ...store.folders.map(f => f.id), ...store.allTags().map(([t]) => 'tag:' + t)].includes(filter) ? filter : 'all', query });
    const sorted = [...list].sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.updatedAt || 0) - (a.updatedAt || 0));
    countEl.textContent = `${sorted.length} ${plural(sorted.length, 'заметка', 'заметки', 'заметок')}`;
    if (!sorted.length) {
      noteList.innerHTML = `<div class="notes-empty">${query ? 'Ничего не найдено' : 'Здесь пока пусто.<br>Нажмите «+», чтобы начать.'}</div>`;
      return;
    }
    noteList.innerHTML = sorted.map(n => `
      <div class="note-row ${n.id === getCurrentId() ? 'active' : ''}" data-id="${n.id}" tabindex="0">
        <span class="nr-emoji">${n.emoji || icon(n.kind === 'board' ? 'board' : 'note', 14)}</span>
        <span class="nr-body">
          <span class="nr-title">${escapeHtml(n.title || 'Без названия')}</span>
          <span class="nr-preview">${escapeHtml(trim(n.preview, 60)) || (n.kind === 'board' ? 'Доска' : 'Пустая заметка')}</span>
        </span>
        <span class="nr-side">
          <span class="nr-date">${formatDate(n.updatedAt)}</span>
          ${n.pinned ? `<span class="nr-pin">${icon('star', 11)}</span>` : ''}
        </span>
        <button class="nr-more" data-more="${n.id}" title="Ещё">${icon('more', 14)}</button>
      </div>`).join('');

    noteList.querySelectorAll('.note-row').forEach(row => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('[data-more]')) return;
        onOpen(row.dataset.id);
      });
      row.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        openNoteMenu(row.dataset.id, { left: e.clientX, top: e.clientY, right: e.clientX, bottom: e.clientY });
      });
      row.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') onOpen(row.dataset.id);
      });
    });
    noteList.querySelectorAll('[data-more]').forEach(btn => btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const r = btn.getBoundingClientRect();
      openNoteMenu(btn.dataset.more, r);
    }));
  }

  async function openNoteMenu(id, rect) {
    const meta = store.getMeta(id);
    if (!meta) return;
    const picked = await openMenu(rect, [
      { label: meta.pinned ? 'Открепить' : 'Закрепить', icon: 'star' },
      { label: meta.kind === 'board' ? 'Открыть доску' : 'Открыть', icon: 'note' },
      { type: 'separator' },
      { label: 'Переименовать', icon: 'pen' },
      { label: 'Дублировать', icon: 'copy' },
      { type: 'separator' },
      { label: 'Удалить', icon: 'trash', danger: true, hint: 'в корзину' }
    ], { align: 'end', width: 200 });
    if (!picked) return;
    switch (picked.label) {
      case 'Закрепить': case 'Открепить':
        store.notePin(id, !meta.pinned); break;
      case 'Открыть доски': case 'Открыть': case 'Открыть доску':
        onOpen(id); return;
      case 'Переименовать': {
        const title = await promptDialog({ title: 'Название', value: meta.title, okLabel: 'Сохранить' });
        if (title) store.noteRename(id, title);
        break;
      }
      case 'Дублировать': await store.noteDuplicate(id); break;
      case 'Удалить': {
        const ok = !settings?.confirmDelete || await confirmDialog({ title: 'Удалить заметку?', message: `«${meta.title}» переместится в корзину — её можно будет восстановить.`, okLabel: 'Удалить', danger: true });
        if (ok) { await store.remove(id); toast('Перемещено в корзину'); }
        break;
      }
    }
    refresh();
    onRefresh?.();
  }

  async function renderTrash() {
    countEl.textContent = 'Корзина';
    const items = store.nb ? await store.trash() : [];
    noteList.innerHTML = `
      <div class="notes-empty trash-note">${items.length ? '' : 'Корзина пуста'}</div>
      ${items.map(t => `
        <div class="note-row trash-row ${t.id === getCurrentId() ? 'active' : ''}">
          <span class="nr-emoji">${t.emoji || icon('note', 14)}</span>
          <span class="nr-body"><span class="nr-title">${escapeHtml(t.title || 'Без названия')}</span>
          <span class="nr-preview">удалена ${formatDate(t.deletedAt)}</span></span>
          <button class="nr-restore" title="Восстановить">↺</button>
        </div>`).join('')}
      ${items.length ? '<button class="btn ghost trash-clear">Очистить корзину</button>' : ''}`;
    if (items.length && store.nb) {
      noteList.querySelectorAll('.nr-restore').forEach((btn, i) => btn.addEventListener('click', async () => {
        await store.restore(items[i].id);
        toast('Восстановлено');
        refresh();
        onRefresh?.();
      }));
      noteList.querySelector('.trash-clear')?.addEventListener('click', async () => {
        const ok = await confirmDialog({ title: 'Очистить корзину?', message: 'Это действие необратимо.', okLabel: 'Очистить', danger: true });
        if (ok) { await store.nb.notes.emptyTrash(); refresh(); }
      });
    }
  }

  quickSearch.addEventListener('input', () => { query = quickSearch.value; renderNotes(); });

  filtersEl.querySelectorAll('.chip').forEach(chip => chip.addEventListener('click', () => {
    filtersEl.querySelectorAll('.chip').forEach(c => c.classList.toggle('active', c === chip));
    filter = chip.dataset.filter === 'all' ? 'all' : chip.dataset.filter;
    trashMode = false;
    refresh();
  }));

  trashBtn.addEventListener('click', () => {
    trashMode = !trashMode;
    trashBtn.classList.toggle('active', trashMode);
    refresh();
  });

  importBtn.addEventListener('click', () => document.dispatchEvent(new CustomEvent('nf:import')));

  document.addEventListener('nf:filter-tag', (e) => {
    filter = 'tag:' + e.detail;
    trashMode = false;
    refresh();
  });

  return { refresh, renderNotes, setFilter: (f) => { filter = f; trashMode = false; refresh(); }, getFilter: () => filter };
}

function trim(s, n) {
  s = String(s || '');
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}
