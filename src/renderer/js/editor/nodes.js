/**
 * Tiptap node/extension definitions custom to Not-Fort.
 */
import { openCardFocus } from '../ui/card-focus.js';
import { Node, InputRule } from '@tiptap/core';
import katex from 'katex';
import { renderTree } from '../blocks/tree.js';
import { DrawingCanvas } from '../blocks/draw.js';
import { renderFileCard } from '../blocks/file.js';
import { mountBoardApp } from '../board/board-app.js';
import { Mermaid } from './mermaid-node.js';

/* ------------------------------------------------------------------ */
/* Math: inline + block, rendered with KaTeX                           */
/* ------------------------------------------------------------------ */
export const MathInline = Node.create({
  name: 'mathInline',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  draggable: false,

  addAttributes() {
    return {
      latex: { default: '', parseHTML: el => decodeURIComponent(el.getAttribute('data-latex') || ''), renderHTML: attrs => ({ 'data-latex': encodeURIComponent(attrs.latex || '') }) }
    };
  },

  parseHTML() {
    return [{
      tag: '[data-type="math"]',
      getAttrs: (el) => ({ latex: decodeURIComponent(el.getAttribute('data-latex') || el.textContent || '') })
    }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const el = document.createElement('span');
    el.className = 'nf-math';
    el.setAttribute('data-type', 'math');
    el.setAttribute('data-latex', encodeURIComponent(node.attrs.latex || ''));
    try { el.innerHTML = katex.renderToString(node.attrs.latex || '', { throwOnError: false, displayMode: false }); }
    catch { el.textContent = `$${node.attrs.latex || ''}$`; }
    el.style.cssText = 'display:inline-block;vertical-align:-0.1em;cursor:pointer;';
    return el;
  },

  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = document.createElement('span');
      dom.className = 'nf-math';
      dom.setAttribute('spellcheck', 'false');
      const paint = (n) => {
        try { dom.innerHTML = katex.renderToString(n.attrs.latex || '', { throwOnError: false, displayMode: false }); }
        catch { dom.textContent = `$${n.attrs.latex || ''}$`; }
        dom.style.cssText = 'display:inline-block;vertical-align:-0.1em;cursor:pointer;border-radius:4px;padding:0 1px;';
      };
      paint(node);
      dom.addEventListener('dblclick', (e) => {
        e.preventDefault();
        editor.commands.command(({ tr }) => {
          tr.setSelection({ type: 'node', from: getPos(), to: getPos() });
          return true;
        });
      });
      return {
        dom,
        update: (updated) => { paint(updated); return true; },
        stopEvent: () => false
      };
    };
  },

  addInputRules() {
    return [
      new InputRule({
        find: /\$([^$\n]+?)\$$/,
        handler: ({ state, range, match }) => {
          const { tr } = state;
          const latex = match[1];
          tr.replaceWith(range.from, range.to, this.type.create({ latex }));
        }
      })
    ];
  }
});

