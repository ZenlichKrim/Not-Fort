/**
 * Live calculator: any paragraph that reads like arithmetic gets an inline
 * "= result" hint while typing. Click the hint to replace the line with a result.
 */
import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { evaluateLine, convertUnits } from '../blocks/calc.js';

export const calcKey = new PluginKey('liveCalc');

export const LiveCalc = Extension.create({
  name: 'liveCalc',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: calcKey,
        state: {
          init: (_, { doc }) => build(doc),
          apply: (tr, old) => tr.docChanged ? build(tr.doc) : old
        },
        props: {
          decorations(state) {
            const set = calcKey.getState(state);
            if (!set || !set.decorations.length) return null;
            return set.decorations;
          },
          handleClickOn(view, pos, node, nodePos) {
            const set = calcKey.getState(view.state);
            if (!set) return false;
            const hit = set.decorations.find(d => d.from <= nodePos && nodePos <= d.to);
            if (!hit) return false;
            const text = hit.type.attrs['data-calc'];
            if (!text) return false;
            const el = document.createElement('span');
            el.innerHTML = text;
            const value = el.textContent || '';
            view.dispatch(view.state.tr.insertText(value, nodePos, nodePos + node.nodeSize));
            return true;
          }
        }
      })
    ];
  }
});

function build(doc) {
  const decorations = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return;
    if (node.type.name !== 'paragraph' && node.type.name !== 'heading') return;
    const text = node.textContent;
    if (!text || text.length > 200) return;
    const res = evaluateLine(text) || convertUnits(text);
    if (!res) return;
    const end = pos + node.nodeSize - 1;
    decorations.push(Decoration.widget(end, () => {
      const span = document.createElement('span');
      span.className = 'nf-calc-hint';
      span.textContent = ' = ' + (res.formatted || res.value);
      span.title = 'Нажмите, чтобы заменить расчёт результатом';
      return span;
    }, { side: 1, dataCalc: res.formatted || String(res.value) }));
  });
  return { decorations: DecorationSet.create(doc, decorations) };
}
