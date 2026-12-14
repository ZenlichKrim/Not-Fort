/**
 * Card focus — open one card full-screen to write in it comfortably, with a
 * split preview so you can see the text as it will sit in the note.
 * Nothing is copied: it edits the same ProseMirror node in place.
 */
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { DOMSerializer } from '@tiptap/pm/model';

const COLORS = [
  ['default', 'Без цвета'],
  ['blue', 'Синий'],
  ['green', 'Зелёный'],
  ['yellow', 'Жёлтый'],
  ['orange', 'Оранжевый'],
  ['red', 'Красный'],
  ['purple', 'Фиолетовый'],
  ['gray', 'Серый']
];

let cleanup = null;

export function openCardFocus({ editor, pos }) {
  closeCardFocus();

  // `pos` is the position *before* the node; the node itself starts at pos+1.
  // Probe pos+1 first — nodeAt(pos) would happily return the node after it.
  const card = atCard(editor, pos);
  if (!card) return;
  const node = card.node;
  // Absolute position of the node itself (the resolver returns the offset of
  // the token *before* it, the way ProseMirror addresses nodes).
  const cardPos = card.at;
  // Remember the card by its stable blockId: positions in the outer document
  // shift on every keystroke, ids never do.
  const anchorId = node.attrs.blockId || null;
  void cardPos;
  if (!node || node.type.name !== 'card') return;

  const overlay = document.createElement('div');
  overlay.className = 'nf-overlay nf-card-focus-overlay';
  overlay.innerHTML = `
    <div class="nf-card-focus" role="dialog" aria-modal="true" aria-label="Блок">
      <div class="nf-card-focus-bar">
        <input class="nf-card-focus-title" type="text" placeholder="Название блока" spellcheck="false" />
        <div class="nf-card-focus-colors" role="group" aria-label="Цвет блока"></div>
        <button class="nf-card-focus-done btn primary" type="button">Готово</button>
        <button class="nf-card-focus-x icon-btn" type="button" title="Закрыть (Esc)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>
        </button>
      </div>
      <div class="nf-card-focus-pane">
        <div class="nf-card-focus-editor" data-color="${node.attrs.color || 'default'}"></div>
        <div class="nf-card-focus-side">
          <div class="nf-card-focus-hint">Как это выглядит в заметке</div>
          <div class="nf-card-focus-preview" data-color="${node.attrs.color || 'default'}"></div>
        </div>
      </div>
    </div>`;

  // Resolve by id first, then fall back to the original offset.
  const getCard = () => atCard(editor, pos, anchorId);
  const titleInput = overlay.querySelector('.nf-card-focus-title');
  titleInput.value = node.attrs.title || '';
  const colorsEl = overlay.querySelector('.nf-card-focus-colors');
  for (const [value, label] of COLORS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'nf-cf-dot';
    b.dataset.color = value;
    b.title = label;
    b.setAttribute('aria-label', label);
    colorsEl.append(b);
  }
  const markColor = () => {
    const cur = getCard()?.node.attrs.color || 'default';
    for (const b of colorsEl.children) b.classList.toggle('is-on', b.dataset.color === cur);
    overlay.querySelector('.nf-card-focus-editor').dataset.color = cur;
    overlay.querySelector('.nf-card-focus-preview').dataset.color = cur;
  };
  markColor();

  // Inner editor is a plain mirror. Pushing its doc through a mapping-based
  // merge is fragile (positions drift), so on every change we replace the
  // card's whole content with the mirror's — cheap, exact, and idempotent.
  const cardStart = card.at + 1;  // first child position inside the card
  // NOTE: created below, after the overlay is attached. TipTap ignores an
  // editor mounted into a detached element, which silently swallowed input.
  let inner = null;
  const makeInner = () => new Editor({
    element: overlay.querySelector('.nf-card-focus-editor'),
    content: { type: 'doc', content: node.content.toJSON() },
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] }, codeBlock: false, link: false, underline: false }),
      // Keep the inner surface quiet: no slash menu, no embeds, plain writing.
    ],
    editorProps: { attributes: { class: 'nf-editor nf-card-focus-prose', spellcheck: 'true' } },
    onUpdate: ({ editor: ed, transaction }) => {
      // Synchronous and immediate: the note updates on the same keystroke, so
      // the outer editor can never re-enter with a stale (empty) card.
      if (!transaction.docChanged) return;
      pushToNote(ed);
    }
  });

  function pushToNote(ed) {
    const found = getCard();
    if (!found) return;
    const cur = found.node;
    const fresh = ed.state.doc.content;
    if (cur.content.eq(fresh)) { paintPreview(); return; }
    // `found.at` is the node's own position, so its content begins at at + 1
    // and spans exactly cur.content.size.
    // Rebuild the card node with the mirror's content instead of splicing a
    // bare fragment: fragments created by another Editor carry that editor's
    // schema, which ProseMirror silently truncates on insert.
    const next = cur.type.create(cur.attrs, fresh, cur.marks);
    const tr = editor.state.tr.replaceWith(found.at, found.at + cur.nodeSize, next);
    editor.view.dispatch(tr);
    paintPreview();
  }

  function paintPreview() {
    const found = getCard();
    const prev = overlay.querySelector('.nf-card-focus-preview');
    if (!found) return;
    const cur = found.node;
    const title = cur.attrs.title ? `<div class="nf-cfp-title">${esc(cur.attrs.title)}</div>` : '';
    const serializer = DOMSerializer.fromSchema(editor.schema);
    const body = serializer.serializeFragment(cur.content).textContent;
    prev.innerHTML = title + (body ? `<div class="nf-cfp-body">${esc(body)}</div>` : '<div class="nf-cfp-body is-empty">пока пусто</div>');
  }

  titleInput.addEventListener('input', () => {
    const found = getCard();
    if (!found) return;
    editor.view.dispatch(editor.view.state.tr.setNodeMarkup(found.at, undefined, { ...found.node.attrs, title: titleInput.value }));
    paintPreview();
  });

  colorsEl.addEventListener('click', (e) => {
    const b = e.target.closest('.nf-cf-dot');
    if (!b) return;
    const found = getCard();
    if (!found) return;
    editor.view.dispatch(editor.view.state.tr.setNodeMarkup(found.at, undefined, { ...found.node.attrs, color: b.dataset.color }));
    markColor();
  });

  const close = () => {
    // The mirror pushes every keystroke, so closing is pure teardown: touching
    // the outer document here would run with a stale position and blank the
    // card (this was a real bug — keep it side-effect free).
    try { inner?.destroy(); } catch {}
    overlay.remove();
    document.removeEventListener('keydown', onKey, true);
    cleanup = null;
    editor.commands.focus();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
  };

  overlay.querySelector('.nf-card-focus-done').addEventListener('click', close);
  overlay.querySelector('.nf-card-focus-x').addEventListener('click', close);
  overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) close(); });
  document.addEventListener('keydown', onKey, true);

  document.body.append(overlay);
  inner = makeInner();
  paintPreview();
  setTimeout(() => { inner?.commands.focus('end'); }, 60);

  cleanup = close;
  return close;
}

export function closeCardFocus() {
  if (cleanup) cleanup();
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/**
 * Resolve the card at (or right after) `pos`.
 *
 * ProseMirror has two conventions in play: plugin/node-view `getPos()` hands
 * back the position *before* a node (so the node occupies pos+1..pos+size),
 * while `descendants()` offsets are absolute. Instead of guessing, walk the
 * top-level children and match by the card's stable blockId, then fall back
 * to a positional match. That is correct in both cases.
 */
function atCard(editor, pos, id) {
  const doc = editor.state.doc;
  if (id) {
    let hit = null;
    doc.descendants((n, at) => {
      if (hit) return false;
      if (n.type.name === 'card' && n.attrs && n.attrs.blockId === id) {
        hit = { at, node: n };
        return false;
      }
      return true;
    });
    if (hit) return hit;
  }
  for (const at of [pos, pos + 1, pos - 1]) {
    if (at < 0) continue;
    const node = doc.nodeAt(at);
    if (node && node.type.name === 'card') return { at, node };
  }
  return null;
}
