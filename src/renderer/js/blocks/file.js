/**
 * File card — attachments from disk or dropped onto the page.
 * The actual bytes live in userData/assets; notes store only the filename.
 */
import { formatBytes, escapeHtml } from '../lib/utils.js';

const KIND_ICON = {
  image: '🖼', video: '🎞', audio: '🎵', pdf: '📕', zip: '🗜', code: '⌨', text: '📄', doc: '📃', sheet: '📊', slide: '📽', font: '🔤', other: '📎'
};

export function fileKind(ext = '') {
  const e = String(ext).toLowerCase();
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif', 'bmp', 'ico'].includes(e)) return 'image';
  if (['mp4', 'webm', 'mov', 'mkv', 'avi'].includes(e)) return 'video';
  if (['mp3', 'wav', 'ogg', 'm4a', 'flac', 'opus'].includes(e)) return 'audio';
  if (e === 'pdf') return 'pdf';
  if (['zip', 'rar', '7z', 'tar', 'gz', 'bz2'].includes(e)) return 'zip';
  if (['js', 'ts', 'jsx', 'tsx', 'py', 'rb', 'go', 'rs', 'c', 'cpp', 'h', 'cs', 'java', 'kt', 'swift', 'php', 'lua', 'sh', 'sql', 'json', 'html', 'css', 'scss', 'yaml', 'yml', 'toml', 'xml'].includes(e)) return 'code';
  if (['txt', 'md', 'rtf', 'log'].includes(e)) return 'text';
  if (['doc', 'docx', 'odt'].includes(e)) return 'doc';
  if (['xls', 'xlsx', 'csv', 'ods'].includes(e)) return 'sheet';
  if (['ppt', 'pptx', 'odp'].includes(e)) return 'slide';
  if (['ttf', 'otf', 'woff', 'woff2'].includes(e)) return 'font';
  return 'other';
}

export function renderFileCard(attrs, storage) {
  const dom = document.createElement('div');
  dom.className = 'nf-filecard';
  dom.dataset.kind = fileKind(attrs.ext);
  const size = attrs.size ? formatBytes(attrs.size) : '';
  dom.innerHTML = `
    <div class="nf-filecard-icon">${KIND_ICON[fileKind(attrs.ext)] || '📎'}</div>
    <div class="nf-filecard-body">
      <div class="nf-filecard-name">${escapeHtml(attrs.name || 'файл')}</div>
      <div class="nf-filecard-meta">${escapeHtml((attrs.ext || '').toUpperCase())}${size ? ' · ' + size : ''}</div>
    </div>
    <div class="nf-filecard-actions">
      <button class="icon-btn sm" data-act="open" title="Открыть">↗</button>
      <button class="icon-btn sm" data-act="reveal" title="Показать в папке">📁</button>
      <button class="icon-btn sm" data-act="copy" title="Скопировать файл в буфер">⧉</button>
    </div>`;

  dom.querySelector('[data-act="open"]').addEventListener('click', async (e) => {
    e.stopPropagation();
    if (!window.notfort) return;
    const p = await window.notfort.assets.path(attrs.src);
    if (p) window.notfort.shell.openPath(p);
  });
  dom.querySelector('[data-act="reveal"]').addEventListener('click', async (e) => {
    e.stopPropagation();
    if (!window.notfort) return;
    window.notfort.app.revealAsset(attrs.src);
  });
  dom.querySelector('[data-act="copy"]').addEventListener('click', async (e) => {
    e.stopPropagation();
    if (!window.notfort) return;
    const dataUrl = await window.notfort.assets.read(attrs.src);
    if (!dataUrl) return;
    if (fileKind(attrs.ext) === 'image') await window.notfort.clipboard.writeImage(dataUrl);
    else await window.notfort.clipboard.writeText(attrs.name || '');
    storage?.toast?.('Скопировано');
  });
  dom.addEventListener('dragover', (e) => { e.preventDefault(); dom.classList.add('drag-over'); });
  dom.addEventListener('dragleave', () => dom.classList.remove('drag-over'));
  dom.addEventListener('drop', (e) => e.preventDefault());
  return dom;
}

