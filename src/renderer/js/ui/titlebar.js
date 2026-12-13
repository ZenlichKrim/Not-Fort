/**
 * Titlebar — breadcrumb, theme cycle, save indicator.
 */
import { icon } from '../icons.js';
import { setIcon } from '../icons.js';

export function mountTitlebar({ onTheme, getTheme }) {
  const themeBtn = document.getElementById('btn-theme');
  const crumb = document.getElementById('tb-crumb');

  const paintTheme = () => {
    // Base icon on the DOM, the single source of truth after any theme change.
    const dark = document.documentElement.dataset.theme === 'dark';
    themeBtn.innerHTML = dark ? icon('moon', 17) : icon('sun', 17);
    themeBtn.title = dark ? 'Тёмная тема (Ctrl+Shift+D)' : 'Светлая тема (Ctrl+Shift+D)';
  };

  themeBtn.addEventListener('click', async () => {
    await Promise.resolve(onTheme());
    paintTheme();
  });

  document.addEventListener('nf:theme', paintTheme);
  paintTheme();

  return {
    setCrumb(text, hint = '') {
      crumb.innerHTML = `<span class="tb-crumb-folder">${hint}</span><span class="tb-crumb-sep">/</span><span class="tb-crumb-title">${escapeHtml(text)}</span>`;
      crumb.dataset.title = text;
    },
    paintTheme
  };
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}
