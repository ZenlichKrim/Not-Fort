/**
 * Right-side inspector: document outline, backlinks, note info.
 */
import { noteStats, checklistStats } from '../blocks/stats.js';
import { formatDate, escapeHtml } from '../lib/utils.js';

export function mountInspector({ editor, store, getNote, onOpenNote }) {
  const outlineEl = document.getElementById('insp-outline');
  const linksEl = document.getElementById('insp-links');
  const infoEl = document.getElementById('insp-info');
  const tabs = document.getElementById('insp-tabs');
  let activeTab = 'outline';
  let currentNote = null;

  const showTab = (name) => {
    activeTab = name;
    tabs.querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
    for (const [id, el] of [['outline', outlineEl], ['links', linksEl], ['info', infoEl]]) {
      el.classList.toggle('hidden', id !== name);
    }
    refresh();
  };
  tabs.querySelectorAll('button').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));

  function headings() {
    const list = [];
    if (!editor) return list;
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'heading' && node.textContent) {
        list.push({ level: node.attrs.level, text: node.textContent, pos });
      }
    });
    return list;
  }

  function refresh() {
    if (!editor || !currentNote) return;
    if (activeTab === 'outline') renderOutline();
    if (activeTab === 'links') renderLinks();
    if (activeTab === 'info') renderInfo();
  }

  function renderOutline() {
    const hs = headings();
    outlineEl.innerHTML = `
      <div class="insp-section-title">Структура</div>
      ${hs.length ? hs.map((h, i) => `
        <button class="insp-outline-row l${h.level}" data-pos="${h.pos}">
          <span class="oor-dot"></span><span class="oor-text">${escapeHtml(h.text)}</span>
        </button>`).join('') : '<div class="insp-empty">Добавьте заголовки — они появятся здесь</div>'}
      <div class="insp-sep"></div>
      <div class="insp-section-title">Мини-карта</div>
      <canvas class="insp-minimap" width="220" height="120"></canvas>`;
    outlineEl.querySelectorAll('.insp-outline-row').forEach(btn => btn.addEventListener('click', () => {
      const pos = Number(btn.dataset.pos);
      editor.chain().focus().setTextSelection(pos + 1).run();
      editor.view.dom.querySelector(`.ProseMirror-yjs-cursor`)?.scrollIntoView?.();
      const dom = editor.view.nodeDOM(pos);
      dom?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }));
    drawMinimap();
  }

  function drawMinimap() {
    const canvas = outlineEl.querySelector('.insp-minimap');
    if (!canvas) return;
    const ctx = canvas.getContext && canvas.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = 220 * dpr; canvas.height = 120 * dpr;
    ctx.scale(dpr, dpr);
    const dark = document.documentElement.dataset.theme === 'dark';
    ctx.fillStyle = dark ? '#15171a' : '#f4f4f6';
    ctx.fillRect(0, 0, 220, 120);
    const blocks = [];
    editor.state.doc.forEach((node) => blocks.push(node));
    const total = Math.max(1, blocks.length);
    const rowH = Math.min(6, 110 / total);
    blocks.forEach((node, i) => {
      const y = 5 + i * rowH;
      let w = 30;
      let color = dark ? 'rgba(255,255,255,.25)' : 'rgba(20,20,40,.22)';
      if (node.type.name === 'heading') { w = 160 - node.attrs.level * 25; color = dark ? 'rgba(255,255,255,.7)' : 'rgba(20,20,40,.65)'; }
      if (node.type.name === 'draw' || node.type.name === 'image' || node.type.name === 'boardEmbed') { color = dark ? 'rgba(120,160,255,.55)' : 'rgba(47,111,224,.45)'; w = 120; }
      if (node.type.name === 'codeBlock') { color = dark ? 'rgba(160,230,190,.5)' : 'rgba(43,158,106,.4)'; w = 110; }
      if (node.type.name === 'taskList') { color = dark ? 'rgba(255,220,140,.5)' : 'rgba(224,170,30,.4)'; w = 90; }
      ctx.fillStyle = color;
      ctx.fillRect(10, y, w, Math.max(2, rowH - 1.6));
    });
    // viewport marker
    const scroll = document.getElementById('editor-scroll');
    if (scroll) {
      const ratio = scroll.scrollTop / Math.max(1, scroll.scrollHeight);
      ctx.strokeStyle = dark ? 'rgba(120,160,255,.8)' : 'rgba(47,111,224,.8)';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(1, 2 + ratio * 116, 218, 10);
    }
  }

  function renderLinks() {
    const note = currentNote;
    const backlinks = store ? store.backlinksFor({ ...note, preview: notePreview(note) }) : [];
    const outgoing = [];
    if (editor) {
      editor.state.doc.descendants((node) => {
        if (node.type.name === 'wikiLink') outgoing.push(node.attrs.title);
      });
    }
    const uniq = [...new Set(outgoing)];
    linksEl.innerHTML = `
      <div class="insp-section-title">Ссылается на</div>
      ${uniq.length ? uniq.map(t => {
        const target = store?.resolveWiki(t);
        return `<button class="insp-link-row ${target ? '' : 'missing'}" data-title="${encodeURIComponent(t)}" ${target ? `data-id="${target.id}"` : ''}>
          <span class="ilr-emoji">${target ? (target.emoji || '📝') : '＋'}</span>
          <span class="ilr-title">${escapeHtml(t)}</span>
          ${target ? '' : '<span class="ilr-hint">нет</span>'}
        </button>`;
      }).join('') : '<div class="insp-empty">Вставьте [[ссылку]] на другую заметку</div>'}
      <div class="insp-sep"></div>
      <div class="insp-section-title">Ссылаются сюда</div>
      ${backlinks.length ? backlinks.map(b => `
        <button class="insp-link-row" data-id="${b.id}">
          <span class="ilr-emoji">${b.emoji || '📝'}</span>
          <span class="ilr-title">${escapeHtml(b.title || 'Без названия')}</span>
        </button>`).join('') : '<div class="insp-empty">Пока никто не ссылается</div>'}
    `;
    linksEl.querySelectorAll('.insp-link-row[data-id]').forEach(btn => btn.addEventListener('click', () => onOpenNote?.(btn.dataset.id)));
    linksEl.querySelectorAll('.insp-link-row.missing').forEach(btn => btn.addEventListener('click', () => onOpenNote?.(null, decodeURIComponent(btn.dataset.title))));
  }

  function notePreview(note) {
    if (!editor) return '';
    let out = '';
    editor.state.doc.descendants((node) => {
      if (node.type.name === 'wikiLink') out += `[[${node.attrs.title}]] `;
    });
    return out || note.preview || '';
  }

  function renderInfo() {
    const note = currentNote;
    const text = editor ? editor.getText() : '';
    const stats = noteStats(text);
    const checks = editor ? checklistStats(editor.getJSON()) : { done: 0, total: 0 };
    const pct = checks.total ? Math.round((checks.done / checks.total) * 100) : 0;
    const div = (label, value) => `<div class="insp-info-row"><span>${label}</span><b>${value}</b></div>`;
    infoEl.innerHTML = `
      <div class="insp-section-title">Заметка</div>
      ${div('Создана', formatDate(note.createdAt, { full: true }))}
      ${div('Изменена', formatDate(note.updatedAt, { full: true }))}
      ${div('Папка', folderName(note.folderId))}
      <div class="insp-sep"></div>
      <div class="insp-section-title">Статистика</div>
      ${div('Слов', stats.words)}
      ${div('Символов', stats.chars)}
      ${div('Чтение', stats.readLabel)}
      ${div('Набор', stats.typingLabel)}
      ${div('Абзацев', stats.paragraphs)}
      ${checks.total ? `
        <div class="insp-progress">
          <div class="ip-label"><span>Задачи</span><b>${checks.done}/${checks.total}</b></div>
          <div class="ip-bar"><i style="width:${pct}%"></i></div>
        </div>` : ''}
      <div class="insp-sep"></div>
      <div class="insp-section-title">Теги</div>
      <div class="insp-tags">
        ${(note.tags || []).map(t => `<button class="tag-pill" data-tag="${escapeHtml(t)}">#${escapeHtml(t)}</button>`).join('')}
        <button class="tag-pill add" data-tag-add="1">+ тег</button>
      </div>
    `;
    infoEl.querySelector('[data-tag-add]')?.addEventListener('click', () => {
      const tag = prompt('Новый тег');
      if (tag) {
        store?.noteTagAdd?.(note.id, tag.trim());
        refresh();
      }
    });
    infoEl.querySelectorAll('[data-tag]').forEach(b => b.addEventListener('click', () => {
      document.dispatchEvent(new CustomEvent('nf:filter-tag', { detail: b.dataset.tag }));
    }));
  }

  function folderName(id) {
    const f = store?.folderById(id);
    return escapeHtml(f ? f.name : 'Входящие');
  }

  return {
    setNote(note) { currentNote = note; refresh(); },
    refresh,
    showTab,
    redrawMinimap: () => { if (activeTab === 'outline') drawMinimap(); }
  };
}
