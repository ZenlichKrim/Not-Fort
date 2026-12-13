/**
 * Code block polish: language pill, copy & wrap buttons, run command (plain eval demo),
 * and "insert to note" for task lists. Attached to Tiptap lowlight code blocks.
 */
import { createLowlight, common } from 'lowlight';
import { escapeHtml } from '../lib/utils.js';

export const lowlight = createLowlight(common);

export const LANGUAGES = [
  ['plaintext', 'Текст'], ['javascript', 'JavaScript'], ['typescript', 'TypeScript'], ['python', 'Python'],
  ['html', 'HTML'], ['css', 'CSS'], ['json', 'JSON'], ['bash', 'Shell'], ['sql', 'SQL'], ['c', 'C'],
  ['cpp', 'C++'], ['csharp', 'C#'], ['java', 'Java'], ['kotlin', 'Kotlin'], ['swift', 'Swift'], ['go', 'Go'],
  ['rust', 'Rust'], ['ruby', 'Ruby'], ['php', 'PHP'], ['lua', 'Lua'], ['yaml', 'YAML'], ['markdown', 'Markdown'],
  ['dockerfile', 'Dockerfile'], ['glsl', 'GLSL'], ['diff', 'Diff'], ['ini', 'INI'], ['toml', 'TOML']
];

/** Called on every code block creation — decorates the outer pre element. */
export function enhanceCodeBlock(node, editor) {
  const pre = document.createElement('div');
  pre.className = 'nf-code';
  pre.setAttribute('data-lang', node.attrs.language || 'plaintext');
  return pre;
}

/** Build a floating toolbar for a code block <pre>. */
export function codeBlockToolbar(pre, editor, getPos) {
  if (pre.dataset.nfToolbar) return;
  pre.dataset.nfToolbar = '1';
  const lang = pre.dataset.lang || 'plaintext';
  const bar = document.createElement('div');
  bar.className = 'nf-code-bar';
  bar.contentEditable = 'false';
  bar.innerHTML = `
    <button class="nf-code-lang" title="Язык подсветки">${escapeHtml(langLabel(lang))}</button>
    <span class="nf-code-gap"></span>
    <button class="nf-code-btn" data-act="wrap" title="Перенос строк">↩</button>
    <button class="nf-code-btn" data-act="copy" title="Скопировать код">⧉</button>
    <button class="nf-code-btn" data-act="run" title="Проверить выражение (JS)">▶</button>
  `;
  pre.prepend(bar);

  bar.querySelector('[data-act="wrap"]').addEventListener('click', () => {
    pre.classList.toggle('wrap');
    bar.querySelector('[data-act="wrap"]').classList.toggle('active', pre.classList.contains('wrap'));
  });
  bar.querySelector('[data-act="copy"]').addEventListener('click', async () => {
    const code = pre.querySelector('code')?.textContent || '';
    if (window.notfort) await window.notfort.clipboard.writeText(code);
    else await navigator.clipboard.writeText(code);
    bar.querySelector('[data-act="copy"]').textContent = '✓';
    setTimeout(() => (bar.querySelector('[data-act="copy"]').textContent = '⧉'), 900);
  });
  bar.querySelector('[data-act="run"]').addEventListener('click', () => {
    import('../ui/code-run.js').then(m => m.runCodeBlock(pre, editor));
  });
  bar.querySelector('.nf-code-lang').addEventListener('click', (e) => {
    import('../ui/slash-menu.js').then(m => m.showLanguageMenu(e.currentTarget, (language) => {
      editor.chain().focus().updateAttributes('codeBlock', { language }).run();
      bar.querySelector('.nf-code-lang').textContent = langLabel(language);
      pre.dataset.lang = language;
    }));
  });
}

export function langLabel(lang) {
  const found = LANGUAGES.find(([id]) => id === lang);
  return found ? found[1] : (lang || 'Текст');
}

/** A safe-ish calculator for JS expressions typed inside a code block. */
function runSnippet(pre) {
  const code = (pre.querySelector('code')?.textContent || '').trim();
  const out = document.createElement('div');
  out.className = 'nf-code-out';
  try {
    if (/[;{}]|=>|function|const|let|var/.test(code)) {
      out.textContent = '▶ Сниппет сохранён. Запуск многострочного кода доступен в досках-прототипах.';
    } else {
      // eslint-disable-next-line no-new-func
      const value = Function(`"use strict";return (${code})`)();
      out.textContent = `${code} → ${formatValue(value)}`;
    }
  } catch (e) {
    out.textContent = '✗ ' + e.message;
    out.classList.add('err');
  }
  pre.querySelector('.nf-code-out')?.remove();
  pre.appendChild(out);
  setTimeout(() => out.classList.add('fade'), 4000);
}

function formatValue(v) {
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
  if (typeof v === 'object') { try { return JSON.stringify(v); } catch { return String(v); } }
  return String(v);
}
