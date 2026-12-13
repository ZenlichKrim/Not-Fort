/**
 * Tiny vanilla dialog system: prompt, confirm, menu, picker.
 * Keeps Not-Fort dependency-free and calm.
 */
import { escapeHtml } from '../lib/utils.js';
import { icon } from '../icons.js';

let openCount = 0;

function overlayRoot() {
  return document.getElementById('overlay-root');
}

/** Generic modal frame; resolves with the dialog value or null. */
export function openDialog({ title = '', body = '', footer = '', className = '', onMount, closable = true } = {}) {
  return new Promise((resolve) => {
    const root = overlayRoot();
    const backdrop = document.createElement('div');
    backdrop.className = 'nf-overlay';
    const modal = document.createElement('div');
    modal.className = 'nf-dialog ' + className;
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.innerHTML = `
      <div class="nf-dialog-head">
        <div class="nf-dialog-title">${escapeHtml(title)}</div>
        <button class="icon-btn nf-dialog-close" title="Закрыть (Esc)">${icon('x', 16)}</button>
      </div>
      <div class="nf-dialog-body">${body}</div>
      ${footer ? `<div class="nf-dialog-foot">${footer}</div>` : ''}
    `;
    backdrop.appendChild(modal);
    root.appendChild(backdrop);
    openCount++;
    document.body.classList.add('dialog-open');

    let closed = false;
    const api = {
      el: modal,
      close(value = null) {
        if (closed) return;
        closed = true;
        openCount = Math.max(0, openCount - 1);
        if (!openCount) document.body.classList.remove('dialog-open');
        backdrop.classList.add('closing');
        setTimeout(() => backdrop.remove(), 120);
        document.removeEventListener('keydown', onKey, true);
        resolve(value);
      }
    };
    const onKey = (e) => {
      if (e.key === 'Escape' && closable) { e.preventDefault(); e.stopPropagation(); api.close(null); }
    };
    document.addEventListener('keydown', onKey, true);
    backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop && closable) api.close(null); });
    modal.querySelector('.nf-dialog-close').addEventListener('click', () => api.close(null));
    modal.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && modal.dataset.submitOnEnter !== 'false') {
        const target = e.target;
        if (target.tagName === 'TEXTAREA') return;
        const primary = modal.querySelector('.nf-primary');
        if (primary) { e.preventDefault(); primary.click(); }
      }
      e.stopPropagation();
    });
    requestAnimationFrame(() => modal.classList.add('shown'));
    onMount?.(modal, api);
    const firstInput = modal.querySelector('input, textarea, [contenteditable="true"]');
    if (firstInput) setTimeout(() => { firstInput.focus(); if (firstInput.select) firstInput.select(); }, 30);
    return api;
  });
}

/** Single-line prompt. */
export function promptDialog({ title = 'Введите значение', placeholder = '', value = '', okLabel = 'Готово', hint = '' } = {}) {
  return new Promise((resolve) => {
    let dlg;
    dlg = openDialog({
      title,
      body: `
        <label class="nf-field">
          <input class="nf-input nf-prompt-input" type="text" placeholder="${escapeHtml(placeholder)}" value="${escapeHtml(value)}" spellcheck="false">
        </label>
        ${hint ? `<div class="nf-hint">${escapeHtml(hint)}</div>` : ''}`,
      footer: `<button class="btn ghost nf-cancel">Отмена</button><button class="btn primary nf-primary">${escapeHtml(okLabel)}</button>`,
      onMount(modal, api) {
        const input = modal.querySelector('.nf-prompt-input');
        modal.querySelector('.nf-primary').addEventListener('click', () => api.close(input.value.trim() || null));
        modal.querySelector('.nf-cancel').addEventListener('click', () => api.close(null));
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') { e.preventDefault(); api.close(input.value.trim() || null); }
        });
      }
    }).then(resolve);
  });
}