/** Save an OS-dropped File and insert the right block(s). */
export async function handleDroppedFile(editor, file, { at } = {}) {
  const nb = window.notfort;
  const name = file.name || 'файл';
  const ext = (name.match(/\.([a-z0-9]+)$/i) || [, ''])[1].toLowerCase();
  let saved = null;

  if (nb) {
    const filePath = nb.assets.pathForFile(file);
    if (filePath) saved = await nb.assets.saveFromPath(filePath);
    if (!saved) {
      const buf = await file.arrayBuffer();
      saved = await nb.assets.save(new Uint8Array(buf), ext || 'bin', name);
    }
  } else {
    // Web demo: inline as data URL.
    const dataUrl = await new Promise((res) => {
      const r = new FileReader();
      r.onload = () => res(r.result);
      r.readAsDataURL(file);
    });
    saved = { name: dataUrl, ext, size: file.size, dataUrl };
  }

  const kind = fileKind(ext);
  const chain = editor.chain().focus();
  if (at != null) chain.setTextSelection(at);

  if (kind === 'image') {
    chain.insertContent({ type: 'image', attrs: { src: nb ? `notfort-asset://${saved.name}` : saved.dataUrl, alt: name, title: name } }).run();
  } else if (kind === 'video' || kind === 'audio') {
    chain.insertContent({ type: 'media', attrs: { src: saved.name, kind, name } }).run();
  } else {
    chain.insertContent({ type: 'fileCard', attrs: { src: saved.name, name, size: saved.size || file.size, ext } }).run();
  }
  return saved;
}

/** Offer the native picker to attach any file. */
export async function pickAndInsertFile(editor, { imagesOnly = false } = {}) {
  const nb = window.notfort;
  if (!nb) return null;
  const paths = await nb.dialogs.openFile({
    title: imagesOnly ? 'Выбрать изображение' : 'Прикрепить файл',
    multi: !imagesOnly,
    filters: imagesOnly ? [{ name: 'Изображения', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif'] }] : undefined
  });
  if (!paths.length) return null;
  let lastSaved = null;
  for (const p of paths) {
    const saved = await nb.assets.saveFromPath(p);
    if (!saved) continue;
    const kind = fileKind(saved.ext);
    if (kind === 'image' && imagesOnly) {
      editor.chain().focus().insertContent({ type: 'image', attrs: { src: `notfort-asset://${saved.name}`, alt: p.split(/[\\/]/).pop(), title: saved.name } }).run();
    } else if (kind === 'image') {
      editor.chain().focus().insertContent({ type: 'image', attrs: { src: `notfort-asset://${saved.name}`, alt: pathName(p), title: saved.name } }).run();
    } else if (kind === 'video' || kind === 'audio') {
      editor.chain().focus().insertContent({ type: 'media', attrs: { src: saved.name, kind, name: pathName(p) } }).run();
    } else {
      editor.chain().focus().insertContent({ type: 'fileCard', attrs: { src: saved.name, name: pathName(p), size: saved.size, ext: saved.ext } }).run();
    }
    lastSaved = saved;
  }
  return lastSaved;
}

function pathName(p) { return String(p).split(/[\\/]/).pop(); }

/** Import an image from the clipboard into the editor. */
export async function insertClipboardImage(editor) {
  const nb = window.notfort;
  let blob = null;
  let name = 'вставка.png';
  if (nb) {
    try {
      const { clipboard } = window.navigator;
      const items = clipboard?.read ? await clipboard.read() : [];
      for (const item of items) {
        for (const type of item.types) {
          if (type.startsWith('image/')) {
            blob = await item.getType(type);
            name = `вставка.${type.split('/')[1]}`;
          }
        }
      }
    } catch {}
  }
  if (!blob) return false;
  const buf = await blob.arrayBuffer();
  const ext = name.split('.').pop();
  let saved;
  if (nb) saved = await nb.assets.save(new Uint8Array(buf), ext, name);
  else saved = { name: `data:image/${ext};base64,` + btoa(String.fromCharCode(...new Uint8Array(buf))) };
  const src = nb ? `notfort-asset://${saved.name}` : saved.name;
  editor.chain().focus().insertContent({ type: 'image', attrs: { src, alt: name } }).run();
  return true;
}
