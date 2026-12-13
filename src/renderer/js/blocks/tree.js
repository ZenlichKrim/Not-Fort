/**
 * Tree — a lightweight, keyboard-friendly nested list for planning.
 * Data: array of { id, text, checked?, collapsed?, children: [] }
 */
import { uid, escapeHtml } from '../lib/utils.js';

export function normalizeTree(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.map(n => ({
    id: n.id || uid('t'),
    text: String(n.text ?? ''),
    checked: !!n.checked,
    collapsed: !!n.collapsed,
    children: normalizeTree(n.children || [])
  }));
}

export function countNodes(nodes) {
  return nodes.reduce((acc, n) => acc + 1 + countNodes(n.children), 0);
}

export function renderTree({ data = '', onChange, readonly = false }) {
  let nodes = [];
  try { nodes = normalizeTree(JSON.parse(decodeURIComponent(data || ''))); } catch { nodes = []; }

  const host = document.createElement('div');
  host.className = 'nf-tree';
  host.contentEditable = 'false';

  const commit = () => onChange?.(encodeURIComponent(JSON.stringify(nodes)));

  const draw = () => {
    host.innerHTML = '';
    const root = document.createElement('div');
    root.className = 'tree-root';
    root.appendChild(renderList(nodes, 0));
    host.appendChild(root);
    if (!readonly) {
      const add = document.createElement('button');
      add.className = 'tree-add-root';
      add.textContent = '+ пункт';
      add.addEventListener('click', () => { nodes.push(newNode()); commit(); draw(); });
      host.appendChild(add);
      const hint = document.createElement('div');
      hint.className = 'tree-hint';
      hint.textContent = 'Tab — вложить · Shift+Tab — поднять · Enter — новый пункт · Backspace — удалить';
      host.appendChild(hint);
    }
    if (!nodes.length && readonly) host.innerHTML = '<div class="tree-empty">Пустое дерево</div>';
  };

  const renderList = (list, depth) => {
    const ul = document.createElement('div');
    ul.className = 'tree-list';
    ul.dataset.depth = String(depth);
    list.forEach((node, index) => {
      const row = document.createElement('div');
      row.className = 'tree-row';
      row.style.setProperty('--depth', depth);
      row.innerHTML = `
        <span class="tree-grip" title="Перетащить">⠿</span>
        <button class="tree-caret ${node.children.length ? '' : 'empty'}" title="Свернуть">${node.collapsed ? '▸' : '▾'}</button>
        <input class="tree-check" type="checkbox" ${node.checked ? 'checked' : ''} title="Готово">
        <span class="tree-text" contenteditable="${readonly ? 'false' : 'true'}" spellcheck="false">${escapeHtml(node.text)}</span>
        <button class="tree-add" title="Добавить подпункт">+</button>
        <button class="tree-del" title="Удалить">×</button>
      `;
      const textEl = row.querySelector('.tree-text');
      textEl.addEventListener('input', () => { node.text = textEl.textContent; });
      textEl.addEventListener('blur', () => commit());
      textEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          list.splice(index + 1, 0, newNode());
          commit(); draw();
          focusText(list[index + 1].id);
        } else if (e.key === 'Tab') {
          e.preventDefault();
          if (e.shiftKey) outdent(list, index);
          else indent(list, index);
          commit(); draw();
          focusText(node.id);
        } else if (e.key === 'Backspace' && !node.text) {
          e.preventDefault();
          list.splice(index, 1);
          commit(); draw();
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          const next = list[index + (e.key === 'ArrowDown' ? 1 : -1)];
          if (next) focusText(next.id);
        }
      });
      row.querySelector('.tree-check').addEventListener('change', (e) => {
        node.checked = e.target.checked;
        row.classList.toggle('done', node.checked);
        commit();
      });
      row.querySelector('.tree-caret').addEventListener('click', () => {
        node.collapsed = !node.collapsed;
        commit(); draw();
      });
      row.querySelector('.tree-add').addEventListener('click', () => {
        node.children.push(newNode());
        node.collapsed = false;
        commit(); draw();
        focusText(node.children[node.children.length - 1].id);
      });
      row.querySelector('.tree-del').addEventListener('click', () => {
        list.splice(index, 1);
        commit(); draw();
      });
      row.querySelector('.tree-grip').addEventListener('pointerdown', (e) => startDrag(e, node, list, index));
      if (node.checked) row.classList.add('done');
      ul.appendChild(row);
      if (node.children.length && !node.collapsed) {
        const wrap = document.createElement('div');
        wrap.className = 'tree-children';
        wrap.appendChild(renderList(node.children, depth + 1));
        ul.appendChild(wrap);
      }
    });
    return ul;
  };

  const newNode = () => ({ id: uid('t'), text: '', checked: false, collapsed: false, children: [] });

  const focusText = (id) => {
    const find = (list) => {
      for (const n of list) {
        if (n.id === id) return n;
        const r = find(n.children);
        if (r) return r;
      }
      return null;
    };
    const node = find(nodes);
    if (!node) return;
    requestAnimationFrame(() => {
      const rows = [...host.querySelectorAll('.tree-row')];
      const idx = rows.findIndex(r => r.querySelector('.tree-text') && r.querySelector('.tree-text').textContent === node.text);
      const el = rows[idx]?.querySelector('.tree-text');
      if (el) { el.focus(); selectEnd(el); }
    });
  };

  const indent = (list, index) => {
    if (index === 0) return;
    const [node] = list.splice(index, 1);
    list[index - 1].children.push(node);
    list[index - 1].collapsed = false;
  };
  const outdent = (list, index) => {
    // Move a node up one level: find the list that owns it.
    const parent = findParent(nodes, list);
    if (!parent) return;
    const grandIndex = parent.list.indexOf(parent.node);
    const [node] = list.splice(index, 1);
    parent.list.splice(grandIndex + 1, 0, node);
  };

  // Drag & drop reorder.
  let dragState = null;
  const startDrag = (e, node, list, index) => {
    e.preventDefault();
    dragState = { node, list, index, targetList: null, targetIndex: -1 };
    const ghost = document.createElement('div');
    ghost.className = 'tree-ghost';
    ghost.textContent = node.text || '(пусто)';
    document.body.appendChild(ghost);
    const move = (ev) => {
      ghost.style.left = ev.clientX + 12 + 'px';
      ghost.style.top = ev.clientY + 12 + 'px';
      const row = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.tree-row');
      host.querySelectorAll('.tree-row').forEach(r => r.classList.remove('drop-above', 'drop-below', 'drop-inside'));
      if (!row) return;
      const r = row.getBoundingClientRect();
      const zone = (ev.clientY - r.top) / r.height;
      row.classList.add(zone < 0.3 ? 'drop-above' : zone > 0.7 ? 'drop-below' : 'drop-inside');
    };
    const drop = (ev) => {
      const row = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.tree-row');
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', drop);
      ghost.remove();
      host.querySelectorAll('.tree-row').forEach(r => r.classList.remove('drop-above', 'drop-below', 'drop-inside'));
      if (!row || !dragState) { dragState = null; return; }
      const { list: srcList, node: srcNode } = dragState;
      const targetInfo = locateById(nodes, row.dataset.id || '');
      // Locate target by DOM order fallback: compute using text match.
      const rows = [...host.querySelectorAll('.tree-row')];
      const targetIndex = rows.indexOf(row);
      // Simplify: flatten order; append into target's children when hovering middle.
      const zone = (ev.clientY - row.getBoundingClientRect().top) / row.getBoundingClientRect().height;
      srcList.splice(srcList.indexOf(srcNode), 1);
      const target = findNodeByRowIndex(nodes, targetIndex);
      if (!target) { srcList.push(srcNode); }
      else if (zone < 0.3) {
        const parent = findParent(nodes, target.list);
        const at = target.list.indexOf(target.node);
        if (parent) parent.list.splice(parent.list.indexOf(parent.node) + 1, 0, srcNode);
        else target.list.splice(at, 0, srcNode);
      } else if (zone > 0.7) {
        const parent = findParent(nodes, target.list);
        if (parent) parent.list.splice(parent.list.indexOf(parent.node) + 1, 0, srcNode);
        else target.list.splice(target.list.indexOf(target.node) + 1, 0, srcNode);
      } else {
        target.node.children.push(srcNode);
        target.node.collapsed = false;
      }
      dragState = null;
      commit();
      draw();
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', drop, { once: true });
  };

  draw();
  host.setData = (encoded) => {
    try { nodes = normalizeTree(JSON.parse(decodeURIComponent(encoded || ''))); } catch { nodes = []; }
    draw();
  };
  return host;
}

function findParent(nodes, list, parent = null) {
  if (nodes === list) return parent;
  for (const n of nodes) {
    if (n.children === list) return { list: nodes, node: n };
    const r = findParent(n.children, list, { list: nodes, node: n });
    if (r) return r;
  }
  return null;
}

function findNodeByRowIndex(nodes, index) {
  const flat = [];
  const walk = (list) => {
    for (const n of list) {
      flat.push({ list, node: n });
      if (n.children.length && !n.collapsed) walk(n.children);
    }
  };
  walk(nodes);
  return flat[index] || null;
}

function locateById() { return null; }

function selectEnd(el) {
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}
