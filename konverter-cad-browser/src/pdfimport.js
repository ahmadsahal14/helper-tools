// PDF -> garis/teks vektor memakai pdf.js (global pdfjsLib).
import { nearestAci } from './cad.js';

const MM = 25.4 / 72;
const mul = (M, N) => [
  M[0] * N[0] + M[2] * N[1], M[1] * N[0] + M[3] * N[1],
  M[0] * N[2] + M[2] * N[3], M[1] * N[2] + M[3] * N[3],
  M[0] * N[4] + M[2] * N[5] + M[4], M[1] * N[4] + M[3] * N[5] + M[5]];

function bez(p0, p1, p2, p3, out, n = 14) {
  for (let i = 1; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push(
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]);
  }
}
const toRgb = a => {
  const m = Math.max(a[0], a[1], a[2]);
  return m <= 1.0001 && !(Number.isInteger(a[0]) && Number.isInteger(a[1]) && Number.isInteger(a[2]) && m > 1)
    ? [a[0] * 255, a[1] * 255, a[2] * 255].map(Math.round)
    : [a[0], a[1], a[2]].map(Math.round);
};

export async function pdfToItems(arrayBuffer, onProgress) {
  const lib = window.pdfjsLib;
  if (!lib) throw new Error('Pustaka PDF belum termuat.');
  let doc;
  try { doc = await lib.getDocument({ data: new Uint8Array(arrayBuffer), useSystemFonts: true }).promise; }
  catch (e) { throw new Error(e?.name === 'PasswordException' ? 'PDF terkunci dengan password.' : 'PDF tidak bisa dibaca: ' + (e?.message || e)); }
  const OPS = lib.OPS;
  const items = [];
  let xoff = 0, nImg = 0;
  for (let pn = 1; pn <= doc.numPages; pn++) {
    onProgress?.(pn, doc.numPages);
    const page = await doc.getPage(pn);
    const [vx0, vy0, vx1, vy1] = page.view;
    const W = (vx1 - vx0) * MM, H = (vy1 - vy0) * MM;
    const P = (x, y) => [(x - vx0) * MM + xoff, (y - vy0) * MM];
    const ol = await page.getOperatorList();
    let ctm = [1, 0, 0, 1, 0, 0];
    const stack = [];
    let stroke = [0, 0, 0], fill = [0, 0, 0];
    let path = []; // subpath: {pts:[], closed}
    let cur = null, curPt = [0, 0];
    const apply = (x, y) => [ctm[0] * x + ctm[2] * y + ctm[4], ctm[1] * x + ctm[3] * y + ctm[5]];
    const begin = (x, y) => { cur = { pts: [], closed: false }; path.push(cur); const p = apply(x, y); cur.pts.push(p[0], p[1]); curPt = [x, y]; };
    const lineTo = (x, y) => { if (!cur) begin(x, y); const p = apply(x, y); cur.pts.push(p[0], p[1]); curPt = [x, y]; };
    const curve = (x1, y1, x2, y2, x3, y3) => {
      if (!cur) begin(x1, y1);
      const a = apply(curPt[0], curPt[1]), b = apply(x1, y1), c = apply(x2, y2), d = apply(x3, y3);
      bez(a, b, c, d, cur.pts); curPt = [x3, y3];
    };
    const flush = (doStroke, doFill, close) => {
      for (const sp of path) {
        if (sp.pts.length < 4) continue;
        const col = doStroke ? stroke : fill;
        if (!doStroke && doFill && col[0] > 245 && col[1] > 245 && col[2] > 245) continue; // latar putih
        const pts = [];
        for (let i = 0; i < sp.pts.length; i += 2) { const q = P(sp.pts[i], sp.pts[i + 1]); pts.push(q[0], q[1]); }
        items.push({ k: 'l', pts, closed: sp.closed || close, rgb: col });
      }
      path = []; cur = null;
    };
    for (let i = 0; i < ol.fnArray.length; i++) {
      const fn = ol.fnArray[i], a = ol.argsArray[i];
      switch (fn) {
        case OPS.save: stack.push([ctm.slice(), stroke, fill]); break;
        case OPS.restore: if (stack.length) [ctm, stroke, fill] = stack.pop(); break;
        case OPS.transform: ctm = mul(ctm, a); break;
        case OPS.setStrokeRGBColor: stroke = toRgb(a); break;
        case OPS.setFillRGBColor: fill = toRgb(a); break;
        case OPS.constructPath: {
          const ops = a[0], c = a[1];
          let k = 0;
          for (const op of ops) {
            if (op === OPS.moveTo) { begin(c[k], c[k + 1]); k += 2; }
            else if (op === OPS.lineTo) { lineTo(c[k], c[k + 1]); k += 2; }
            else if (op === OPS.curveTo) { curve(c[k], c[k + 1], c[k + 2], c[k + 3], c[k + 4], c[k + 5]); k += 6; }
            else if (op === OPS.curveTo2) { curve(curPt[0], curPt[1], c[k], c[k + 1], c[k + 2], c[k + 3]); k += 4; }
            else if (op === OPS.curveTo3) { curve(c[k], c[k + 1], c[k + 2], c[k + 3], c[k + 2], c[k + 3]); k += 4; }
            else if (op === OPS.closePath) { if (cur) cur.closed = true; }
            else if (op === OPS.rectangle) {
              const x = c[k], y = c[k + 1], w = c[k + 2], h = c[k + 3]; k += 4;
              begin(x, y); lineTo(x + w, y); lineTo(x + w, y + h); lineTo(x, y + h); cur.closed = true;
            }
          }
          break;
        }
        case OPS.stroke: flush(true, false, false); break;
        case OPS.closeStroke: flush(true, false, true); break;
        case OPS.fill: case OPS.eoFill: flush(false, true, true); break;
        case OPS.fillStroke: case OPS.eoFillStroke: flush(true, true, false); break;
        case OPS.closeFillStroke: case OPS.closeEOFillStroke: flush(true, true, true); break;
        case OPS.endPath: path = []; cur = null; break;
        case OPS.paintImageXObject: case OPS.paintInlineImageXObject: case OPS.paintJpegXObject: nImg++; break;
        default: break;
      }
    }
    const tc = await page.getTextContent();
    for (const t of tc.items) {
      if (!t.str || !t.str.trim()) continue;
      const m = t.transform;
      const size = Math.hypot(m[2], m[3]) * MM;
      const q = P(m[4], m[5]);
      items.push({ k: 't', x: q[0], y: q[1], h: size * 0.72, rot: Math.atan2(m[1], m[0]), s: t.str, rgb: [0, 0, 0] });
    }
    xoff += W + 50;
  }
  return { items, pages: doc.numPages, images: nImg };
}

