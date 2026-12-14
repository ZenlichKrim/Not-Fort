/**
 * createEditor — assembles the Not-Fort writing surface from Tiptap extensions,
 * wires storage, and returns a small facade used by the app shell.
 */
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import Highlight from '@tiptap/extension-highlight';
import TextAlign from '@tiptap/extension-text-align';
import { TextStyle, Color, FontFamily, FontSize } from '@tiptap/extension-text-style';
import Image from '@tiptap/extension-image';
import Link from '@tiptap/extension-link';
import { Table } from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import DragHandle from '@tiptap/extension-drag-handle';
import { Placeholder, CharacterCount } from '@tiptap/extensions';

import { customNodes } from './nodes.js';
import { SlashCommand } from './slash.js';
import { WikiAutocomplete } from './wikilinks.js';
import { SmartKeys } from './keymap.js';
import { LiveCalc } from './calc-decorations.js';
import { BlockExtension } from './blockids.js';
import { TitleDupe } from './title-dupe.js';
import { Extension } from '@tiptap/core';
import { lowlight } from '../blocks/codeblock.js';
import { codeBlockToolbar } from '../blocks/codeblock.js';
import { showBlockMenu } from '../ui/block-menu.js';
import { uid } from '../lib/utils.js';

/** Exposes the shell storage object to node views via editor.storage.notFort. */
const NotFortContext = Extension.create({
  name: 'notFort',
  addStorage() {
    return { store: null, settings: null, toast: null, jumpToHeading: null, openWiki: null };
  }
});

export function createEditor({ mount, content, storage }) {
  const editor = new Editor({
    element: mount,
    content: content || { type: 'doc', content: [{ type: 'paragraph' }] },
    autofocus: 'start',
    extensions: [
      StarterKit.configure({
        codeBlock: false,
        heading: { levels: [1, 2, 3] },
        link: false,
        underline: false,
        trailingNode: { node: 'paragraph', notAfter: ['paragraph'], depth: 1 }
      }),
      Underline,
      Highlight.configure({ multicolor: true }),
      TextStyle,
      Color,
      FontFamily,
      FontSize,
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Image.configure({ inline: false, allowBase64: true }),
      Link.configure({
        openOnClick: false, autolink: true, linkOnPaste: true,
        HTMLAttributes: { rel: 'noopener noreferrer nofollow' }
      }),
      Table.configure({ resizable: true, allowTableNodeSelection: true }),
      TableRow, TableHeader, TableCell,
      TaskList,
      TaskItem.configure({ nested: true }),
      CodeBlockLowlight.configure({ lowlight, defaultLanguage: 'plaintext' }),
      Placeholder.configure({
        placeholder: ({ node }) => {
          if (node.type.name === 'heading') return 'Заголовок';
          return 'Начните писать или введите «/» для команд…';
        },
        emptyEditorClass: 'is-empty'
      }),
      CharacterCount,
      NotFortContext,
      ...customNodes,
      SlashCommand.configure({ storage }),
      WikiAutocomplete.configure({ getStore: () => storage?.store }),
      SmartKeys,
      BlockExtension,
      TitleDupe.configure({ getTitle: () => storage?.getTitle?.() || '' }),
      LiveCalc
    ],
    editorProps: {
      attributes: {
        class: 'nf-editor',
        spellcheck: String(storage?.settings?.spellcheck !== false)
      },
      handleDrop(view, event, slice, moved) {
        if (moved) return false;
        const files = [...(event.dataTransfer?.files || [])];
        if (!files.length) return false;
        const hasText = event.dataTransfer?.types?.includes('text/plain');
        if (hasText && !files.length) return false;
        event.preventDefault();
        const coords = view.posAtCoords({ left: event.clientX, top: event.clientY });
        const pos = coords ? coords.pos : null;
        import('../blocks/file.js').then(async m => {
          for (const f of files) {
            if (f.type.startsWith('text/') && f.size < 1_000_000) {
              const text = await f.text();
              if (pos != null) editor.chain().focus().setTextSelection(pos).insertContent(text).run();
              else editor.chain().focus().insertContent(text).run();
            } else {
              await m.handleDroppedFile(editor, f, { at: pos });
            }
          }
        });
        return true;
      },
      handlePaste(view, event, slice) {
        const text = event.clipboardData?.getData('text/plain') || '';
        // Convert pasted markdown tables or links lazily: leave plain text for now,
        // autolink handles URLs.
        if (text.length > 50000) return false;
        return false;
      }
    },
    onUpdate: ({ editor }) => storage?.onChange?.(editor),
    onSelectionUpdate: () => storage?.onSelection?.(),
    onTransaction: ({ editor, transaction }) => {
      if (transaction.docChanged) storage?.onTransaction?.();
    },
    onCreate: ({ editor }) => {
      storage?.onCreate?.(editor);
      decorateCodeBlocks(editor);
    }
  });

  // Share the app context with node views (store, toasts, wiki navigation).
  Object.assign(editor.storage.notFort, storage || {});

  // Decorate code blocks with their floating toolbar.
  editor.on('transaction', () => decorateCodeBlocks(editor));

  return {
    instance: editor,
    async getHTML() { return editor.getHTML(); },
    getJSON() { return editor.getJSON(); },
    setContent(content, emitUpdate = false) {
      editor.commands.setContent(content, { emitUpdate });
      decorateCodeBlocks(editor);
    },
    destroy() { editor.destroy(); },
    focus() { editor.commands.focus(); }
  };
}

function decorateCodeBlocks(editor) {
  const dom = editor.view.dom;
  dom.querySelectorAll('pre').forEach(pre => {
    if (pre.dataset.nfReady) return;
    pre.dataset.nfReady = '1';
    pre.dataset.lang = extractLang(pre);
    pre.classList.add('nf-code');
    codeBlockToolbar(pre, editor, null);
  });
}

function extractLang(pre) {
  const code = pre.querySelector('code');
  if (!code) return 'plaintext';
  const m = [...code.classList].find(c => c.startsWith('language-'));
  return m ? m.slice(9) : 'plaintext';
}

/** Expand a {{date}} style token in inserted text. */
export function expandTokens(text) {
  const now = new Date();
  return String(text)
    .replace(/\{\{date\}\}/g, now.toLocaleDateString('ru-RU'))
    .replace(/\{\{time\}\}/g, now.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }))
    .replace(/\{\{timestamp\}\}/g, now.toLocaleString('ru-RU'))
    .replace(/\{\{id\}\}/g, uid('id'))
    .replace(/\{\{day\}\}/g, now.toLocaleDateString('ru-RU', { weekday: 'long' }));
}
