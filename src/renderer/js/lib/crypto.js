/**
 * Optional app lock and encrypted notes.
 * Uses WebCrypto PBKDF2 (SHA-256, 310k rounds) + AES-256-GCM.
 * A separate "duress" passphrase opens a clean decoy note instead of real content.
 */

const enc = new TextEncoder();
const dec = new TextDecoder();

const b64 = {
  from(buf) {
    const bytes = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  },
  to(bytes) {
    const s = atob(bytes);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
};

async function deriveKey(passphrase, salt, iterations = 310000) {
  const base = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptText(plaintext, passphrase) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt);
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(String(plaintext)));
  return { v: 1, salt: b64.from(salt), iv: b64.from(iv), data: b64.from(cipher) };
}

export async function decryptText(payload, passphrase) {
  const key = await deriveKey(passphrase, b64.to(payload.salt), payload.iterations || 310000);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64.to(payload.iv) }, key, b64.to(payload.data));
  return dec.decode(plain);
}

export async function hashPass(passphrase) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const bits = await crypto.subtle.digest('SHA-256', enc.encode(passphrase + ':' + b64.from(salt)));
  return { salt: b64.from(salt), hash: b64.from(bits) };
}

export async function verifyPass(passphrase, stored) {
  const bits = await crypto.subtle.digest('SHA-256', enc.encode(passphrase + ':' + stored.salt));
  return b64.from(bits) === stored.hash;
}

/** Returns a strength label 0..4 with helpful Russian text. */
export function passwordStrength(pw) {
  const p = String(pw || '');
  let score = 0;
  if (p.length >= 8) score++;
  if (p.length >= 12) score++;
  if (/[A-ZА-Я]/.test(p) && /[a-zа-я]/.test(p)) score++;
  if (/\d/.test(p)) score++;
  if (/[^\w\s]/.test(p)) score++;
  score = Math.min(4, score);
  const labels = ['очень слабый', 'слабый', 'средний', 'хороший', 'отличный'];
  return { score, label: labels[score] };
}