export function itemsToDxfReady(items) {
  const layers = new Set(['PDF-TEKS']);
  const out = items.map(it => {
    if (it.k === 'l') {
      const a = nearestAci(it.rgb), layer = 'PDF-WARNA-' + a;
      layers.add(layer);
      return { ...it, aci: a, layer };
    }
    return { ...it, aci: 7, layer: 'PDF-TEKS' };
  });
  return { items: out, layers: [...layers] };
}

// primitif untuk preview kanvas
export function itemsToScene(items) {
  const prims = [];
  const b = { x0: 1e300, y0: 1e300, x1: -1e300, y1: -1e300 };
  for (const it of items) {
    if (it.k === 'l') {
      for (let i = 0; i < it.pts.length; i += 2) { b.x0 = Math.min(b.x0, it.pts[i]); b.x1 = Math.max(b.x1, it.pts[i]); b.y0 = Math.min(b.y0, it.pts[i + 1]); b.y1 = Math.max(b.y1, it.pts[i + 1]); }
      prims.push({ t: 'l', pts: it.pts, closed: it.closed, c: it.rgb, w: 0.2, dash: null });
    } else {
      b.x0 = Math.min(b.x0, it.x); b.x1 = Math.max(b.x1, it.x); b.y0 = Math.min(b.y0, it.y); b.y1 = Math.max(b.y1, it.y);
      prims.push({ t: 't', x: it.x, y: it.y, h: it.h, rot: it.rot, s: it.s, c: [0, 0, 0], ha: 0, va: 0, wf: 1, mt: false });
    }
  }
  if (!isFinite(b.x0)) { b.x0 = b.y0 = 0; b.x1 = b.y1 = 1; }
  return { prims, bounds: b, unsupported: {}, unitMm: 1, insunits: 4 };
}
