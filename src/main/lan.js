'use strict';
/**
 * LAN mode — serve the exact same UI to phones on the local network.
 *
 * Why: "one version on phone and computer" should not require publishing
 * anything. The desktop app opens a tiny HTTP server on the machine, and any
 * phone on the same Wi-Fi opens the printed address. No account, no cloud, no
 * build step — the phone runs the same bundle that is inside this app.
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8'
};

let server = null;
let state = { running: false, port: 0, urls: [] };

/** Every IPv4 address a phone on the same network could use. */
function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const net of list || []) {
      if (net.family !== 'IPv4' || net.internal) continue;
      out.push(net.address);
    }
  }
  // Prefer the usual home-network ranges, then anything else.
  const preferred = out.filter((ip) => /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip));
  return preferred.length ? preferred : out;
}

function safeJoin(root, urlPath) {
  const clean = decodeURIComponent(urlPath.split('?')[0].split('#')[0]);
  const rel = clean === '/' ? 'index.html' : clean.replace(/^\/+/, '');
  const full = path.resolve(root, rel);
  if (!full.startsWith(path.resolve(root))) return null;
  return full;
}

/**
 * @param {string} root directory with the built renderer (src/renderer-dist)
 * @param {number} port preferred port; falls back to a free one
 */
async function start(root, port = 7373) {
  if (server) return { ...state, root };
  if (!fs.existsSync(path.join(root, 'index.html'))) {
    throw new Error('Не найдена сборка интерфейса. Запустите npm run build:renderer.');
  }

  server = http.createServer((req, res) => {
    try {
      const url = req.url || '/';
      const file = safeJoin(root, url);
      if (!file || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        // Single-page app: unknown paths fall back to the shell.
        const shell = path.join(root, 'index.html');
        if (fs.existsSync(shell)) {
          res.writeHead(200, { 'Content-Type': TYPES['.html'], 'Cache-Control': 'no-store' });
          fs.createReadStream(shell).pipe(res);
          return;
        }
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }
      const ext = path.extname(file).toLowerCase();
      res.writeHead(200, {
        'Content-Type': TYPES[ext] || 'application/octet-stream',
        // The shell must not be cached so phones pick up new builds on refresh.
        'Cache-Control': ext === '.html' ? 'no-store' : 'public, max-age=3600'
      });
      fs.createReadStream(file).pipe(res);
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Server error');
    }
  });

  await new Promise((resolve, reject) => {
    const onError = (err) => {
      server?.removeListener('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server?.removeListener('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, '0.0.0.0');
  }).catch(async (err) => {
    // Port busy → let the OS pick one instead of failing outright.
    if (err && err.code === 'EADDRINUSE') {
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '0.0.0.0', resolve);
      });
    } else {
      server = null;
      throw err;
    }
  });

  const actual = server.address().port;
  state = { running: true, port: actual, urls: lanAddresses().map((ip) => `http://${ip}:${actual}`) };
  return { ...state, root };
}

function stop() {
  return new Promise((resolve) => {
    if (!server) return resolve({ running: false, port: 0, urls: [] });
    const s = server;
    server = null;
    state = { running: false, port: 0, urls: [] };
    s.close(() => resolve({ running: false, port: 0, urls: [] }));
    // Sockets might linger; the process ends with the app anyway.
    setTimeout(() => resolve({ running: false, port: 0, urls: [] }), 800).unref?.();
  });
}

function status() {
  return { ...state };
}

module.exports = { start, stop, status, lanAddresses };
