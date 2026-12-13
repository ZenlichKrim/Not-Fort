/**
 * Backup / export / restore helpers used by menus and the settings panel.
 */
import { turndown, exportHtmlDocument } from '../lib/markdown.js';
import { encryptText, decryptText } from '../lib/crypto.js';
import { toast, promptDialog, confirmDialog, openDialog } from './dialogs.js';
import { slugify } from '../lib/utils.js';

export async function exportNote(note, editor, format = 'md') {
  const html = editor ? editor.getHTML() : '';
  const title = note.title || 'Заметка';
  if (format === 'md') {
    const md = `# ${title}\n\n${turndown(html)}`;
    return save('md', `${slugify(title)}.md`, md, [{ name: 'Markdown', extensions: ['md'] }]);
  }
  if (format === 'html') {
    const doc = exportHtmlDocument({ title, bodyHtml: html, theme: document.documentElement.dataset.theme });
    return save('html', `${slugify(title)}.html`, doc, [{ name: 'HTML', extensions: ['html'] }]);
  }
  if (format === 'txt') {
    const text = editor ? editor.getText() : '';
    return save('txt', `${slugify(title)}.txt`, `${title}\n\n${text}`, [{ name: 'Текст', extensions: ['txt'] }]);
  }
  if (format === 'pdf') {
    if (window.notfort) {
      const doc = exportHtmlDocument({ title, bodyHtml: html, theme: 'light' });
      await window.notfort.print({ html: doc, title });
      toast('PDF сохранён в Загрузки');
      return true;
    }
    window.print();
    return true;
  }
  if (format === 'notfort') {
    return save('json', `${slugify(title)}.notfort.json`, JSON.stringify(note, null, 2), [{ name: 'Not-Fort', extensions: ['json'] }]);
  }
  return false;
}

async function save(ext, name, data, filters) {
  if (window.notfort) {
    const res = await window.notfort.dialogs.saveFile({ defaultName: name, filters, data });
    if (res.saved) toast('Сохранено');
    return res.saved;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type: 'text/plain' }));
  a.download = name;
  a.click();
  toast('Скачано');
  return true;
}

/** Full JSON backup of all notes + workspace. */
export async function backupAll(store) {
  const bundle = { app: 'Not-Fort', version: 1, createdAt: Date.now(), notes: [], folders: store.folders, templates: store.templates };
  for (const meta of store.notes) {
    const full = await store.read(meta.id);
    if (full) bundle.notes.push(full);
  }
  const name = `notfort-backup-${new Date().toISOString().slice(0, 10)}.json`;
  return save('json', name, JSON.stringify(bundle), [{ name: 'Not-Fort backup', extensions: ['json'] }]);
}

/** Encrypted backup for safekeeping. */
export async function encryptedBackup(store) {
  const bundle = { app: 'Not-Fort', version: 1, createdAt: Date.now(), notes: [], folders: store.folders };
  for (const meta of store.notes) {
    const full = await store.read(meta.id);
    if (full) bundle.notes.push(full);
  }
  const pw = await promptDialog({ title: 'Пароль для резервной копии', placeholder: 'Пароль', okLabel: 'Зашифровать', hint: 'Без пароля копию не восстановить. Сохраните его в надёжном месте.' });
  if (!pw) return false;
  const payload = await encryptText(JSON.stringify(bundle), pw);
  const name = `notfort-encrypted-${new Date().toISOString().slice(0, 10)}.json`;
  const saved = await save('json', name, JSON.stringify({ kind: 'notfort-encrypted', ...payload }, null, 0), [{ name: 'Зашифрованная копия', extensions: ['json'] }]);
  return saved;
}

