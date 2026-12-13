/**
 * Callout picker — switch the tone of a callout block.
 */
import { openMenu } from './dialogs.js';

const TONES = [
  ['info', 'Информация', 'bell'],
  ['tip', 'Подсказка', 'sparkles'],
  ['warning', 'Внимание', 'info'],
  ['danger', 'Опасно', 'flag'],
  ['success', 'Готово', 'check'],
  ['ideas', 'Идея', 'lightning'],
  ['focus', 'Фокус', 'target'],
  ['energy', 'Энергия', 'lightning'],
  ['question', 'Вопрос', 'help'],
  ['quote2', 'Цитата', 'quote']
];

export function showCalloutMenu(editor, pos) {
  const dom = editor.view.nodeDOM(pos);
  const rect = (dom && dom.getBoundingClientRect) ? dom.getBoundingClientRect() : { left: 80, top: 80, right: 200, bottom: 120 };
  const items = TONES.map(([tone, label, icon]) => ({
    label, icon, hint: '', run: () => editor.chain().focus().updateAttributes('callout', { tone }).run()
  }));
  openMenu(rect, items, { align: 'start', width: 200 }).then((picked) => {
    if (picked && picked.run) picked.run();
  });
}
