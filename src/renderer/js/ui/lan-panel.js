/**
 * Phone panel — turn the desktop app into a tiny web server for the local
 * network, so a phone runs the same build with no install and no cloud.
 * In the web/PWA build there is no desktop host, so the panel explains that
 * and offers the sync path instead.
 */

function api() {
  return window.notfort?.app || null;
}

function qrSvg(text) {
  // A dependency-free, compact QR encoder is overkill here: the address is
  // short and typed once. Show a copy button instead of a fake code.
  return '';
}

export function mountLanPanel(root, { toast } = {}) {
  const nb = api();
  const isDesktop = !!(nb && typeof nb.lanStart === 'function');

  root.innerHTML = `
    <div class="lan-card">
      <div class="lan-row">
        <div>
          <div class="lan-title">Телефон рядом</div>
          <div class="lan-hint">${isDesktop
            ? 'Приложение запустит адрес в вашей сети. Телефон подключится к нему как к сайту и его можно добавить на главный экран.'
            : 'Это уже веб-версия — откройте её на телефоне и добавьте на главный экран. Адрес в настольном приложении: Настройки → Телефон.'}</div>
        </div>
        ${isDesktop ? '<button class="btn primary lan-toggle" type="button">Включить</button>' : ''}
      </div>
      <div class="lan-status" hidden>
        <div class="lan-urls"></div>
        <p class="muted lan-note">Телефон и компьютер должны быть в одной Wi-Fi сети. Если адрес не открывается — проверьте, что сеть не «гостевая».</p>
      </div>
    </div>`;

  if (!isDesktop) return;

  const btn = root.querySelector('.lan-toggle');
  const status = root.querySelector('.lan-status');
  const urls = root.querySelector('.lan-urls');
  let running = false;

  const paint = (res) => {
    running = !!res?.running;
    btn.textContent = running ? 'Выключить' : 'Включить';
    btn.classList.toggle('primary', !running);
    status.hidden = !running;
    if (!running) return;
    const list = (res.urls || []).filter(Boolean);
    urls.innerHTML = list.length
      ? list.map((u) => `<div class="lan-url"><code>${u}</code><button class="icon-btn sm" type="button" data-copy="${u}" title="Скопировать">⧉</button></div>`).join('')
      : '<div class="lan-url"><code>Адрес не найден — проверьте подключение к сети</code></div>';
  };

  nb.lanStatus?.().then((res) => {
    paint(res);
    // Auto-start when the user has used it before.
    if (res && !res.running && res.enabled) nb.lanStart?.().then(paint).catch(() => {});
  }).catch(() => {});

  btn.addEventListener('click', async () => {
    btn.disabled = true;
    try {
      const res = running ? await nb.lanStop() : await nb.lanStart();
      paint(res);
      if (running) toast?.('Телефонный адрес включён');
      else toast?.('Адрес выключен');
    } catch (e) {
      toast?.('Не удалось запустить: ' + (e?.message || 'ошибка'));
    } finally {
      btn.disabled = false;
    }
  });

  urls.addEventListener('click', (e) => {
    const b = e.target.closest('[data-copy]');
    if (!b) return;
    navigator.clipboard?.writeText(b.dataset.copy).then(() => toast?.('Адрес скопирован')).catch(() => {});
  });
}
