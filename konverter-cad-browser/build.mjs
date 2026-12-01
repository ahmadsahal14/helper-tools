import { build } from 'esbuild';
import fs from 'node:fs';
import zlib from 'node:zlib';
const r = await build({
  entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'iife', platform: 'browser', write: false,
  external: ['node:*'], define: { 'import.meta.url': '"https://localhost/"' }, legalComments: 'none', logLevel: 'warning', target: 'es2022',
});
const safe = s => s.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
const gz = p => zlib.gzipSync(fs.readFileSync(p), { level: 9 }).toString('base64');
const wasm = gz('node_modules/@mlightcad/libredwg-web/wasm/libredwg-web.wasm');
const worker = gz('node_modules/pdfjs-dist/build/pdf.worker.min.js');
const pdfjs = fs.readFileSync('node_modules/pdfjs-dist/build/pdf.min.js', 'utf8').replace(/\/\/# sourceMappingURL=.*$/m, '');
let html = fs.readFileSync('src/template.html', 'utf8');
html = html.replace('/*PDFJS*/', () => safe(pdfjs)).replace('__WASM__', () => wasm).replace('__WORKER__', () => worker).replace('/*BUNDLE*/', () => safe(r.outputFiles[0].text));
fs.mkdirSync('dist', { recursive: true });
fs.writeFileSync('dist/konverter-cad.html', html);
console.log('dist/konverter-cad.html', (html.length / 1048576).toFixed(2), 'MB');
