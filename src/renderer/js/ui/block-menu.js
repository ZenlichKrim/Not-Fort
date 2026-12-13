/**
 * Block handle menu — appears next to the block drag-handle.
 * Turn into, duplicate, move, delete, colors, copy as markdown.
 */
import { openMenu, toast } from './dialogs.js';
import { turndown } from '../lib/markdown.js';

export function showBlockMenu(editor, node, coords) {
  const rect = {
    left: coords.left, top: coords.top, right: coords.left + 24, bottom: coords.top + 24
  };
  const type = node?.type?.name || 'paragraph';
  const items = [
    { type: 'label', label: 'Превратить в' },
    { label: 'Текст', icon: 'text', run: () => editor.chain().focus().setParagraph().run() },
    { label: 'Заголовок 1', icon: 'h1', run: () => editor.chain().focus().setHeading({ level: 1 }).run() },
    { label: 'Заголовок 2', icon: 'h2', run: () => editor.chain().focus().setHeading({ level: 2 }).run() },
    { label: 'Заголовок 3', icon: 'h3', run: () => editor.chain().focus().setHeading({ level: 3 }).run() },
    { label: 'Список', icon: 'list', run: () => editor.chain().focus().toggleBulletList().run() },
    { label: 'Нумерованный', icon: 'olist', run: () => editor.chain().focus().toggleOrderedList().run() },
    { label: 'Чек-лист', icon: 'checklist', run: () => editor.chain().focus().toggleTaskList().run() },
    { label: 'Цитата', icon: 'quote', run: () => editor.chain().focus().toggleBlockquote().run() },
    { label: 'Код', icon: 'code', run: () => editor.chain().focus().setCodeBlock().run() },
    { type: 'separator' },
    { label: 'Дублировать', icon: 'copy', run: () => duplicateBlock(editor) },
    { label: 'Удалить', icon: 'trash', danger: true, run: () => deleteBlock(editor) },
    { type: 'separator' },
    { label: 'Скопировать как Markdown', icon: 'clipboard', run: () => copyBlockMarkdown(editor) },
    { label: 'Скопировать HTML', run: () => copyBlockHtml(editor) }
  ];
  openMenu(rect, items, { align: 'start', width: 236 }).then((it) => { if (it?.run) it.run(); });
}

function duplicateBlock(editor) {
  const { $from } = editor.state.selection;
  let depth = $from.depth;
  while (depth > 0 && $from.node(depth).type.name !== 'doc') {
    const node = $from.node(depth);
    if (node.isBlock && node.type.name !== 'listItem') break;
    depth--;
  }
  const start = $from.before(depth);
  const end = $from.after(depth);
  const slice = editor.state.doc.slice(start, end);
  editor.chain().focus().insertContentAt(end, slice.content.toJSON()).run();
}

function deleteBlock(editor) {
  const { $from } = editor.state.selection;
  let depth = $from.depth;
  while (depth > 0 && $from.node(depth).type.name !== 'doc') {
    const node = $from.node(depth);
    if (node.isBlock && node.type.name !== 'listItem') break;
    depth--;
  }
  if (depth <= 0) return;
  editor.chain().focus().deleteRange({ from: $from.before(depth), to: $from.after(depth) }).run();
}

function copyBlockMarkdown(editor) {
  const { $from } = editor.state.selection;
  let depth = $from.depth;
  while (depth > 0 && $from.node(depth).type.name !== 'doc') {
    const node = $from.node(depth);
    if (node.isBlock && node.type.name !== 'listItem') break;
    depth--;
  }
  if (depth <= 0) return;
  const view = editor.view;
  const from = $from.before(depth), to = $from.after(depth);
  const dom = view.nodeDOM(from);
  const html = dom?.outerHTML || '';
  const md = turndown(html);
  if (window.notfort) window.notfort.clipboard.writeText(md);
  else navigator.clipboard?.writeText(md);
  toast('Markdown скопирован');
}

function copyBlockHtml(editor) {
  const { $from } = editor.state.selection;
  let depth = $from.depth;
  while (depth > 0 && $from.node(depth).type.name !== 'doc') {
    const node = $from.node(depth);
    if (node.isBlock && node.type.name !== 'listItem') break;
    depth--;
  }
  if (depth <= 0) return;
  const from = $from.before(depth);
  const dom = editor.view.nodeDOM(from);
  const html = dom?.outerHTML || '';
  if (window.notfort) window.notfort.clipboard.writeHtml({ html, text: dom?.textContent || '' });
  else navigator.clipboard?.writeText(html);
  toast('HTML скопирован');
}
