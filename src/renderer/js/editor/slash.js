/**
 * Slash menu — type "/" on an empty line to insert any block.
 * Filter-as-you-type, arrow keys, Enter, mouse. Russian + English queries.
 */
import { Extension } from '@tiptap/core';
import { Suggestion } from '@tiptap/suggestion';
import { PluginKey } from '@tiptap/pm/state';
import { icon } from '../icons.js';
import { insertDrawing } from '../blocks/draw.js';
import { pickAndInsertFile } from '../blocks/file.js';
import { showBoardPicker } from '../ui/board-picker.js';
import { openMathDialog } from '../ui/math-dialog.js';
import { LANGUAGES } from '../blocks/codeblock.js';

export const slashKey = new PluginKey('slashMenu');

export const ITEMS = [
  { id: 'text', title: 'Текст', hint: 'Обычный абзац', icon: 'text', keywords: 'текст paragraph p', run: (e) => e.chain().focus().setParagraph().run() },
  { id: 'h1', title: 'Заголовок 1', hint: 'Большой заголовок', icon: 'h1', keywords: 'заголовок heading h1 title', run: (e) => e.chain().focus().toggleHeading({ level: 1 }).run() },
  { id: 'h2', title: 'Заголовок 2', hint: 'Раздел', icon: 'h2', keywords: 'заголовок heading h2', run: (e) => e.chain().focus().toggleHeading({ level: 2 }).run() },
  { id: 'h3', title: 'Заголовок 3', hint: 'Подраздел', icon: 'h3', keywords: 'заголовок heading h3', run: (e) => e.chain().focus().toggleHeading({ level: 3 }).run() },
  { id: 'bullet', title: 'Список', hint: 'Маркированный список', icon: 'list', keywords: 'список bullet ul', run: (e) => e.chain().focus().toggleBulletList().run() },
  { id: 'ordered', title: 'Нумерованный список', hint: 'Нумерация', icon: 'olist', keywords: 'список номер ordered ol', run: (e) => e.chain().focus().toggleOrderedList().run() },
  { id: 'task', title: 'Чек-лист', hint: 'Задачи с галочками', icon: 'checklist', keywords: 'задачи чеклист todo task checkbox', run: (e) => e.chain().focus().toggleTaskList().run() },
  { id: 'toggle', title: 'Сворачиваемый блок', hint: 'Детали под катом', icon: 'chevron-down', keywords: 'toggle details сворачиваемый', run: (e) => e.chain().focus().insertContent({ type: 'callout', attrs: { tone: 'focus' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Заголовок — разверните, чтобы увидеть детали' }] }] }).run() },
  { id: 'card', title: 'Блок-карточка', hint: 'Квадратик с цветом, в который можно писать', icon: 'square', keywords: 'карточка блок квадрат card box плитка', run: (e) => insertCard(e) },
  { id: 'grid', title: 'Ряд карточек', hint: 'Три квадратика в строку', icon: 'grid', keywords: 'ряд сетка карточки grid columns колонки', run: (e) => insertCardRow(e) },
  { id: 'quote', title: 'Цитата', hint: 'Выделенная мысль', icon: 'quote', keywords: 'цитата quote blockquote', run: (e) => e.chain().focus().toggleBlockquote().run() },
  { id: 'divider', title: 'Разделитель', hint: 'Горизонтальная линия', icon: 'line', keywords: 'линия разделитель hr divider', run: (e) => e.chain().focus().setHorizontalRule().run() },
  { id: 'draw', title: 'Рисунок', hint: 'Нарисуйте схему или заметку', icon: 'pen', keywords: 'рисунок холст скетч draw sketch canvas', run: (e) => insertDrawing(e) },
  { id: 'image', title: 'Изображение', hint: 'Вставить файл с диска', icon: 'image', keywords: 'изображение картинка фото image picture', run: async (e) => { await pickAndInsertFile(e, { imagesOnly: true }); } },
  { id: 'file', title: 'Файл', hint: 'Прикрепить документ', icon: 'paperclip', keywords: 'файл вложение документ file attach', run: async (e) => { await pickAndInsertFile(e); } },
  { id: 'board', title: 'Доска', hint: 'Живой холст прямо в заметке', icon: 'board', keywords: 'доска холст canvas board миндмап', run: (e) => showBoardPicker(e) },
  { id: 'mermaid', title: 'Схема (Mermaid)', hint: 'Блок-схема из текста', icon: 'flow', keywords: 'схема диаграмма mermaid flowchart graph', run: (e) => e.chain().focus().insertContent({ type: 'mermaid', attrs: { code: 'flowchart LR\n  Идея --> Прототип --> Тест' } }).run() },
  { id: 'math', title: 'Формула', hint: 'LaTeX-математика', icon: 'sigma', keywords: 'формула математика latex math equation', run: (e) => openMathDialog(e, 'block') },
  { id: 'inline-math', title: 'Формула в строке', hint: '$E=mc^2$', icon: 'radical', keywords: 'формула inline math', run: (e) => openMathDialog(e, 'inline') },
  { id: 'code', title: 'Код', hint: 'Блок с подсветкой', icon: 'code', keywords: 'код code snippet', run: (e) => e.chain().focus().setCodeBlock({ language: 'javascript' }).run() },
  { id: 'table', title: 'Таблица', hint: '3×3 для начала', icon: 'table', keywords: 'таблица table spreadsheet', run: (e) => e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
  { id: 'callout', title: 'Врезка', hint: 'Заметка-плашка разных цветов', icon: 'bell', keywords: 'врезка callout заметка блок', run: (e) => e.chain().focus().insertContent({ type: 'callout', attrs: { tone: 'info' }, content: [{ type: 'paragraph' }] }).run() },
  { id: 'outline', title: 'Содержание', hint: 'Автоматический список заголовков', icon: 'list', keywords: 'содержание оглавление toc outline', run: (e) => e.chain().focus().insertContent({ type: 'outlineBlock' }).run() },
  { id: 'tree', title: 'Дерево / план', hint: 'Вложенные пункты с перетаскиванием', icon: 'flow', keywords: 'дерево mindmap план tree nodes', run: (e) => e.chain().focus().insertContent({ type: 'tree', attrs: { data: encodeURIComponent(JSON.stringify([{ id: 'r1', text: 'Цель', children: [{ id: 'c1', text: 'Шаг 1', children: [] }] }])) } }).run() },
  { id: 'media', title: 'Аудио / видео', hint: 'Файл или запись', icon: 'video', keywords: 'видео аудио media video audio', run: (e) => import('../ui/recorder.js').then(m => m.openRecorder(e)) },
  { id: 'link', title: 'Ссылка', hint: 'Браузерная закладка', icon: 'link', keywords: 'ссылка link url bookmark', run: (e) => import('../ui/bookmark-dialog.js').then(m => m.openBookmarkDialog(e)) },
  { id: 'wiki', title: 'Ссылка на заметку', hint: '[[Заметка]]', icon: 'network', keywords: 'wiki ссылка заметка link note', run: (e) => e.chain().focus().insertContent('[[ ]]<Esc>').run() }
];

function insertCard(e, { title = '', color = 'default', text = '' } = {}) {
  return e.chain().focus().insertContent({
    type: 'card',
    attrs: { title, color },
    content: [{ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] }]
  }).run();
}

/** Three side-by-side cards, so a row of squares is one keystroke away. */
function insertCardRow(e) {
  const colors = ['blue', 'green', 'yellow'];
  const cards = colors.map((color, i) => ({
    type: 'card',
    attrs: { title: ['Первое', 'Второе', 'Третье'][i], color },
    content: [{ type: 'paragraph' }]
  }));
  return e.chain().focus().insertContent([{ type: 'cardRow', content: cards }, { type: 'paragraph' }]).run();
}

export const SlashCommand = Extension.create({
  name: 'slashCommand',

  addOptions() {
    return { storage: null };
  },

  addProseMirrorPlugins() {
    const storage = this.options.storage;
    return [
      Suggestion({
        editor: this.editor,
        char: '/',
        pluginKey: slashKey,
        allowSpaces: true,
        startOfLine: true,
        command: ({ editor, range, props }) => {
          const item = props.item;
          if (!item) return;
          editor.chain().focus().deleteRange(range).run();
          // Defer custom async inserts out of the keydown dispatch.
          setTimeout(() => item.run(editor), 0);
        },
        items: ({ query }) => {
          const q = query.trim().toLowerCase();
          if (!q) return ITEMS.slice(0, 10);
          return ITEMS.filter(it =>
            it.title.toLowerCase().includes(q) ||
            it.keywords.includes(q) ||
            it.id.includes(q)
          ).slice(0, 10);
        },
        render: () => menuRenderer(storage)
      })
    ];
  }
});

let activeMenu = null;

function menuRenderer(storage) {
  return {
    onStart(props) { activeMenu = props; showMenu(props, storage); },
    onUpdate(props) { activeMenu = props; updateMenu(props); },
    onKeyDown(props) {
      if (props.event.key === 'Escape') { hideMenu(); return true; }
      if (props.event.key === 'ArrowDown') { moveSelection(1); return true; }
      if (props.event.key === 'ArrowUp') { moveSelection(-1); return true; }
      if (props.event.key === 'Enter') { pickSelected(); return true; }
      return false;
    },
    onExit() { hideMenu(); }
  };
}

let menuEl = null;
let selectedIndex = 0;
let currentProps = null;
let selectedItem = null;

function pickSelected() {
  if (!menuEl || !selectedItem || !currentProps) return;
  const item = selectedItem;
  const { range } = currentProps;
  currentProps.command({ item, range });
  hideMenu();
}

function showMenu(props) {
  hideMenu();
  menuEl = document.createElement('div');
  menuEl.className = 'slash-menu';
  menuEl.dataset.ignore = '1';
  document.body.appendChild(menuEl);
  positionMenu(props);
  updateMenu(props);
}

function positionMenu(props) {
  if (!menuEl) return;
  const rect = props.clientRect?.();
  if (!rect) return;
  const menuW = 330;
  let left = rect.left;
  if (left + menuW > window.innerWidth - 12) left = window.innerWidth - menuW - 12;
  let top = rect.bottom + 8;
  const menuH = menuEl.offsetHeight || 360;
  if (top + menuH > window.innerHeight - 12) top = Math.max(12, rect.top - menuH - 8);
  menuEl.style.left = left + 'px';
  menuEl.style.top = top + 'px';
}

function updateMenu(props) {
  if (!menuEl) return;
  currentProps = props;
  const items = props.items || [];
  if (selectedIndex >= items.length) selectedIndex = 0;
  menuEl.innerHTML = `
    <div class="slash-title">Блоки</div>
    <div class="slash-items">
      ${items.map((it, i) => `
        <button class="slash-item ${i === selectedIndex ? 'sel' : ''}" data-i="${i}">
          <span class="slash-ic">${icon(it.icon, 17)}</span>
          <span class="slash-txt"><b>${it.title}</b><small>${it.hint || ''}</small></span>
        </button>`).join('')}
      ${items.length ? '' : '<div class="slash-empty">Ничего не найдено</div>'}
    </div>
    <div class="slash-foot"><span>/</span> блоки <span class="kbd">↑↓</span> выбор <span class="kbd">↵</span></div>`;
  selectedItem = items[selectedIndex] || null;

  menuEl.querySelectorAll('.slash-item').forEach(btn => {
    btn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const item = items[Number(btn.dataset.i)];
      if (!item || !currentProps) return;
      currentProps.command({ item, range: currentProps.range });
      hideMenu();
    });
    btn.addEventListener('mouseenter', () => {
      selectedIndex = Number(btn.dataset.i);
      menuEl.querySelectorAll('.slash-item').forEach((b, i) => b.classList.toggle('sel', i === selectedIndex));
      selectedItem = items[selectedIndex] || null;
    });
  });
  positionMenu(props);
}

function moveSelection(delta) {
  if (!menuEl || !currentProps) return;
  const items = currentProps.items || [];
  if (!items.length) return;
  selectedIndex = (selectedIndex + delta + items.length) % items.length;
  menuEl.querySelectorAll('.slash-item').forEach((b, i) => b.classList.toggle('sel', i === selectedIndex));
  selectedItem = items[selectedIndex] || null;
  menuEl.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
}

export function hideMenu() {
  if (menuEl) { menuEl.remove(); menuEl = null; }
  selectedItem = null;
  currentProps = null;
  selectedIndex = 0;
}