export const MathBlock = Node.create({
  name: 'mathBlock',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return {
      latex: { default: '', parseHTML: el => decodeURIComponent(el.getAttribute('data-latex') || ''), renderHTML: attrs => ({ 'data-latex': encodeURIComponent(attrs.latex || '') }) }
    };
  },

  parseHTML() {
    return [{ tag: '[data-type="mathBlock"]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const el = document.createElement('div');
    el.className = 'nf-math-block';
    el.setAttribute('data-type', 'mathBlock');
    el.setAttribute('data-latex', encodeURIComponent(node.attrs.latex || ''));
    try { el.innerHTML = katex.renderToString(node.attrs.latex || 'E=mc^2', { throwOnError: false, displayMode: true }); } catch {}
    return el;
  },

  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = document.createElement('div');
      dom.className = 'nf-math-block';
      dom.setAttribute('data-latex', encodeURIComponent(node.attrs.latex || ''));
      const paint = (n) => {
        try { dom.innerHTML = katex.renderToString(n.attrs.latex || '\\placeholder{}', { throwOnError: false, displayMode: true }); }
        catch { dom.textContent = n.attrs.latex || ''; }
        dom.setAttribute('data-latex', encodeURIComponent(n.attrs.latex || ''));
      };
      paint(node);
      let editorEl = null;
      const closeEditor = () => { if (editorEl) { editorEl.remove(); editorEl = null; } };
      const openEditor = () => {
        if (editorEl) return;
        editorEl = document.createElement('textarea');
        editorEl.className = 'nf-math-edit';
        editorEl.value = node.attrs.latex || '';
        editorEl.spellcheck = false;
        editorEl.rows = Math.min(10, Math.max(2, editorEl.value.split('\n').length + 1));
        dom.appendChild(editorEl);
        editorEl.focus();
        editorEl.select();
        editorEl.addEventListener('input', () => {
          const tr = editor.state.tr.setNodeMarkup(getPos(), null, { latex: editorEl.value });
          editor.view.dispatch(tr);
        });
        editorEl.addEventListener('blur', closeEditor);
        editorEl.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); closeEditor(); }
          if (e.key === 'Escape') { e.preventDefault(); closeEditor(); editor.commands.focus(); }
          e.stopPropagation();
        });
      };
      dom.addEventListener('click', (e) => { e.preventDefault(); openEditor(); });
      dom.addEventListener('dblclick', (e) => { e.preventDefault(); openEditor(); });
      return {
        dom,
        update: (n) => { if (!editorEl) paint(n); return true; },
        stopEvent: (e) => editorEl && (editorEl.contains(e.target) || e.target === editorEl)
      };
    };
  }
});

/* ------------------------------------------------------------------ */
/* Draw — inline vector drawing canvas                                 */
/* ------------------------------------------------------------------ */
export const Draw = Node.create({
  name: 'draw',
  group: 'block',
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      data: { default: '', parseHTML: el => el.getAttribute('data-draw') || '', renderHTML: attrs => ({ 'data-draw': attrs.data || '' }) },
      height: { default: 340, parseHTML: el => Number(el.getAttribute('data-height')) || 340, renderHTML: attrs => ({ 'data-height': attrs.height || 340 }) }
    };
  },

  parseHTML() {
    return [{ tag: '[data-type="draw"]' }];
  },

  renderHTML({ node }) {
    const el = document.createElement('div');
    el.className = 'nf-draw';
    el.setAttribute('data-type', 'draw');
    el.setAttribute('data-draw', node.attrs.data || '');
    el.setAttribute('data-height', node.attrs.height || 340);
    el.textContent = 'Рисунок';
    return el;
  },

  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = document.createElement('div');
      dom.className = 'nf-draw';
      dom.style.minHeight = '180px';
      const canvas = new DrawingCanvas({
        data: node.attrs.data || '',
        height: node.attrs.height || 340,
        store: editor.storage.notFort,
        onSave: (data) => {
          const tr = editor.state.tr.setNodeMarkup(getPos(), null, { data, height: canvas.height });
          editor.view.dispatch(tr);
        }
      });
      dom.appendChild(canvas.el);
      return {
        dom,
        update: (n) => {
          if (n.attrs.data !== canvas.data()) canvas.setData(n.attrs.data || '');
          return true;
        },
        stopEvent: () => true,
        ignoreMutation: () => true
      };
    };
  }
});

/* ------------------------------------------------------------------ */
/* Callout                                                              */
/* ------------------------------------------------------------------ */
export const TONES = ['info', 'tip', 'warning', 'danger', 'success', 'ideas', 'focus', 'energy', 'question', 'quote2'];

