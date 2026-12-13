/**
 * DrawingCanvas — a compact SVG sketching surface that lives inside a note.
 * Strokes are pointer/pen/touch aware; stores JSON {v,w,h,strokes}.
 */
import { uid } from '../lib/utils.js';

const PALETTE = ['#1c1c1e', '#6b7280', '#ef4444', '#f97316', '#eab308', '#22c55e', '#0ea5e9', '#6366f1', '#a855f7', '#ec4899', '#ffffff'];

export class DrawingCanvas {
  constructor({ data = '', height = 340, onSave, store = null } = {}) {
    this.onSave = onSave;
    this.store = store;
    this.h = height;
    this.w = 0;
    this.tool = 'pen';
    this.color = '#1c1c1e';
    this.width = 3;
    this.strokes = [];
    this.redoStack = [];
    this.current = null;
    this.dpr = Math.min(2, window.devicePixelRatio || 1);

    this.el = document.createElement('div');
    this.el.className = 'nf-drawbox';
    this.el.innerHTML = `
      <div class="nf-drawbar">
        <div class="nf-draw-tools">
          <button class="dbtn active" data-tool="pen" title="Ручка (P)">✎</button>
          <button class="dbtn" data-tool="marker" title="Маркер (M)">🖍</button>
          <button class="dbtn" data-tool="eraser" title="Ластик (E)">⌫</button>
          <button class="dbtn" data-tool="line" title="Линия (L)">╱</button>
          <button class="dbtn" data-tool="arrow" title="Стрелка (A)">→</button>
          <button class="dbtn" data-tool="rect" title="Прямоугольник (R)">▭</button>
          <button class="dbtn" data-tool="ellipse" title="Овал (O)">◯</button>
        </div>
        <div class="nf-draw-colors">${PALETTE.map(c => `<button class="dcolor" data-color="${c}" style="--c:${c}" title="${c}"${c === '#1c1c1e' ? ' data-active="1"' : ''}></button>`).join('')}</div>
        <div class="nf-draw-sizing">
          <input type="range" min="1" max="18" value="3" class="dwidth" title="Толщина">
          <button class="dbtn" data-act="undo" title="Отменить (Ctrl+Z)">↺</button>
          <button class="dbtn" data-act="redo" title="Повторить">↻</button>
          <button class="dbtn" data-act="clear" title="Очистить">🗑</button>
          <button class="dbtn" data-act="export" title="Сохранить PNG">⬇</button>
        </div>
      </div>
      <div class="nf-draw-stage">
        <svg class="nf-draw-svg" xmlns="http://www.w3.org/2000/svg"></svg>
        <div class="nf-draw-empty">Рисуйте здесь — рука, мышь или перо</div>
      </div>
    `;
    this.svg = this.el.querySelector('svg');
    this.emptyHint = this.el.querySelector('.nf-draw-empty');
    this.bind();
    this.setData(data);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(this.el);
    requestAnimationFrame(() => this.resize());
  }