/** Confirm dialog. */
export function confirmDialog({ title = 'Уверены?', message = '', okLabel = 'Да', cancelLabel = 'Отмена', danger = false } = {}) {
  return openDialog({
    title,
    body: `<div class="nf-confirm-text">${escapeHtml(message)}</div>`,
    footer: `<button class="btn ghost nf-cancel">${escapeHtml(cancelLabel)}</button><button class="btn ${danger ? 'danger' : 'primary'} nf-primary">${escapeHtml(okLabel)}</button>`,
    onMount(modal, api) {
      modal.querySelector('.nf-primary').addEventListener('click', () => api.close(true));
      modal.querySelector('.nf-cancel').addEventListener('click', () => api.close(false));
    }
  });
}

/** Context/more menu anchored to an element. */
export function openMenu(anchorRect, items, { align = 'end', width = 220 } = {}) {
  return new Promise((resolve) => {
    const root = overlayRoot();
    const backdrop = document.createElement('div');
    backdrop.className = 'nf-menu-backdrop';
    const menu = document.createElement('div');
    menu.className = 'nf-menu';
    menu.style.minWidth = width + 'px';
    menu.innerHTML = items.map((it, i) => {
      if (it.type === 'separator') return '<div class="nf-menu-sep"></div>';
      if (it.type === 'label') return `<div class="nf-menu-label">${escapeHtml(it.label)}</div>`;
      return `<button class="nf-menu-item ${it.danger ? 'danger' : ''}" data-i="${i}">
        ${it.icon ? icon(it.icon, 15) : '<span class="nf-menu-blank"></span>'}
        <span class="nf-menu-text">${escapeHtml(it.label)}</span>
        ${it.hint ? `<span class="nf-menu-hint">${escapeHtml(it.hint)}</span>` : ''}
      </button>`;
    }).join('');
    root.appendChild(backdrop);
    backdrop.appendChild(menu);

    const close = (val) => { backdrop.remove(); document.removeEventListener('keydown', onKey, true); resolve(val); };
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(null); } };
    document.addEventListener('keydown', onKey, true);
    backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) close(null); });
    menu.querySelectorAll('.nf-menu-item').forEach(btn => {
      btn.addEventListener('click', () => close(items[Number(btn.dataset.i)]));
    });
    const rect = anchorRect;
    const mw = menu.offsetWidth || width;
    const mh = menu.offsetHeight || 200;
    let left = align === 'end' ? rect.right - mw : rect.left;
    left = Math.max(8, Math.min(left, window.innerWidth - mw - 8));
    let top = rect.bottom + 6;
    if (top + mh > window.innerHeight - 8) top = Math.max(8, rect.top - mh - 6);
    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
    requestAnimationFrame(() => menu.classList.add('shown'));
  });
}

/** Icon/emoji picker. */
const EMOJI_SET = [
  '📝', '📌', '🧠', '💡', '🔥', '🌱', '🌊', '⛰️', '🌙', '☀️', '⭐', '✨',
  '🎯', '🧩', '🧪', '⚙️', '🛠️', '🧭', '🗺️', '📚', '📖', '🗒️', '📓', '📔',
  '🎨', '🖌️', '✏️', '🖊️', '📐', '📏', '🔬', '🔭', '💻', '🖥️', '🎮', '🕹️',
  '🎧', '🎵', '🎬', '📷', '📹', '🗂️', '📁', '📦', '🏗️', '🧱', '🔧', '🔩',
  '✅', '☑️', '📅', '⏰', '⌛', '🚀', '💎', '🏆', '🥇', '🏅', '❤️', '🧡',
  '💚', '💙', '💜', '🖤', '🤍', '🍀', '🌸', '🍃', '🌵', '🌻', '🍂', '❄️'
];

