/**
 * Sync panel — a short, plain-language setup for the one optional network
 * feature. Lives inside Settings → «Синхронизация».
 *
 * Two providers, same encrypted vault file:
 *   • Папка в облаке — point at a Drive/OneDrive/iCloud/Dropbox folder that the
 *     operating system already mirrors. No accounts, no tokens.
 *   • Google Drive — paste an OAuth access token; the app talks to Drive itself.
 */
import { toast, promptDialog, confirmDialog } from './dialogs.js';
import { loadSettings, saveSettings } from '../lib/settings.js';
import {
  SYNC_DEFAULTS, createFolderProvider, createDriveProvider, syncOnce, statsSummary
} from '../lib/sync.js';
import { formatDate } from '../lib/utils.js';

const GDRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const CLIENT_HINT = 'Вставьте access-токен Google OAuth со scope drive.file';

export function mountSyncPanel(root, { store, onChange } = {}) {
  const s = loadSettings();
  const conf = { ...SYNC_DEFAULTS, ...(s.sync || {}) };
  let provider = null;
  let lastStatus = conf.statusText || '';

  const saveConf = (patch) => {
    Object.assign(conf, patch);
    saveSettings({ sync: conf });
    onChange?.(conf);
  };

  root.innerHTML = `
    <div class="sync-panel">
      <label class="switch-row">
        <span>Синхронизация между устройствами
          <small>Один зашифрованный файл, ваши устройства его видят</small></span>
        <input type="checkbox" data-sync="enabled" ${conf.enabled ? 'checked' : ''}>
      </label>

      <div class="account-mount"></div>

      <div class="sync-body" ${conf.enabled ? '' : 'hidden'}>
        <h3>Способ</h3>
        <div class="seg" data-sync="provider">
          <button data-v="folder" class="${conf.provider === 'folder' ? 'on' : ''}">Папка в облаке</button>
          <button data-v="gdrive" class="${conf.provider === 'gdrive' ? 'on' : ''}">Google Drive</button>
        </div>

        <div class="sync-provider" data-for="folder" ${conf.provider === 'folder' ? '' : 'hidden'}>
          <p class="muted">Укажите папку, которую уже синхронизирует Drive, OneDrive, iCloud или Dropbox.
            Приложение положит туда один зашифрованный файл.</p>
          <div class="sync-path">
            <code>${escapeHtml(conf.folderPath || 'папка не выбрана')}</code>
            <button class="btn sm" data-act="pick-folder">Выбрать…</button>
          </div>
        </div>

        <div class="sync-provider" data-for="gdrive" ${conf.provider === 'gdrive' ? '' : 'hidden'}>
          <p class="muted">Создаст папку «Not-Fort» в вашем Google Drive. Можно вставить токен
            или открыть страницу авторизации и скопировать оттуда <code>access_token</code>.</p>
          <div class="sync-token">
            <input class="nf-input" type="password" data-sync="token" placeholder="Access token (OAuth 2.0)" autocomplete="off">
            <button class="btn sm" data-act="oauth-help">Как получить</button>
          </div>
          <div class="sync-gdrive-state">${conf.driveFileId ? 'Файл на Drive: ' + escapeHtml(conf.driveFileId.slice(0, 10)) + '…' : 'Ещё не подключено'}</div>
        </div>

        <h3>Парольная фраза</h3>
        <p class="muted">Ею шифруется файл. Придумайте одну на всех устройствах — без неё копию не открыть.</p>
        <div class="sync-pass">
          <input class="nf-input" type="password" data-sync="pass" placeholder="Парольная фраза" autocomplete="off">
          <button class="btn sm" data-act="save-pass">Запомнить</button>
        </div>
        <div class="sync-pass-state">${conf.passphraseStored ? '✓ фраза сохранена на этом устройстве' : 'фраза не задана'}</div>

        <div class="sync-actions">
          <button class="btn primary" data-act="sync-now">Синхронизировать сейчас</button>
          <button class="btn" data-act="pull">Забрать из облака</button>
          <button class="btn ghost" data-act="disable">Отключить</button>
        </div>

        <div class="sync-status" data-role="status">
          <span class="sync-dot"></span>
          <span class="sync-text">${lastStatus || 'Готово к синхронизации'}</span>
        </div>
        <div class="sync-meta">
          ${conf.lastSyncAt ? 'Последний раз: ' + escapeHtml(formatDate(conf.lastSyncAt)) : ''}
          ${conf.driveFolderId ? ' · папка ' + escapeHtml(conf.driveFolderId.slice(0, 8)) + '…' : ''}
        </div>
        <p class="muted tiny">
          Файл шифруется на устройстве (AES-256-GCM). Сервер Not-Fort не существует —
          облако видит только набор нечитаемых байтов. Удалённые заметки синхронизируются
          как удаления, а не возвращаются обратно.
        </p>
      </div>
    </div>`;

  const accountRoot = root.querySelector('.account-mount');
  if (accountRoot) {
    import('./sync-panel.js').then(m => m.mountAccountCard(accountRoot, { conf, saveConf }));
  }

  const statusEl = root.querySelector('[data-role="status"]');
  const textEl = root.querySelector('.sync-text');
  const dotEl = root.querySelector('.sync-dot');
  const paint = (state, text) => {
    lastStatus = text || '';
    if (textEl) textEl.textContent = lastStatus;
    if (dotEl) dotEl.dataset.state = state || 'idle';
    root.querySelectorAll('.sync-dot').forEach(d => { d.dataset.state = state || 'idle'; });
  };
  paint(conf.status === 'idle' ? 'idle' : conf.status, lastStatus || 'Готово к синхронизации');

  // ---- reveal the body when enabled
  root.querySelector('[data-sync="enabled"]').addEventListener('change', (e) => {
    saveConf({ enabled: e.target.checked });
    root.querySelector('.sync-body').hidden = !e.target.checked;
    if (e.target.checked) paint('idle', 'Выберите способ и задайте фразу');
  });

  // ---- provider switch
  root.querySelectorAll('.seg[data-sync="provider"] button').forEach(b => b.addEventListener('click', () => {
    root.querySelectorAll('.seg[data-sync="provider"] button').forEach(x => x.classList.toggle('on', x === b));
    saveConf({ provider: b.dataset.v });
    root.querySelectorAll('.sync-provider').forEach(p => { p.hidden = p.dataset.for !== b.dataset.v; });
    provider = null;
  }));

  // ---- pick a synced folder
  root.querySelector('[data-act="pick-folder"]').addEventListener('click', async () => {
    try {
      const bridge = window.notfort;
      if (bridge?.dialogs?.syncPickFolder) {
        const res = await bridge.dialogs.syncPickFolder();
        if (!res?.path) return;
        await bridge.app.setSyncFolder(res.path);
        saveConf({ folderPath: res.path });
      } else if ('showDirectoryPicker' in window) {
        const handle = await window.showDirectoryPicker({ mode: 'readwrite', id: 'notfort-sync' });
        saveConf({ folderPath: handle.name });
        provider = createFolderProvider({ fsHandle: handle });
        await persistHandle(handle);
      } else {
        toast('Выбор папки доступен в приложении или Chromium'); return;
      }
      root.querySelector('.sync-path code').textContent = conf.folderPath;
      toast('Папка подключена');
    } catch (e) {
      if (e?.name !== 'AbortError') toast('Не удалось выбрать папку', { kind: 'danger' });
    }
  });

  // ---- Google Drive token
  root.querySelector('[data-act="oauth-help"]').addEventListener('click', async () => {
    const url = 'https://developers.google.com/oauthplayground/';
    if (window.notfort?.shell?.openExternal) window.notfort.shell.openExternal(url);
    else window.open(url, '_blank', 'noopener');
    toast('Выберите Drive API v3 → ' + GDRIVE_SCOPE.slice(-10) + ' → Authorize');
  });
  root.querySelector('[data-sync="token"]').addEventListener('change', (e) => {
    const token = e.target.value.trim();
    if (token) saveConf({ token });
    provider = null;
  });

  // ---- passphrase
  root.querySelector('[data-act="save-pass"]').addEventListener('click', async () => {
    const input = root.querySelector('[data-sync="pass"]');
    const pass = input.value.trim();
    if (pass.length < 6) { toast('Слишком короткая фраза — минимум 6 символов'); return; }
    saveConf({ passphrase: pass, passphraseStored: true });
    input.value = '';
    root.querySelector('.sync-pass-state').textContent = '✓ фраза сохранена на этом устройстве';
    toast('Фраза сохранена');
  });

  // ---- build a provider lazily
  async function getProvider() {
    if (provider) return provider;
    if (conf.provider === 'gdrive') {
      provider = createDriveProvider({
        getToken: () => conf.token || '',
        folderId: conf.driveFolderId,
        fileId: conf.driveFileId
      });
    } else {
      const handle = await loadHandle();
      provider = createFolderProvider({ bridge: window.notfort, fsHandle: handle });
    }
    return provider;
  }

  async function runSync({ pullOnly = false } = {}) {
    if (!conf.passphrase) { toast('Сначала задайте парольную фразу'); return; }
    const p = await getProvider();
    paint('syncing', 'Синхронизация…');
    try {
      await p.connect?.();
      if (pullOnly) {
        const raw = await p.read();
        if (!raw) { toast('В облаке пока ничего нет'); paint('idle', 'Облако пустое'); return; }
        const { mergeSnapshot } = await import('../lib/sync.js');
        const { decryptText } = await import('../lib/crypto.js');
        const parsed = JSON.parse(raw);
        const remote = parsed.encrypted ? JSON.parse(await decryptText(parsed, conf.passphrase)) : parsed;
        const stats = await mergeSnapshot(store, remote);
        paint('idle', statsSummary(stats));
        toast('Забрано из облака: ' + statsSummary(stats));
        onChange?.(conf, { reload: true });
        return;
      }
      const stats = await syncOnce({
        store,
        settings: { ...conf, deviceName: conf.email || conf.deviceName },
        provider: p,
        passphrase: conf.passphrase,
        onStatus: (st, text) => paint(st, text)
      });
      saveConf({ ...conf, lastSyncAt: conf.lastSyncAt, driveFolderId: p.folderId || conf.driveFolderId, driveFileId: p.fileId || conf.driveFileId });
      paint('idle', statsSummary(stats));
      root.querySelector('.sync-meta').textContent = 'Последний раз: ' + formatDate(conf.lastSyncAt);
      onChange?.(conf, { reload: true });
    } catch (e) {
      const offline = /fetch|network|Failed to fetch/i.test(String(e?.message || ''));
      paint(offline ? 'offline' : 'error', offline ? 'Нет связи — работаю локально' : String(e?.message || 'Ошибка синхронизации'));
    }
  }

  root.querySelector('[data-act="sync-now"]').addEventListener('click', () => runSync());
  root.querySelector('[data-act="pull"]').addEventListener('click', () => runSync({ pullOnly: true }));
  root.querySelector('[data-act="disable"]').addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'Отключить синхронизацию?',
      message: 'Заметки останутся на устройстве. Облачный файл тоже не удаляется — его можно подключить снова.',
      okLabel: 'Отключить'
    });
    if (!ok) return;
    saveConf({ enabled: false });
    root.querySelector('[data-sync="enabled"]').checked = false;
    root.querySelector('.sync-body').hidden = true;
    toast('Синхронизация отключена');
  });

  return { conf, runSync };
}