export async function openImport(store, { onImported } = {}) {
  return openDialog({
    title: 'Импорт',
    className: 'import-dialog',
    body: `
      <div class="import-grid">
        <button class="import-card" data-k="md"><b>Markdown</b><span>.md, .markdown, .txt</span></button>
        <button class="import-card" data-k="html"><b>HTML</b><span>.html — из Word, Notion, Evernote</span></button>
        <button class="import-card" data-k="text"><b>Простой текст</b><span>.txt — по абзацам</span></button>
        <button class="import-card" data-k="backup"><b>Резервная копия</b><span>JSON из Not-Fort</span></button>
      </div>
      <div class="import-hint">Файлы никуда не загружаются — разбор происходит локально.</div>`,
    onMount(modal, api) {
      modal.querySelectorAll('.import-card').forEach(card => card.addEventListener('click', async () => {
        api.close(null);
        await importFile(store, card.dataset.k, onImported);
      }));
    }
  });
}

async function importFile(store, kind, onImported) {
  if (!window.notfort) { toast('Импорт файлов доступен в приложении'); return; }
  const filters = kind === 'backup'
    ? [{ name: 'Not-Fort backup', extensions: ['json'] }]
    : kind === 'md' ? [{ name: 'Markdown', extensions: ['md', 'markdown', 'txt'] }]
    : kind === 'html' ? [{ name: 'HTML', extensions: ['html', 'htm'] }]
    : [{ name: 'Текст', extensions: ['txt'] }];
  const paths = await window.notfort.dialogs.openFile({ title: 'Выберите файл для импорта', filters, multi: kind === 'md' || kind === 'html' || kind === 'text' });
  if (!paths.length) return;
  for (const p of paths) {
    const name = p.split(/[\\/]/).pop();
    const text = await readLocalFile(p);
    if (kind === 'backup') {
      let bundle;
      try { bundle = JSON.parse(text); } catch { toast('Не удалось прочитать файл'); continue; }
      if (bundle.kind === 'notfort-encrypted') {
        const pw = await promptDialog({ title: 'Пароль копии', placeholder: 'Пароль' });
        if (!pw) continue;
        try {
          const plain = await decryptText(bundle, pw);
          bundle = JSON.parse(plain);
        } catch {
          toast('Неверный пароль или повреждённая копия', { kind: 'danger' });
          continue;
        }
      }
      if (!bundle.notes) { toast('Это не резервная копия Not-Fort'); continue; }
      const ok = await confirmDialog({ title: 'Восстановить копию?', message: `В копии ${bundle.notes.length} заметок. Они добавятся к текущим.`, okLabel: 'Восстановить' });
      if (!ok) continue;
      if (bundle.folders?.length) { store.folders = mergeFolders(store.folders, bundle.folders); await store.saveFolders(); }
      for (const note of bundle.notes) {
        const fresh = { ...note };
        fresh.id = undefined;
        const created = await store.create({ kind: note.kind || 'note', folderId: note.folderId || 'inbox', title: note.title || name });
        note.id = created.id;
        await store.write({ ...note, id: created.id });
      }
      toast(`Импортировано ${bundle.notes.length} заметок`);
      onImported?.();
      continue;
    }
    let noteContent;
    if (kind === 'md') {
      const { mdToHtml } = await import('../lib/markdown.js');
      noteContent = htmlJsonFromHtml(mdToHtml(text));
    } else if (kind === 'html') {
      noteContent = htmlJsonFromHtml(extractBody(text));
    } else {
      noteContent = textToDoc(text);
    }
    const title = name.replace(/\.[^.]+$/, '');
    const created = await store.create({ kind: 'note', folderId: 'inbox', title, emoji: '📄' });
    await store.write({ ...created, content: noteContent, preview: text.slice(0, 140) });
    toast(`Импортировано: ${title}`);
    onImported?.();
  }
}

async function readLocalFile(filePath) {
  // Electron: read through the sandboxed bridge. Web demo: fetch same-origin path.
  try {
    if (window.notfort?.dialogs?.readFile) {
      const res = await window.notfort.dialogs.readFile({ path: filePath });
      return res?.data || '';
    }
    const url = 'file://' + encodeURI(filePath);
    const res = await fetch(url);
    return await res.text();
  } catch {
    return '';
  }
}