export const Callout = Node.create({
  name: 'callout',
  group: 'block',
  content: 'block+',
  defining: true,

  addAttributes() {
    return {
      tone: { default: 'info', parseHTML: el => el.getAttribute('data-tone') || 'info' },
      icon: { default: '', parseHTML: el => el.getAttribute('data-icon') || '' }
    };
  },

  parseHTML() { return [{ tag: '[data-type="callout"]' }]; },

  renderHTML({ node, HTMLAttributes }) {
    const el = document.createElement('div');
    el.className = 'nf-callout';
    el.setAttribute('data-type', 'callout');
    el.setAttribute('data-tone', node.attrs.tone || 'info');
    return el;
  },

  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = document.createElement('div');
      dom.className = 'nf-callout';
      dom.dataset.type = 'callout';
      const iconEl = document.createElement('div');
      iconEl.className = 'nf-callout-icon';
      iconEl.contentEditable = 'false';
      const content = document.createElement('div');
      content.className = 'nf-callout-content';
      dom.append(iconEl, content);
      const paint = (n) => {
        const tone = n.attrs.tone || 'info';
        dom.dataset.tone = tone;
        iconEl.textContent = ICONS[tone] || ICONS.info;
        iconEl.title = `Тип: ${tone} (кликните, чтобы сменить)`;
      };
      paint(node);
      iconEl.addEventListener('click', () => {
        editor.chain().setNodeSelection(getPos()).run();
        import('../ui/callout-menu.js').then(m => m.showCalloutMenu(editor, getPos()));
      });
      return {
        dom,
        contentDOM: content,
        update: (n) => { paint(n); return true; }
      };
    };
  }
});

const ICONS = { info: 'ⓘ', tip: '✦', warning: '⚠', danger: '⛔', success: '✓', ideas: '💡', focus: '◎', energy: '⚡', question: '?', quote2: '❝', danger2: '☠' };

/* ------------------------------------------------------------------ */
/* Blockquote (regular) stays from StarterKit                          */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* File attachment                                                      */
/* ------------------------------------------------------------------ */
export const FileCard = Node.create({
  name: 'fileCard',
  group: 'block',
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      src: { default: '', parseHTML: el => el.getAttribute('data-src') || '' },
      name: { default: 'файл', parseHTML: el => el.getAttribute('data-name') || 'файл' },
      size: { default: 0, parseHTML: el => Number(el.getAttribute('data-size')) || 0 },
      ext: { default: '', parseHTML: el => el.getAttribute('data-ext') || '' }
    };
  },

  parseHTML() { return [{ tag: '[data-type="file"]' }]; },

  renderHTML({ node }) {
    const el = document.createElement('div');
    el.className = 'nf-file';
    el.setAttribute('data-type', 'file');
    el.setAttribute('data-src', node.attrs.src || '');
    el.setAttribute('data-name', node.attrs.name || '');
    el.setAttribute('data-size', String(node.attrs.size || 0));
    el.setAttribute('data-ext', node.attrs.ext || '');
    return el;
  },

  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = document.createElement('div');
      dom.className = 'nf-file-host';
      dom.contentEditable = 'false';
      let current = null;
      const paint = (n) => {
        if (current) current.remove();
        current = renderFileCard(n.attrs, editor.storage.notFort);
        dom.appendChild(current);
      };
      paint(node);
      return { dom, update: (n) => { paint(n); return true; }, stopEvent: () => false, ignoreMutation: () => true };
    };
  }
});

