/**
 * doc-engine — turn a live Tiptap editor into an autonomous document.
 * Used by Note Blocks: run any block in place, style it, copy results,
 * render the page as a "run-all" notebook (console, variables, history).
 */

export class DocEngine {
  constructor(editor) {
    this.editor = editor;
    this.outputs = new Map(); // blockId -> { node, result }
  }

  /** Every top-level block as {pos, node}. */
  blocks() {
    const out = [];
    this.editor.state.doc.forEach((node, offset) => {
      out.push({ pos: offset, node });
    });
    return out;
  }

  runBlock(node, pos) {
    const text = node.textContent || '';
    if (!text.trim()) return null;
    const result = evaluate(text);
    if (!result) return null;
    const view = this.editor.view;
    const start = pos + 1;
    const end = pos + node.nodeSize - 1;
    let outputEl = view.dom.querySelector(`[data-nf-output="${node.attrs?.nfId || pos}"]`);
    if (!outputEl) {
      outputEl = document.createElement('pre');
      outputEl.className = 'nf-run-output';
      outputEl.dataset.nfOutput = String(node.attrs?.nfId || pos);
      const dom = view.nodeDOM(pos);
      dom?.insertAdjacentElement('afterend', outputEl);
    }
    outputEl.textContent = result;
    return result;
  }

  runAll() {
    const results = [];
    for (const { node, pos } of this.blocks()) {
      const r = this.runBlock(node, pos);
      if (r) results.push(r);
    }
    return results;
  }

  /** Turn the entire document into numbered shell-executable blocks. */
  toScript() {
    return this.blocks()
      .map(({ node }) => (node.textContent || '').trim())
      .filter(Boolean)
      .join('\n');
  }
}

/** Tiny safe math runner for note-block lines (also used by the run buttons). */
export function evaluate(text) {
  const t = String(text).trim();
  if (!t) return null;
  // 1) plain math
  const m = /^[=\s]*([\d\s().+\-*/%^,]+)$/.exec(t);
  if (m) {
    try {
      const expr = m[1].replace(/,/g, '.').replace(/\^/g, '**');
      // eslint-disable-next-line no-new-func
      const v = Function(`"use strict";return (${expr})`)();
      if (typeof v === 'number' && Number.isFinite(v)) return formatNum(v);
    } catch {}
  }
  // 2) key: value assignments, e.g. "hp = 100"
  const a = /^([a-zA-Zа-яА-Я_][\w]*)\s*[:=]\s*(.+)$/.exec(t);
  if (a) return `${a[1]} → ${a[2].trim()}`;
  return null;
}

function formatNum(v) {
  return Number.isInteger(v) ? String(v) : String(Math.round(v * 1e9) / 1e9);
}