function mergeFolders(existing, incoming) {
  const byId = new Map(existing.map(f => [f.id, f]));
  for (const f of incoming) if (!byId.has(f.id)) byId.set(f.id, f);
  return [...byId.values()];
}

function extractBody(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const body = doc.body || doc.documentElement;
  body.querySelectorAll('script,style,noscript').forEach(n => n.remove());
  return body.innerHTML;
}

/** Convert HTML into Tiptap-compatible JSON via the browser DOM. */
function htmlJsonFromHtml(html) {
  const host = document.createElement('div');
  host.innerHTML = html;
  const paragraphs = [];
  const pushBlocks = (el) => {
    for (const child of [...el.childNodes]) {
      if (child.nodeType === Node.TEXT_NODE) {
        const t = child.textContent.trim();
        if (t) paragraphs.push({ type: 'paragraph', content: [{ type: 'text', text: t }] });
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const tag = child.tagName.toLowerCase();
      if (/^h[1-6]$/.test(tag)) {
        paragraphs.push({ type: 'heading', attrs: { level: Math.min(3, Number(tag[1])) }, content: inline(child) });
      } else if (tag === 'p' || tag === 'div') {
        const inlineContent = inline(child);
        if (inlineContent.length) paragraphs.push({ type: 'paragraph', content: inlineContent });
      } else if (tag === 'ul' || tag === 'ol') {
        const items = [...child.querySelectorAll(':scope > li')].map(li => ({
          type: 'listItem', content: [pFromInline(inline(li))]
        }));
        paragraphs.push({ type: tag === 'ul' ? 'bulletList' : 'orderedList', content: items });
      } else if (tag === 'blockquote') {
        paragraphs.push({ type: 'blockquote', content: [pFromInline(inline(child))] });
      } else if (tag === 'pre') {
        paragraphs.push({ type: 'codeBlock', attrs: { language: 'plaintext' }, content: [{ type: 'text', text: child.textContent }] });
      } else if (tag === 'table') {
        const rows = [...child.querySelectorAll('tr')].map(tr => ({
          type: 'tableRow',
          content: [...tr.children].map(td => ({
            type: td.tagName === 'TH' ? 'tableHeader' : 'tableCell',
            content: [pFromInline(inline(td))]
          }))
        }));
        if (rows.length) paragraphs.push({ type: 'table', content: rows });
      } else if (tag === 'img') {
        paragraphs.push({ type: 'image', attrs: { src: child.getAttribute('src'), alt: child.getAttribute('alt') || '' } });
      } else if (tag === 'hr') {
        paragraphs.push({ type: 'horizontalRule' });
      } else {
        pushBlocks(child);
      }
    }
  };
  pushBlocks(host);
  if (!paragraphs.length) paragraphs.push({ type: 'paragraph' });
  return { type: 'doc', content: paragraphs };
}

function pFromInline(content) {
  return { type: 'paragraph', content };
}

function inline(el) {
  const out = [];
  const walk = (node, marks = []) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === Node.TEXT_NODE) {
        const text = child.textContent;
        if (text) out.push({ type: 'text', text, marks });
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const tag = child.tagName.toLowerCase();
      const next = [...marks];
      if (tag === 'b' || tag === 'strong') next.push({ type: 'bold' });
      if (tag === 'i' || tag === 'em') next.push({ type: 'italic' });
      if (tag === 'u') next.push({ type: 'underline' });
      if (tag === 's' || tag === 'del' || tag === 'strike') next.push({ type: 'strike' });
      if (tag === 'code') next.push({ type: 'code' });
      if (tag === 'mark') next.push({ type: 'highlight', attrs: { color: '#fde68a' } });
      if (tag === 'a' && child.getAttribute('href')) next.push({ type: 'link', attrs: { href: child.getAttribute('href') } });
      if (tag === 'br') { out.push({ type: 'hardBreak' }); continue; }
      walk(child, next);
    }
  };
  walk(el);
  if (!out.length) out.push({ type: 'text', text: '' });
  return out;
}