  bind() {
    const stage = this.el.querySelector('.nf-draw-stage');
    this.el.querySelectorAll('[data-tool]').forEach(b => b.addEventListener('click', () => {
      this.tool = b.dataset.tool;
      this.el.querySelectorAll('[data-tool]').forEach(x => x.classList.toggle('active', x === b));
      this.svg.style.cursor = this.tool === 'eraser' ? 'cell' : 'crosshair';
    }));
    this.el.querySelectorAll('[data-color]').forEach(b => b.addEventListener('click', () => {
      this.color = b.dataset.color;
      this.el.querySelectorAll('[data-color]').forEach(x => delete x.dataset.active);
      b.dataset.active = '1';
    }));
    const range = this.el.querySelector('.dwidth');
    range.addEventListener('input', () => { this.width = Number(range.value); });
    this.el.querySelectorAll('[data-act]').forEach(b => b.addEventListener('click', () => {
      const act = b.dataset.act;
      if (act === 'undo') this.undo();
      if (act === 'redo') this.redo();
      if (act === 'clear') this.clear();
      if (act === 'export') this.exportPng();
    }));

    stage.addEventListener('pointerdown', (e) => this.onDown(e));
    stage.addEventListener('pointermove', (e) => this.onMove(e));
    const up = (e) => this.onUp(e);
    stage.addEventListener('pointerup', up);
    stage.addEventListener('pointerleave', up);
    stage.addEventListener('pointercancel', up);
    stage.addEventListener('keydown', (e) => {
      if (e.key === 'z' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); this.undo(); }
    });
  }

  resize() {
    const rect = this.el.querySelector('.nf-draw-stage').getBoundingClientRect();
    this.w = Math.max(320, Math.round(rect.width));
    this.h = Math.max(160, Math.round(rect.height));
    this.svg.setAttribute('viewBox', `0 0 ${this.w} ${this.h}`);
    this.svg.setAttribute('width', this.w);
    this.svg.setAttribute('height', this.h);
    this.paint();
  }

  pos(e) {
    const rect = this.svg.getBoundingClientRect();
    const x = (e.clientX - rect.left) * (this.w / rect.width);
    const y = (e.clientY - rect.top) * (this.h / rect.height);
    return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
  }

  onDown(e) {
    if (e.button !== 0) return;
    e.preventDefault();
    this.svg.setPointerCapture?.(e.pointerId);
    const p = this.pos(e);
    if (this.tool === 'eraser') { this.erase(p); return; }
    this.redoStack = [];
    this.current = {
      id: uid('s'),
      tool: this.tool,
      color: this.color,
      width: this.width,
      points: [[p.x, p.y]],
      pressure: e.pressure && e.pressure !== 0.5 ? [e.pressure] : undefined
    };
    this.paint();
  }

  onMove(e) {
    if (!this.current) return;
    e.preventDefault();
    const p = this.pos(e);
    const pts = this.current.points;
    const last = pts[pts.length - 1];
    if (last && Math.hypot(p.x - last[0], p.y - last[1]) < 0.7) return;
    const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    for (const ev of events.length ? events : [e]) {
      const pp = this.pos(ev);
      pts.push([pp.x, pp.y]);
    }
    this.paint();
  }

  onUp() {
    if (!this.current) return;
    if (this.current.points.length < 2 && !['line', 'arrow', 'rect', 'ellipse'].includes(this.current.tool)) {
      this.current = null; this.paint(); return;
    }
    this.strokes.push(this.current);
    this.current = null;
    this.paint();
    this.commit();
  }

  erase(p) {
    const r = Math.max(12, this.width * 3);
    const before = this.strokes.length;
    this.strokes = this.strokes.filter(s => !s.points.some(([x, y]) => Math.hypot(x - p.x, y - p.y) < r));
    if (this.strokes.length !== before) { this.paint(); this.commit(); }
  }

  undo() {
    if (!this.strokes.length) return;
    this.redoStack.push(this.strokes.pop());
    this.paint();
    this.commit();
  }

  redo() {
    if (!this.redoStack.length) return;
    this.strokes.push(this.redoStack.pop());
    this.paint();
    this.commit();
  }

  clear() {
    if (!this.strokes.length) return;
    this.redoStack.push(...this.strokes);
    this.strokes = [];
    this.paint();
    this.commit();
  }

  paint() {
    this.emptyHint.style.display = this.strokes.length === 0 && !this.current ? '' : 'none';
    let out = '';
    for (const s of this.strokes) out += this.strokeToSvg(s);
    if (this.current) out += this.strokeToSvg(this.current);
    this.svg.innerHTML = out;
  }

  strokeToSvg(s) {
    const pts = s.points;
    if (!pts.length) return '';
    const col = s.tool === 'marker' ? hexA(s.color, 0.35) : s.color;
    const w = s.tool === 'marker' ? s.width * 2.4 : s.width;
    const dash = s.tool === 'marker' ? '' : '';
    if (pts.length === 1 && s.tool !== 'line') {
      return `<circle cx="${pts[0][0]}" cy="${pts[0][1]}" r="${w / 2}" fill="${col}"/>`;
    }
    if (['line', 'arrow', 'rect', 'ellipse'].includes(s.tool)) {
      const [x1, y1] = pts[0];
      const [x2, y2] = pts[pts.length - 1];
      const common = `fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`;
      if (s.tool === 'line') return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" ${common}/>`;
      if (s.tool === 'rect') return `<rect x="${Math.min(x1, x2)}" y="${Math.min(y1, y2)}" width="${Math.abs(x2 - x1)}" height="${Math.abs(y2 - y1)}" rx="4" ${common}/>`;
      if (s.tool === 'ellipse') return `<ellipse cx="${(x1 + x2) / 2}" cy="${(y1 + y2) / 2}" rx="${Math.abs(x2 - x1) / 2}" ry="${Math.abs(y2 - y1) / 2}" ${common}/>`;
      if (s.tool === 'arrow') {
        const ang = Math.atan2(y2 - y1, x2 - x1);
        const len = 11 + w * 1.6;
        const a1 = [x2 - len * Math.cos(ang - 0.42), y2 - len * Math.sin(ang - 0.42)];
        const a2 = [x2 - len * Math.cos(ang + 0.42), y2 - len * Math.sin(ang + 0.42)];
        return `<g><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" ${common}/><path d="M${a1[0]} ${a1[1]} L${x2} ${y2} L${a2[0]} ${a2[1]}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/></g>`;
      }
    }
    // Freehand: smooth quadratic path.
    let d = `M${pts[0][0]} ${pts[0][1]}`;
    for (let i = 1; i < pts.length - 1; i++) {
      const [x0, y0] = pts[i];
      const [x1, y1] = pts[i + 1];
      d += ` Q${x0} ${y0} ${(x0 + x1) / 2} ${(y0 + y1) / 2}`;
    }
    const last = pts[pts.length - 1];
    d += ` L${last[0]} ${last[1]}`;
    return `<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${dash}/>`;
  }

  data() {
    return encodeURIComponent(JSON.stringify({ v: 1, w: this.w, h: this.h, strokes: this.strokes }));
  }

  setData(encoded) {
    try {
      const parsed = JSON.parse(decodeURIComponent(encoded || ''));
      this.strokes = Array.isArray(parsed.strokes) ? parsed.strokes.filter(s => s && Array.isArray(s.points)) : [];
    } catch { this.strokes = []; }
    this.paint();
  }

  commit() { this.onSave?.(this.data()); }

  async exportPng() {
    // Serialize SVG with reversed theme handling to a PNG.
    const clone = this.svg.cloneNode(true);
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', this.w);
    clone.setAttribute('height', this.h);
    const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    bg.setAttribute('width', '100%');
    bg.setAttribute('height', '100%');
    bg.setAttribute('fill', getComputedStyle(document.documentElement).getPropertyValue('--bg') || '#ffffff');
    clone.insertBefore(bg, clone.firstChild);
    const svgText = new XMLSerializer().serializeToString(clone);
    const blob = new Blob([svgText], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
    const canvas = document.createElement('canvas');
    canvas.width = this.w * 2; canvas.height = this.h * 2;
    const ctx = canvas.getContext('2d');
    ctx.scale(2, 2);
    ctx.drawImage(img, 0, 0, this.w, this.h);
    URL.revokeObjectURL(url);
    const dataUrl = canvas.toDataURL('image/png');
    if (window.notfort) {
      await window.notfort.dialogs.saveBinary({ defaultName: 'рисунок.png', filters: [{ name: 'PNG', extensions: ['png'] }], data: dataUrl });
    } else {
      const a = document.createElement('a');
      a.href = dataUrl; a.download = 'рисунок.png'; a.click();
    }
  }

  destroy() { this.observer?.disconnect(); }
}

function hexA(hex, a) {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
  const n = parseInt(full, 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return `rgba(${r},${g},${b},${a})`;
}

/** Insert a standalone drawing block from the toolbar. */
export function insertDrawing(editor) {
  editor.chain().focus().insertContent({
    type: 'draw',
    attrs: { data: encodeURIComponent(JSON.stringify({ v: 1, w: 0, h: 0, strokes: [] })), height: 340 }
  }).run();
}
