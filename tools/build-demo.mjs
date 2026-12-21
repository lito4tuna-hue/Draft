// Genera dist/demo.html: una sola página autocontenida en modo demo.
import { build } from 'esbuild';
import fs from 'node:fs';
const r = await build({ entryPoints: ['tools/demo-entry.js'], bundle: true, format: 'iife', minify: true, write: false, target: 'es2020', logLevel: 'warning' });
const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
let html = fs.readFileSync('public/index.html', 'utf8');
html = html.replace('<script src="./config.js"></script>\n<script type="module" src="./main.js"></script>', () => `<script>${js}</script>`);
fs.mkdirSync('dist', { recursive: true });
fs.writeFileSync('dist/demo.html', html);
console.log('dist/demo.html', (html.length / 1024).toFixed(0) + ' KB');
