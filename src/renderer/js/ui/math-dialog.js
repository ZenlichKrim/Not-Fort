/**
 * Formula (LaTeX) composer with live KaTeX preview and a symbol quick-pad.
 */
import katex from 'katex';
import { openDialog } from './dialogs.js';
import { escapeHtml } from '../lib/utils.js';

const QUICK = [
  ['\\frac{a}{b}', 'a/b'], ['\\sqrt{x}', '√'], ['x^{2}', 'x²'], ['x_{i}', 'xᵢ'],
  ['\\sum_{i=1}^{n}', 'Σ'], ['\\int_{a}^{b}', '∫'], ['\\prod', '∏'], ['\\lim_{x \\to 0}', 'lim'],
  ['\\alpha', 'α'], ['\\beta', 'β'], ['\\gamma', 'γ'], ['\\delta', 'δ'], ['\\pi', 'π'], ['\\theta', 'θ'], ['\\lambda', 'λ'], ['\\mu', 'μ'], ['\\sigma', 'σ'], ['\\omega', 'ω'],
  ['\\infty', '∞'], ['\\pm', '±'], ['\\times', '×'], ['\\div', '÷'], ['\\leq', '≤'], ['\\geq', '≥'], ['\\neq', '≠'], ['\\approx', '≈'],
  ['\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}', 'matrix'], ['\\vec{v}', 'v⃗'], ['\\hat{x}', 'x̂'], ['\\bar{x}', 'x̄'],
  ['\\left( \\right)', '( )'], ['\\left[ \\right]', '[ ]'], ['\\begin{cases} a \\\\ b \\end{cases}', 'cases'],
  ['\\mathbb{R}', 'ℝ'], ['\\mathbb{N}', 'ℕ'], ['\\forall', '∀'], ['\\exists', '∃'], ['\\in', '∈'], ['\\subset', '⊂']
];

export function openMathDialog(editor, mode = 'block', initial = '') {
  let dlg;
  dlg = openDialog({
    title: mode === 'inline' ? 'Формула в строке' : 'Формула',
    className: 'math-dialog',
    body: `
      <div class="math-wrap">
        <div class="math-input-wrap">
          <textarea class="nf-input math-input" spellcheck="false" rows="4" placeholder="E = mc^2">${escapeHtml(initial)}</textarea>
          <div class="math-quick">${QUICK.map(([tex, label]) => `<button class="math-chip" data-tex="${escapeHtml(tex)}" title="${escapeHtml(tex)}">${label}</button>`).join('')}</div>
        </div>
        <div class="math-preview"><div class="math-preview-inner">Введите формулу…</div></div>
      </div>`,
    footer: `<label class="math-mode"><input type="checkbox" class="math-inline" ${mode === 'inline' ? 'checked' : ''}> В строке</label><button class="btn ghost nf-cancel">Отмена</button><button class="btn primary nf-primary">Вставить</button>`,
    onMount(modal, api) {
      const input = modal.querySelector('.math-input');
      const preview = modal.querySelector('.math-preview-inner');
      const inline = modal.querySelector('.math-inline');
      const update = () => {
        const tex = input.value.trim();
        if (!tex) { preview.textContent = 'Введите формулу…'; return; }
        try {
          preview.innerHTML = katex.renderToString(tex, { throwOnError: true, displayMode: !inline.checked });
          preview.classList.remove('err');
        } catch (e) {
          preview.textContent = e.message;
          preview.classList.add('err');
        }
      };
      input.addEventListener('input', update);
      inline.addEventListener('change', update);
      modal.querySelectorAll('.math-chip').forEach(b => b.addEventListener('click', () => {
        const tex = b.dataset.tex;
        const start = input.selectionStart;
        const end = input.selectionEnd;
        input.value = input.value.slice(0, start) + tex + input.value.slice(end);
        input.focus();
        input.setSelectionRange(start + tex.length, start + tex.length);
        update();
      }));
      modal.querySelector('.nf-primary').addEventListener('click', () => {
        const tex = input.value.trim();
        if (!tex) { api.close(null); return; }
        const isInline = inline.checked;
        editor.chain().focus().insertContent(isInline
          ? { type: 'mathInline', attrs: { latex: tex } }
          : { type: 'mathBlock', attrs: { latex: tex } }
        ).run();
        if (isInline) editor.chain().focus().insertContent(' ').run();
        api.close(true);
      });
      modal.querySelector('.nf-cancel').addEventListener('click', () => api.close(null));
      update();
    }
  });
  return dlg;
}

export function showMathMenu(anchor, editor) {
  const rect = anchor.getBoundingClientRect();
  import('./dialogs.js').then(({ openMenu }) => {
    openMenu(rect, [
      { label: 'Формула', icon: 'sigma', run: () => openMathDialog(editor, 'block') },
      { label: 'Формула в строке', icon: 'radical', run: () => openMathDialog(editor, 'inline') }
    ], { align: 'start', width: 210 }).then(it => it?.run?.());
  });
}