function textToDoc(text) {
  const blocks = String(text).split(/\n{2,}/).map(b => b.trim()).filter(Boolean);
  return {
    type: 'doc',
    content: blocks.length
      ? blocks.map(b => ({ type: 'paragraph', content: [{ type: 'text', text: b }] }))
      : [{ type: 'paragraph' }]
  };
}

/** Export everything as a folder-ish bundle (single JSON for zip-less simplicity). */
export async function exportAllMarkdown(store) {
  const files = [];
  for (const meta of store.notes) {
    const note = await store.read(meta.id);
    if (!note) continue;
    if (note.kind === 'board') {
      files.push({ name: `${slugify(note.title)}.board.json`, data: JSON.stringify(note.board || {}, null, 2) });
    } else {
      files.push({ name: `${slugify(note.title)}.md`, data: `# ${note.title || 'Заметка'}\n\n${turndown(htmlFromJson(note.content || { type: 'doc', content: [] }))}` });
    }
  }
  if (window.notfort) {
    // Save a manifest next to the exported files as a single .zip-less JSON package.
    return save('json', `notfort-export-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify({ app: 'Not-Fort', kind: 'markdown-bundle', files }, null, 2),
      [{ name: 'Экспорт', extensions: ['json'] }]);
  }
}

function htmlFromJson(json) {
  // Convert Tiptap JSON to HTML for markdown export via the editor renderer when available.
  const host = document.createElement('div');
  const walk = (node) => {
    if (!node) return;
    if (node.type === 'text') {
      const el = document.createElement('span');
      el.textContent = node.text || '';
      for (const m of node.marks || []) {
        const wrap = document.createElement({ bold: 'b', italic: 'i', underline: 'u', strike: 's', code: 'code', highlight: 'mark', link: 'a' }[m.type] || 'span');
        if (m.type === 'link') wrap.href = m.attrs?.href || '';
        while (el.firstChild) wrap.appendChild(el.firstChild);
        el.appendChild(wrap);
      }
      host.appendChild(el);
      return;
    }
    const tags = { paragraph: 'p', heading: 'h' + (node.attrs?.level || 1), bulletList: 'ul', orderedList: 'ol', listItem: 'li', blockquote: 'blockquote', codeBlock: 'pre', horizontalRule: 'hr', table: 'table', tableRow: 'tr', tableCell: 'td', tableHeader: 'th', image: 'img' };
    const tag = tags[node.type];
    if (!tag) { (node.content || []).forEach(walk); return; }
    const el = document.createElement(tag);
    if (node.type === 'codeBlock') el.textContent = (node.content || []).map(c => c.text || '').join('');
    else if (node.type === 'image') { el.src = node.attrs?.src || ''; host.appendChild(el); return; }
    else (node.content || []).forEach(c => walkInto(el, c));
    host.appendChild(el);
  };
  const walkInto = (parent, node) => {
    if (node.type === 'text') {
      const t = document.createTextNode(node.text || '');
      let wrapped = t;
      for (const m of node.marks || []) {
        const wrap = document.createElement({ bold: 'b', italic: 'i', underline: 'u', strike: 's', code: 'code', highlight: 'mark', link: 'a' }[m.type] || 'span');
        if (m.type === 'link') wrap.href = m.attrs?.href || '';
        wrap.appendChild(wrapped);
        wrapped = wrap;
      }
      parent.appendChild(wrapped);
      return;
    }
    const tags2 = { paragraph: 'p', heading: 'h' + (node.attrs?.level || 1), bulletList: 'ul', orderedList: 'ol', listItem: 'li', blockquote: 'blockquote', horizontalRule: 'hr', table: 'table', tableRow: 'tr', tableCell: 'td', tableHeader: 'th' };
    const tag2 = tags2[node.type];
    if (!tag2) { (node.content || []).forEach(c => walkInto(parent, c)); return; }
    const el = document.createElement(tag2);
    (node.content || []).forEach(c => walkInto(el, c));
    parent.appendChild(el);
  };
  (json.content || []).forEach(walk);
  return host.innerHTML;
}