/* ------------------------------------------------------------------ */
/* Audio / video (recorded or attached)                                 */
/* ------------------------------------------------------------------ */
export const Media = Node.create({
  name: 'media',
  group: 'block',
  atom: true,
  draggable: true,

  addAttributes() {
    return {
      src: { default: '', parseHTML: el => el.getAttribute('data-src') || '' },
      kind: { default: 'video', parseHTML: el => el.getAttribute('data-kind') || 'video' },
      name: { default: '', parseHTML: el => el.getAttribute('data-name') || '' }
    };
  },

  parseHTML() { return [{ tag: '[data-type="media"]' }]; },

  renderHTML({ node }) {
    const el = document.createElement('div');
    el.setAttribute('data-type', 'media');
    el.setAttribute('data-src', node.attrs.src || '');
    el.setAttribute('data-kind', node.attrs.kind || 'video');
    return el;
  },

  addNodeView() {
    return ({ node }) => {
      const dom = document.createElement('div');
      dom.className = 'nf-media';
      dom.contentEditable = 'false';
      const paint = (n) => {
        dom.innerHTML = '';
        const url = n.attrs.src && window.notfort ? `notfort-asset://${n.attrs.src}` : (n.attrs.src || '');
        if (!url) return;
        const el = document.createElement(n.attrs.kind === 'audio' ? 'audio' : 'video');
        el.controls = true;
        el.src = url;
        el.className = 'nf-media-el';
        dom.appendChild(el);
        const label = document.createElement('div');
        label.className = 'nf-media-name';
        label.textContent = n.attrs.name || (n.attrs.kind === 'audio' ? 'Аудиозапись' : 'Видео');
        dom.appendChild(label);
      };
      paint(node);
      return { dom, update: (n) => { paint(n); return true; }, stopEvent: () => true, ignoreMutation: () => true };
    };
  }
});

/* ------------------------------------------------------------------ */
/* Table of contents (auto)                                             */
/* ------------------------------------------------------------------ */
export const OutlineBlock = Node.create({
  name: 'outlineBlock',
  group: 'block',
  atom: true,

  addAttributes() {
    return { maxLevel: { default: 3 } };
  },
  parseHTML() { return [{ tag: '[data-type="outline"]' }]; },
  renderHTML() {
    const el = document.createElement('div');
    el.setAttribute('data-type', 'outline');
    el.className = 'nf-outline-block';
    return el;
  },
  addNodeView() {
    return ({ editor }) => {
      const dom = document.createElement('div');
      dom.className = 'nf-outline-block';
      dom.contentEditable = 'false';
      const paint = () => {
        const items = [];
        editor.state.doc.descendants((node) => {
          if (node.type.name === 'heading' && node.attrs.level <= 3 && node.textContent) {
            items.push({ level: node.attrs.level, text: node.textContent });
          }
        });
        dom.innerHTML = items.length
          ? `<div class="nf-outline-title">Содержание</div>` + items.map(i => `<a class="nf-outline-item l${i.level}" data-title="${encodeURIComponent(i.text)}">${escapeHtml(i.text)}</a>`).join('')
          : '<div class="nf-outline-empty">Добавьте заголовки — содержание появится само</div>';
        dom.querySelectorAll('a').forEach(a => a.addEventListener('click', () => {
          const title = decodeURIComponent(a.dataset.title);
          editor.storage.notFort?.jumpToHeading?.(title);
        }));
      };
      return {
        dom,
        update: () => { paint(); return true; },
        stopEvent: () => true,
        ignoreMutation: () => true
      };
    };
  }
});

/* ------------------------------------------------------------------ */
/* Tree / mind-map list                                                 */
/* ------------------------------------------------------------------ */
export const TreeBlock = Node.create({
  name: 'tree',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return { data: { default: '', parseHTML: el => el.getAttribute('data-tree') || '' } };
  },
  parseHTML() { return [{ tag: '[data-type="tree"]' }]; },
  renderHTML({ node }) {
    const el = document.createElement('div');
    el.setAttribute('data-type', 'tree');
    el.setAttribute('data-tree', node.attrs.data || '');
    el.className = 'nf-tree';
    return el;
  },
  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = document.createElement('div');
      dom.className = 'nf-tree-host';
      const tree = renderTree({
        data: node.attrs.data || '',
        onChange: (encoded) => {
          const tr = editor.state.tr.setNodeMarkup(getPos(), null, { data: encoded });
          editor.view.dispatch(tr);
        }
      });
      dom.appendChild(tree);
      return { dom, update: (n) => { tree.setData(n.attrs.data || ''); return true; }, stopEvent: () => true, ignoreMutation: () => true };
    };
  }
});

