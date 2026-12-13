/**
 * Small standalone menus (language picker, table size, etc.).
 */
import { openMenu } from './dialogs.js';
import { LANGUAGES } from '../blocks/codeblock.js';

export function showLanguageMenu(anchor, onPick) {
  const rect = anchor.getBoundingClientRect();
  const items = LANGUAGES.map(([id, label]) => ({
    label,
    hint: id,
    run: () => onPick(id)
  }));
  openMenu(rect, items, { align: 'start', width: 230 }).then((it) => { if (it?.run) it.run(); });
}

export function showTableMenu(anchor, editor) {
  const rect = anchor.getBoundingClientRect();
  const items = [
    { label: 'Вставить таблицу 3×3', icon: 'table', run: () => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
    { label: 'Добавить строку выше', run: () => editor.chain().focus().addRowBefore().run() },
    { label: 'Добавить строку ниже', run: () => editor.chain().focus().addRowAfter().run() },
    { label: 'Добавить колонку слева', run: () => editor.chain().focus().addColumnBefore().run() },
    { label: 'Добавить колонку справа', run: () => editor.chain().focus().addColumnAfter().run() },
    { type: 'separator' },
    { label: 'Удалить строку', danger: true, run: () => editor.chain().focus().deleteRow().run() },
    { label: 'Удалить колонку', danger: true, run: () => editor.chain().focus().deleteColumn().run() },
    { label: 'Удалить таблицу', danger: true, run: () => editor.chain().focus().deleteTable().run() }
  ];
  openMenu(rect, items, { align: 'start', width: 230 }).then((it) => { if (it?.run) it.run(); });
}
