/**
 * stats.js — pure analytics for a note (words, time to read, task progress).
 * Kept dependency-free so it can be unit-tested directly.
 */

export function noteStats(plainText, { wpm = 180, cpm = 900 } = {}) {
  const text = String(plainText || '');
  const chars = text.length;
  const charsNoSpaces = text.replace(/\s/g, '').length;
  const words = (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’\-]*/gu) || []).length;
  const sentences = (text.match(/[.!?…]+(\s|$)/g) || []).length;
  const paragraphs = text.split(/\n{2,}/).filter(s => s.trim()).length;
  const cyrillicChars = (text.match(/[а-яА-ЯёЁ]/g) || []).length;
  const readSeconds = Math.round((words / wpm) * 60);
  const typingSeconds = Math.round((charsNoSpaces / cpm) * 60);
  return {
    chars, charsNoSpaces, words, sentences, paragraphs,
    cyrillicShare: charsNoSpaces ? Math.round((cyrillicChars / charsNoSpaces) * 100) : 0,
    readSeconds, typingSeconds,
    readLabel: humanTime(readSeconds),
    typingLabel: humanTime(typingSeconds)
  };
}

export function checklistStats(docJson) {
  let done = 0, total = 0, codeLines = 0, headings = 0, images = 0, links = 0, drawings = 0;
  const walk = (node) => {
    if (!node) return;
    if (node.type === 'taskItem') {
      total++;
      if (node.attrs?.checked) done++;
    }
    if (node.type === 'codeBlock') codeLines += (node.content || []).map(c => c.text || '').join('').split('\n').length;
    if (node.type === 'heading') headings++;
    if (node.type === 'image') images++;
    if (node.type === 'draw') drawings++;
    if (node.type === 'wikiLink') links++;
    (node.content || []).forEach(walk);
  };
  walk(docJson);
  return { done, total, codeLines, headings, images, drawings, links };
}

export function humanTime(seconds) {
  if (seconds < 60) return `${seconds} ${plural(seconds, 'секунда', 'секунды', 'секунд')}`;
  const min = Math.round(seconds / 60);
  if (min < 60) return `${min} ${plural(min, 'минута', 'минуты', 'минут')}`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${h} ${plural(h, 'час', 'часа', 'часов')}${m ? ' ' + m + ' мин' : ''}`;
}

function plural(n, one, few, many) {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}
