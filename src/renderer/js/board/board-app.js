/**
 * Not-Fort board engine — a hand-rolled infinite canvas (no 3rd-party deps).
 * Excalidraw-shaped scene model so files are portable JSON:
 *   { version, elements: [...], files: { id: dataURL }, view: {x,y,zoom,grid} }
 *
 * Elements: rectangle, ellipse, diamond, arrow, line, freedraw, text,
 * image, frame, card (sticky notes), mind (mind-map node), link
 */
import { uid, clamp, escapeHtml, debounce } from '../lib/utils.js';
import { confirmDialog, toast } from '../ui/dialogs.js';

const KIND_ORDER = ['frame', 'card', 'mind', 'text', 'rectangle', 'ellipse', 'diamond', 'arrow', 'line', 'freedraw', 'image'];

export function mountBoardApp(host, {
  store,
  settings,
  embedBoardId = null,
  title = 'Доска',
  height = 560,
  compact = false,
  onCreateBoard
} = {}) {
  const state = {
    board: null,          // { elements, files, view }
    boardNote: null,      // store note object when standalone
    selected: new Set(),
    tool: 'select',
    view: { x: 0, y: 0, zoom: 1, grid: true },
    clipboard: [],
    history: [],
    future: [],
    dirty: false,
    spaceDown: false,
    dpr: Math.min(2, window.devicePixelRatio || 1),
    editingId: null
  };

  host.innerHTML = '';
  host.classList.add('nf-boardapp');
  host.innerHTML = `
    <div class="board-toolbar">
      <div class="bt-group">
        <button class="bt-btn active" data-tool="select" title="Выбор (V)">${svgIcon('pointer')}</button>
        <button class="bt-btn" data-tool="hand" title="Рука (H или пробел)">${svgIcon('hand')}</button>
      </div>
      <div class="bt-sep"></div>
      <div class="bt-group">
        <button class="bt-btn" data-tool="card" title="Стикер (S)">${svgIcon('sticky')}</button>
        <button class="bt-btn" data-tool="frame" title="Рамка (F)">${svgIcon('frame')}</button>
        <button class="bt-btn" data-tool="text" title="Текст (T)">${svgIcon('type')}</button>
        <button class="bt-btn" data-tool="rectangle" title="Прямоугольник (R)">${svgIcon('square')}</button>
        <button class="bt-btn" data-tool="ellipse" title="Овал (O)">${svgIcon('circle')}</button>
        <button class="bt-btn" data-tool="diamond" title="Ромб (D)">${svgIcon('diamond')}</button>
        <button class="bt-btn" data-tool="arrow" title="Стрелка (A)">${svgIcon('arrow')}</button>
        <button class="bt-btn" data-tool="line" title="Линия (L)">${svgIcon('line')}</button>
        <button class="bt-btn" data-tool="freedraw" title="Карандаш (P)">${svgIcon('pen')}</button>
        <button class="bt-btn" data-tool="mind" title="Мысль (M)">${svgIcon('network')}</button>
        <button class="bt-btn" data-tool="image" title="Картинка (I)">${svgIcon('image')}</button>
      </div>
      <div class="bt-sep"></div>
      <div class="bt-group">
        <button class="bt-btn" data-act="undo" title="Отменить (Ctrl+Z)">${svgIcon('undo')}</button>
        <button class="bt-btn" data-act="redo" title="Повторить (Ctrl+Shift+Z)">${svgIcon('redo')}</button>
        <button class="bt-btn" data-act="zoom-out" title="Уменьшить">${svgIcon('zoom-out')}</button>
        <button class="bt-zoom-label" data-act="zoom-fit" title="По размеру">100%</button>
        <button class="bt-btn" data-act="zoom-in" title="Увеличить">${svgIcon('zoom-in')}</button>
        <button class="bt-btn" data-act="grid" title="Сетка">${svgIcon('grid')}</button>
      </div>
      <div class="bt-gap"></div>
      <div class="bt-group">
        <button class="bt-btn" data-act="export-png" title="Экспорт PNG">${svgIcon('image-down')}</button>
        <button class="bt-btn" data-act="export-svg" title="Экспорт SVG">${svgIcon('vector')}</button>
        <button class="bt-btn" data-act="export-json" title="Экспорт .json">${svgIcon('download')}</button>
        <button class="bt-btn" data-act="help" title="Горячие клавиши">?</button>
      </div>
    </div>
    <div class="board-stage">
      <svg class="board-svg" xmlns="http://www.w3.org/2000/svg"></svg>
      <canvas class="board-bg"></canvas>
      <div class="board-live" aria-live="polite"></div>
      <div class="board-hint">Колёсико — зум · пробел/средняя кнопка — пан · двойной клик — текст</div>
    </div>
    <div class="board-props"></div>
  `;

  const toolbar = host.querySelector('.board-toolbar');
  const stage = host.querySelector('.board-stage');
  const svg = host.querySelector('.board-svg');
  const bg = host.querySelector('.board-bg');
  const live = host.querySelector('.board-live');
  const propsBar = host.querySelector('.board-props');
  stage.style.height = (height || 560) + 'px';

  if (compact) host.classList.add('compact');

  // ---------- loading ----------
  async function load() {
    if (embedBoardId && store) {
      state.boardNote = await store.read(embedBoardId);
      if (!state.boardNote) {
        state.board = emptyBoard();
      } else {
        state.board = normalizeBoard(state.boardNote.board);
      }
    } else if (store) {
      state.boardNote = await store.create({ kind: 'board', title, emoji: '🧩', folderId: 'boards' });
      state.board = state.boardNote.board || emptyBoard();
      if (onCreateBoard) onCreateBoard(state.boardNote);
    } else {
      state.board = emptyBoard();
    }
    state.view = { ...state.view, ...(state.board.view || {}) };
    render();
    fitIfEmpty();
  }

  const saveDebounced = debounce(async () => {
    if (!state.boardNote || !store) return;
    state.boardNote.board = { ...state.board, view: { ...state.board.view, x: state.view.x, y: state.view.y, zoom: state.view.zoom, grid: state.view.grid } };
    state.boardNote.preview = previewText();
    state.boardNote.updatedAt = Date.now();
    await store.write(state.boardNote);
    state.dirty = false;
    host.dispatchEvent(new CustomEvent('board:saved', { bubbles: true }));
  }, 450);

  function touch() {
    state.dirty = true;
    saveDebounced();
    updateZoomLabel();
  }

  // ---------- history ----------
  function snapshot() {
    state.history.push(JSON.stringify(state.board.elements));
    if (state.history.length > 80) state.history.shift();
    state.future = [];
  }
  function undo() {
    if (!state.history.length) return;
    state.future.push(JSON.stringify(state.board.elements));
    state.board.elements = JSON.parse(state.history.pop());
    state.selected.clear();
    render(); touch();
  }
  function redo() {
    if (!state.future.length) return;
    state.history.push(JSON.stringify(state.board.elements));
    state.board.elements = JSON.parse(state.future.pop());
    state.selected.clear();
    render(); touch();
  }

  // ---------- rendering ----------
  let pendingFirstPaint = false;
  let render = function () {
    // A zero-sized stage means the host was not laid out yet (a board opened
    // right after mount, or inside a hidden pane). Drawing now would bake a
    // 0x0 viewBox into the SVG and the board would look empty forever, so wait
    // for the first real size and draw then.
    if (!stage.clientWidth || !stage.clientHeight) { pendingFirstPaint = true; return; }
    drawBackground();
    const { x, y, zoom } = state.view;
    svg.setAttribute('viewBox', `0 0 ${stage.clientWidth} ${stage.clientHeight}`);
    svg.setAttribute('width', stage.clientWidth);
    svg.setAttribute('height', stage.clientHeight);
    let out = `<g class="board-world" transform="translate(${x} ${y}) scale(${zoom})">`;
    const els = [...state.board.elements].sort((a, b) => KIND_ORDER.indexOf(a.type) - KIND_ORDER.indexOf(b.type) || (a.z || 0) - (b.z || 0));
    for (const el of els) out += elementToSvg(el);
    // Selection outline
    for (const id of state.selected) {
      const el = getEl(id);
      if (!el) continue;
      out += selectionOutline(el, zoom);
    }
    if (state.lasso) out += `<path d="${state.lasso}" class="lasso-path" />`;
    out += '</g>';
    svg.innerHTML = `<defs>${arrowMarkers()}</defs>` + out;
    bindSvgEvents();
    renderProps();
    updateZoomLabel();
    const empty = !state.board.elements.length;
    stage.classList.toggle('empty', empty);
    if (empty) stage.dataset.empty = 'Двойной клик или инструмент слева — добавьте первый блок';
  };

  function updateZoomLabel() {
    const label = toolbar.querySelector('.bt-zoom-label');
    if (label) label.textContent = Math.round(state.view.zoom * 100) + '%';
  }

  function drawBackground() {
    const dpr = state.dpr;
    const w = stage.clientWidth, h = stage.clientHeight;
    if (bg.width !== w * dpr || bg.height !== h * dpr) { bg.width = w * dpr; bg.height = h * dpr; }
    const ctx = bg.getContext && bg.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const dark = document.documentElement.dataset.theme === 'dark';
    ctx.fillStyle = dark ? '#101113' : '#ffffff';
    ctx.fillRect(0, 0, w, h);
    if (!state.view.grid) return;
    const { x, y, zoom } = state.view;
    const step = 24 * zoom;
    if (step < 8) return;
    ctx.fillStyle = dark ? 'rgba(255,255,255,.07)' : 'rgba(20,20,30,.09)';
    const ox = ((x % step) + step) % step;
    const oy = ((y % step) + step) % step;
    for (let gx = ox; gx < w; gx += step) {
      for (let gy = oy; gy < h; gy += step) {
        ctx.fillRect(gx, gy, 1.2, 1.2);
      }
    }
  }

  function elementToSvg(el) {
    const sel = state.selected.has(el.id) ? 'sel' : '';
    const common = `data-id="${el.id}" class="el ${el.type} ${sel}"`;
    const op = el.opacity != null ? el.opacity : 1;
    const stroke = el.stroke || (el.type === 'card' || el.type === 'frame' || el.type === 'mind' ? 'none' : 'currentColor');
    switch (el.type) {
      case 'rectangle':
        return `<rect ${common} x="${el.x}" y="${el.y}" width="${el.w}" height="${el.h}" rx="${el.radius || 8}" fill="${fillOf(el)}" stroke="${strokeOf(el)}" stroke-width="${el.strokeWidth || 1.6}" opacity="${op}" transform="${rot(el)}"/>${labelSvg(el)}`;
      case 'ellipse':
        return `<g ${common} transform="${rot(el)}"><ellipse cx="${el.x + el.w / 2}" cy="${el.y + el.h / 2}" rx="${el.w / 2}" ry="${el.h / 2}" fill="${fillOf(el)}" stroke="${strokeOf(el)}" stroke-width="${el.strokeWidth || 1.6}" opacity="${op}"/></g>${labelSvg(el)}`;
      case 'diamond':
        return `<g ${common} transform="${rot(el)}"><polygon points="${el.x + el.w / 2},${el.y} ${el.x + el.w},${el.y + el.h / 2} ${el.x + el.w / 2},${el.y + el.h} ${el.x},${el.y + el.h / 2}" fill="${fillOf(el)}" stroke="${strokeOf(el)}" stroke-width="${el.strokeWidth || 1.6}" opacity="${op}"/></g>${labelSvg(el)}`;
      case 'card':
        return `<g ${common}>
          <rect x="${el.x}" y="${el.y}" width="${el.w}" height="${el.h}" rx="${el.radius || 10}" fill="${stickyColor(el.color)}" stroke="${stickyStroke(el.color)}" stroke-width="1.2" opacity="${op}" filter="url(#card-shadow)"/>
          ${textSvg(el.text, el.x + 12, el.y + 26, el.w - 24, { size: el.fontSize || 14, weight: 500 })}
          <text x="${el.x + 12}" y="${el.y + el.h - 10}" class="card-letter" >${escapeHtml(el.author || '')}</text>
        </g>`;
      case 'frame':
        return `<g ${common}>
          <rect x="${el.x}" y="${el.y}" width="${el.w}" height="${el.h}" rx="${el.radius || 14}" fill="${stickyColor(el.color, 0.10)}" stroke="${stickyStroke(el.color, 0.55)}" stroke-width="1.4" stroke-dasharray="6 4"/>
          <text x="${el.x + 14}" y="${el.y + 24}" class="frame-label">${escapeHtml(el.label || 'Рамка')}</text>
        </g>`;
      case 'text':
        return `<g ${common}>${textSvg(el.text, el.x, el.y + (el.fontSize || 18), el.w || 300, { size: el.fontSize || 18, weight: el.fontWeight || 500, align: el.align || 'left' })}</g>`;
      case 'mind':
        return `<g ${common}>
          <rect x="${el.x}" y="${el.y}" width="${el.w}" height="${el.h}" rx="${el.h / 2}" fill="${fillOf(el, true)}" stroke="${stickyStroke(el.color)}" stroke-width="1.4"/>
          ${textSvg(el.text, el.x + 14, el.y + el.h / 2 + 5, el.w - 28, { size: el.fontSize || 14, weight: 550 })}
        </g>`;
      case 'arrow':
      case 'line': {
        const pts = el.points || [[0, 0], [el.w || 100, el.h || 0]];
        const d = pathFromPoints(pts, el.x, el.y);
        const marker = el.type === 'arrow' ? ` marker-end="url(#arrow-${el.id})"` : '';
        return `<path ${common} d="${d}" fill="none" stroke="${strokeOf(el)}" stroke-width="${el.strokeWidth || 2}"${marker} opacity="${op}" stroke-linecap="round" stroke-linejoin="round"/>${el.label ? edgeLabel(el) : ''}`;
      }
      case 'freedraw': {
        const pts = el.points || [];
        if (!pts.length) return '';
        const d = smoothPath(pts, el.x, el.y);
        return `<path ${common} d="${d}" fill="none" stroke="${strokeOf(el)}" stroke-width="${el.strokeWidth || 2.4}" opacity="${op}" stroke-linecap="round" stroke-linejoin="round"/>`;
      }
      case 'image': {
        const src = el.src && (el.src.startsWith('data:') ? el.src : `notfort-asset://${el.src}`);
        return `<g ${common}><image href="${src}" x="${el.x}" y="${el.y}" width="${el.w}" height="${el.h}" preserveAspectRatio="none" opacity="${op}" clip-path="inset(0 round 8px)"/></g>`;
      }
      default:
        return '';
    }
  }

  function labelSvg(el) {
    if (!el.label) return '';
    const cx = el.x + el.w / 2;
    const cy = el.y + el.h / 2 + 5;
    return `<text x="${cx}" y="${cy}" text-anchor="middle" class="shape-label" font-size="${el.fontSize || 14}">${escapeHtml(el.label)}</text>`;
  }

  function edgeLabel(el) {
    const pts = el.points || [[0, 0], [100, 0]];
    const mid = pts[Math.floor(pts.length / 2)];
    return `<text x="${el.x + mid[0] + 6}" y="${el.y + mid[1] - 6}" class="edge-label" font-size="12">${escapeHtml(el.label)}</text>`;
  }

  function textSvg(text, x, y, width, { size = 14, weight = 500, align = 'left' } = {}) {
    if (!text) return '';
    const lines = wrap(String(text), Math.max(6, Math.floor(width / (size * 0.55))));
    return `<text x="${x}" y="${y}" class="el-text" font-size="${size}" font-weight="${weight}" text-anchor="${align === 'center' ? 'middle' : 'start'}">${lines.map((ln, i) => `<tspan x="${x}" dy="${i ? size * 1.35 : 0}">${escapeHtml(ln)}</tspan>`).join('')}</text>`;
  }

  function selectionOutline(el, zoom) {
    const pad = 6 / zoom;
    return `<rect x="${el.x - pad}" y="${el.y - pad}" width="${(el.w || 0) + pad * 2}" height="${(el.h || 0) + pad * 2}" class="sel-outline" rx="4" fill="none" stroke-width="${1.5 / zoom}" />`;
  }

  function arrowMarkers() {
    return state.board.elements.filter(e => e.type === 'arrow').map(el => {
      const c = strokeOf(el);
      return `<marker id="arrow-${el.id}" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="${c}"/></marker>`;
    }).join('');
  }

  // ---------- colors ----------
  function strokeOf(el) {
    if (el.stroke && el.stroke !== 'none') return el.stroke;
    return 'var(--board-ink, #1f2126)';
  }
  function fillOf(el, force = false) {
    if (el.fill && el.fill !== 'transparent') return el.fill;
    return force ? 'var(--board-surface, #fff)' : 'transparent';
  }
  function stickyColor(c, alpha = 1) {
    const map = {
      yellow: 'rgba(255, 224, 130, ALPHA)',
      blue: 'rgba(168, 213, 255, ALPHA)',
      green: 'rgba(178, 236, 196, ALPHA)',
      pink: 'rgba(255, 194, 214, ALPHA)',
      purple: 'rgba(216, 199, 255, ALPHA)',
      orange: 'rgba(255, 205, 160, ALPHA)',
      gray: 'rgba(222, 224, 229, ALPHA)',
      white: 'rgba(255, 255, 255, ALPHA)'
    };
    return (map[c] || map.yellow).replace('ALPHA', String(alpha));
  }
  function stickyStroke(c, alpha = 1) {
    const map = {
      yellow: 'rgba(214, 168, 32, ALPHA)',
      blue: 'rgba(60, 130, 200, ALPHA)',
      green: 'rgba(54, 160, 90, ALPHA)',
      pink: 'rgba(205, 95, 135, ALPHA)',
      purple: 'rgba(135, 100, 210, ALPHA)',
      orange: 'rgba(205, 130, 50, ALPHA)',
      gray: 'rgba(140, 145, 155, ALPHA)',
      white: 'rgba(170, 175, 185, ALPHA)'
    };
    return (map[c] || map.yellow).replace('ALPHA', String(alpha));
  }

  // ---------- interaction: viewport ----------
  let pan = null;
  let drawing = null;
  let dragMove = null;
  let resizing = null;

  function toWorld(clientX, clientY) {
    const rect = svg.getBoundingClientRect();
    return {
      x: (clientX - rect.left - state.view.x) / state.view.zoom,
      y: (clientY - rect.top - state.view.y) / state.view.zoom
    };
  }

  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      const factor = Math.exp(-e.deltaY * 0.0022);
      const rect = svg.getBoundingClientRect();
      const mx = e.clientX - rect.left, my = e.clientY - rect.top;
      const z0 = state.view.zoom;
      const z1 = clamp(z0 * factor, 0.1, 4);
      state.view.x = mx - (mx - state.view.x) * (z1 / z0);
      state.view.y = my - (my - state.view.y) * (z1 / z0);
      state.view.zoom = z1;
    } else if (e.shiftKey) {
      state.view.x -= e.deltaY;
    } else {
      state.view.x -= e.deltaX;
      state.view.y -= e.deltaY / (e.deltaMode ? 33 : 1);
    }
    render();
  }, { passive: false });

  stage.addEventListener('pointerdown', (e) => {
    if (e.button === 1 || state.spaceDown || state.tool === 'hand') {
      e.preventDefault();
      pan = { x: e.clientX, y: e.clientY, vx: state.view.x, vy: state.view.y };
      stage.setPointerCapture(e.pointerId);
      stage.style.cursor = 'grabbing';
      return;
    }
    if (e.button !== 0) return;
    // Click on empty canvas: lasso/selection
    if (state.tool === 'select') {
      const hitSel = e.target.closest('.el');
      if (!hitSel) {
        pan = null;
        dragMove = null;
        state.selected.clear();
        render();
        const p = toWorld(e.clientX, e.clientY);
        lassoStart(e, p);
      }
    }
  });

  // ---------- interaction: lasso ----------
  function lassoStart(e, p) {
    const points = [p];
    const onMove = (ev) => {
      const q = toWorld(ev.clientX, ev.clientY);
      points.push(q);
      state.lasso = 'M' + points.map(pt => `${pt.x} ${pt.y}`).join(' L ');
      render();
    };
    const onUp = () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      if (points.length > 2) {
        const xs = points.map(p => p.x), ys = points.map(p => p.y);
        const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
        if (Math.abs(maxX - minX) > 6 || Math.abs(maxY - minY) > 6) {
          for (const el of state.board.elements) {
            if (el.x >= minX && el.x + (el.w || 0) <= maxX && el.y >= minY && el.y + (el.h || 0) <= maxY) state.selected.add(el.id);
          }
        }
      }
      state.lasso = null;
      render();
    };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
  }

  // ---------- tool actions: create elements ----------
  function createWithTool(type, start, ev) {
    if (type === 'image') { pickImage(); return; }
    snapshot();
    const base = { id: uid('e'), x: start.x, y: start.y, w: 0, h: 0, color: 'yellow', z: Date.now() };
    let el;
    switch (type) {
      case 'card': el = { ...base, type: 'card', w: 220, h: 130, text: '', fontSize: 14 }; break;
      case 'frame': el = { ...base, type: 'frame', w: 360, h: 260, label: 'Рамка', color: 'gray' }; break;
      case 'text': el = { ...base, type: 'text', w: 300, h: 40, text: 'Текст', fontSize: 18 }; break;
      case 'mind': el = { ...base, type: 'mind', w: 170, h: 48, text: 'Мысль', color: 'blue' }; break;
      case 'rectangle': case 'ellipse': case 'diamond': el = { ...base, type, w: 0, h: 0 }; break;
      case 'arrow': el = { ...base, type: 'arrow', points: [[0, 0], [0, 0]], strokeWidth: 2 }; break;
      case 'line': el = { ...base, type: 'line', points: [[0, 0], [0, 0]], strokeWidth: 2 }; break;
      case 'freedraw': el = { ...base, type: 'freedraw', points: [[0, 0]], strokeWidth: 2.4, stroke: '#e2504c' }; break;
      default: return;
    }
    if (['card', 'frame', 'text', 'mind'].includes(type)) {
      el.x = start.x - el.w / 2;
      el.y = start.y - el.h / 2;
      state.board.elements.push(el);
      if (type === 'card' || type === 'mind') el.text = '';
      render();
      setTimeout(() => startEditing(el), 40);
      setTool('select');
      touch();
      return;
    }
    state.board.elements.push(el);
    drawing = { el, start };
    render();
  }

  // Redraw as soon as the stage has real dimensions (ResizeObserver is not
  // available in every webview, so fall back to a couple of rAF ticks).
  function whenSized(fn) {
    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(() => {
        if (stage.clientWidth && stage.clientHeight) { ro.disconnect(); fn(); }
      });
      ro.observe(stage);
      // In case the observer never fires (already sized), do it next frame.
      requestAnimationFrame(() => {
        if (stage.clientWidth && stage.clientHeight) { ro.disconnect(); fn(); }
      });
      return;
    }
    let tries = 0;
    const tick = () => {
      if (stage.clientWidth && stage.clientHeight) return fn();
      if (tries++ < 60) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  whenSized(() => {
    render();
    fitIfEmpty();
  });

  stage.addEventListener('pointermove', (e) => {
    if (pan) {
      state.view.x = pan.vx + (e.clientX - pan.x);
      state.view.y = pan.vy + (e.clientY - pan.y);
      render();
      return;
    }
    if (drawing) {
      const { el, start } = drawing;
      const p = toWorld(e.clientX, e.clientY);
      if (el.type === 'arrow' || el.type === 'line') {
        el.points = [[0, 0], [p.x - el.x, p.y - el.y]];
        el.w = p.x - el.x;
        el.h = p.y - el.y;
      } else if (el.type === 'freedraw') {
        const last = el.points[el.points.length - 1];
        if (Math.hypot(p.x - el.x - last[0], p.y - el.y - last[1]) > 1.5) {
          el.points.push([p.x - el.x, p.y - el.y]);
        }
      } else {
        el.x = Math.min(start.x, p.x);
        el.y = Math.min(start.y, p.y);
        el.w = Math.abs(p.x - start.x);
        el.h = Math.abs(p.y - start.y);
        if (e.shiftKey) {
          const s = Math.max(el.w, el.h);
          el.w = s; el.h = s;
        }
      }
      render();
      return;
    }
    if (dragMove) {
      const p = toWorld(e.clientX, e.clientY);
      if (dragMove.mode === 'move') {
        for (const [id, orig] of dragMove.orig) {
          const el = getEl(id);
          if (!el) continue;
          el.x = orig.x + (p.x - dragMove.start.x);
          el.y = orig.y + (p.y - dragMove.start.y);
          if (el.type === 'mind') syncMindConnections(el);
        }
        render();
      } else if (dragMove.mode === 'resize') {
        const el = getEl(dragMove.id);
        if (el) {
          const dir = dragMove.handle;
          const o = dragMove.orig;
          if (dir.includes('e')) el.w = Math.max(20, p.x - o.x);
          if (dir.includes('s')) el.h = Math.max(20, p.y - o.y);
          if (dir.includes('w')) { const w = Math.max(20, o.x + o.w - p.x); el.x = o.x + o.w - w; el.w = w; }
          if (dir.includes('n')) { const h = Math.max(20, o.y + o.h - p.y); el.y = o.y + o.h - h; el.h = h; }
          if (el.type === 'mind') syncMindConnections(el);
          render();
        }
      } else if (dragMove.mode === 'arrow-end') {
        const el = getEl(dragMove.id);
        if (el) {
          const p2 = toWorld(e.clientX, e.clientY);
          el.points = [el.points[0], [p2.x - el.x, p2.y - el.y]];
          el.w = p2.x - el.x; el.h = p2.y - el.y;
          render();
        }
      }
    }
  });

  stage.addEventListener('pointerup', () => {
    if (pan) { pan = null; stage.style.cursor = ''; }
    if (drawing) {
      const el = drawing.el;
      if ((el.type === 'rectangle' || el.type === 'ellipse' || el.type === 'diamond') && (el.w < 6 || el.h < 6)) {
        el.w = 160; el.h = 100;
      }
      if ((el.type === 'arrow' || el.type === 'line') && Math.hypot(el.w, el.h) < 8) {
        removeEl(el.id);
      }
      if (el.type === 'freedraw' && el.points.length < 2) removeEl(el.id);
      drawing = null;
      state.selected = new Set(el.id ? [el.id] : []);
      setTool('select');
      render();
      touch();
    }
    if (dragMove) {
      // Snap mind nodes: connect on overlap
      if (dragMove.mode === 'move' && !dragMove.moved) {}
      dragMove = null;
      touch();
    }
    resizing = null;
  });

  // ---------- click selection & edit ----------
  function bindSvgEvents() {
    svg.querySelectorAll('.el').forEach(node => {
      node.addEventListener('pointerdown', (e) => {
        if (state.tool !== 'select') return;
        e.stopPropagation();
        const id = node.dataset.id || node.closest('.el')?.dataset.id;
        if (!id) return;
        const additive = e.shiftKey;
        if (!additive && !state.selected.has(id)) state.selected = new Set([id]);
        else if (additive) state.selected.add(id);
        const el = getEl(id);
        const p = toWorld(e.clientX, e.clientY);
        dragMove = {
          mode: 'move',
          start: p,
          orig: [...state.selected].map(sid => {
            const e2 = getEl(sid);
            return [sid, { x: e2.x, y: e2.y }];
          })
        };
        render();
      });
      node.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        const id = node.dataset.id || node.closest('.el')?.dataset.id;
        const el = getEl(id);
        if (el && ['card', 'text', 'frame', 'mind'].includes(el.type)) startEditing(el);
      });
    });
    svg.querySelectorAll('.handle').forEach(h => {
      h.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        const el = getEl(h.dataset.for);
        if (!el) return;
        dragMove = { mode: 'resize', id: el.id, handle: h.dataset.h, orig: { x: el.x, y: el.y, w: el.w, h: el.h } };
      });
    });
  }

  // Add resize handles into the DOM after render through a wrapper trick.
  const origRender = render;
  render = function patchedRender() {
    origRender();
    const g = svg.querySelector('g.board-world');
    if (!g) return;
    const { zoom } = state.view;
    if (state.selected.size === 1) {
      const el = getEl([...state.selected][0]);
      if (el && !['arrow', 'line', 'freedraw'].includes(el.type)) {
        const s = 8 / zoom;
        const handles = [
          ['nw', el.x - s / 2, el.y - s / 2], ['ne', el.x + el.w - s / 2, el.y - s / 2],
          ['sw', el.x - s / 2, el.y + el.h - s / 2], ['se', el.x + el.w - s / 2, el.y + el.h - s / 2],
          ['n', el.x + el.w / 2 - s / 2, el.y - s / 2], ['s', el.x + el.w / 2 - s / 2, el.y + el.h - s / 2],
          ['w', el.x - s / 2, el.y + el.h / 2 - s / 2], ['e', el.x + el.w - s / 2, el.y + el.h / 2 - s / 2]
        ];
        g.insertAdjacentHTML('beforeend', handles.map(([h, x, y]) =>
          `<rect class="handle" data-for="${el.id}" data-h="${h}" x="${x}" y="${y}" width="${s}" height="${s}" rx="1.5" stroke-width="${1 / zoom}"/>`
        ).join(''));
        bindSvgEvents();
      } else if (el && (el.type === 'arrow' || el.type === 'line')) {
        const pts = el.points || [];
        const end = pts[pts.length - 1] || [0, 0];
        const s = 9 / zoom;
        g.insertAdjacentHTML('beforeend', `<circle class="handle" data-for="${el.id}" data-h="end" cx="${el.x + end[0]}" cy="${el.y + end[1]}" r="${s / 2}" stroke-width="${1 / zoom}"/>`);
        g.querySelectorAll('.handle[data-h="end"]').forEach(hd => hd.addEventListener('pointerdown', (e) => {
          e.stopPropagation();
          dragMove = { mode: 'arrow-end', id: el.id };
        }));
      }
    }
  };

  // ---------- inline editing ----------
  function startEditing(el) {
    finishEditing();
    state.editingId = el.id;
    const text = el.text ?? el.label ?? '';
    const ta = document.createElement('textarea');
    ta.className = 'board-edit';
    ta.value = text;
    ta.spellcheck = true;
    const { x, y, zoom } = state.view;
    const rect = svg.getBoundingClientRect();
    ta.style.left = (rect.left - host.getBoundingClientRect().left + state.view.x + el.x * zoom) + 'px';
    ta.style.top = (rect.top - host.getBoundingClientRect().top + state.view.y + el.y * zoom) + 'px';
    ta.style.width = Math.max(120, el.w * zoom) + 'px';
    ta.style.height = Math.max(36, (el.h || 60) * zoom) + 'px';
    ta.style.fontSize = ((el.fontSize || 14) * zoom) + 'px';
    host.appendChild(ta);
    ta.focus();
    autoGrow(ta);
    ta.addEventListener('input', () => autoGrow(ta));
    ta.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Escape') {
        e.preventDefault();
        commitEdit(el, ta.value);
      }
    });
    ta.addEventListener('blur', () => commitEdit(el, ta.value));
  }
  function commitEdit(el, value) {
    if (state.editingId !== el.id) return;
    if (el.type === 'frame') el.label = value;
    else el.text = value;
    if (el.type === 'mind') {
      // grow width to text
      el.w = Math.max(120, Math.min(320, 24 + value.length * 8));
      syncMindConnections(el);
    }
    finishEditing();
    render();
    touch();
  }
  function finishEditing() {
    host.querySelectorAll('.board-edit').forEach(t => t.remove());
    state.editingId = null;
  }

  function autoGrow(ta) {
    ta.style.height = 'auto';
    ta.style.height = Math.max(36, ta.scrollHeight) + 'px';
  }

  function syncMindConnections(node) {
    for (const el of state.board.elements) {
      if (el.type !== 'arrow') continue;
      if (el.mindFrom === node.id) {
        const target = getEl(el.mindTo);
        if (!target) continue;
        const start = { x: node.x + node.w, y: node.y + node.h / 2 };
        const end = { x: target.x, y: target.y + target.h / 2 };
        el.x = start.x; el.y = start.y;
        el.points = [[0, 0], [end.x - start.x, end.y - start.y]];
      }
      if (el.mindTo === node.id) {
        const source = getEl(el.mindFrom);
        if (!source) continue;
        const start = { x: source.x + source.w, y: source.y + source.h / 2 };
        const end = { x: node.x, y: node.y + node.h / 2 };
        el.x = start.x; el.y = start.y;
        el.points = [[0, 0], [end.x - start.x, end.y - start.y]];
      }
    }
  }

  // ---------- property bar ----------
  function renderProps() {
    const ids = [...state.selected];
    if (!ids.length) { propsBar.innerHTML = ''; propsBar.classList.remove('shown'); return; }
    const els = ids.map(getEl).filter(Boolean);
    if (!els.length) return;
    const el = els[0];
    propsBar.classList.add('shown');
    const colors = ['yellow', 'blue', 'green', 'pink', 'purple', 'orange', 'gray', 'white'];
    const showColors = ['card', 'frame', 'mind'].includes(el.type);
    const strokeColors = ['#1f2126', '#e2504c', '#e08a1e', '#2b9e6a', '#2f6fe0', '#8b5cf6', '#d946a8', '#6b7280'];
    propsBar.innerHTML = `
      <div class="bp-inner">
        ${showColors ? `<div class="bp-colors">${colors.map(c => `<button class="bp-color" data-color="${c}" style="--c:${stickyColor(c)}" title="${c}"></button>`).join('')}</div>` : ''}
        ${['rectangle', 'ellipse', 'diamond', 'arrow', 'line', 'freedraw'].includes(el.type) ? `
          <div class="bp-colors">${strokeColors.map(c => `<button class="bp-color stroke" data-stroke="${c}" style="--c:${c}"></button>`).join('')}</div>
          <label class="bp-size"><input type="range" min="1" max="10" step="0.5" value="${el.strokeWidth || 2}" data-stroke-width></label>` : ''}
        ${['text', 'card', 'mind', 'frame'].includes(el.type) ? `
          <label class="bp-size"><span>Размер</span><input type="range" min="10" max="40" value="${el.fontSize || 14}" data-font-size></label>` : ''}
        <button class="bp-btn" data-bp="duplicate" title="Дублировать">⧉</button>
        <button class="bp-btn" data-bp="front" title="На передний план">↑</button>
        <button class="bp-btn" data-bp="connect-mind" title="Связать с ближайшим">↗</button>
        <button class="bp-btn danger" data-bp="delete" title="Удалить (Del)">🗑</button>
      </div>`;
    propsBar.querySelectorAll('[data-color]').forEach(b => b.addEventListener('click', () => {
      snapshot();
      els.forEach(x => { x.color = b.dataset.color; });
      render(); touch();
    }));
    propsBar.querySelectorAll('[data-stroke]').forEach(b => b.addEventListener('click', () => {
      snapshot();
      els.forEach(x => { x.stroke = b.dataset.stroke; });
      render(); touch();
    }));
    propsBar.querySelector('[data-stroke-width]')?.addEventListener('input', (e) => {
      els.forEach(x => { x.strokeWidth = Number(e.target.value); });
      render(); touch();
    });
    propsBar.querySelector('[data-font-size]')?.addEventListener('input', (e) => {
      els.forEach(x => { x.fontSize = Number(e.target.value); });
      render(); touch();
    });
    propsBar.querySelector('[data-bp="duplicate"]')?.addEventListener('click', () => duplicateSelection());
    propsBar.querySelector('[data-bp="front"]')?.addEventListener('click', () => { els.forEach(x => { x.z = Date.now(); }); render(); touch(); });
    propsBar.querySelector('[data-bp="delete"]')?.addEventListener('click', () => deleteSelection());
    propsBar.querySelector('[data-bp="connect-mind"]')?.addEventListener('click', () => connectMindToNearest(el));
  }

  // ---------- element operations ----------
  function getEl(id) { return state.board.elements.find(e => e.id === id); }
  function removeEl(id) {
    state.board.elements = state.board.elements.filter(e => e.id !== id);
    state.selected.delete(id);
  }
  function deleteSelection() {
    if (!state.selected.size) return;
    snapshot();
    for (const id of [...state.selected]) {
      state.board.elements = state.board.elements.filter(e => e.id !== id && e.mindFrom !== id && e.mindTo !== id);
    }
    state.selected.clear();
    render(); touch();
  }
  function duplicateSelection() {
    if (!state.selected.size) return;
    snapshot();
    const newIds = [];
    for (const id of [...state.selected]) {
      const el = getEl(id);
      if (!el) continue;
      const copy = JSON.parse(JSON.stringify(el));
      copy.id = uid('e');
      copy.x += 24; copy.y += 24;
      state.board.elements.push(copy);
      newIds.push(copy.id);
    }
    state.selected = new Set(newIds);
    render(); touch();
  }
  function connectMindToNearest(source) {
    const others = state.board.elements.filter(e => (e.type === 'mind' || e.type === 'card') && e.id !== source.id);
    if (!others.length) { toast('Добавьте ещё одну мысль, чтобы связать'); return; }
    const sx = source.x + source.w / 2, sy = source.y + source.h / 2;
    others.sort((a, b) => Math.hypot(a.x - sx, a.y - sy) - Math.hypot(b.x - sx, b.y - sy));
    const target = others[0];
    snapshot();
    const start = { x: source.x + source.w, y: source.y + source.h / 2 };
    const end = { x: target.x, y: target.y + target.h / 2 };
    state.board.elements.push({
      id: uid('e'), type: 'arrow', x: start.x, y: start.y,
      w: end.x - start.x, h: end.y - start.y,
      points: [[0, 0], [end.x - start.x, end.y - start.y]],
      strokeWidth: 1.6, stroke: '#8b93a1', mindFrom: source.id, mindTo: target.id
    });
    render(); touch();
  }

  // ---------- clipboard & keyboard ----------
  const keyHandler = (e) => {
    const inField = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '') || document.activeElement?.isContentEditable;
    if (inField) return;
    if (!host.isConnected) return;
    const focused = document.activeElement;
    // Only act when the board or its children have focus.
    const boardActive = host.contains(focused) || host.matches(':hover');
    if (!boardActive && e.key !== 'Escape') return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
    if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); state.selected = new Set(state.board.elements.map(x => x.id)); render(); return; }
    if (mod && e.key.toLowerCase() === 'c' && state.selected.size) {
      state.clipboard = [...state.selected].map(id => JSON.parse(JSON.stringify(getEl(id)))).filter(Boolean);
      return;
    }
    if (mod && e.key.toLowerCase() === 'v' && state.clipboard.length) {
      snapshot();
      const newIds = [];
      for (const src of state.clipboard) {
        const copy = JSON.parse(JSON.stringify(src));
        copy.id = uid('e'); copy.x += 28; copy.y += 28;
        state.board.elements.push(copy); newIds.push(copy.id);
      }
      state.clipboard = newIds.map(id => JSON.parse(JSON.stringify(getEl(id))));
      state.selected = new Set(newIds);
      render(); touch();
      return;
    }
    if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicateSelection(); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { if (state.selected.size) { e.preventDefault(); deleteSelection(); } return; }
    if (e.key === 'Escape') { state.selected.clear(); finishEditing(); render(); setTool('select'); return; }
    if (e.key === ' ') { state.spaceDown = true; stage.style.cursor = 'grab'; e.preventDefault(); return; }
    if (mod) return;
    const map = { v: 'select', h: 'hand', s: 'card', f: 'frame', t: 'text', r: 'rectangle', o: 'ellipse', d: 'diamond', a: 'arrow', l: 'line', p: 'freedraw', m: 'mind', i: 'image' };
    const tool = map[e.key.toLowerCase()];
    if (tool) { setTool(tool); return; }
    if (e.key.startsWith('Arrow') && state.selected.size) {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      snapshot();
      for (const id of state.selected) {
        const el = getEl(id);
        if (!el) continue;
        if (e.key === 'ArrowLeft') el.x -= step;
        if (e.key === 'ArrowRight') el.x += step;
        if (e.key === 'ArrowUp') el.y -= step;
        if (e.key === 'ArrowDown') el.y += step;
        if (el.type === 'mind') syncMindConnections(el);
      }
      render(); touch();
    }
  };
  const keyUpHandler = (e) => { if (e.key === ' ') { state.spaceDown = false; stage.style.cursor = ''; } };
  document.addEventListener('keydown', keyHandler);
  document.addEventListener('keyup', keyUpHandler);

  // ---------- toolbar ----------
  function setTool(tool) {
    state.tool = tool;
    toolbar.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('active', b.dataset.tool === tool));
    stage.style.cursor = tool === 'hand' ? 'grab' : tool === 'select' ? 'default' : 'crosshair';
    if (tool === 'image') pickImage();
  }

  toolbar.querySelectorAll('[data-tool]').forEach(b => b.addEventListener('click', () => setTool(b.dataset.tool)));
  toolbar.querySelectorAll('[data-act]').forEach(b => b.addEventListener('click', async () => {
    const act = b.dataset.act;
    if (act === 'undo') undo();
    if (act === 'redo') redo();
    if (act === 'zoom-in') zoomBy(1.2);
    if (act === 'zoom-out') zoomBy(1 / 1.2);
    if (act === 'zoom-fit') zoomFit();
    if (act === 'grid') { state.view.grid = !state.view.grid; b.classList.toggle('active', state.view.grid); drawBackground(); touch(); }
    if (act === 'export-png') exportPng();
    if (act === 'export-svg') exportSvg();
    if (act === 'export-json') exportJson();
    if (act === 'help') showBoardHelp();
  }));

  // double-click empty canvas -> sticky
  stage.addEventListener('dblclick', (e) => {
    if (e.target.closest('.el')) return;
    const p = toWorld(e.clientX, e.clientY);
    createWithTool('card', p, e);
  });
  // create shapes on drag with tool
  stage.addEventListener('pointerdown', (e) => {
    if (state.tool === 'select' || state.tool === 'hand') return;
    if (e.button !== 0) return;
    e.preventDefault();
    const p = toWorld(e.clientX, e.clientY);
    createWithTool(state.tool, p, e);
  }, true);

  // ---------- zoom ----------
  function zoomBy(factor) {
    const cx = stage.clientWidth / 2, cy = stage.clientHeight / 2;
    const z0 = state.view.zoom;
    const z1 = clamp(z0 * factor, 0.1, 4);
    state.view.x = cx - (cx - state.view.x) * (z1 / z0);
    state.view.y = cy - (cy - state.view.y) * (z1 / z0);
    state.view.zoom = z1;
    render();
  }
  function zoomFit() {
    const els = state.board.elements;
    if (!els.length) { state.view = { x: 0, y: 0, zoom: 1, grid: state.view.grid }; render(); return; }
    const xs = els.map(e => e.x), ys = els.map(e => e.y);
    const xe = els.map(e => e.x + (e.w || 0)), ye = els.map(e => e.y + (e.h || 0));
    const minX = Math.min(...xs) - 40, minY = Math.min(...ys) - 40;
    const maxX = Math.max(...xe, ...xs.map(x => x + 120)) + 40, maxY = Math.max(...ye, ...ys.map(y => y + 60)) + 40;
    const z = clamp(Math.min(stage.clientWidth / (maxX - minX), stage.clientHeight / (maxY - minY)), 0.15, 1.5);
    state.view.zoom = z;
    state.view.x = (stage.clientWidth - (maxX - minX) * z) / 2 - minX * z;
    state.view.y = (stage.clientHeight - (maxY - minY) * z) / 2 - minY * z;
    render();
  }
  function fitIfEmpty() {
    if (!state.board.elements.length) return;
    if (state.boardNote && state.boardNote.board?.view?.zoom && state.boardNote.board.view.x !== 0) return;
    zoomFit();
  }

  // ---------- images ----------
  async function pickImage() {
    let saved = null;
    let dataUrl = null;
    if (window.notfort) {
      const paths = await window.notfort.dialogs.openFile({ title: 'Вставить изображение', filters: [{ name: 'Изображения', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif'] }] });
      if (!paths.length) { setTool('select'); return; }
      saved = await window.notfort.assets.saveFromPath(paths[0]);
      dataUrl = await window.notfort.assets.read(saved.name);
    } else {
      dataUrl = prompt('URL изображения');
      if (!dataUrl) { setTool('select'); return; }
    }
    if (!dataUrl) { setTool('select'); return; }
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = dataUrl; });
    const maxW = 420;
    const scale = Math.min(1, maxW / img.width);
    snapshot();
    const el = {
      id: uid('e'), type: 'image',
      x: -state.view.x / state.view.zoom + 120, y: -state.view.y / state.view.zoom + 120,
      w: img.width * scale, h: img.height * scale,
      src: saved ? saved.name : dataUrl
    };
    state.board.elements.push(el);
    state.selected = new Set([el.id]);
    setTool('select');
    render(); touch();
  }

  // ---------- exports ----------
  async function exportPng() {
    const svgText = buildExportSvg();
    const blob = new Blob([svgText], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
    const scale = 2;
    const canvas = document.createElement('canvas');
    canvas.width = img.width * scale || 1600;
    canvas.height = img.height * scale || 900;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = document.documentElement.dataset.theme === 'dark' ? '#101113' : '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, img.width, img.height);
    URL.revokeObjectURL(url);
    const data = canvas.toDataURL('image/png');
    if (window.notfort) {
      await window.notfort.dialogs.saveBinary({ defaultName: `${safeName(title)}.png`, filters: [{ name: 'PNG', extensions: ['png'] }], data });
    } else {
      const a = document.createElement('a'); a.href = data; a.download = 'board.png'; a.click();
    }
    toast('PNG сохранён');
  }

  function buildExportSvg() {
    const els = state.board.elements;
    if (!els.length) {
      return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="100%" height="100%" fill="#ffffff"/></svg>`;
    }
    const minX = Math.min(...els.map(e => e.x)) - 60;
    const minY = Math.min(...els.map(e => e.y)) - 60;
    const maxX = Math.max(...els.map(e => e.x + (e.w || 120))) + 60;
    const maxY = Math.max(...els.map(e => e.y + (e.h || 60))) + 60;
    const dark = document.documentElement.dataset.theme === 'dark';
    const savedView = { ...state.view };
    state.view = { x: -minX, y: -minY, zoom: 1 };
    const savedSel = state.selected;
    state.selected = new Set();
    const body = [...state.board.elements].map(elementToSvg).join('');
    state.view = savedView;
    state.selected = savedSel;
    const css = dark ? `
      .el-text{fill:#e8e9ec}.shape-label{fill:#e8e9ec}.frame-label{fill:#aeb3bb}.edge-label{fill:#9aa0a8}
      .card-letter{fill:#00000055}
    ` : `
      .el-text{fill:#22242a}.shape-label{fill:#22242a}.frame-label{fill:#6b7078}.edge-label{fill:#6b7078}
      .card-letter{fill:#00000055}
    `;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${maxX - minX}" height="${maxY - minY}" viewBox="0 0 ${maxX - minX} ${maxY - minY}" font-family="Inter, system-ui, sans-serif">
      <style>${css}</style>
      <defs><filter id="card-shadow" x="-10%" y="-10%" width="120%" height="120%"><feDropShadow dx="0" dy="2" stdDeviation="3" flood-opacity="0.12"/></filter>${arrowMarkers()}</defs>
      <rect width="100%" height="100%" fill="${dark ? '#101113' : '#ffffff'}"/>
      <g transform="translate(${-minX} ${-minY})">${body}</g>
    </svg>`;
  }

  async function exportSvg() {
    const svgText = buildExportSvg();
    if (window.notfort) {
      await window.notfort.dialogs.saveFile({
        defaultName: `${safeName(title)}.svg`,
        filters: [{ name: 'SVG', extensions: ['svg'] }],
        data: svgText
      });
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([svgText], { type: 'image/svg+xml' }));
      a.download = 'board.svg'; a.click();
    }
    toast('SVG сохранён');
  }

  async function exportJson() {
    const data = JSON.stringify({ ...state.board, view: state.view }, null, 2);
    if (window.notfort) {
      await window.notfort.dialogs.saveFile({
        defaultName: `${safeName(title)}.notfort-board.json`,
        filters: [{ name: 'Доска Not-Fort', extensions: ['json'] }],
        data
      });
    }
    toast('JSON сохранён');
  }

  function showBoardHelp() {
    import('../ui/dialogs.js').then(({ openDialog }) => {
      openDialog({
        title: 'Доска — горячие клавиши',
        body: `<div class="help-grid">
          ${[
            ['V', 'выбор'], ['H / пробел', 'рука (пан)'], ['S', 'стикер'], ['F', 'рамка'], ['T', 'текст'],
            ['R', 'прямоугольник'], ['O', 'овал'], ['D', 'ромб'], ['A', 'стрелка'], ['L', 'линия'],
            ['P', 'карандаш'], ['M', 'мысль'], ['I', 'картинка'], ['Ctrl+Z', 'отменить'], ['Ctrl+Shift+Z', 'повторить'],
            ['Ctrl+D', 'дублировать'], ['Del', 'удалить'], ['Shift+клик', 'мультивыбор'], ['Двойной клик', 'редактировать']
          ].map(([k, v]) => `<div class="help-row"><span class="kbd">${k}</span><span>${v}</span></div>`).join('')}
        </div>`
      });
    });
  }

  // ---------- public API ----------
  const api = {
    get board() { return state.board; },
    get note() { return state.boardNote; },
    setTool,
    undo, redo, zoomFit,
    addElements(elements) {
      snapshot();
      for (const e of elements) state.board.elements.push({ ...e, id: e.id || uid('e') });
      render(); touch();
    },
    render,
    resize() { drawBackground(); render(); },
    destroy() {
      document.removeEventListener('keydown', keyHandler);
      document.removeEventListener('keyup', keyUpHandler);
      document.removeEventListener('nf:theme', onTheme);
      window.removeEventListener('resize', onResize);
      ro.disconnect();
      saveDebounced.flush?.();
    }
  };

  // ---------- boot ----------
  load();
  const ro = new ResizeObserver(() => { drawBackground(); render(); });
  ro.observe(stage);
  const onResize = () => { drawBackground(); render(); };
  const onTheme = () => { window.requestAnimationFrame(() => { if (stage.clientWidth && stage.clientHeight) { drawBackground(); render(); } }); };
  window.addEventListener('resize', onResize);
  document.addEventListener('nf:theme', onTheme);
  host._boardApp = api;
  return api;

  // helpers
  function previewText() {
    const cards = state.board.elements.filter(e => e.type === 'card' || e.type === 'text' || e.type === 'mind');
    return cards.slice(0, 3).map(c => c.text).filter(Boolean).join(' · ').slice(0, 120) || `${state.board.elements.length} элементов`;
  }
}

function emptyBoard() {
  return { version: 1, elements: [], files: {}, view: { x: 0, y: 0, zoom: 1, grid: true } };
}

function normalizeBoard(b) {
  if (!b) return emptyBoard();
  return {
    version: 1,
    elements: Array.isArray(b.elements) ? b.elements.filter(e => e && e.id && e.type) : [],
    files: b.files || {},
    view: b.view || { x: 0, y: 0, zoom: 1, grid: true }
  };
}

function pathFromPoints(points, x, y) {
  if (points.length < 2) return '';
  const [sx, sy] = points[0];
  const [ex, ey] = points[points.length - 1];
  const midX = (sx + ex) / 2;
  return `M ${x + sx} ${y + sy} C ${x + midX} ${y + sy}, ${x + midX} ${y + ey}, ${x + ex} ${y + ey}`;
}

function smoothPath(points, x, y) {
  if (!points.length) return '';
  let d = `M ${x + points[0][0]} ${y + points[0][1]}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[i + 1];
    d += ` Q ${x + x0} ${y + y0} ${x + (x0 + x1) / 2} ${y + (y0 + y1) / 2}`;
  }
  const last = points[points.length - 1];
  d += ` L ${x + last[0]} ${y + last[1]}`;
  return d;
}

function rot(el) {
  return el.rotation ? `rotate(${el.rotation} ${el.x + (el.w || 0) / 2} ${el.y + (el.h || 0) / 2})` : '';
}

function wrap(text, size) {
  const out = [];
  for (const raw of String(text).split('\n')) {
    const words = raw.split(/\s+/);
    let cur = '';
    for (const w of words) {
      if ((cur + ' ' + w).trim().length > size) { if (cur) out.push(cur); cur = w; }
      else cur = (cur + ' ' + w).trim();
    }
    out.push(cur);
  }
  return out;
}

function safeName(s) {
  return String(s || 'Доска').replace(/[\\/:*?"<>|]/g, '_').slice(0, 60);
}

// Toolbar icons (inline to avoid importing the whole icon map here)
function svgIcon(name) {
  const P = {
    pointer: 'm4 4 7 17 2.5-7.5L21 11z',
    hand: 'M8 13V5.5a1.5 1.5 0 0 1 3 0V12M11 11V4.5a1.5 1.5 0 0 1 3 0V12M14 12V6.5a1.5 1.5 0 0 1 3 0V14M17 10a1.5 1.5 0 0 1 3 0v4a7 7 0 0 1-7 7h-2c-2 0-4-1-5-2l-4-5a1.6 1.6 0 0 1 2.6-1.9L8 15',
    sticky: 'M5 3h14v10l-6 8H5zM19 13h-6v8',
    frame: 'M4 7h16M4 17h16M7 4v16M17 4v16',
    type: 'M4 6V4h16v2M12 4v16M9 20h6',
    square: 'M4 4h16v16H4z',
    circle: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z',
    diamond: 'M12 3l9 9-9 9-9-9z',
    arrow: 'M5 19 19 5M19 5h-8M19 5v8',
    line: 'M4 20 20 4',
    pen: 'm4 20 1-5L16 4l4 4L9 19zM13.5 6.5l4 4',
    network: 'M6 7a2.2 2.2 0 1 0 0-4.4A2.2 2.2 0 0 0 6 7ZM18 9a2.2 2.2 0 1 0 0-4.4A2.2 2.2 0 0 0 18 9ZM12 19.5a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4ZM7.8 6.4l7.8 1.6M7 8.8l3.7 6.5M16.4 11l-3.1 4.4',
    image: 'M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M15 8.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z',
    undo: 'M3 7v6h6M3.5 13a9 9 0 1 0 2.6-6.4L3 9.5',
    redo: 'M21 7v6h-6M20.5 13a9 9 0 1 1-2.6-6.4L21 9.5',
    'zoom-in': 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM20 20l-3.6-3.6M11 8v6M8 11h6',
    'zoom-out': 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM20 20l-3.6-3.6M8 11h6',
    grid: 'M6 6h.01M12 6h.01M18 6h.01M6 12h.01M12 12h.01M18 12h.01M6 18h.01M12 18h.01M18 18h.01',
    'image-down': 'M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M12 2v6m0 0 2-2m-2 2-2-2',
    vector: 'M4 4h4v4H4zM16 16h4v4h-4zM8 6h8a2 2 0 0 1 2 2v8M6 8v8a2 2 0 0 0 2 2h8',
    download: 'M12 3v11m0 0 4-4m-4 4-4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2'
  };
  const d = P[name] || P.dot;
  return `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
}
