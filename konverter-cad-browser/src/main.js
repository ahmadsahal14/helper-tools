import createModule from '../node_modules/@mlightcad/libredwg-web/wasm/libredwg-web.js';
import { LibreDwg, Dwg_File_Type } from '../node_modules/@mlightcad/libredwg-web/dist/libredwg-web.js';
import { buildScene, makePdf, writeDxf, listLayouts } from './cad.js';
import { pdfToItems, itemsToDxfReady, itemsToScene } from './pdfimport.js';

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmtSize = n => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');

// ------------------------------------------------------------ mesin DWG (WASM tertanam, terkompresi gzip)
function b64bytes(b64) { const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
async function gunzip(u8) {
  const s = new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
let libPromise;
function getLib() {
  if (!libPromise) libPromise = (async () => {
    const wasmBinary = await gunzip(b64bytes(window.__WASM_GZ_B64));
    const mod = await createModule({ wasmBinary, print() {}, printErr() {} });
    return LibreDwg.createByWasmInstance(mod);
  })();
  return libPromise;
}
let workerReady;
async function setupPdfWorker() {
  if (workerReady) return workerReady;
  workerReady = (async () => {
    const code = await gunzip(b64bytes(window.__PDFWORKER_GZ_B64));
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
  })();
  return workerReady;
}

// ------------------------------------------------------------ pembacaan
async function readCad(buf, ext) {
  const head = new TextDecoder('latin1').decode(new Uint8Array(buf, 0, Math.min(6, buf.byteLength)));
  if (ext === 'dwg' && !/^AC10|^AC1[0-9]/.test(head)) throw new Error('Bukan file DWG yang valid (header tidak dikenali).');
  const lib = await getLib();
  let data;
  try { data = lib.dwg_read_data(buf, ext === 'dwg' ? Dwg_File_Type.DWG : Dwg_File_Type.DXF); }
  catch (e) { throw new Error('Gagal membaca file: ' + (e?.message || e)); }
  if (!data) throw new Error('Gagal membaca file CAD (rusak atau versi tidak didukung).');
  let db;
  try { db = lib.convert(data); } catch (e) { throw new Error('Struktur gambar tidak bisa diproses: ' + (e?.message || e)); } finally { try { lib.dwg_free(data); } catch {} }
  if (!db || !db.entities) throw new Error('File tidak berisi gambar yang bisa dibaca.');
  return db;
}

// ------------------------------------------------------------ state & UI
const items = [];
let selected = null;
let uid = 0;

const opt = () => ({
  paper: $('#paper').value, orient: $('#orient').value, scale: $('#scale').value,
  mono: $('#color').value === 'mono', lw: $('#lw').value, extents: $('#extents').value, layouts: $('#layouts').value,
});
const targetOf = it => { const t = $('#target').value; return t === 'auto' ? (it.ext === 'pdf' ? 'dxf' : 'pdf') : t; };

function addFiles(list) {
  for (const f of list) {
    const ext = f.name.split('.').pop().toLowerCase();
    if (!['dwg', 'dxf', 'pdf'].includes(ext)) continue;
    items.push({ id: ++uid, file: f, ext, state: 'wait', html: '', scene: null });
  }
  render();
  if (!selected && items.length) select(items[0].id, true);
}
function render() {
  $('#listCard').hidden = !items.length;
  $('#list').innerHTML = items.map(x => `<li data-id="${x.id}" class="${selected === x.id ? 'sel' : ''}">
    <span class="tag ${x.ext}">${x.ext}</span>
    <div class="nm"><b>${esc(x.file.name)}</b><small>${fmtSize(x.file.size)}</small></div>
    <div class="st">${x.state === 'wait' ? '<span class="mute">menunggu</span>' : x.state === 'run' ? '<span class="mute"><i class="spin"></i>' + esc(x.msg || 'memproses…') + '</span>' : x.html}</div></li>`).join('');
  for (const li of document.querySelectorAll('#list li')) li.onclick = e => { if (e.target.closest('a,button')) return; select(+li.dataset.id); };
  for (const b of document.querySelectorAll('#list [data-dl]')) b.onclick = () => download(items.find(i => i.id === +b.dataset.dl));
}
async function select(id) {
  selected = id; render();
  const it = items.find(i => i.id === id);
  if (!it) return;
  if (it.ext === 'pdf') { $('#view').hidden = true; return it.scene ? showScene(it, it.scene) : setPreviewMsg('Pratinjau PDF muncul setelah dikonversi ke DXF.'); }
  try {
    setPreviewMsg('Membaca gambar…');
    await loadDb(it);
    const L = usableLayouts(it);
    if (!it.view) it.view = (opt().layouts === 'layouts' && L.length) ? L[0].handle : 'model';
    fillViews(it, L);
    const sc = await prepare(it, true);
    if (selected === id) showScene(it, sc);
  } catch (e) { if (selected === id) setPreviewMsg(e.message); }
}
const usableLayouts = it => listLayouts(it.db).filter(l => l.count || l.vps);
function fillViews(it, L) {
  const sel = $('#view');
  sel.innerHTML = '<option value="model">Model</option>' + L.map(l => `<option value="${esc(l.handle)}">Layout: ${esc(l.name)}${l.vps ? ` · ${l.vps} viewport` : ''}</option>`).join('');
  sel.value = it.view || 'model';
  sel.hidden = !L.length;
}
const optKey = () => JSON.stringify([opt().mono, opt().extents]);
async function loadDb(it) {
  if (!it.buf) it.buf = await it.file.arrayBuffer();
  it.db = it.db || await readCad(it.buf, it.ext);
  return it.db;
}
async function prepare(it, silent, view) {
  view = view || it.view || 'model';
  const key = optKey() + '|' + view;
  it.scenes = it.scenes || new Map();
  if (it.scenes.has(key)) return it.scenes.get(key);
  await loadDb(it);
  const sc = buildScene(it.db, { mono: opt().mono, extents: opt().extents, layout: view });
  it.scenes.set(key, sc);
  return sc;
}

// ------------------------------------------------------------ konversi
async function convertOne(it) {
  it.state = 'run'; it.msg = 'membaca…'; render();
  await new Promise(r => setTimeout(r, 20));
  const target = targetOf(it);
  const stem = it.file.name.replace(/\.[^.]+$/, '');
  const warns = [];
  try {
    if (target === it.ext) throw new Error('Format asal dan tujuan sama.');
    if (target === 'dwg') throw new Error('Penulisan DWG tidak tersedia di versi browser. Pilih DXF (bisa dibuka AutoCAD) atau gunakan versi server dengan ODA File Converter.');
    let blob, info = '';
    if (it.ext === 'pdf') {
      if (target !== 'dxf') throw new Error('PDF hanya bisa dikonversi ke DXF.');
      await setupPdfWorker();
      const buf = await it.file.arrayBuffer();
      const { items: raw, pages, images } = await pdfToItems(buf, (p, n) => { it.msg = `halaman ${p}/${n}…`; render(); });
      if (!raw.length) throw new Error('Tidak ada garis/teks vektor di PDF. Kemungkinan PDF hasil scan (gambar raster) — tidak bisa dikonversi ke CAD tanpa vektorisasi.');
      const { items: ready, layers } = itemsToDxfReady(raw);
      blob = new Blob([writeDxf(ready, layers)], { type: 'application/dxf' });
      it.scene = itemsToScene(raw);
      info = `${raw.length.toLocaleString('id')} objek · ${pages} hal.`;
      warns.push('Hasil PDF→DXF berupa garis/polyline dan teks biasa; blok, dimensi, layer, dan tebal garis asli tidak kembali. Cek hasil di CAD.');
      if (images) warns.push(`${images} gambar raster di PDF tidak ikut dikonversi.`);
    } else if (target === 'dxf') {
      it.msg = 'menulis DXF…'; render();
      const lib = await getLib();
      const buf = it.buf || await it.file.arrayBuffer();
      if (it.ext === 'dxf') throw new Error('File sudah berformat DXF.');
      await readCad(buf, 'dwg'); // validasi
      const bytes = lib.dwg_write_dxf(buf);
      if (!bytes || !bytes.length) throw new Error('Gagal menulis DXF dari DWG.');
      blob = new Blob([bytes], { type: 'application/dxf' });
      info = 'DXF penuh (blok, layer, dimensi terjaga)';
    } else {
      it.msg = 'menggambar…'; render();
      await loadDb(it);
      let views = ['model'];
      if (opt().layouts === 'layouts') {
        const L = usableLayouts(it);
        if (L.length) views = L.map(l => l.handle);
        else warns.push('Tidak ada layout yang berisi objek, jadi yang dicetak adalah Model space.');
      }
      const scenes = [], seen = {};
      for (const v of views) {
        const sc = await prepare(it, true, v);
        if (sc.prims.length) scenes.push(sc);
        for (const [k, n] of Object.entries(sc.unsupported)) seen[k] = (seen[k] || 0) + n;
        for (const e of (it.db.entities || [])) if (['POINT', 'XLINE', 'RAY'].includes(e.type)) seen[e.type] = (seen[e.type] || 0) + 1;
      }
      if (!scenes.length) {
        const ks = Object.entries(seen);
        throw new Error(ks.length ? 'Tidak ada objek yang bisa digambar. Gambar hanya berisi objek yang belum didukung: ' + ks.map(([k, n]) => `${k}×${n}`).join(', ') + '.' : 'Tidak ada objek yang bisa digambar (semua layer mati/beku, atau gambar kosong).');
      }
      it.msg = 'membuat PDF…'; render();
      const { blob: b, layouts } = await makePdf(scenes, opt());
      blob = b;
      const L0 = layouts[0];
      info = scenes.length > 1
        ? `${scenes.length} halaman (${scenes.map(s => s.name).join(', ')})`
        : `${L0.paper} ${L0.landscape ? 'landscape' : 'portrait'} · skala ≈ 1:${fmtRatio(L0.ratio)}`;
      if (layouts.some(l => l.overflow)) warns.push('Gambar lebih besar dari kertas pada skala ini — pilih kertas lebih besar atau "Fit ke kertas".');
      const dropped = scenes.reduce((a, s) => a + (s.dropped || 0), 0);
      if (dropped) warns.push(dropped.toLocaleString('id') + ' objek terpencil di luar area gambar utama tidak dicetak (ubah Area gambar ke Semua objek bila perlu).');
      const un = {};
      for (const s of scenes) for (const [k, v] of Object.entries(s.unsupported)) un[k] = (un[k] || 0) + v;
      const nn = Object.entries(un);
      if (nn.length) warns.push('Objek belum didukung & dilewati: ' + nn.map(([k, v]) => `${k}×${v}`).join(', ') + '.');
      if (scenes.some(s => s.isLayout)) warns.push('Layout: viewport dirender untuk tampak atas (plan) dengan bingkai persegi. Layer yang dibekukan per viewport dan bingkai viewport non-persegi belum diterapkan.');
    }
    it.out = { blob, name: `${stem}.${target}`, info };
    it.state = 'done';
    it.html = `<button class="dl" data-dl="${it.id}">⬇ ${esc(it.out.name)}</button> <span class="mute">${fmtSize(blob.size)} · ${esc(info)}</span>` + warns.map(w => `<div class="warn">⚠ ${esc(w)}</div>`).join('');
    if (selected === it.id && it.ext === 'pdf') showScene(it, it.scene);
  } catch (e) {
    it.state = 'done';
    it.html = `<span class="err">✕ ${esc(e?.message || e)}</span>`;
    console.error(e);
  }
  render();
}
function fmtRatio(r) { return r >= 10 ? Math.round(r).toLocaleString('id') : r.toFixed(1); }
function download(it) {
  if (!it?.out) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(it.out.blob); a.download = it.out.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

// ------------------------------------------------------------ pratinjau kanvas (pan & zoom)
const cv = $('#cv'), cx = cv.getContext('2d');
let view = null, curScene = null, msgText = '';
function setPreviewMsg(m) { curScene = null; msgText = m; draw(); }
function showScene(it, sc) {
  curScene = sc; msgText = '';
  $('#pvname').textContent = it.file.name + (sc.isLayout ? ' · ' + sc.name : '');
  fit(); draw();
}
function sizeCanvas() {
  const r = cv.getBoundingClientRect(), d = window.devicePixelRatio || 1;
  if (cv.width !== Math.round(r.width * d)) { cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d); }
  return d;
}
function fit() {
  if (!curScene) return;
  const d = sizeCanvas(), b = curScene.bounds, w = cv.width, h = cv.height, pad = 24 * d;
  const s = Math.min((w - 2 * pad) / Math.max(b.x1 - b.x0, 1e-9), (h - 2 * pad) / Math.max(b.y1 - b.y0, 1e-9));
  view = { s, tx: (w - (b.x1 - b.x0) * s) / 2 - b.x0 * s, ty: (h + (b.y1 - b.y0) * s) / 2 + b.y0 * s };
}
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
function draw() {
  const d = sizeCanvas();
  cx.setTransform(1, 0, 0, 1, 0, 0);
  cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height);
  if (!curScene) {
    cx.fillStyle = '#8a94a3'; cx.font = `${14 * d}px system-ui,sans-serif`; cx.textAlign = 'center';
    cx.fillText(msgText || 'Pilih file untuk melihat pratinjau', cv.width / 2, cv.height / 2);
    return;
  }
  const { s, tx, ty } = view;
  const X = x => x * s + tx, Y = y => ty - y * s;
  cx.lineJoin = 'round'; cx.lineCap = 'round';
  let key = '';
  for (const p of curScene.prims) {
    if (p.t === 'f') {
      const c = p.tint < 1 ? p.c.map(v => Math.round(255 - (255 - v) * p.tint)) : p.c;
      cx.fillStyle = `rgb(${c})`; cx.beginPath();
      for (const L of p.loops) { cx.moveTo(X(L[0]), Y(L[1])); for (let i = 2; i < L.length; i += 2) cx.lineTo(X(L[i]), Y(L[i + 1])); cx.closePath(); }
      cx.fill('evenodd');
    }
  }
  for (const p of curScene.prims) {
    if (p.t === 'l') {
      const k = p.c + '|' + p.w;
      if (k !== key) { cx.strokeStyle = `rgb(${p.c})`; cx.lineWidth = Math.max(1, Math.min(3, p.w * 3)) * d * 0.8; key = k; }
      const q = p.pts; cx.beginPath(); cx.moveTo(X(q[0]), Y(q[1]));
      for (let i = 2; i < q.length; i += 2) cx.lineTo(X(q[i]), Y(q[i + 1]));
      if (p.closed) cx.closePath();
      cx.stroke();
    }
  }
  cx.textAlign = 'left'; cx.textBaseline = 'alphabetic';
  for (const p of curScene.prims) {
    if (p.t !== 't') continue;
    const px = p.h * s / 0.72;
    if (px < 3) continue;
    cx.fillStyle = `rgb(${p.c})`; cx.font = `${px}px Helvetica,Arial,sans-serif`;
    const ls = p.s.split('\n');
    for (let i = 0; i < ls.length; i++) {
      cx.save(); cx.translate(X(p.x), Y(p.y)); cx.rotate(-p.rot);
      const w = cx.measureText(ls[i]).width * p.wf;
      const dx = p.ha === 1 ? -w / 2 : p.ha === 2 ? -w : 0;
      const dy = p.mt ? (p.va === 't' ? p.h * s : p.va === 'm' ? p.h * s / 2 - (ls.length - 1) * p.h * 1.667 * s / 2 : -(ls.length - 1) * p.h * 1.667 * s) + i * p.h * 1.667 * s : (p.va === 3 ? p.h * s : p.va === 2 ? p.h * s / 2 : 0);
      cx.scale(p.wf, 1); cx.fillText(ls[i], dx / p.wf, dy); cx.restore();
    }
  }
}
let drag = null;
cv.addEventListener('pointerdown', e => { if (!curScene) return; drag = { x: e.clientX, y: e.clientY, tx: view.tx, ty: view.ty }; cv.setPointerCapture(e.pointerId); });
cv.addEventListener('pointermove', e => { if (!drag) return; const d = window.devicePixelRatio || 1; view.tx = drag.tx + (e.clientX - drag.x) * d; view.ty = drag.ty + (e.clientY - drag.y) * d; draw(); });
cv.addEventListener('pointerup', () => { drag = null; });
cv.addEventListener('wheel', e => {
  if (!curScene) return; e.preventDefault();
  const d = window.devicePixelRatio || 1, r = cv.getBoundingClientRect(), mx = (e.clientX - r.left) * d, my = (e.clientY - r.top) * d;
  const k = Math.exp(-e.deltaY * 0.0015);
  view.tx = mx - (mx - view.tx) * k; view.ty = my - (my - view.ty) * k; view.s *= k; draw();
}, { passive: false });
cv.addEventListener('dblclick', () => { fit(); draw(); });
$('#view').onchange = () => { const it = items.find(i => i.id === selected); if (it) { it.view = $('#view').value; select(it.id); } };
$('#fitbtn').onclick = () => { fit(); draw(); };
window.addEventListener('resize', () => { if (curScene) { fit(); } draw(); });
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', draw);

// ------------------------------------------------------------ event
const drop = $('#drop'), input = $('#file');
drop.onclick = () => input.click();
drop.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } };
input.onchange = () => { addFiles(input.files); input.value = ''; };
['dragover', 'dragenter'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', e => addFiles(e.dataTransfer.files));
$('#clear').onclick = () => { items.length = 0; selected = null; render(); setPreviewMsg('Pilih file untuk melihat pratinjau'); };
$('#go').onclick = async () => {
  $('#go').disabled = true;
  for (const it of items) { if (it.state === 'done' && !it.redo) continue; await convertOne(it); }
  $('#go').disabled = false;
};
for (const id of ['paper', 'orient', 'scale', 'color', 'lw', 'target', 'extents', 'layouts']) $('#' + id).onchange = () => { for (const it of items) { if (it.state === 'done') { it.state = 'wait'; } } render(); if (id === 'layouts') for (const x of items) x.view = null; if (['color', 'extents', 'layouts'].includes(id)) { const it = items.find(i => i.id === selected); if (it && it.ext !== 'pdf') select(it.id); } };
$('#target').addEventListener('change', () => { $('#pdfopts').style.opacity = $('#target').value === 'dxf' ? .45 : 1; });

window.__app = { items, convertOne, addFiles, getLib };
document.documentElement.dataset.ready = '1';