/* ------------------------------------------------------------------ */
/* Board embed — a live canvas living inside a page                     */
/* ------------------------------------------------------------------ */
export const BoardEmbed = Node.create({
  name: 'boardEmbed',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      boardId: { default: '', parseHTML: el => el.getAttribute('data-board') || '' },
      title: { default: 'Доска', parseHTML: el => el.getAttribute('data-title') || 'Доска' },
      height: { default: 560, parseHTML: el => Number(el.getAttribute('data-height')) || 560 }
    };
  },
  parseHTML() { return [{ tag: '[data-type="boardEmbed"]' }]; },
  renderHTML({ node }) {
    const el = document.createElement('div');
    el.setAttribute('data-type', 'boardEmbed');
    el.setAttribute('data-board', node.attrs.boardId || '');
    el.className = 'nf-board-embed';
    return el;
  },
  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = document.createElement('div');
      dom.className = 'nf-board-embed';
      let app = null;
      const mount = (n) => {
        dom.innerHTML = '';
        app = mountBoardApp(dom, {
          store: editor.storage.notFort?.store,
          settings: editor.storage.notFort?.settings,
          embedBoardId: n.attrs.boardId || null,
          title: n.attrs.title || 'Доска',
          height: n.attrs.height || 560,
          compact: true,
          onCreateBoard: async (boardNote) => {
            const tr = editor.state.tr.setNodeMarkup(getPos(), null, { boardId: boardNote.id, title: boardNote.title });
            editor.view.dispatch(tr);
          }
        });
      };
      mount(node);
      return {
        dom,
        update: (n) => { if ((n.attrs.boardId || '') !== (node.attrs.boardId || '')) { node = n; mount(n); } return true; },
        stopEvent: () => true,
        ignoreMutation: () => true
      };
    };
  }
});

/* ------------------------------------------------------------------ */
/* Wiki link [[title]]                                                  */
/* ------------------------------------------------------------------ */
export const WikiLink = Node.create({
  name: 'wikiLink',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      title: { default: '', parseHTML: el => el.getAttribute('data-title') || '' },
      label: { default: '', parseHTML: el => el.getAttribute('data-label') || '' }
    };
  },
  parseHTML() { return [{ tag: '[data-type="wikiLink"]' }]; },
  renderHTML({ node }) {
    const el = document.createElement('a');
    el.className = 'nf-wiki';
    el.setAttribute('data-type', 'wikiLink');
    el.setAttribute('data-title', node.attrs.title || '');
    el.textContent = node.attrs.label || node.attrs.title || '';
    return el;
  },
  addInputRules() {
    return [
      new InputRule({
        find: /\[\[([^\]\n]{1,120})\]\]$/,
        handler: ({ state, range, match }) => {
          state.tr.replaceWith(range.from, range.to, this.type.create({ title: match[1].trim() }));
        }
      })
    ];
  },
  addNodeView() {
    return ({ node, editor }) => {
      const dom = document.createElement('a');
      dom.className = 'nf-wiki';
      dom.setAttribute('data-type', 'wikiLink');
      const paint = (n) => {
        const title = n.attrs.title || '';
        dom.textContent = n.attrs.label || title;
        dom.dataset.title = title;
        const exists = !!editor.storage.notFort?.store?.resolveWiki(title);
        dom.classList.toggle('missing', !exists);
        dom.title = exists ? `Открыть «${title}»` : `Создать «${title}»`;
      };
      paint(node);
      dom.addEventListener('click', (e) => {
        e.preventDefault();
        editor.storage.notFort?.openWiki?.(node.attrs.title || '');
      });
      return { dom, update: (n) => { paint(n); return true; }, ignoreMutation: () => true };
    };
  }
});

