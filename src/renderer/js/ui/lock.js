/**
 * App lock: a passphrase guards the notebook; a separate "duress" code
 * opens a clean decoy space instead of the real notes.
 */
import { openDialog, toast } from './dialogs.js';
import { hashPass, verifyPass, passwordStrength } from '../lib/crypto.js';
import { escapeHtml } from '../lib/utils.js';

const KEY = 'notfort.lock.v1';

export function lockState() {
  try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; }
}

export function isLockEnabled() {
  const s = lockState();
  return !!(s && s.hash);
}

/** Setup flow: choose a password, confirm, optional duress code. */
export async function enableLock() {
  let dlg;
  return new Promise((resolve) => {
    dlg = openDialog({
      title: 'Пароль на приложение',
      className: 'lock-dialog',
      body: `
        <p class="muted">Not-Fort хранит данные локально. Пароль лишь закрывает доступ к приложению — файлы на диске остаются расшифровываемыми.</p>
        <label class="nf-field"><span>Пароль</span><input class="nf-input lock-pw" type="password" autocomplete="new-password"></label>
        <div class="pw-strength"><i></i><i></i><i></i><i></i><span class="pw-label"></span></div>
        <label class="nf-field"><span>Повторите</span><input class="nf-input lock-pw2" type="password" autocomplete="new-password"></label>
        <label class="nf-field"><span>Код-двойник <small>(необязательно)</small></span>
          <input class="nf-input lock-duress" type="password" placeholder="открывает чистую пустую заметку"></label>`,
      footer: `<button class="btn ghost nf-cancel">Отмена</button><button class="btn primary nf-primary">Включить</button>`,
      onMount(modal, api) {
        const pw = modal.querySelector('.lock-pw');
        const pw2 = modal.querySelector('.lock-pw2');
        const duress = modal.querySelector('.lock-duress');
        const bars = [...modal.querySelectorAll('.pw-strength i')];
        const label = modal.querySelector('.pw-label');
        pw.addEventListener('input', () => {
          const { score, label: l } = passwordStrength(pw.value);
          bars.forEach((b, i) => b.classList.toggle('on', i < score));
          label.textContent = pw.value ? l : '';
        });
        modal.querySelector('.nf-primary').addEventListener('click', async () => {
          if (pw.value.length < 4) { toast('Пароль слишком короткий'); return; }
          if (pw.value !== pw2.value) { toast('Пароли не совпадают'); return; }
          const stored = await hashPass(pw.value);
          const data = { hash: stored.hash, salt: stored.salt, enabledAt: Date.now() };
          if (duress.value) {
            const d = await hashPass(duress.value);
            data.duressHash = d.hash; data.duressSalt = d.salt;
          }
          localStorage.setItem(KEY, JSON.stringify(data));
          api.close(true);
          toast('Пароль установлен');
          resolve(true);
        });
        modal.querySelector('.nf-cancel').addEventListener('click', () => { api.close(null); resolve(false); });
      }
    });
  });
}

export function disableLock() {
  localStorage.removeItem(KEY);
  sessionStorage.removeItem('notfort.unlocked');
}

/** Full-screen lock gate. Resolves when unlocked; may reveal decoy mode. */
export function showLockScreen({ onDecoy } = {}) {
  return new Promise((resolve) => {
    const state = lockState();
    const root = document.getElementById('overlay-root');
    const screen = document.createElement('div');
    screen.className = 'lock-screen';
    screen.innerHTML = `
      <div class="lock-card">
        <div class="lock-mark">✳</div>
        <div class="lock-app">Not-Fort</div>
        <div class="lock-sub">Введите пароль, чтобы открыть заметки</div>
        <form class="lock-form">
          <input class="nf-input lock-input" type="password" placeholder="Пароль" autocomplete="current-password">
          <button class="btn primary lock-go" type="submit">Открыть</button>
        </form>
        <div class="lock-err" hidden>Неверный пароль</div>
        <div class="lock-foot">Данные не покидают этот компьютер</div>
      </div>`;
    root.appendChild(screen);
    const form = screen.querySelector('.lock-form');
    const input = screen.querySelector('.lock-input');
    const err = screen.querySelector('.lock-err');
    setTimeout(() => input.focus(), 80);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const pw = input.value;
      if (!pw) return;
      const ok = await verifyPass(pw, { hash: state.hash, salt: state.salt });
      if (ok) { finish('normal'); return; }
      if (state.duressHash) {
        const decoy = await verifyPass(pw, { hash: state.duressHash, salt: state.duressSalt });
        if (decoy) { finish('decoy'); return; }
      }
      err.hidden = false;
      input.value = '';
      screen.classList.add('shake');
      setTimeout(() => screen.classList.remove('shake'), 420);
    });
    function finish(mode) {
      screen.classList.add('unlocking');
      setTimeout(() => { screen.remove(); resolve(mode); }, 220);
    }
  });
}

/** Re-lock triggered from the menu. */
export function lockWindow(onLock) {
  if (!isLockEnabled()) return false;
  onLock?.();
  showLockScreen().then((mode) => onLock?.(mode));
  return true;
}

export { escapeHtml };
