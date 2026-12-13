/**
 * Bubble menu — a slim contextual toolbar for the current selection.
 * Implemented directly on ProseMirror selection events for precise placement.
 */
import { icon } from '../icons.js';
import { openMathDialog } from './math-dialog.js';
import { toast } from './dialogs.js';

const COLORS = [
  ['#e2504c', 'красный'], ['#e08a1e', 'оранжевый'], ['#e0b61e', 'жёлтый'],
  ['#2b9e6a', 'зелёный'], ['#2f6fe0', 'синий'], ['#8b5cf6', 'фиолетовый']
];
const HL = ['#fde68a', '#bbf7d0', '#bfdbfe', '#fecdd3', '#e9d5ff', '#fed7aa', '#e5e7eb'];

export function mountBubble(editor, layer) {
  const el = document.createElement('div');
  el.className = 'nf-bubble';
  el.dataset.ignore = '1';
  layer.appendChild(el);
  let visible = false;

  const paint = () => {
    const chain = editor.chain().focus();
    el.innerHTML = `
      <button class="bb-btn" data-cmd="bold" title="Жирный (Ctrl+B)" ${editor.isActive('bold') ? 'data-on' : ''}>${icon('bold', 15)}</button>
      <button class="bb-btn" data-cmd="italic" title="Курсив (Ctrl+I)" ${editor.isActive('italic') ? 'data-on' : ''}>${icon('italic', 15)}</button>
      <button class="bb-btn" data-cmd="underline" title="Подчёркнутый (Ctrl+U)" ${editor.isActive('underline') ? 'data-on' : ''}>${icon('underline', 15)}</button>
      <button class="bb-btn" data-cmd="strike" title="Зачёркнутый" ${editor.isActive('strike') ? 'data-on' : ''}>${icon('strike', 15)}</button>
      <button class="bb-btn" data-cmd="code" title="Код" ${editor.isActive('code') ? 'data-on' : ''}>${icon('code', 15)}</button>
      <span class="bb-sep"></span>
      <button class="bb-btn" data-cmd="h1" title="Заголовок 1" ${editor.isActive('heading', { level: 1 }) ? 'data-on' : ''}>H1</button>
      <button class="bb-btn" data-cmd="h2" title="Заголовок 2" ${editor.isActive('heading', { level: 2 }) ? 'data-on' : ''}>H2</button>
      <button class="bb-btn" data-cmd="link" title="Ссылка (Ctrl+K)">${icon('link', 15)}</button>
      <span class="bb-sep"></span>
      <button class="bb-btn" data-cmd="hl" title="Выделить">${icon('highlighter', 15)}</button>
      <span class="bb-colors" data-pop="color">${COLORS.map(([c]) => `<i data-color="${c}" style="--c:${c}"></i>`).join('')}</span>
      <button class="bb-btn" data-cmd="comment" title="Пометка">${icon('sticky', 15)}</button>
      <button class="bb-btn" data-cmd="math" title="Формула $…$">${icon('sigma', 15)}</button>
      <button class="bb-btn" data-cmd="wiki" title="Ссылка [[ ]]">${icon('network', 15)}</button>
    `;
    el.querySelectorAll('[data-cmd]').forEach(b => b.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const cmd = b.dataset.cmd;
      switch (cmd) {
        case 'bold': chain.toggleBold().run(); break;
        case 'italic': chain.toggleItalic().run(); break;
        case 'underline': chain.toggleUnderline().run(); break;
        case 'strike': chain.toggleStrike().run(); break;
        case 'code': chain.toggleCode().run(); break;
        case 'h1': chain.toggleHeading({ level: 1 }).run(); break;
        case 'h2': chain.toggleHeading({ level: 2 }).run(); break;
        case 'link': promptLink(editor); break;
        case 'hl': chain.toggleHighlight({ color: '#fde68a' }).run(); break;
        case 'comment': insertComment(editor); break;
        case 'math': wrapMath(editor); break;
        case 'wiki': wrapWiki(editor); break;
      }
      setTimeout(() => update(), 0);
    }));
    el.querySelectorAll('.bb-colors i').forEach(i => i.addEventListener('mousedown', (e) => {
      e.preventDefault();
      chain.setColor(i.dataset.color).run();
    }));
  };

  const update = () => {
    const { state } = editor;
    const { from, to, empty } = state.selection;
    if (empty || !editor.isEditable) { hide(); return; }
    const start = editor.view.coordsAtPos(from);
    const end = editor.view.coordsAtPos(to);
    paint();
    const w = el.offsetWidth || 380;
    const h = el.offsetHeight || 40;
    let left = (start.left + end.left) / 2 - w / 2;
    left = Math.max(12, Math.min(left, window.innerWidth - w - 12));
    let top = start.top - h - 10;
    if (top < 60) top = end.bottom + 10;
    el.style.left = left + 'px';
    el.style.top = (top + window.scrollY) + 'px';
    el.classList.add('shown');
    visible = true;
  };
  const hide = () => { el.classList.remove('shown'); visible = false; };

  editor.on('selectionUpdate', () => { setTimeout(update, 0); });
  editor.on('blur', () => setTimeout(hide, 120));
  editor.on('focus', () => setTimeout(update, 0));
  editor.on('transaction', () => { if (visible) setTimeout(update, 0); });
  window.addEventListener('scroll', hide, true);
  return { update, hide, el };
}

async function promptLink(editor) {
  const prev = editor.getAttributes('link').href || '';
  let url = null;
  try {
    url = prompt('Адрес ссылки', prev || 'https://');
  } catch { url = prev; }
  if (url === null) return;
  if (!url || url === 'https://') {
    editor.chain().focus().unsetLink().run();
    return;
  }
  editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
}

function insertComment(editor) {
  // A lightweight inline annotation: mark with data-comment tooltip text.
  const note = prompt('Пометка к выделенному:');
  if (!note) return;
  const { from, to } = editor.state.selection;
  const text = editor.state.doc.textBetween(from, to, ' ');
  if (!text) return;
  editor.chain().focus().insertContentAt({ from, to }, [
    { type: 'text', text },
    { type: 'text', marks: [{ type: 'highlight', attrs: { color: '#fef3c7' } }], text: ' ◆' }
  ]).run();
  toast('Пометка добавлена');
}

function wrapMath(editor) {
  const { from, to } = editor.state.selection;
  const text = editor.state.doc.textBetween(from, to, ' ');
  if (!text) return;
  editor.chain().focus().deleteRange({ from, to }).insertContent({ type: 'mathInline', attrs: { latex: text } }).run();
}

function wrapWiki(editor) {
  const { from, to } = editor.state.selection;
  const text = editor.state.doc.textBetween(from, to, ' ');
  if (!text) return;
  editor.chain().focus().deleteRange({ from, to }).insertContent({ type: 'wikiLink', attrs: { title: text } }).run();
}
