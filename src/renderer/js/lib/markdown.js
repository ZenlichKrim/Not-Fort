/**
 * Markdown ↔ HTML/JSON helpers for import/export.
 * Markdown → HTML (marked + KaTeX), HTML → Markdown (custom, preserves our custom nodes).
 */
import { marked } from 'marked';
import katex from 'katex';
import TurndownService from 'turndown';

marked.setOptions({ gfm: true, breaks: false });

/** Render markdown to HTML, with $…$ / $$…$$ math support. */
export function mdToHtml(md) {
  const text = String(md || '');
  const mathBlocks = [];
  // Protect math from marked before parsing.
  const withPlaceholders = text
    .replace(/\$\$([\s\S]+?)\$\$/g, (_m, tex) => {
      mathBlocks.push({ display: true, tex });
      return `\n\n<notfort-math-${mathBlocks.length - 1}></notfort-math-${mathBlocks.length - 1}>\n\n`;
    })
    .replace(/(?<!\$)\$([^$\n]+?)\$(?!\$)/g, (_m, tex) => {
      mathBlocks.push({ display: false, tex });
      return `<notfort-math-${mathBlocks.length - 1}></notfort-math-${mathBlocks.length - 1}>`;
    });

  let html = marked.parse(withPlaceholders);

  html = html.replace(/<notfort-math-(\d+)><\/notfort-math-\1>/g, (_m, i) => {
    const { display, tex } = mathBlocks[Number(i)] || { display: false, tex: '' };
    try {
      const rendered = katex.renderToString(tex, { displayMode: display, throwOnError: false, output: 'html' });
      return `<span data-type="math" data-latex="${encodeURIComponent(tex)}" data-display="${display}">${rendered}</span>`;
    } catch {
      return `<span data-type="math" data-latex="${encodeURIComponent(tex)}">$${tex}$</span>`;
    }
  });

  // GFM task lists
  html = html.replace(/<li>\s*<input disabled="" type="checkbox" checked="">\s*/g, '<li data-type="taskItem" data-checked="true">');
  html = html.replace(/<li>\s*<input disabled="" type="checkbox">\s*/g, '<li data-type="taskItem" data-checked="false">');
  html = html.replace(/<li class="task-list-item[^"]*">/g, '<li data-type="taskItem" data-checked="false">');
  html = html.replace(/<ul class="contains-task-list">/g, '<ul data-type="taskList">');
  return html;
}