/* ---- IndexedDB storage for the directory handle (web) ---- */
const DB = 'notfort-fs';
function idb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('handles');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function persistHandle(handle) {
  try {
    const db = await idb();
    db.transaction('handles', 'readwrite').objectStore('handles').put(handle, 'sync');
  } catch {}
}
async function loadHandle() {
  try {
    const db = await idb();
    return await new Promise((resolve) => {
      const req = db.transaction('handles').objectStore('handles').get('sync');
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch { return null; }
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ------------------------------------------------------------------ */
/* Account — how a person signs in once, on both devices               */
/* ------------------------------------------------------------------ */

/**
 * The goal the user described: "start on the phone, continue on the
 * computer". With no server of our own, the account is the cloud folder the
 * person already owns, and the sign-in is an email address used only as a
 * stable device grouping label + passphrase gate. Nothing is transmitted.
 */
export function mountAccountCard(root, { conf, saveConf }) {
  const email = conf.email || '';
  root.innerHTML = `
    <div class="account-card ${email ? 'is-on' : ''}">
      <div class="ac-avatar">${email ? escapeHtml(email.trim()[0].toUpperCase()) : '?'}</div>
      <div class="ac-body">
        <div class="ac-name">${email ? escapeHtml(email) : 'Аккаунт не настроен'}</div>
        <div class="ac-sub">${email
          ? 'Заметки синхронизируются между устройствами с этим адресом'
          : 'Один адрес на телефоне и компьютере — и заметки общие'}</div>
      </div>
      <button class="btn ghost sm" data-act="account">${email ? 'Сменить' : 'Войти'}</button>
    </div>`;
  root.querySelector('[data-act="account"]').addEventListener('click', async () => {
    const value = await promptDialog({
      title: 'Аккаунт',
      message: 'Введите e-mail — он нужен только для подписи облачного файла и не отправляется на серверы. Все данные остаются в вашем облаке.',
      placeholder: 'you@example.com',
      okLabel: 'Продолжить'
    });
    if (!value) return;
    const addr = value.trim();
    if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(addr)) { toast('Похоже, это не e-mail'); return; }
    const handler = window.notfort?.auth?.onCode;
    saveConf({ email: addr, deviceName: addr });
    mountAccountCard(root, { conf: { ...conf, email: addr }, saveConf });
    toast('Аккаунт: ' + addr);

    // Desktop: a real OAuth window opens when the build has a client id.
    // Web: the same flow can also be finished by pasting the token below.
    try {
      const res = await window.notfort?.auth?.signIn?.({ email: addr });
      if (res?.token) {
        saveConf({ token: res.token, provider: 'gdrive', email: addr });
        toast('Google Drive подключён');
      }
    } catch { /* no OAuth client configured — folder sync still works */ }
  });
}
