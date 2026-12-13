/**
 * Graph view — an interactive map of notes and their [[wiki links]].
 * Plain canvas + simple force layout; calmer than a hairball.
 */
import { openDialog } from './dialogs.js';
import { escapeHtml } from '../lib/utils.js';

export function openGraphView(store, { onOpenNote } = {}) {
  const canvasWrap = document.createElement('div');
  let dlg;
  dlg = openDialog({
    title: 'Карта связей',
    className: 'graph-dialog',
    body: `
      <div class="graph-toolbar">
        <input class="nf-input graph-search" placeholder="Найти заметку…" spellcheck="false">
        <label class="graph-toggle"><input type="checkbox" class="graph-labels" checked> подписи</label>
        <button class="btn ghost graph-reset">Центрировать</button>
      </div>
      <div class="graph-stage">
        <canvas class="graph-canvas"></canvas>
        <div class="graph-empty hidden">Пока нет связей. Ставьте [[Имя заметки]] внутри заметок — и они появятся здесь.</div>
      </div>
      <div class="graph-hover"></div>`,
    onMount(modal, api) {
      const canvas = modal.querySelector('.graph-canvas');
      const hover = modal.querySelector('.graph-hover');
      const stage = modal.querySelector('.graph-stage');
      const labelsInput = modal.querySelector('.graph-labels');
      const search = modal.querySelector('.graph-search');
      const ctx = canvas.getContext && canvas.getContext('2d');
      if (!ctx) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);

      // Build graph
      const notes = store.notes.filter(n => n.kind === 'note');
      const nodes = notes.map((n, i) => ({
        id: n.id, title: n.title || 'Без названия', emoji: n.emoji, kind: n.kind,
        x: Math.cos(i * 2.399) * 180 + 260, y: Math.sin(i * 2.399) * 180 + 240,
        vx: 0, vy: 0, degree: 0
      }));
      const byTitle = new Map(nodes.map(n => [String(n.title).toLowerCase(), n]));
      const links = [];
      for (const n of notes) {
        const raw = String(n.preview || '');
        const re = /\[\[([^\]\n]{1,200})\]\]/g;
        let m;
        while ((m = re.exec(raw))) {
          const target = byTitle.get(m[1].split('|')[0].trim().toLowerCase());
          if (target) { links.push({ a: n.id, b: target.id }); }
        }
      }
      const byId = new Map(nodes.map(n => [n.id, n]));
      for (const l of links) { byId.get(l.a).degree++; byId.get(l.b).degree++; }
      const linked = nodes.filter(n => n.degree > 0);
      const lonely = nodes.filter(n => n.degree === 0);

      let W = 0, H = 0, zoom = 1, panX = 0, panY = 0;
      const toScreen = (x, y) => ({ x: (x - panX) * zoom + W / 2, y: (y - panY) * zoom + H / 2 });
      const toWorld = (x, y) => ({ x: (x - W / 2) / zoom + panX, y: (y - H / 2) / zoom + panY });

      function resize() {
        const r = stage.getBoundingClientRect();
        W = r.width; H = r.height;
        canvas.width = W * dpr; canvas.height = H * dpr;
        canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }

      let alpha = 0.12;
      function step() {
        // Repulsion
        for (let i = 0; i < linked.length; i++) {
          const a = linked[i];
          for (let j = i + 1; j < linked.length; j++) {
            const b = linked[j];
            let dx = a.x - b.x, dy = a.y - b.y;
            const d2 = dx * dx + dy * dy || 1;
            const f = 5000 / d2;
            const d = Math.sqrt(d2);
            dx /= d; dy /= d;
            a.vx += dx * f; a.vy += dy * f;
            b.vx -= dx * f; b.vy -= dy * f;
          }
        }
        // Attraction along links
        for (const l of links) {
          const a = byId.get(l.a), b = byId.get(l.b);
          const dx = b.x - a.x, dy = b.y - a.y;
          const d = Math.hypot(dx, dy) || 1;
          const f = (d - 120) * 0.012;
          a.vx += (dx / d) * f; a.vy += (dy / d) * f;
          b.vx -= (dx / d) * f; b.vy -= (dy / d) * f;
        }
        // Gravity toward center
        for (const n of linked) {
          n.vx -= n.x * 0.004; n.vy -= n.y * 0.004;
          n.vx *= 0.86; n.vy *= 0.86;
          n.x += n.vx; n.y += n.vy;
        }
        alpha *= 0.99;
      }

      let hoverNode = null;
      const filterQuery = { q: '' };
      const visible = (n) => !filterQuery.q || n.title.toLowerCase().includes(filterQuery.q);

      function draw() {
        const dark = document.documentElement.dataset.theme === 'dark';
        ctx.clearRect(0, 0, W, H);
        ctx.fillStyle = dark ? '#101113' : '#fbfbfc';
        ctx.fillRect(0, 0, W, H);

        const nodeColor = (n) => {
          if (!visible(n)) return dark ? '#2a2c31' : '#e6e7ea';
          if (hoverNode === n) return dark ? '#8fb4ff' : '#2f6fe0';
          return dark ? '#cfd3da' : '#3a3d44';
        };

        // Links
        for (const l of links) {
          const a = byId.get(l.a), b = byId.get(l.b);
          if (!a || !b) continue;
          const pa = toScreen(a.x, a.y), pb = toScreen(b.x, b.y);
          ctx.strokeStyle = dark ? 'rgba(255,255,255,.13)' : 'rgba(20,20,40,.13)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(pa.x, pa.y);
          ctx.lineTo(pb.x, pb.y);
          ctx.stroke();
        }
        // Lonely nodes: small dots around
        for (const n of lonely) {
          if (!visible(n)) continue;
          const p = toScreen(n.x, n.y);
          ctx.fillStyle = dark ? 'rgba(255,255,255,.2)' : 'rgba(20,20,40,.18)';
          ctx.beginPath(); ctx.arc(p.x, p.y, 2.4 * zoom, 0, Math.PI * 2); ctx.fill();
        }
        // Linked nodes
        for (const n of linked) {
          if (!visible(n)) continue;
          const p = toScreen(n.x, n.y);
          const r = Math.min(14, 5 + Math.sqrt(n.degree) * 2.6) * zoom;
          ctx.fillStyle = nodeColor(n);
          ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
          if (labelsInput.checked || hoverNode === n) {
            ctx.fillStyle = dark ? '#d7dae0' : '#2c2f36';
            ctx.font = `${Math.max(10, 12 * zoom)}px Inter, system-ui, sans-serif`;
            ctx.textAlign = 'center';
            ctx.fillText(fit(n.title, 24), p.x, p.y + r + 15);
          }
        }
        // Hover tooltip card
        if (hoverNode) {
          const p = toScreen(hoverNode.x, hoverNode.y);
          hover.style.display = 'block';
          hover.style.left = Math.min(W - 230, p.x + 16) + 'px';
          hover.style.top = Math.max(8, p.y - 40) + 'px';
          hover.innerHTML = `<b>${hoverNode.emoji || '📝'} ${escapeHtml(hoverNode.title)}</b><span>${hoverNode.degree} ${hoverNode.degree === 1 ? 'связь' : 'связей'}</span>`;
        } else {
          hover.style.display = 'none';
        }
      }

      function loop() {
        for (let i = 0; i < 2; i++) step();
        draw();
        modal._raf = requestAnimationFrame(loop);
      }

      // Pointer interactions
      let drag = null;
      canvas.addEventListener('pointerdown', (e) => {
        const p = { x: e.offsetX, y: e.offsetY };
        const world = toWorld(p.x, p.y);
        const hit = [...linked, ...lonely].find(n => {
          const s = toScreen(n.x, n.y);
          return Math.hypot(s.x - p.x, s.y - p.y) < 14;
        });
        if (hit) { drag = { node: hit, start: world }; canvas.style.cursor = 'grabbing'; }
        else { drag = { pan: true, start: p, panX, panY }; }
      });
      canvas.addEventListener('pointermove', (e) => {
        const p = { x: e.offsetX, y: e.offsetY };
        if (drag?.node) {
          const world = toWorld(p.x, p.y);
          drag.node.x += world.x - drag.start.x;
          drag.node.y += world.y - drag.start.y;
          drag.start = world;
        } else if (drag?.pan) {
          panX = drag.panX - (p.x - drag.start.x) / zoom;
          panY = drag.panY - (p.y - drag.start.y) / zoom;
        } else {
          const hit = [...linked, ...lonely].find(n => {
            const s = toScreen(n.x, n.y);
            return Math.hypot(s.x - p.x, s.y - p.y) < 14;
          });
          hoverNode = hit || null;
          canvas.style.cursor = hit ? 'pointer' : 'default';
        }
      });
      canvas.addEventListener('pointerup', () => { drag = null; canvas.style.cursor = 'default'; });
      canvas.addEventListener('click', (e) => {
        const p = { x: e.offsetX, y: e.offsetY };
        const hit = [...linked, ...lonely].find(n => {
          const s = toScreen(n.x, n.y);
          return Math.hypot(s.x - p.x, s.y - p.y) < 14;
        });
        if (hit) { api.close(hit.id); onOpenNote?.(hit.id); }
      });
      canvas.addEventListener('wheel', (e) => {
        e.preventDefault();
        zoom = Math.min(3, Math.max(0.3, zoom * (e.deltaY > 0 ? 0.92 : 1.08)));
      }, { passive: false });
      search.addEventListener('input', () => { filterQuery.q = search.value.toLowerCase(); });
      modal.querySelector('.graph-reset').addEventListener('click', () => { zoom = 1; panX = 0; panY = 0; });
      modal.addEventListener('close', () => cancelAnimationFrame(modal._raf));

      resize();
      modal.querySelector('.graph-empty').classList.toggle('hidden', linked.length > 0 || lonely.length < 2);
      requestAnimationFrame(() => {
        const ro = new ResizeObserver(resize);
        ro.observe(stage);
        loop();
      });
      modal.addEventListener('nf:closed', () => cancelAnimationFrame(modal._raf));
      // Also stop when removed
      const obs = new MutationObserver(() => {
        if (!document.body.contains(modal)) { cancelAnimationFrame(modal._raf); obs.disconnect(); }
      });
      obs.observe(document.body, { childList: true, subtree: true });
    }
  });
  return dlg;
}

function fit(s, n) {
  s = String(s || '');
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}