/** Extract plain text preview from markdown source. */
export function mdPreview(md, max = 120) {
  const text = String(md || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_`~$]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? text.slice(0, max - 1) + '…' : text;
}

/** Build a configured HTML→Markdown converter. */
export function createTurndown() {
  const td = new TurndownService({
    headingStyle: 'atx',
    bulletListMarker: '-',
    codeBlockStyle: 'fenced',
    emDelimiter: '*',
    strongDelimiter: '**',
    hr: '---'
  });

  td.addRule('taskItem', {
    filter: (node) => node.nodeName === 'LI' && node.getAttribute && node.getAttribute('data-type') === 'taskItem',
    replacement: (content, node) => {
      const checked = node.getAttribute('data-checked') === 'true';
      const text = content.replace(/^\n+/, '').replace(/\n+/g, '\n    ').trimEnd();
      return `\n- [${checked ? 'x' : ' '}] ${text}`;
    }
  });

  td.addRule('math', {
    filter: (node) => node.nodeType === 1 && node.getAttribute && node.getAttribute('data-type') === 'math',
    replacement: (_content, node) => {
      const tex = decodeURIComponent(node.getAttribute('data-latex') || '');
      const display = node.getAttribute('data-display') === 'true';
      return display ? `\n\n$$\n${tex}\n$$\n\n` : `$${tex}$`;
    }
  });

  td.addRule('callout', {
    filter: (node) => node.nodeType === 1 && node.getAttribute && node.getAttribute('data-type') === 'callout',
    replacement: (content) => {
      const body = content.replace(/^\n+/, '').trimEnd().split('\n').map(l => `> ${l}`).join('\n');
      return `\n\n${body}\n\n`;
    }
  });

  td.addRule('draw', {
    filter: (node) => node.nodeType === 1 && node.getAttribute && node.getAttribute('data-type') === 'draw',
    replacement: (content, node) => {
      const name = node.getAttribute('data-src') || '';
      return `\n\n![рисунок](notfort-asset://${name})\n\n`;
    }
  });

  td.addRule('file', {
    filter: (node) => node.nodeType === 1 && node.getAttribute && node.getAttribute('data-type') === 'file',
    replacement: (_c, node) => {
      const name = node.getAttribute('data-name') || 'файл';
      return `\n\n[📎 ${name}](notfort-asset://${node.getAttribute('data-src') || ''})\n\n`;
    }
  });

  td.addRule('toggle', {
    filter: (node) => node.nodeType === 1 && node.getAttribute && node.getAttribute('data-type') === 'toggle',
    replacement: (content) => {
      const lines = content.replace(/^\n+/, '').trimEnd().split('\n');
      const [first, ...rest] = lines;
      return `\n\n- ${first}\n${rest.map(l => '  ' + l).join('\n')}\n\n`;
    }
  });

  td.addRule('wiki', {
    filter: (node) => node.nodeType === 1 && node.getAttribute && node.getAttribute('data-type') === 'wikiLink',
    replacement: (_c, node) => `[[${node.getAttribute('data-title') || node.textContent}]]`
  });

  td.addRule('bookmark', {
    filter: (node) => node.nodeType === 1 && node.getAttribute && node.getAttribute('data-type') === 'bookmark',
    replacement: (_c, node) => `[${node.getAttribute('data-title') || node.getAttribute('data-url')}](${node.getAttribute('data-url')})`
  });

  td.addRule('image', {
    filter: 'img',
    replacement: (_c, node) => {
      const src = node.getAttribute('src') || '';
      const alt = node.getAttribute('alt') || '';
      if (src.startsWith('data:')) return alt ? `*[изображение: ${alt}]*` : '*[изображение]*';
      return `![${alt}](${src})`;
    }
  });

  td.keep(['table', 'thead', 'tbody', 'tr', 'th', 'td', 'del', 'u']);

  return td;
}

export function turndown(html, td = createTurndown()) {
  return td.turndown(String(html || '')).replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

/** Simple HTML document for export / print. */
export function exportHtmlDocument({ title, bodyHtml, theme = 'light' }) {
  const bg = theme === 'dark' ? '#0d0e10' : '#ffffff';
  const fg = theme === 'dark' ? '#e8e8ea' : '#1c1c1e';
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8">
<title>${escapeAttr(title)}</title>
<style>
  @page { margin: 22mm 18mm; }
  html,body { background:${bg}; color:${fg}; }
  body { font: 16px/1.65 -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; max-width: 760px; margin: 0 auto; padding: 48px 24px; }
  h1,h2,h3,h4 { line-height:1.25; margin: 1.6em 0 .5em; font-weight:650; letter-spacing:-.01em; }
  h1 { font-size:2em; margin-top: 0; } h2 { font-size:1.45em; } h3 { font-size:1.2em; }
  p { margin: .55em 0; }
  img { max-width:100%; border-radius:8px; }
  blockquote { border-left:3px solid #d0d0d5; margin:1em 0; padding:.2em 0 .2em 1em; color:#666; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size:.88em; background:rgba(127,127,127,.12); padding:.15em .35em; border-radius:4px; }
  pre { background:rgba(127,127,127,.1); padding:14px 16px; border-radius:10px; overflow-x:auto; }
  pre code { background:none; padding:0; }
  table { border-collapse:collapse; width:100%; }
  th,td { border:1px solid rgba(127,127,127,.3); padding:7px 10px; text-align:left; vertical-align:top; }
  hr { border:none; border-top:1px solid rgba(127,127,127,.3); margin:2em 0; }
  .katex { font-size:1.05em; }
  ul[data-type="taskList"] { list-style:none; padding-left:.4em; }
  [data-type="callout"] { background:rgba(127,127,127,.08); border-radius:10px; padding:12px 16px; margin:1em 0; }
  [data-type="file"] { display:inline-flex; gap:8px; align-items:center; border:1px solid rgba(127,127,127,.3); border-radius:8px; padding:6px 10px; margin:4px 0; font-size:.9em; }
  mark { background: var(--hl, #fde68a); color: inherit; }
</style></head><body>${bodyHtml}</body></html>`;
}

function escapeAttr(s) { return String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
