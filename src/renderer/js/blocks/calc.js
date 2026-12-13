/**
 * Live "=" calculator for lines like "2 + 2 * 5" → appends "= 12".
 * Pure function — easy to unit test.
 */

const UNITS = { 'км': 1000, 'м': 1, 'см': 0.01, 'мм': 0.001, 'kg': 1000, 'кг': 1000, 'г': 1, 'g': 1 };

/** Tokenise & evaluate a small arithmetic language. Returns null when not math. */
export function evaluateLine(line) {
  const text = String(line || '').trim();
  if (!text) return null;
  if (text.length > 300) return null;
  if (/^[=]/.test(text)) return null;
  // Only allow numbers, operators, parentheses, percent, spaces, commas and units.
  if (!/^[\d\s().+\-*/%^,:kmgксмnиNвa-zA-Zа-яА-Я]+$/u.test(text)) return null;
  if (!/\d/.test(text)) return null;
  if (!/[+\-*/^]/.test(text.replace(/^-/, ''))) return null;
  try {
    const { value, unit } = parse(text);
    if (value == null || !Number.isFinite(value)) return null;
    return { value, unit, formatted: formatNumber(value) + (unit ? ' ' + unit : '') };
  } catch {
    return null;
  }
}

function parse(src) {
  let s = src.replace(/,/g, '.');
  let unit = '';
  const unitMatch = /([a-zA-Zа-яА-Я]{1,3})\s*$/.exec(s);
  if (unitMatch && UNITS[unitMatch[1]] !== undefined) {
    unit = unitMatch[1];
    s = s.slice(0, -unitMatch[1].length);
  }
  s = s.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/\s+/g, '');
  if (!s) return { value: null, unit };
  let i = 0;
  const peek = () => s[i];
  const next = () => s[i++];

  function expr() {
    let v = term();
    while (peek() === '+' || peek() === '-') {
      const op = next();
      const r = term();
      v = op === '+' ? v + r : v - r;
    }
    return v;
  }
  function term() {
    let v = power();
    while (peek() === '*' || peek() === '/' || peek() === '%') {
      const op = next();
      const r = power();
      if (op === '*') v *= r;
      else if (op === '/') { if (r === 0) throw new Error('div0'); v /= r; }
      else v %= r;
    }
    return v;
  }
  function power() {
    const base = unary();
    if (peek() === '^') { next(); return Math.pow(base, power()); }
    return base;
  }
  function unary() {
    if (peek() === '-') { next(); return -unary(); }
    if (peek() === '+') { next(); return unary(); }
    return primary();
  }
  function primary() {
    if (peek() === '(') {
      next();
      const v = expr();
      if (next() !== ')') throw new Error('paren');
      return v;
    }
    const start = i;
    while (i < s.length && /[\d.]/.test(s[i])) i++;
    if (start === i) throw new Error('num');
    const num = Number(s.slice(start, i));
    if (Number.isNaN(num)) throw new Error('nan');
    // Percent postfix, e.g. "200 * 10%"
    if (peek() === '%') { next(); return num / 100; }
    return num;
  }

  const value = expr();
  if (i !== s.length) return { value: null, unit };
  return { value, unit };
}

export function formatNumber(v) {
  if (Number.isInteger(v)) return String(v);
  const rounded = Math.round(v * 1e6) / 1e6;
  return String(rounded).replace('.', ',');
}

/** Convert units like "12 км в м" → "12 км = 12 000 м". */
export function convertUnits(line) {
  const m = /^\s*(-?[\d.,]+)\s*([a-zA-Zа-яА-Я]+)\s+(?:в|to|->)\s+([a-zA-Zа-яА-Я]+)\s*$/i.exec(String(line || ''));
  if (!m) return null;
  const [, numRaw, from, to] = m;
  const num = Number(numRaw.replace(',', '.'));
  const a = UNITS[from.toLowerCase()], b = UNITS[to.toLowerCase()];
  if (!a || !b || Number.isNaN(num)) return null;
  const value = (num * a) / b;
  return { value, formatted: `${formatNumber(value)} ${to}` };
}
