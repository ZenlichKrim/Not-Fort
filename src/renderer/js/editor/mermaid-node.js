/**
 * Diagram block: Mermaid-lite rendered inline, editable in place.
 */
import { Node } from '@tiptap/core';
import { renderMermaid } from '../blocks/mermaid-lite.js';

export const Mermaid = Node.create({
  name: 'mermaid',
  group: 'block',
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      code: { default: '', parseHTML: el => el.getAttribute('data-code') || 'flowchart LR\n  A --> B', renderHTML: attrs => ({ 'data-code': attrs.code || '' }) }
    };
  },

  parseHTML() { return [{ tag: '[data-type="mermaid"]' }]; },

  renderHTML({ node }) {
    const el = document.createElement('div');
    el.setAttribute('data-type', 'mermaid');
    el.setAttribute('data-code', node.attrs.code || '');
    el.className = 'nf-mermaid';
    return el;
  },

  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = document.createElement('div');
      dom.className = 'nf-mermaid';
      dom.contentEditable = 'false';
      const paint = (n) => {
        const dark = document.documentElement.dataset.theme === 'dark';
        dom.innerHTML = `<div class="mm-render">${renderMermaid(n.attrs.code, { theme: dark ? 'dark' : 'light' })}</div>`;
        dom.querySelector('.mm-render svg')?.setAttribute('style', 'max-width:100%;height:auto;');
        const edit = document.createElement('div');
        edit.className = 'mm-editor';
        const ta = document.createElement('textarea');
        ta.value = n.attrs.code || '';
        ta.spellcheck = false;
        ta.rows = Math.max(4, ta.value.split('\n').length);
        ta.placeholder = 'flowchart TD\n  A[Идея] --> B{Проверка?}\n  B -->|да| C[Запуск]\n  B -->|нет| A';
        ta.addEventListener('input', () => {
          const tr = editor.state.tr.setNodeMarkup(getPos(), null, { code: ta.value });
          editor.view.dispatch(tr);
        });
        ta.addEventListener('keydown', (e) => e.stopPropagation());
        edit.appendChild(ta);
        dom.appendChild(edit);
      };
      paint(node);
      return {
        dom,
        update: (n) => { if (!dom.querySelector('textarea:focus')) paint(n); return true; },
        stopEvent: () => true,
        ignoreMutation: () => true
      };
    };
  }
});
