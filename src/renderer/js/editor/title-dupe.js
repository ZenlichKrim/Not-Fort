/**
 * Hides a first H1 that merely repeats the note title.
 *
 * Doing this with a class on the DOM does not survive: TipTap re-renders the
 * node and the class is gone. A decoration lives inside the editor state, so
 * it is re-applied on every redraw.
 */
import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

export const titleDupeKey = new PluginKey('titleDupe');

const norm = (t) => String(t || '').replace(/\s+/g, ' ').trim().toLowerCase();

export const TitleDupe = Extension.create({
  name: 'titleDupe',

  addOptions() {
    return { getTitle: () => '' };
  },

  addProseMirrorPlugins() {
    const getTitle = this.options.getTitle;

    const build = (doc) => {
      const title = norm(getTitle());
      const first = doc.firstChild;
      if (!first || first.type.name !== 'heading' || first.attrs.level !== 1) return DecorationSet.empty;
      const text = norm(first.textContent);
      // Hide when it duplicates the title, or when the note is untitled and
      // the H1 is the only thing naming it (the header already shows it).
      if (text && title && text !== title) return DecorationSet.empty;
      return DecorationSet.create(doc, [
        Decoration.node(0, first.nodeSize, { class: 'nf-h1-dupe' })
      ]);
    };

    return [
      new Plugin({
        key: titleDupeKey,
        state: {
          init: (_, { doc }) => build(doc),
          apply: (tr, old) => (tr.docChanged ? build(tr.doc) : old.map(tr.mapping, tr.doc))
        },
        props: {
          decorations(state) { return titleDupeKey.getState(state); }
        }
      })
    ];
  }
});
