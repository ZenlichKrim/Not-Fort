/**
 * Code-run panel — Run button for JS snippets inside code blocks.
 * Renders a console panel under the block: logs, result, run time.
 */
import { runJs } from '../jsblock/runner.js';

export async function runCodeBlock(pre, editor) {
  const code = pre.querySelector('code')?.textContent || '';
  const existing = pre.parentElement?.querySelector('.nf-console');
  if (existing) existing.remove();
  const panel = document.createElement('div');
  panel.className = 'nf-console';
  panel.contentEditable = 'false';
  panel.innerHTML = '<div class="console-head"><span>▶ выполняется…</span></div>';
  pre.insertAdjacentElement('afterend', panel);
  const started = performance.now();
  const res = await runJs(code);
  const ms = Math.round(performance.now() - started);
  const esc = (s) => String(s ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  panel.innerHTML = `
    <div class="console-head">
      <span class="${res.ok ? 'ok' : 'err'}">${res.ok ? '✓ выполнено' : '✗ ошибка'}</span>
      <span class="console-time">${ms} мс</span>
      <button class="console-copy" title="Скопировать вывод">⧉</button>
      <button class="console-close" title="Закрыть">✕</button>
    </div>
    ${(res.logs || []).length ? `<pre class="console-logs">${res.logs.map(l => `<span class="l-${l.level}">${esc(l.text)}</span>`).join('\n')}</pre>` : ''}
    ${res.ok ? `<pre class="console-result">→ ${esc(res.result)}</pre>` : `<pre class="console-error">${esc(res.error)}</pre>`}
  `;
  const output = (res.logs || []).map(l => l.text).join('\n') + (res.ok ? '\n→ ' + res.result : '\n✗ ' + res.error);
  panel.querySelector('.console-copy').addEventListener('click', () => {
    if (window.notfort) window.notfort.clipboard.writeText(output);
    else navigator.clipboard?.writeText(output);
  });
  panel.querySelector('.console-close').addEventListener('click', () => panel.remove());
}
