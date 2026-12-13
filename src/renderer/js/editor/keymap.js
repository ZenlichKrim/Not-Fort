/**
 * Extra keyboard shortcuts that make typing feel like markdown, without surprises.
 */
import { Extension } from '@tiptap/core';

export const SmartKeys = Extension.create({
  name: 'smartKeys',

  addKeyboardShortcuts() {
    return {
      'Mod-Alt-1': () => this.editor.chain().focus().toggleHeading({ level: 1 }).run(),
      'Mod-Alt-2': () => this.editor.chain().focus().toggleHeading({ level: 2 }).run(),
      'Mod-Alt-3': () => this.editor.chain().focus().toggleHeading({ level: 3 }).run(),
      'Mod-Alt-0': () => this.editor.chain().focus().setParagraph().run(),
      'Mod-Shift-7': () => this.editor.chain().focus().toggleOrderedList().run(),
      'Mod-Shift-8': () => this.editor.chain().focus().toggleBulletList().run(),
      'Mod-Shift-9': () => this.editor.chain().focus().toggleTaskList().run(),
      // Cmd/Ctrl+E — inline code
      'Mod-e': () => this.editor.chain().focus().toggleCode().run(),
      // Mod+Shift+C — blockquote
      'Mod-Shift-c': () => this.editor.chain().focus().toggleBlockquote().run(),
      // Alt+Up/Down — move the current block
      'Alt-ArrowUp': () => this.editor.chain().focus().moveNodeBackward?.().run?.() ?? false,
      'Alt-ArrowDown': () => this.editor.chain().focus().moveNodeForward?.().run?.() ?? false
    };
  }
});
