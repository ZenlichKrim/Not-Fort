/**
 * Settings panel — appearance, editor, data, security.
 */
import { openDialog, toast, confirmDialog } from './dialogs.js';
import { loadSettings, saveSettings, resetSettings, resolveTheme } from '../lib/settings.js';
import { formatBytes } from '../lib/utils.js';
import { icon } from '../icons.js';

export function openSettings({ store, app, onChange } = {}) {
  const s = loadSettings();
  let dlg;
  dlg = openDialog({
    title: 'Настройки',
    className: 'settings-dialog',
    body: `
      <div class="settings-layout">
        <nav class="settings-nav">
          <button class="active" data-sec="look">Вид</button>
          <button data-sec="editor">Редактор</button>
          <button data-sec="data">Данные</button>
          <button data-sec="security">Защита</button>
          <button data-sec="phone">Телефон</button>
          <button data-sec="sync">Синхронизация</button>
          <button data-sec="about">О приложении</button>
        </nav>
        <div class="settings-body">
          <section data-sec="look">
            <h3>Тема</h3>
            <div class="seg" data-key="theme">
              ${[['system', 'Системная'], ['light', 'Светлая'], ['dark', 'Тёмная']].map(([v, l]) =>
                `<button data-v="${v}" class="${s.theme === v ? 'on' : ''}">${l}</button>`).join('')}
            </div>
            <h3>Шрифт текста</h3>
            <div class="seg" data-key="fontFamily">
              ${[['sans', 'Sans'], ['serif', 'Serif'], ['mono', 'Mono']].map(([v, l]) =>
                `<button data-v="${v}" class="${s.fontFamily === v ? 'on' : ''}">${l}</button>`).join('')}
            </div>
            <h3>Размер текста</h3>
            <div class="seg" data-key="fontSize">
              ${[['compact', 'Компактный'], ['normal', 'Обычный'], ['large', 'Крупный']].map(([v, l]) =>
                `<button data-v="${v}" class="${s.fontSize === v ? 'on' : ''}">${l}</button>`).join('')}
            </div>
            <h3>Ширина колонки</h3>
            <div class="seg" data-key="width">
              ${[['narrow', 'Узкая'], ['comfortable', 'Удобная'], ['wide', 'Широкая']].map(([v, l]) =>
                `<button data-v="${v}" class="${s.width === v ? 'on' : ''}">${l}</button>`).join('')}
            </div>
            <label class="switch-row"><span>Панель заметок свёрнута</span>
              <input type="checkbox" data-bool="sidebarCollapsed" ${s.sidebarCollapsed ? 'checked' : ''}></label>
            <label class="switch-row"><span>Панель структуры справа</span>
              <input type="checkbox" data-bool="inspectorOpen" ${s.inspectorOpen ? 'checked' : ''}></label>
          </section>
          <section data-sec="editor" hidden>
            <label class="switch-row"><span>Проверка орфографии</span>
              <input type="checkbox" data-bool="spellcheck" ${s.spellcheck ? 'checked' : ''}></label>
            <label class="switch-row"><span>Умные кавычки <small>«ёлочки» в русском тексте</small></span>
              <input type="checkbox" data-bool="smartQuotes" ${s.smartQuotes ? 'checked' : ''}></label>
            <label class="switch-row"><span>Запоминать действия <small>для графа активности</small></span>
              <input type="checkbox" data-bool="recordActivity" ${s.recordActivity ? 'checked' : ''}></label>
            <label class="switch-row"><span>Автовставка времени <small>Alt+T в тексте</small></span>
              <input type="checkbox" data-bool="autoTimestamps" ${s.autoTimestamps ? 'checked' : ''}></label>
            <label class="switch-row"><span>Спрашивать перед удалением</span>
              <input type="checkbox" data-bool="confirmDelete" ${s.confirmDelete ? 'checked' : ''}></label>
            <h3>Сортировка заметок</h3>
            <div class="seg" data-key="sort">
              ${[['updated', 'По изменению'], ['created', 'По созданию'], ['title', 'По алфавиту']].map(([v, l]) =>
                `<button data-v="${v}" class="${s.sort === v ? 'on' : ''}">${l}</button>`).join('')}
            </div>
          </section>
          <section data-sec="data" hidden>
            <div class="info-row"><span>Расположение</span><code>${escape(app?.dataPath || 'браузер')}</code></div>
            ${app ? `<button class="btn" data-act="open-folder">Открыть папку данных</button>` : ''}
            <div class="data-actions">
              <button class="btn" data-act="export-all">Экспорт всех заметок (Markdown + файлы)</button>
              <button class="btn" data-act="backup">Резервная копия (JSON)</button>
              <button class="btn" data-act="restore">Восстановить из копии…</button>
            </div>
            <div class="info-row"><span>Заметок</span><b>${store?.notes?.length ?? 0}</b></div>
            <div class="info-row"><span>Тип хранилища</span><b>${app ? 'Локальные файлы' : 'localStorage (демо)'}</b></div>
            <div class="danger-zone">
              <button class="btn danger-soft" data-act="reset-settings">Сбросить настройки</button>
            </div>
          </section>
          <section data-sec="security" hidden>
            <p class="muted">Not-Fort не отправляет ваши заметки в интернет. Всё хранится на этом компьютере.</p>
            <label class="switch-row"><span>Пароль на приложение</span>
              <input type="checkbox" data-act="lock" ${app?.isLocked ? 'checked' : ''}></label>
            <button class="btn" data-act="lock-now">Заблокировать сейчас <span class="kbd">Ctrl+Shift+L</span></button>
            <h3>Экспорт с шифрованием</h3>
            <p class="muted">Создайте зашифрованную резервную копию — она откроется только с вашим паролем.</p>
            <button class="btn" data-act="encrypted-backup">Шифрованная копия…</button>
          </section>
          <section data-sec="phone" hidden>
            <p class="muted">Откройте эту же сборку на телефоне по адресу ниже — без установки и интернета: телефон и компьютер должны быть в одной Wi-Fi сети.</p>
            <div class="lan-mount"></div>
          </section>
          <section data-sec="sync" hidden>
            <p class="muted">Необязательно. Без синхронизации приложение работает полностью локально и офлайн.</p>
            <div class="sync-mount"></div>
          </section>
          <section data-sec="about" hidden>
            <div class="about-mark">${icon('note', 28)}</div>
            <h3>Not-Fort <small>${escape(app?.version || '1.0.0')}</small></h3>
            <p>Минималистичный блокнот для заметок, досок, рисунков и сложных задач.<br>Сделан, чтобы думать спокойно.</p>
            <div class="info-row"><span>Платформа</span><b>${escape(app?.platform || 'web')}</b></div>
            <div class="info-row"><span>Горячие клавиши</span><button class="btn ghost sm" data-act="shortcuts">Открыть</button></div>
            <div class="info-row"><span>Сайт</span><button class="btn ghost sm" data-act="site">GitHub</button></div>
            <p class="muted tiny">Данные хранятся локально. Нет аккаунтов, нет отслеживания.</p>
          </section>
        </div>
      </div>`,
    footer: `<button class="btn ghost nf-done">Готово</button>`,
    onMount(modal, api) {
      const lanRoot = modal.querySelector('.lan-mount');
      if (lanRoot) import('./lan-panel.js').then(m => m.mountLanPanel(lanRoot, { toast })).catch(() => {});
      const syncRoot = modal.querySelector('.sync-mount');
      if (syncRoot) {
        import('./sync-panel.js').then(({ mountSyncPanel }) => {
          mountSyncPanel(syncRoot, {
            store,
            onChange: (_conf, opts) => {
              if (opts?.reload) api.close(null);
            }
          });
        });
      }
      modal.querySelectorAll('.settings-nav button').forEach(btn => btn.addEventListener('click', () => {
        modal.querySelectorAll('.settings-nav button').forEach(b => b.classList.toggle('active', b === btn));
        modal.querySelectorAll('.settings-body section').forEach(sec => { sec.hidden = sec.dataset.sec !== btn.dataset.sec; });
      }));
      modal.querySelectorAll('.seg').forEach(seg => seg.addEventListener('click', (e) => {
        const b = e.target.closest('button[data-v]');
        if (!b) return;
        seg.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
        saveSettings({ [seg.dataset.key]: b.dataset.v });
        onChange?.(seg.dataset.key, b.dataset.v);
      }));
      modal.querySelectorAll('[data-bool]').forEach(chk => chk.addEventListener('change', () => {
        saveSettings({ [chk.dataset.bool]: chk.checked });
        onChange?.(chk.dataset.bool, chk.checked);
      }));
      modal.querySelectorAll('[data-act]').forEach(b => b.addEventListener('click', async () => {
        const act = b.dataset.act;
        if (act === 'open-folder') app.openDataFolder();
        if (act === 'export-all') await app.exportAll();
        if (act === 'backup') await app.backupAll();
        if (act === 'restore') await app.restoreBackup();
        if (act === 'reset-settings') {
          if (await confirmDialog({ title: 'Сбросить настройки?', message: 'Внешний вид вернётся к стандарту. Заметки не пострадают.', okLabel: 'Сбросить', danger: true })) {
            resetSettings();
            onChange?.('reset', true);
            api.close(null);
            toast('Настройки сброшены');
          }
        }
        if (act === 'lock-now') { api.close(null); app.lockNow?.(); }
        if (act === 'encrypted-backup') { api.close(null); app.encryptedBackup?.(); }
        if (act === 'shortcuts') { api.close(null); app.showShortcuts?.(); }
        if (act === 'site') window.open('https://github.com/ZenlichKrim/Not-Fort', '_blank');
      }));
      modal.querySelector('.nf-done')?.addEventListener('click', () => api.close(null));
      modal.querySelector('.nf-dialog-close')?.addEventListener('click', () => api.close(null));
    }
  });
  return dlg;
}

