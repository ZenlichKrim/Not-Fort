/**
 * runJs — execute a JavaScript code block in a sandboxed Web Worker.
 * The main thread stays responsive, the page can't be touched, and runaway
 * loops are terminated after a timeout.
 */

const TIMEOUT_MS = 3500;

const workerSource = `
self.onmessage = (e) => {
  const { code } = e.data;
  const logs = [];
  const fmt = (v) => {
    try {
      if (typeof v === 'string') return v;
      if (v instanceof Error) return v.message;
      if (typeof v === 'function') return 'ƒ ' + (v.name || 'anonymous');
      const seen = new WeakSet();
      return JSON.stringify(v, (k, val) => {
        if (typeof val === 'object' && val !== null) {
          if (seen.has(val)) return '[Circular]';
          seen.add(val);
        }
        if (typeof val === 'function') return 'ƒ';
        return val;
      }, 2);
    } catch {
      return String(v);
    }
  };
  const record = (level) => (...args) => {
    if (logs.length < 200) logs.push({ level, text: args.map(fmt).join(' ') });
  };
  const orig = console;
  console = { log: record('log'), info: record('info'), warn: record('warn'), error: record('error'), debug: record('log'), table: record('log') };
  const post = (payload) => self.postMessage(payload);
  let result;
  try {
    result = (0, eval)(code);
    Promise.resolve(result).then((resolved) => {
      post({ ok: true, logs, result: resolved === undefined ? 'undefined' : fmt(resolved) });
    }).catch((err) => {
      post({ ok: false, logs, error: (err && err.message) || String(err) });
    });
  } catch (err) {
    console = orig;
    post({ ok: false, logs, error: (err && err.message) || String(err) });
  }
};
`;

export function runJs(code) {
  return new Promise((resolve) => {
    let blobUrl;
    try {
      blobUrl = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }));
    } catch (e) {
      resolve({ ok: false, logs: [], error: 'Не удалось создать песочницу: ' + e.message });
      return;
    }
    const worker = new Worker(blobUrl);
    const started = performance.now();
    let done = false;
    const finish = (payload) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      worker.terminate();
      URL.revokeObjectURL(blobUrl);
      resolve({ ...payload, ms: Math.round(performance.now() - started) });
    };
    const timer = setTimeout(() => finish({ ok: false, logs: [], error: `Слишком долго: выполнение остановлено через ${TIMEOUT_MS / 1000} с` }), TIMEOUT_MS);
    worker.onmessage = (e) => finish(e.data);
    worker.onerror = (e) => finish({ ok: false, logs: [], error: e.message || 'Ошибка в коде' });
    worker.postMessage({ code });
  });
}