export function pickEmoji(current = '') {
  return new Promise((resolve) => {
    openDialog({
      title: 'Иконка заметки',
      className: 'emoji-dialog',
      body: `
        <div class="emoji-grid">${EMOJI_SET.map(e => `<button class="emoji-btn ${e === current ? 'sel' : ''}" data-e="${e}">${e}</button>`).join('')}</div>
        <div class="emoji-custom"><input class="nf-input" maxlength="4" placeholder="Свой символ" value="${escapeHtml(current)}"></div>`,
      footer: `<button class="btn ghost nf-cancel">Отмена</button><button class="btn ghost nf-clear">Убрать</button><button class="btn primary nf-primary">Выбрать</button>`,
      onMount(modal, api) {
        let picked = current;
        modal.querySelectorAll('.emoji-btn').forEach(b => b.addEventListener('click', () => {
          picked = b.dataset.e;
          modal.querySelectorAll('.emoji-btn').forEach(x => x.classList.toggle('sel', x === b));
        }));
        const custom = modal.querySelector('.emoji-custom input');
        custom.addEventListener('input', () => { picked = custom.value; });
        modal.querySelector('.nf-primary').addEventListener('click', () => api.close(picked || '📝'));
        modal.querySelector('.nf-clear').addEventListener('click', () => api.close(''));
        modal.querySelector('.nf-cancel').addEventListener('click', () => api.close(null));
      }
    }).then(resolve);
  });
}

/**
 * Command palette (палитра команд) — global actions.
 */
export function commandPalette(commands, { placeholder = 'Команда или действие…' } = {}) {
  return new Promise((resolve) => {
    let filtered = commands;
    let index = 0;
    const dlg = openDialog({
      title: 'Палитра команд',
      className: 'palette-dialog',
      body: `
        <input class="nf-input palette-input" placeholder="${escapeHtml(placeholder)}" spellcheck="false">
        <div class="palette-list"></div>
        <div class="palette-foot"><span class="kbd">↑↓</span> навигация <span class="kbd">↵</span> выполнить <span class="kbd">esc</span> закрыть</div>`,
      onMount(modal, api) {
        const input = modal.querySelector('.palette-input');
        const list = modal.querySelector('.palette-list');
        const render = () => {
          list.innerHTML = filtered.map((c, i) => `
            <button class="palette-item ${i === index ? 'sel' : ''}" data-i="${i}">
              ${c.icon ? `<span class="pi-ic">${icon(c.icon, 16)}</span>` : '<span class="pi-ic"></span>'}
              <span class="pi-label">${escapeHtml(c.label)}</span>
              ${c.hint ? `<span class="pi-hint">${escapeHtml(c.hint)}</span>` : ''}
            </button>`).join('') || '<div class="palette-empty">Ничего не найдено</div>';
          list.querySelectorAll('.palette-item').forEach(b => b.addEventListener('click', () => {
            api.close(filtered[Number(b.dataset.i)]);
            resolve(filtered[Number(b.dataset.i)]);
          }));
        };
        const filterList = () => {
          const q = input.value.toLowerCase().trim();
          filtered = !q ? commands : commands.filter(c => (c.label + ' ' + (c.keywords || '')).toLowerCase().includes(q));
          index = 0;
          render();
        };
        input.addEventListener('input', filterList);
        input.addEventListener('keydown', (e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); index = Math.min(filtered.length - 1, index + 1); render(); list.querySelector('.sel')?.scrollIntoView({ block: 'nearest' }); }
          if (e.key === 'ArrowUp') { e.preventDefault(); index = Math.max(0, index - 1); render(); list.querySelector('.sel')?.scrollIntoView({ block: 'nearest' }); }
          if (e.key === 'Enter' && filtered[index]) {
            e.preventDefault();
            const chosen = filtered[index];
            api.close(chosen);
            resolve(chosen);
          }
        });
        render();
      }
    });
    dlg.then((val) => { if (val === undefined || val === null) resolve(null); });
  });
}

/** Toast — small, non-blocking confirmation. */
export function toast(message, { kind = 'info', ms = 2200, action } = {}) {
  let host = document.getElementById('status-toast');
  if (!host) { host = document.createElement('div'); host.id = 'status-toast'; document.body.appendChild(host); }
  host.classList.remove('hidden');
  host.innerHTML = `<span class="toast-msg">${escapeHtml(message)}</span>${action ? `<button class="toast-action">${escapeHtml(action.label)}</button>` : ''}`;
  host.dataset.kind = kind;
  host.classList.add('shown');
  if (action) host.querySelector('.toast-action').addEventListener('click', () => { action.run(); hideToast(); });
  clearTimeout(toast._t);
  toast._t = setTimeout(hideToast, ms);
}

export function hideToast() {
  const host = document.getElementById('status-toast');
  if (!host) return;
  host.classList.remove('shown');
}
