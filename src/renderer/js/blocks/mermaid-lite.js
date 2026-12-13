/**
 * mermaidLite — a tiny hand-rolled mapper from a Mermaid-ish syntax
 * (flowchart TD/LR, graph, node shapes, edges with labels) to clean inline SVG.
 * Not full Mermaid: just the 80% used in notes, rendered with our own layout.
 */
import { escapeHtml, uid } from '../lib/utils.js';

const NODE_RE = /([A-Za-zА-Яа-я0-9_]+)\s*(\(\[|\[\[|\[\(|\[|\{|\()?\s*"?([^"\]\)\}]*?)"?\s*(\)\]|\]\]|\)\]|\]|\}|\))?/;

export function renderMermaid(source, { theme = 'light', width = 700 } = {}) {
  const lines = String(source || '').split('\n').map(l => l.trim()).filter(Boolean);
  let dir = 'TD';
  const nodes = new Map();
  const edges = [];

  for (const line of lines) {
    const head = /^(flowchart|graph)\s+(TD|TB|LR|RL|BT)?/i.exec(line);
    if (head) { dir = (head[2] || 'TD').toUpperCase(); continue; }
    if (/^(subgraph|end|classDef|class |style |click )/i.test(line)) continue;

    // Edge patterns: A --> B, A -->|label| B, A -.-> B, A ==> B, A --- B
    const edgeMatch = /^(.+?)\s*(-{2,3}>|={2,3}>|-\.->|-{2,3}|--\s*[^->]+\s*-->)\s*(?:\|([^|]*)\|)?\s*(.+)$/.exec(line);
    if (edgeMatch) {
      const left = parseNode(edgeMatch[1]);
      const right = parseNode(edgeMatch[4]);
      if (left && right) {
        registerNode(nodes, left);
        registerNode(nodes, right);
        const arrow = edgeMatch[2];
        const label = (edgeMatch[3] || '').trim();
        edges.push({ from: left.id, to: right.id, label, dashed: arrow.startsWith('-.'), thick: arrow.startsWith('=') });
        continue;
      }
    }
    const single = parseNode(line);
    if (single) registerNode(nodes, single);
  }

  const list = [...nodes.values()];
  if (!list.length) return `<div class="mm-empty">Пустая схема — напишите, например:<pre>flowchart LR\n  Идея --> Прототип --> Тест</pre></div>`;

  const horizontal = dir === 'LR' || dir === 'RL';
  const levels = layoutLevels(list, edges, dir);
  const pad = 40;
  const gapX = horizontal ? 210 : 180;
  const gapY = horizontal ? 90 : 96;
  const positions = new Map();
  let maxX = 0, maxY = 0;

  for (const [nodeId, lvl] of levels.entries()) {
    const node = nodes.get(nodeId);
    if (horizontal) {
      node.x = pad + lvl * gapX;
      node.y = pad + (node._row ?? 0) * gapY;
    } else {
      node.x = pad + (node._row ?? 0) * gapX;
      node.y = pad + lvl * gapY;
    }
    maxX = Math.max(maxX, node.x + 150);
    maxY = Math.max(maxY, node.y + 60);
  }

  const svgW = Math.max(maxX + pad, 320);
  const svgH = Math.max(maxY + pad, 140);
  const dark = theme === 'dark';
  const c = dark
    ? { node: '#1b1d21', stroke: '#3a3d44', text: '#e6e7ea', edge: '#5b6068', label: '#9aa0a8' }
    : { node: '#ffffff', stroke: '#d9d9de', text: '#1d1d20', edge: '#b6b8bf', label: '#6b6f78' };

  let svg = `<svg class="mm-svg" viewBox="0 0 ${svgW} ${svgH}" width="${svgW}" height="${svgH}" xmlns="http://www.w3.org/2000/svg" font-family="Inter, system-ui, sans-serif">`;
  svg += `<defs><marker id="mm-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="${c.edge}"/></marker></defs>`;
  for (const e of edges) {
    const a = nodes.get(e.from);
    const b = nodes.get(e.to);
    if (!a || !b) continue;
    const aw = 150, ah = 46;
    const start = { x: a.x + aw / 2, y: a.y + ah / 2 };
    const end = { x: b.x + aw / 2, y: b.y + ah / 2 };
    const dx = end.x - start.x, dy = end.y - start.y;
    const len = Math.hypot(dx, dy) || 1;
    const sx = start.x + (dx / len) * (horizontal ? aw / 2 : ah / 2);
    const sy = start.y + (dy / len) * (horizontal ? ah / 2 : aw / 2);
    const ex = end.x - (dx / len) * (horizontal ? aw / 2 : ah / 2);
    const ey = end.y - (dy / len) * (horizontal ? ah / 2 : aw / 2);
    const midX = (sx + ex) / 2, midY = (sy + ey) / 2;
    const dash = e.dashed ? 'stroke-dasharray="5 4"' : '';
    svg += `<path d="M ${sx} ${sy} C ${midX} ${sy}, ${midX} ${ey}, ${ex} ${ey}" fill="none" stroke="${c.edge}" stroke-width="${e.thick ? 2.4 : 1.6}" ${dash} marker-end="url(#mm-arrow)"/>`;
    if (e.label) {
      const lw = Math.min(200, e.label.length * 7 + 12);
      svg += `<rect x="${midX - lw / 2}" y="${midY - 10}" width="${lw}" height="20" rx="6" fill="${c.node}" stroke="${c.stroke}"/>`;
      svg += `<text x="${midX}" y="${midY + 4}" text-anchor="middle" font-size="12" fill="${c.label}">${escapeHtml(e.label)}</text>`;
    }
  }
  for (const n of list) {
    const shape = n.shape;
    const w = 150, h = 46;
    if (shape === 'diamond' || shape === '{') {
      svg += `<polygon points="${n.x + w / 2},${n.y} ${n.x + w},${n.y + h / 2} ${n.x + w / 2},${n.y + h} ${n.x},${n.y + h / 2}" fill="${c.node}" stroke="${c.stroke}" stroke-width="1.6"/>`;
    } else if (shape === 'round' || shape === '(') {
      svg += `<rect x="${n.x}" y="${n.y}" width="${w}" height="${h}" rx="${h / 2}" fill="${c.node}" stroke="${c.stroke}" stroke-width="1.6"/>`;
    } else if (shape === 'circle') {
      svg += `<circle cx="${n.x + w / 2}" cy="${n.y + h / 2}" r="${h / 2}" fill="${c.node}" stroke="${c.stroke}" stroke-width="1.6"/>`;
    } else if (shape === 'subroutine') {
      svg += `<rect x="${n.x}" y="${n.y}" width="${w}" height="${h}" rx="6" fill="${c.node}" stroke="${c.stroke}" stroke-width="1.6"/><path d="M ${n.x + 10} ${n.y} v ${h} M ${n.x + w - 10} ${n.y} v ${h}" stroke="${c.stroke}" stroke-width="1.2"/>`;
    } else if (shape === 'db') {
      svg += `<path d="M ${n.x} ${n.y + 8} a ${w / 2} 10 0 0 1 ${w} 0 v ${h - 16} a ${w / 2} 10 0 0 1 -${w} 0 z" fill="${c.node}" stroke="${c.stroke}" stroke-width="1.6"/>`;
    } else {
      svg += `<rect x="${n.x}" y="${n.y}" width="${w}" height="${h}" rx="10" fill="${c.node}" stroke="${c.stroke}" stroke-width="1.6"/>`;
    }
    const text = n.label || n.id;
    const lines2 = wrapText(text, 19);
    const startY = n.y + h / 2 - ((lines2.length - 1) * 7);
    lines2.forEach((ln, i) => {
      svg += `<text x="${n.x + w / 2}" y="${startY + i * 15 + 4}" text-anchor="middle" font-size="13" font-weight="500" fill="${c.text}">${escapeHtml(ln)}</text>`;
    });
  }
  svg += '</svg>';
  return svg;
}

function parseNode(raw) {
  const s = String(raw || '').trim().replace(/;$/, '');
  if (!s) return null;
  const m = /^([A-Za-zА-Яа-я0-9_]+)\s*(\(\[|\[\[|\[\(|\{\{|\[|\{|\()?\s*(?:"([^"]*)"|([^"\]\)\}\/]*?))?\s*(\)\]|\]\]|\]|\)|\})?$/.exec(s);
  if (!m) {
    const plain = /^[A-Za-zА-Яа-я0-9_]+$/.exec(s);
    return plain ? { id: s, label: s, shape: 'rect' } : null;
  }
  const label = (m[3] ?? m[4] ?? m[1]).trim();
  const open = m[2] || '';
  let shape = 'rect';
  if (open === '([' || m[5] === ')') shape = 'round';
  if (open === '[[' || m[5] === ']]') shape = 'subroutine';
  if (open === '[(' || m[5] === ')]') shape = 'db';
  if (open === '{' || m[5] === '}') shape = 'diamond';
  if (open === '((' && m[5] === '))') shape = 'circle';
  return { id: m[1], label, shape };
}

function registerNode(map, n) {
  if (!map.has(n.id)) map.set(n.id, { ...n, x: 0, y: 0, _row: 0 });
  else if (n.label && n.label !== n.id) { const cur = map.get(n.id); if (cur.label === cur.id) cur.label = n.label; }
}

function layoutLevels(nodes, edges, dir) {
  const ids = nodes.map(n => n.id);
  const incoming = new Map(ids.map(id => [id, 0]));
  const adj = new Map(ids.map(id => [id, []]));
  for (const e of edges) {
    if (!adj.has(e.from) || !incoming.has(e.to)) continue;
    adj.get(e.from).push(e.to);
    incoming.set(e.to, (incoming.get(e.to) || 0) + 1);
  }
  const level = new Map(ids.map(id => [id, 0]));
  const queue = ids.filter(id => !incoming.get(id));
  const seen = new Set();
  while (queue.length) {
    const id = queue.shift();
    if (seen.has(id)) continue;
    seen.add(id);
    for (const next of adj.get(id) || []) {
      level.set(next, Math.max(level.get(next) || 0, (level.get(id) || 0) + 1));
      incoming.set(next, incoming.get(next) - 1);
      if (incoming.get(next) <= 0) queue.push(next);
    }
  }
  if (dir === 'BT' || dir === 'RL') {
    const max = Math.max(...level.values());
    for (const [k, v] of level) level.set(k, max - v);
  }
  // Row assignment for siblings to avoid overlap (nodes is an array here).
  const byLevel = new Map();
  for (const [id, l] of level) {
    if (!byLevel.has(l)) byLevel.set(l, []);
    byLevel.get(l).push(id);
  }
  for (const [, idsAt] of byLevel) idsAt.forEach((id, i) => {
    const node = nodes.find(n => n.id === id);
    if (node) node._row = i;
  });
  return level;
}

function wrapText(text, size) {
  const words = String(text).split(/\s+/);
  const out = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > size) { if (cur) out.push(cur); cur = w; }
    else cur = (cur + ' ' + w).trim();
  }
  if (cur) out.push(cur);
  return out.slice(0, 3);
}