/* ------------------------------------------------------------------ */
/* Bookmark / embed card front matter                                   */
/* ------------------------------------------------------------------ */
export const Bookmark = Node.create({
  name: 'bookmark',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      url: { default: '', parseHTML: el => el.getAttribute('data-url') || '' },
      title: { default: '', parseHTML: el => el.getAttribute('data-title') || '' },
      description: { default: '', parseHTML: el => el.getAttribute('data-description') || '' },
      image: { default: '', parseHTML: el => el.getAttribute('data-image') || '' }
    };
  },
  parseHTML() { return [{ tag: '[data-type="bookmark"]' }]; },
  renderHTML({ node }) {
    const el = document.createElement('div');
    el.setAttribute('data-type', 'bookmark');
    el.className = 'nf-bookmark';
    return el;
  },
  addNodeView() {
    return ({ node }) => {
      const dom = document.createElement('div');
      dom.className = 'nf-bookmark';
      dom.contentEditable = 'false';
      const paint = (n) => {
        let host = '';
        try { host = new URL(n.attrs.url).hostname; } catch {}
        dom.innerHTML = `
          <div class="nf-bookmark-icon">${host ? host[0].toUpperCase() : '↗'}</div>
          <div class="nf-bookmark-body">
            <div class="nf-bookmark-title">${escapeHtml(n.attrs.title || host || n.attrs.url)}</div>
            <div class="nf-bookmark-url">${escapeHtml(n.attrs.url)}</div>
          </div>
          <div class="nf-bookmark-open">↗</div>`;
        dom.addEventListener('click', () => {
          if (n.attrs.url) window.open(n.attrs.url, '_blank');
        });
      };
      paint(node);
      return { dom, update: (n) => { paint(n); return true; }, stopEvent: () => true, ignoreMutation: () => true };
    };
  }
});

/* ------------------------------------------------------------------ */
/* Inline math input rules for text                                     */
/* ------------------------------------------------------------------ */

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}


/* ------------------------------------------------------------------ */
/* CardRow — 2-4 cards side by side, still editable in place.          */
/* ------------------------------------------------------------------ */
export const CardRow = Node.create({
  name: 'cardRow',
  group: 'block',
  content: 'card{2,4}',
  defining: true,

  parseHTML() { return [{ tag: '[data-type="card-row"]' }]; },

  renderHTML() {
    const el = document.createElement('div');
    el.setAttribute('data-type', 'card-row');
    return el;
  },

  addNodeView() {
    return ({ node }) => {
      const dom = document.createElement('div');
      dom.className = 'nf-card-row';
      dom.dataset.type = 'card-row';
      const content = document.createElement('div');
      content.className = 'nf-card-row-track';
      // The CSS variable lives on the track (the contentDOM) so the child
      // count can change without replacing anything.
      content.style.setProperty('--cards', String(Math.max(2, node.childCount)));
      dom.append(content);
      return {
        dom,
        contentDOM: content,
        update: (n) => { content.style.setProperty('--cards', String(Math.max(2, n.childCount))); return true; }
      };
    };
  }
});

/* ------------------------------------------------------------------ */
/* Card — an editable coloured box you can drop into the text and      */
/* open full-screen to write in. Content is real rich text.            */
/* ------------------------------------------------------------------ */
export const CARD_COLORS = ['default', 'blue', 'green', 'yellow', 'orange', 'red', 'purple', 'gray'];