export function openShortcuts() {
  const rows = [
    ['Ctrl/Cmd + N', 'Новая заметка'],
    ['Ctrl/Cmd + Shift + N', 'Новая доска'],
    ['Ctrl/Cmd + P', 'Быстрый поиск заметки'],
    ['Ctrl/Cmd + K', 'Поиск по тексту'],
    ['Ctrl/Cmd + \\', 'Свернуть панель заметок'],
    ['Ctrl/Cmd + ,', 'Настройки'],
    ['Ctrl/Cmd + Shift + D', 'Переключить тему'],
    ['Ctrl/Cmd + /', 'Эта справка'],
    ['Ctrl/Cmd + B / I / U', 'Жирный / курсив / подчёркнутый'],
    ['Ctrl/Cmd + E', 'Моноширинный текст'],
    ['Ctrl/Cmd + Shift + 7/8/9', 'Нумерация / список / чек-лист'],
    ['Ctrl/Cmd + Alt + 1/2/3', 'Заголовок 1 / 2 / 3'],
    ['/', 'Меню вставки блоков'],
    ['[[', 'Ссылка на другую заметку'],
    ['$…$', 'Встроенная формула'],
    ['$$…$$', 'Формула отдельным блоком'],
    ['Ctrl/Cmd + Z / Shift+Z', 'Отменить / повторить'],
    ['Ctrl/Cmd + Shift + L', 'Заблокировать приложение'],
    ['Alt + ↑/↓', 'Переместить блок']
  ];
  return openDialog({
    title: 'Горячие клавиши',
    className: 'shortcuts-dialog',
    body: `<div class="help-grid">${rows.map(([k, v]) => `<div class="help-row"><span class="kbd">${escape(k)}</span><span>${escape(v)}</span></div>`).join('')}</div>`
  });
}

function escape(s) {
  return String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}
