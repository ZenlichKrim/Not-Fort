'use strict';
/**
 * Not-Fort build script.
 * Bundles the renderer (esbuild) and prepares offline assets (KaTeX, fonts).
 * Usage: node scripts/build.js [--watch] [--web]
 */
const esbuild = require('esbuild');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const outdir = path.join(root, 'src', 'renderer-dist');
const web = process.argv.includes('--web');
const watch = process.argv.includes('--watch');

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

function prepareStatic() {
  fs.mkdirSync(outdir, { recursive: true });

  // HTML shell + global styles
  fs.copyFileSync(path.join(root, 'src/renderer/index.html'), path.join(outdir, 'index.html'));
  copyDir(path.join(root, 'src/renderer/public'), path.join(outdir, 'public'));

  // Fonts are pre-copied to public/fonts so CSS URLs resolve relative to index.html.


  // KaTeX (math + fonts), offline
  const katexCss = path.join(root, 'node_modules/katex/dist/katex.min.css');
  if (fs.existsSync(katexCss)) {
    fs.mkdirSync(path.join(outdir, 'vendor/katex/fonts'), { recursive: true });
    fs.copyFileSync(katexCss, path.join(outdir, 'vendor/katex/katex.min.css'));
    for (const f of fs.readdirSync(path.join(root, 'node_modules/katex/dist/fonts'))) {
      fs.copyFileSync(path.join(root, 'node_modules/katex/dist/fonts', f), path.join(outdir, 'vendor/katex/fonts', f));
    }
  }

}

const options = {
  entryPoints: {
    app: path.join(root, 'src/renderer/js/app.js'),
    styles: path.join(root, 'src/renderer/styles/index.css')
  },
  bundle: true,
  outdir,
  format: 'iife',
  target: ['chrome120'],
  loader: {
    '.svg': 'dataurl',
    '.woff': 'file',
    '.woff2': 'file',
    '.ttf': 'file',
    '.css': 'css'
  },
  assetNames: 'assets/[name]-[hash]',
  minify: !watch,
  sourcemap: watch ? 'inline' : false,
  logLevel: 'info',
  define: {
    'process.env.NODE_ENV': watch ? '"development"' : '"production"',
    __WEB__: web ? 'true' : 'false'
  }
};

async function main() {
  prepareStatic();
  if (watch) {
    const ctx = await esbuild.context(options);
    await ctx.watch();
    console.log('[build] watching…');
  } else {
    await esbuild.build(options);
    console.log('[build] renderer ready →', outdir);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
