/**
 * BlockExtension — adds block ids to every top-level node so blocks can be
 * referenced, run, commented and linked without touching the document text.
 */
import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { uid } from '../lib/utils.js';

export const blockIdKey = new PluginKey('blockIds');

export const BlockExtension = Extension.create({
  name: 'blockExtension',
  addGlobalAttributes() {
    return [{
      types: ['paragraph', 'heading', 'bulletList', 'orderedList', 'taskList', 'blockquote', 'codeBlock', 'horizontalRule', 'image', 'draw', 'mermaid', 'callout', 'fileCard', 'media', 'outlineBlock', 'tree', 'boardEmbed', 'bookmark', 'mathBlock', 'table', 'card'],
      attributes: {
        blockId: {
          default: null,
          parseHTML: (el) => el.getAttribute('data-block-id'),
          renderHTML: (attrs) => attrs.blockId ? { 'data-block-id': attrs.blockId } : {}
        }
      }
    }];
  },
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: blockIdKey,
        appendTransaction: (trs, oldState, newState) => {
          if (!trs.some(t => t.docChanged)) return null;
          let tr = null;
          newState.doc.descendants((node, pos) => {
            if (node.isBlock && node.attrs && Object.prototype.hasOwnProperty.call(node.attrs, 'blockId')) {
              if (!node.attrs.blockId) {
                tr = tr || newState.tr;
                tr.setNodeMarkup(pos, null, { ...node.attrs, blockId: uid('b') });
              }
            }
          });
          if (tr) tr.setMeta('addToHistory', false);
          return tr;
        }
      })
    ];
  }
});