export const Card = Node.create({
  name: 'card',
  group: 'block',
  content: 'block*',
  defining: true,

  addAttributes() {
    return {
      title: { default: '', parseHTML: el => el.getAttribute('data-title') || '' },
      color: { default: 'default', parseHTML: el => el.getAttribute('data-color') || 'default' }
    };
  },

  parseHTML() { return [{ tag: '[data-type="card"]' }]; },

  renderHTML() {
    const el = document.createElement('div');
    el.setAttribute('data-type', 'card');
    return el;
  },

  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = document.createElement('section');
      dom.className = 'nf-card';
      dom.dataset.type = 'card';

      const head = document.createElement('header');
      head.className = 'nf-card-head';
      head.contentEditable = 'false';

      const titleEl = document.createElement('input');
      titleEl.className = 'nf-card-title';
      titleEl.type = 'text';
      titleEl.placeholder = 'Название блока';
      titleEl.spellcheck = false;

      const tools = document.createElement('div');
      tools.className = 'nf-card-tools';

      // 8 colour swatches, revealed on hover — no dropdown, no modal.
      const swatches = document.createElement('div');
      swatches.className = 'nf-card-swatches';
      for (const c of CARD_COLORS) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'nf-card-swatch';
        b.dataset.color = c;
        b.title = c === 'default' ? 'Без цвета' : c;
        b.setAttribute('aria-label', 'Цвет: ' + (c === 'default' ? 'без цвета' : c));
        swatches.append(b);
      }

      const expand = document.createElement('button');
      expand.type = 'button';
      expand.className = 'nf-card-btn';
      expand.title = 'Открыть блок целиком';
      expand.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4H5.5A1.5 1.5 0 0 0 4 5.5V9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15M15 20h3.5a1.5 1.5 0 0 0 1.5-1.5V15"/></svg>';

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'nf-card-btn';
      remove.title = 'Убрать блок (содержимое станет обычным текстом)';
      remove.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>';

      tools.append(swatches, expand, remove);

      const body = document.createElement('div');
      body.className = 'nf-card-body';

      head.append(titleEl, tools);
      dom.append(head, body);

      // Repaint attributes only. Rebuilding the header here would swap the
      // contentDOM element out from under ProseMirror and blank the card.
      const paint = (n) => {
        dom.dataset.color = n.attrs.color || 'default';
        if (document.activeElement !== titleEl) titleEl.value = n.attrs.title || '';
        for (const b of swatches.children) b.classList.toggle('is-on', b.dataset.color === (n.attrs.color || 'default'));
        dom.classList.toggle('is-empty', !n.textContent && !n.attrs.title);
      };

      titleEl.addEventListener('input', () => {
        const pos = typeof getPos === 'function' ? getPos() : null;
        if (pos == null) return;
        editor.view.dispatch(editor.view.state.tr.setNodeMarkup(pos, undefined, {
          ...editor.view.state.doc.nodeAt(pos).attrs, title: titleEl.value
        }));
      });
      titleEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); body.focus(); editor.commands.focus(); }
      });

      swatches.addEventListener('mousedown', (e) => e.preventDefault());
      swatches.addEventListener('click', (e) => {
        const b = e.target.closest('.nf-card-swatch');
        if (!b) return;
        const pos = typeof getPos === 'function' ? getPos() : null;
        if (pos == null) return;
        editor.view.dispatch(editor.view.state.tr.setNodeMarkup(pos, undefined, {
          ...editor.view.state.doc.nodeAt(pos).attrs, color: b.dataset.color
        }));
      });

      expand.addEventListener('mousedown', (e) => e.preventDefault());
      expand.addEventListener('click', () => {
        const pos = typeof getPos === 'function' ? getPos() : null;
        if (pos == null) return;
        openCardFocus({ editor, pos });
      });

      remove.addEventListener('mousedown', (e) => e.preventDefault());
      remove.addEventListener('click', () => {
        const pos = typeof getPos === 'function' ? getPos() : null;
        if (pos == null) return;
        editor.chain().focus().lift('card').run();
      });

      paint(node);
      return {
        dom,
        contentDOM: body,
        update: (n) => { paint(n); return true; },
        // Everything in the header (title, swatches, buttons) belongs to the
        // card chrome: let the DOM handle it instead of ProseMirror.
        stopEvent: (e) => head.contains(e.target),
        ignoreMutation: (m) => head.contains(m.target) || m.target === dom
      };
    };
  }
});

export const customNodes = [MathInline, MathBlock, Draw, Mermaid, Callout, FileCard, Media, OutlineBlock, TreeBlock, BoardEmbed, WikiLink, Bookmark, Card, CardRow];
