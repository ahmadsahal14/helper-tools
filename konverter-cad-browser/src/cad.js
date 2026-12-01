// Inti konversi: DB CAD (libredwg-web) -> primitif 2D -> PDF vektor.
// Semua koordinat primitif memakai satuan gambar; konversi ke mm kertas dilakukan saat render.

// ---------------------------------------------------------------- warna ACI
const BASE = [null, [255, 0, 0], [255, 255, 0], [0, 255, 0], [0, 255, 255], [0, 0, 255], [255, 0, 255], [0, 0, 0], [128, 128, 128], [192, 192, 192]];
const GREYS = [0x33, 0x50, 0x69, 0x82, 0xbe, 0xff];
function hsv(h, s, v) {
  const c = v * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - c;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}
export function aci(i) {
  if (i >= 1 && i <= 9) return BASE[i];
  if (i >= 10 && i <= 249) {
    const k = i - 10, m = k % 10;
    return hsv(Math.floor(k / 10) * 15, m % 2 === 0 ? 1 : 0.5, [1, 0.8, 0.6, 0.5, 0.3][m >> 1]);
  }
  if (i >= 250 && i <= 255) { const g = GREYS[i - 250]; return [g, g, g]; }
  return [0, 0, 0];
}
export function nearestAci(rgb) {
  let best = 7, bd = 1e9;
  for (let i = 1; i <= 249; i++) {
    if (i === 7 || i === 8 || i === 9) continue;
    const c = aci(i), d = (c[0] - rgb[0]) ** 2 + (c[1] - rgb[1]) ** 2 + (c[2] - rgb[2]) ** 2;
    if (d < bd) { bd = d; best = i; }
  }
  const dk = rgb[0] ** 2 + rgb[1] ** 2 + rgb[2] ** 2;
  if (dk < bd) return 7; // hitam -> ACI 7 (hitam/putih)
  return best;
}

// ---------------------------------------------------------------- matriks affine [a,b,c,d,e,f]
const I = [1, 0, 0, 1, 0, 0];
const mul = (M, N) => [
  M[0] * N[0] + M[2] * N[1], M[1] * N[0] + M[3] * N[1],
  M[0] * N[2] + M[2] * N[3], M[1] * N[2] + M[3] * N[3],
  M[0] * N[4] + M[2] * N[5] + M[4], M[1] * N[4] + M[3] * N[5] + M[5]];
const tr = (x, y) => [1, 0, 0, 1, x, y];
const rot = a => { const c = Math.cos(a), s = Math.sin(a); return [c, s, -s, c, 0, 0]; };
const scl = (x, y) => [x, 0, 0, y, 0, 0];

const LW = [0, 5, 9, 13, 15, 18, 20, 25, 30, 35, 40, 50, 53, 60, 70, 80, 90, 100, 106, 120, 140, 158, 200, 211];
const UNIT_MM = { 0: 1, 1: 25.4, 2: 304.8, 3: 1609344, 4: 1, 5: 10, 6: 1000, 7: 1e6, 8: 0.0254e-3, 9: 0.0254, 10: 914.4, 14: 100, 15: 1e4, 16: 1e5 };

const TWO_PI = Math.PI * 2;
const STEP = Math.PI / 90; // 2 derajat

function arcPts(cx, cy, r, a0, a1) {
  while (a1 <= a0) a1 += TWO_PI;
  const n = Math.max(2, Math.ceil((a1 - a0) / STEP));
  const out = [];
  for (let i = 0; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n; out.push(cx + r * Math.cos(a), cy + r * Math.sin(a)); }
  return out;
}
function bulgeSeg(x1, y1, x2, y2, b) {
  // titik antara (tanpa titik awal, dengan titik akhir)
  const dx = x2 - x1, dy = y2 - y1, d = Math.hypot(dx, dy);
  if (!b || d === 0) return [x2, y2];
  const th = 4 * Math.atan(b), r = d / (2 * Math.sin(th / 2));
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2, h = r * Math.cos(th / 2);
  const cx = mx - (dy / d) * h, cy = my + (dx / d) * h;
  const a0 = Math.atan2(y1 - cy, x1 - cx);
  const n = Math.max(2, Math.ceil(Math.abs(th) / STEP));
  const out = [];
  for (let i = 1; i <= n; i++) { const a = a0 + (th * i) / n; out.push(cx + Math.abs(r) * Math.cos(a), cy + Math.abs(r) * Math.sin(a)); }
  out[out.length - 2] = x2; out[out.length - 1] = y2;
  return out;
}
function polyBulge(verts, closed) {
  const pts = [];
  const n = verts.length;
  if (!n) return pts;
  pts.push(verts[0].x, verts[0].y);
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const a = verts[i], b = verts[(i + 1) % n];
    pts.push(...bulgeSeg(a.x, a.y, b.x, b.y, a.bulge || 0));
  }
  return pts;
}
function bspline(ctrl, knots, deg, samples) {
  const n = ctrl.length - 1, out = [];
  const t0 = knots[deg], t1 = knots[n + 1];
  for (let s = 0; s <= samples; s++) {
    const t = Math.min(t0 + ((t1 - t0) * s) / samples, t1 - 1e-12);
    let k = deg;
    while (k < n && t >= knots[k + 1]) k++;
    const d = [];
    for (let j = 0; j <= deg; j++) d.push([ctrl[j + k - deg].x, ctrl[j + k - deg].y]);
    for (let r = 1; r <= deg; r++)
      for (let j = deg; j >= r; j--) {
        const den = knots[j + 1 + k - r] - knots[j + k - deg];
        const al = den === 0 ? 0 : (t - knots[j + k - deg]) / den;
        d[j] = [(1 - al) * d[j - 1][0] + al * d[j][0], (1 - al) * d[j - 1][1] + al * d[j][1]];
      }
    out.push(d[deg][0], d[deg][1]);
  }
  return out;
}
function catmull(pts, closed) {
  const out = [];
  const P = pts, n = P.length;
  if (n < 2) return out;
  const g = i => P[closed ? (i + n) % n : Math.max(0, Math.min(n - 1, i))];
  const segs = closed ? n : n - 1;
  out.push(P[0].x, P[0].y);
  for (let i = 0; i < segs; i++) {
    const p0 = g(i - 1), p1 = g(i), p2 = g(i + 1), p3 = g(i + 2);
    for (let s = 1; s <= 12; s++) {
      const t = s / 12, t2 = t * t, t3 = t2 * t;
      out.push(
        0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3));
    }
  }
  return out;
}

export function cleanText(s) {
  if (s == null) return '';
  s = String(s)
    .replace(/\\P/gi, '\n')
    .replace(/\\S([^;^/#]*)[/^#]([^;]*);/g, '$1/$2')
    .replace(/\\[fFcCHhWwQqTtAaLlOoKk][^;\\]*;/g, '')
    .replace(/\\[LlOoKk]/g, '')
    .replace(/\\~/g, ' ')
    .replace(/\\\\/g, '\\')
    .replace(/[{}]/g, '')
    .replace(/%%[dD]/g, '°').replace(/%%[pP]/g, '±').replace(/%%[cC]/g, 'Ø').replace(/%%%/g, '%')
    .replace(/%%[uUoO]/g, '');
  return s;
}

// ---------------------------------------------------------------- hatch
function loopsOfHatch(h, tf) {
  const loops = [];
  for (const p of h.boundaryPaths || []) {
    let pts = [];
    if (p.vertices && (p.boundaryPathTypeFlag & 2)) {
      pts = polyBulge(p.vertices, true);
    } else if (p.edges) {
      for (const e of p.edges) {
        let seg = [];
        if (e.type === 1) seg = [e.start.x, e.start.y, e.end.x, e.end.y];
        else if (e.type === 2) {
          // busur CW = busur CCW dari akhir ke awal (urutan titik dirapikan oleh penyambung)
          const cw = e.isCCW === false;
          seg = arcPts(e.center.x, e.center.y, e.radius, cw ? e.endAngle : e.startAngle, cw ? e.startAngle : e.endAngle);
        } else if (e.type === 3) {
          const mx = e.end.x, my = e.end.y, a = Math.hypot(mx, my), b = a * (e.lengthOfMinorAxis ?? 1), rr = Math.atan2(my, mx);
          let t0 = e.startAngle, t1 = e.endAngle;
          if (e.isCCW === false) [t0, t1] = [TWO_PI - t1, TWO_PI - t0];
          while (t1 <= t0) t1 += TWO_PI;
          const n = Math.max(8, Math.ceil((t1 - t0) / STEP));
          for (let i = 0; i <= n; i++) { const t = t0 + ((t1 - t0) * i) / n, x = a * Math.cos(t), y = b * Math.sin(t); seg.push(e.center.x + x * Math.cos(rr) - y * Math.sin(rr), e.center.y + x * Math.sin(rr) + y * Math.cos(rr)); }
        } else if (e.type === 4) {
          if (e.controlPoints?.length > e.degree && e.knots?.length === e.controlPoints.length + e.degree + 1) seg = bspline(e.controlPoints, e.knots, e.degree, Math.max(24, e.controlPoints.length * 8));
          else if (e.fitDatum?.length) seg = catmull(e.fitDatum, false);
        }
        // sambung dengan segmen sebelumnya
        if (pts.length && seg.length) {
          const dA = Math.hypot(pts[pts.length - 2] - seg[0], pts[pts.length - 1] - seg[1]);
          const dB = Math.hypot(pts[pts.length - 2] - seg[seg.length - 2], pts[pts.length - 1] - seg[seg.length - 1]);
          if (dB < dA) { const r = []; for (let i = seg.length - 2; i >= 0; i -= 2) r.push(seg[i], seg[i + 1]); seg = r; }
          pts.push(...seg.slice(2));
        } else pts.push(...seg);
      }
    }
    if (pts.length >= 6) loops.push(tf(pts));
  }
  return loops;
}

// garis arsir pola, dipotong dengan loop (even-odd)
function hatchLines(loops, defs, maxLines) {
  const segs = [];
  let count = 0;
  let minx = 1e300, miny = 1e300, maxx = -1e300, maxy = -1e300;
  for (const L of loops) for (let i = 0; i < L.length; i += 2) { minx = Math.min(minx, L[i]); maxx = Math.max(maxx, L[i]); miny = Math.min(miny, L[i + 1]); maxy = Math.max(maxy, L[i + 1]); }
  for (const d of defs) {
    const ang = d.angle || 0, cs = Math.cos(ang), sn = Math.sin(ang);
    // offset dalam bingkai garis: u sepanjang garis, v tegak lurus
    const ou = (d.offset?.x ?? 0) * cs + (d.offset?.y ?? 0) * sn, ov = -(d.offset?.x ?? 0) * sn + (d.offset?.y ?? 0) * cs;
    if (Math.abs(ov) < 1e-9) continue;
    const bv = -(d.base?.x ?? 0) * sn + (d.base?.y ?? 0) * cs, bu = (d.base?.x ?? 0) * cs + (d.base?.y ?? 0) * sn;
    // rentang v dari bbox
    const vs = [[minx, miny], [maxx, miny], [minx, maxy], [maxx, maxy]].map(([x, y]) => -x * sn + y * cs);
    const vmin = Math.min(...vs), vmax = Math.max(...vs);
    const k0 = Math.ceil((vmin - bv) / ov), k1 = Math.floor((vmax - bv) / ov);
    const ka = Math.min(k0, k1), kb = Math.max(k0, k1);
    if (kb - ka + 1 + count > maxLines) return null;
    for (let k = ka; k <= kb; k++) {
      const v = bv + k * ov;
      const xs = [];
      for (const L of loops) {
        const n = L.length / 2;
        for (let i = 0; i < n; i++) {
          const x1 = L[2 * i], y1 = L[2 * i + 1], x2 = L[2 * ((i + 1) % n)], y2 = L[2 * ((i + 1) % n) + 1];
          const v1 = -x1 * sn + y1 * cs, v2 = -x2 * sn + y2 * cs;
          if ((v1 <= v && v2 > v) || (v2 <= v && v1 > v)) {
            const t = (v - v1) / (v2 - v1);
            xs.push((x1 + t * (x2 - x1)) * cs + (y1 + t * (y2 - y1)) * sn);
          }
        }
      }
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        const u0 = xs[i], u1 = xs[i + 1];
        const P = u => [u * cs - v * sn, u * sn + v * cs];
        segs.push({ a: P(u0), b: P(u1), dash: d.dashLengths?.length ? d.dashLengths : null, bu: bu + k * ou });
      }
      count++;
    }
  }
  return segs;
}


function primBox(p) {
  let x0 = 1e300, y0 = 1e300, x1 = -1e300, y1 = -1e300;
  const add = (x, y) => { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; };
  if (p.t === 't') add(p.x, p.y);
  else if (p.t === 'l') for (let i = 0; i < p.pts.length; i += 2) add(p.pts[i], p.pts[i + 1]);
  else for (const L of p.loops) for (let i = 0; i < L.length; i += 2) add(L[i], L[i + 1]);
  return [x0, y0, x1, y1];
}
// Buang objek yang jauh terpencil dari kumpulan utama gambar (objek nyasar).
function dropOutliers(sc) {
  const P = sc.prims;
  if (P.length < 20) return;
  const boxes = P.map(primBox);
  const cxs = boxes.map(b => (b[0] + b[2]) / 2).sort((a, b) => a - b);
  const cys = boxes.map(b => (b[1] + b[3]) / 2).sort((a, b) => a - b);
  const q = (a, f) => a[Math.min(a.length - 1, Math.floor(f * (a.length - 1)))];
  const rx = Math.max(q(cxs, 0.98) - q(cxs, 0.02), 1e-9), ry = Math.max(q(cys, 0.98) - q(cys, 0.02), 1e-9);
  const m = 0.75;
  const bx0 = q(cxs, 0.02) - m * rx, bx1 = q(cxs, 0.98) + m * rx, by0 = q(cys, 0.02) - m * ry, by1 = q(cys, 0.98) + m * ry;
  const keep = [], kb = [];
  P.forEach((p, i) => { const b = boxes[i]; if (b[2] >= bx0 && b[0] <= bx1 && b[3] >= by0 && b[1] <= by1 && (b[2] - b[0]) <= 3 * rx && (b[3] - b[1]) <= 3 * ry) { keep.push(p); kb.push(b); } });
  sc.dropped = P.length - keep.length;
  if (!sc.dropped || keep.length === 0) return;
  sc.prims = keep;
  let X0 = 1e300, Y0 = 1e300, X1 = -1e300, Y1 = -1e300;
  for (const b of kb) { if (b[0] < X0) X0 = b[0]; if (b[1] < Y0) Y0 = b[1]; if (b[2] > X1) X1 = b[2]; if (b[3] > Y1) Y1 = b[3]; }
  sc.bounds = { x0: X0, y0: Y0, x1: X1, y1: Y1 };
}


export function listLayouts(db) {
  const byH = new Map((db.tables?.BLOCK_RECORD?.entries || []).map(b => [b.handle, b]));
  return (db.objects?.LAYOUT || [])
    .filter(l => l.layoutName && l.layoutName !== 'Model' && byH.has(l.paperSpaceTableId))
    .map(l => {
      const blk = byH.get(l.paperSpaceTableId), ents = blk.entities || [];
      return { name: l.layoutName, handle: l.handle, tab: l.tabOrder ?? 0, block: blk,
        count: ents.filter(e => e.type !== 'VIEWPORT').length, vps: ents.filter(e => e.type === 'VIEWPORT' && e.status > 0).length };
    })
    .sort((a, b) => a.tab - b.tab);
}

function clipSeg(x0, y0, x1, y1, r) {
  let t0 = 0, t1 = 1;
  const dx = x1 - x0, dy = y1 - y0;
  const P = [-dx, dx, -dy, dy], Q = [x0 - r[0], r[2] - x0, y0 - r[1], r[3] - y0];
  for (let i = 0; i < 4; i++) {
    if (P[i] === 0) { if (Q[i] < 0) return null; }
    else {
      const t = Q[i] / P[i];
      if (P[i] < 0) { if (t > t1) return null; if (t > t0) t0 = t; }
      else { if (t < t0) return null; if (t < t1) t1 = t; }
    }
  }
  return [x0 + t0 * dx, y0 + t0 * dy, x0 + t1 * dx, y0 + t1 * dy, t0, t1];
}
function clipLine(pts, closed, r) {
  const res = [];
  let cur = null;
  const n = pts.length / 2, segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % n;
    const c = clipSeg(pts[2 * i], pts[2 * i + 1], pts[2 * j], pts[2 * j + 1], r);
    if (!c) { cur = null; continue; }
    if (cur && c[4] === 0) cur.push(c[2], c[3]); else { cur = [c[0], c[1], c[2], c[3]]; res.push(cur); }
    if (c[5] < 1) cur = null;
  }
  return res;
}
function clipPoly(L, r) {
  let pts = [];
  for (let i = 0; i < L.length; i += 2) pts.push([L[i], L[i + 1]]);
  const edges = [
    [p => p[0] >= r[0], (a, b) => { const t = (r[0] - a[0]) / (b[0] - a[0]); return [r[0], a[1] + t * (b[1] - a[1])]; }],
    [p => p[0] <= r[2], (a, b) => { const t = (r[2] - a[0]) / (b[0] - a[0]); return [r[2], a[1] + t * (b[1] - a[1])]; }],
    [p => p[1] >= r[1], (a, b) => { const t = (r[1] - a[1]) / (b[1] - a[1]); return [a[0] + t * (b[0] - a[0]), r[1]]; }],
    [p => p[1] <= r[3], (a, b) => { const t = (r[3] - a[1]) / (b[1] - a[1]); return [a[0] + t * (b[0] - a[0]), r[3]]; }],
  ];
  for (const [inside, inter] of edges) {
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      if (inside(b)) { if (!inside(a)) out.push(inter(a, b)); out.push(b); }
      else if (inside(a)) out.push(inter(a, b));
    }
    pts = out;
    if (!pts.length) break;
  }
  return pts.flat();
}
// Potong primitif (mulai indeks `start`) dengan persegi r = [x0,y0,x1,y1].
function clipPrimsRect(prims, start, r) {
  const out = [];
  for (let i = start; i < prims.length; i++) {
    const p = prims[i];
    if (p.t === 't') { if (p.x >= r[0] && p.x <= r[2] && p.y >= r[1] && p.y <= r[3]) out.push(p); continue; }
    const b = primBox(p);
    if (b[0] >= r[0] && b[2] <= r[2] && b[1] >= r[1] && b[3] <= r[3]) { out.push(p); continue; }
    if (b[2] < r[0] || b[0] > r[2] || b[3] < r[1] || b[1] > r[3]) continue;
    if (p.t === 'l') { for (const seg of clipLine(p.pts, p.closed, r)) out.push({ ...p, pts: seg, closed: false }); }
    else { const loops = p.loops.map(L => clipPoly(L, r)).filter(L => L.length >= 6); if (loops.length) out.push({ ...p, loops }); }
  }
  prims.length = start;
  for (const q of out) prims.push(q);
}

// ---------------------------------------------------------------- pembangun scene
export function buildScene(db, opt = {}) {
  const layers = new Map((db.tables?.LAYER?.entries || []).map(l => [l.name, l]));
  const blocks = new Map((db.tables?.BLOCK_RECORD?.entries || []).map(b => [b.name, b]));
  const ltypes = new Map((db.tables?.LTYPE?.entries || []).map(l => [l.name, l]));
  const ltscale = db.header?.LTSCALE || 1;
  const mono = !!opt.mono;
  const prims = [];
  const unsupported = {};
  const bounds = { x0: 1e300, y0: 1e300, x1: -1e300, y1: -1e300 };
  const grow = (x, y) => { if (x < bounds.x0) bounds.x0 = x; if (x > bounds.x1) bounds.x1 = x; if (y < bounds.y0) bounds.y0 = y; if (y > bounds.y1) bounds.y1 = y; };
  const T = (M, x, y) => [M[0] * x + M[2] * y + M[4], M[1] * x + M[3] * y + M[5]];
  const tfPts = (M, pts) => { const o = new Array(pts.length); for (let i = 0; i < pts.length; i += 2) { const p = T(M, pts[i], pts[i + 1]); o[i] = p[0]; o[i + 1] = p[1]; } return o; };

  function props(e, ctx) {
    const lname = e.layer === '0' && ctx.layer ? ctx.layer : e.layer;
    const L = layers.get(lname) || layers.get(e.layer) || {};
    // warna
    let color;
    const ci = e.colorIndex;
    if (ci === 0) color = ctx.color;
    else if (ci === 256 || ci == null) color = aci(L.colorIndex ?? 7);
    else color = aci(ci);
    if (mono) color = [0, 0, 0];
    // tebal garis (mm)
    const lwc = e.lineweight;
    let lw;
    const layerLw = () => { const v = L.lineweight; return v >= 0 && v <= 23 ? LW[v] / 100 : v >= 24 ? v / 100 : 0.25; };
    if (lwc === 29 || lwc === -1 || lwc == null) lw = layerLw();
    else if (lwc === 30 || lwc === -2) lw = ctx.lw ?? 0.25;
    else if (lwc === 31 || lwc === -3) lw = 0.25;
    else lw = lwc >= 0 && lwc <= 23 ? LW[lwc] / 100 : lwc / 100;
    // tipe garis
    let ltn = e.lineType;
    if (!ltn || /^bylayer$/i.test(ltn)) ltn = L.lineType;
    if (/^byblock$/i.test(ltn || '')) ltn = ctx.lt;
    return { color, lw, lt: ltn, layer: lname, ls: (e.lineTypeScale || 1) };
  }
  function dashFor(ltn, ls) {
    const lt = ltypes.get(ltn);
    if (!lt || !lt.pattern?.length) return null;
    const arr = lt.pattern.map(p => Math.abs(p.elementLength) * ltscale * ls);
    if (lt.pattern.length < 2 || arr.every(v => v === 0)) return null;
    // dash: panjang positif = garis, negatif = jeda; nol (titik) -> panjang kecil
    return lt.pattern.map(p => Math.max(Math.abs(p.elementLength) * ltscale * ls, 1e-6));
  }
  const pushLine = (pts, closed, p, M, extra = {}) => {
    if (pts.length < 4) return;
    const q = tfPts(M, pts);
    for (let i = 0; i < q.length; i += 2) grow(q[i], q[i + 1]);
    const dk = Math.hypot(M[0], M[1]), dsh = dashFor(p.lt, p.ls);
    prims.push({ t: 'l', pts: q, closed, c: p.color, w: p.lw, dash: dsh ? dsh.map(v => v * dk) : null, ...extra });
  };
  const flipX = e => (e.extrusionDirection && e.extrusionDirection.z < 0);

  function pushText(str, x, y, h, rotation, p, M, o = {}) {
    str = cleanText(str);
    if (!str.trim() || !(h > 0)) return;
    const [X, Y] = T(M, x, y);
    const sc = Math.hypot(M[0], M[1]);
    const rr = rotation + Math.atan2(M[1], M[0]);
    grow(X, Y);
    prims.push({ t: 't', x: X, y: Y, h: h * sc, rot: rr, s: str, c: p.color, ha: o.ha ?? 0, va: o.va ?? 0, wf: o.wf ?? 1, mt: !!o.mt });
  }

  function emit(list, M, ctx, depth) {
    for (const e of list) {
      if (e.isVisible === false) continue;
      const Lr = layers.get(e.layer);
      if (Lr && (Lr.off || Lr.frozen) && !(e.layer === '0' && ctx.layer)) continue;
      const p = props(e, ctx);
      switch (e.type) {
        case 'LINE':
          pushLine([e.startPoint.x, e.startPoint.y, e.endPoint.x, e.endPoint.y], false, p, M); break;
        case 'LWPOLYLINE': {
          const fl = flipX(e) ? v => ({ x: -v.x, y: v.y, bulge: -(v.bulge || 0) }) : v => v;
          pushLine(polyBulge((e.vertices || []).map(fl), !!(e.flag & 513)), false, p, M, {}); break;
        }
        case 'POLYLINE2D': case 'POLYLINE3D': {
          const vs = (e.vertices || []).filter(v => !(v.flag & 16)); // abaikan titik kontrol spline
          pushLine(polyBulge(vs.map(v => ({ x: v.x, y: v.y, bulge: v.bulge || 0 })), !!(e.flag & 1)), false, p, M); break;
        }
        case 'CIRCLE':
          pushLine(arcPts(flipX(e) ? -e.center.x : e.center.x, e.center.y, e.radius, 0, TWO_PI), false, p, M); break;
        case 'ARC': {
          let a0 = e.startAngle, a1 = e.endAngle, cx = e.center.x;
          if (flipX(e)) { [a0, a1] = [Math.PI - a1, Math.PI - a0]; cx = -cx; }
          pushLine(arcPts(cx, e.center.y, e.radius, a0, a1), false, p, M); break;
        }
        case 'ELLIPSE': {
          const mx = e.majorAxisEndPoint.x, my = e.majorAxisEndPoint.y, a = Math.hypot(mx, my), b = a * e.axisRatio, rr = Math.atan2(my, mx);
          let t0 = e.startAngle || 0, t1 = e.endAngle ?? TWO_PI;
          while (t1 <= t0) t1 += TWO_PI;
          const n = Math.max(12, Math.ceil((t1 - t0) / STEP)), pts = [];
          for (let i = 0; i <= n; i++) { const t = t0 + ((t1 - t0) * i) / n, x = a * Math.cos(t), y = b * Math.sin(t); pts.push(e.center.x + x * Math.cos(rr) - y * Math.sin(rr), e.center.y + x * Math.sin(rr) + y * Math.cos(rr)); }
          pushLine(pts, false, p, M); break;
        }
        case 'SPLINE': {
          let pts = [];
          const cp = e.controlPoints || [], kn = e.knots || [], deg = e.degree || 3;
          if (cp.length > deg && kn.length === cp.length + deg + 1) pts = bspline(cp, kn, deg, Math.max(32, cp.length * 12));
          else if ((e.fitPoints || []).length > 1) pts = catmull(e.fitPoints, !!(e.flag & 1));
          else if (cp.length > 1) pts = cp.flatMap(v => [v.x, v.y]);
          pushLine(pts, false, p, M); break;
        }
        case 'SOLID': {
          const c = [e.corner1, e.corner2, e.corner4 || e.corner3, e.corner3];
          const pts = c.flatMap(v => [v.x, v.y]);
          const q = tfPts(M, pts); for (let i = 0; i < q.length; i += 2) grow(q[i], q[i + 1]);
          prims.push({ t: 'f', loops: [q], c: p.color, tint: 1 }); break;
        }
        case '3DFACE': {
          const c = [e.corner1, e.corner2, e.corner3, e.corner4 || e.corner3];
          pushLine(c.flatMap(v => [v.x, v.y]), true, p, M); break;
        }
        case 'TEXT': case 'ATTRIB': case 'ATTDEF': {
          if (e.type === 'ATTDEF') break;
          const t = e.type === 'ATTRIB' && typeof e.text === 'object' ? e.text : e;
          if (e.type === 'ATTRIB' && (e.flags & 1)) break;
          const ha = t.halign || 0, va = t.valign || 0;
          const useEnd = (ha || va) && t.endPoint && (t.endPoint.x || t.endPoint.y);
          const pt = useEnd ? t.endPoint : t.startPoint;
          const hmap = { 0: 0, 1: 1, 2: 2, 3: 0, 4: 1, 5: 0 };
          const vmap = { 0: 0, 1: 1, 2: 2, 3: 3 };
          let x = pt.x; if (flipX(t)) x = -x;
          pushText(t.text, x, pt.y, t.textHeight, t.rotation || 0, p, M, { ha: hmap[ha] ?? 0, va: ha === 4 ? 2 : (vmap[va] ?? 0), wf: t.xScale || 1 });
          break;
        }
        case 'MTEXT': {
          let ang = e.rotation || 0;
          if (!ang && e.direction && (e.direction.x || e.direction.y)) ang = Math.atan2(e.direction.y, e.direction.x);
          const ap = e.attachmentPoint || 1;
          pushText(e.text, e.insertionPoint.x, e.insertionPoint.y, e.textHeight, ang, p, M, { ha: (ap - 1) % 3, va: ['t', 'm', 'b'][Math.floor((ap - 1) / 3)], mt: true });
          break;
        }
        case 'HATCH': {
          const loops = loopsOfHatch(e, pts => tfPts(M, pts));
          if (!loops.length) break;
          for (const L of loops) for (let i = 0; i < L.length; i += 2) grow(L[i], L[i + 1]);
          if (e.solidFill === 1 || !(e.definitionLines || []).length) {
            prims.push({ t: 'f', loops, c: p.color, tint: e.solidFill === 1 ? 1 : 0.25 });
          } else {
            // garis arsir pada ruang dunia: transformasikan definisi ke dunia lewat loops (sudah dunia) → rotasi/offset tetap di ruang lokal
            // Sederhana: hitung di ruang lokal lalu transformasikan
            const localLoops = loopsOfHatch(e, pts => pts);
            const segs = hatchLines(localLoops, e.definitionLines, 6000);
            if (segs === null) prims.push({ t: 'f', loops, c: p.color, tint: 0.25 });
            else for (const s of segs) {
              const q = tfPts(M, [s.a[0], s.a[1], s.b[0], s.b[1]]);
              prims.push({ t: 'l', pts: q, closed: false, c: p.color, w: Math.min(p.lw, 0.18), dash: null, hatch: true });
            }
          }
          break;
        }
        case 'INSERT': {
          if (depth > 8) break;
          const blk = blocks.get(e.name);
          if (!blk || /^\*(Model|Paper)_Space/i.test(e.name)) break;
          const bp = blk.basePoint || { x: 0, y: 0 };
          const cols = Math.max(1, e.columnCount || 1), rows = Math.max(1, e.rowCount || 1);
          const sx = e.xScale || 1, sy = e.yScale || 1;
          const cctx = { color: p.color, lw: p.lw, lt: p.lt, layer: p.layer };
          for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
            const N = mul(tr(e.insertionPoint.x, e.insertionPoint.y), mul(rot(e.rotation || 0), mul(tr(c * (e.columnSpacing || 0), r * (e.rowSpacing || 0)), mul(scl(sx, sy), tr(-bp.x, -bp.y)))));
            const M2 = mul(M, N);
            emit(blk.entities || [], M2, cctx, depth + 1);
            if (e.attribs && r === 0 && c === 0) emit(e.attribs, M, ctx, depth + 1);
          }
          break;
        }
        case 'DIMENSION': {
          const blk = blocks.get(e.name);
          if (blk && depth < 8) emit(blk.entities || [], M, { color: p.color, lw: p.lw, lt: p.lt, layer: p.layer }, depth + 1);
          else unsupported.DIMENSION = (unsupported.DIMENSION || 0) + 1;
          break;
        }
        case 'LEADER': {
          const v = (e.vertices || []).flatMap(q => [q.x, q.y]);
          if (v.length >= 4) pushLine(v, false, p, M); else unsupported.LEADER = (unsupported.LEADER || 0) + 1;
          break;
        }
        case 'POINT': case 'VIEWPORT': case 'XLINE': case 'RAY': break;
        default:
          unsupported[e.type] = (unsupported[e.type] || 0) + 1;
      }
    }
  }
  const ctx0 = { color: [0, 0, 0], lw: 0.25, lt: 'Continuous', layer: null };
  // Entitas model space: pakai blok *Model_Space (daftar db.entities juga memuat entitas paper space)
  const msBlock = (db.tables?.BLOCK_RECORD?.entries || []).find(b => /^\*Model_Space$/i.test(b.name));
  const paperHandles = new Set((db.tables?.BLOCK_RECORD?.entries || []).filter(b => /^\*Paper_Space/i.test(b.name)).map(b => b.handle));
  const modelEnts = msBlock?.entities?.length ? msBlock.entities : (db.entities || []).filter(e => !paperHandles.has(e.ownerBlockRecordSoftId));
  const lay = opt.layout && opt.layout !== 'model' ? listLayouts(db).find(l => l.handle === opt.layout) : null;
  let name = 'Model', isLayout = false, nVp = 0;
  if (lay) {
    isLayout = true; name = lay.name;
    const ents = lay.block.entities || [];
    for (const vp of ents) {
      if (vp.type !== 'VIEWPORT' || !(vp.status > 0)) continue;
      const vd = vp.viewDirection || { x: 0, y: 0, z: 1 };
      if (Math.abs(vd.x) > 1e-6 || Math.abs(vd.y) > 1e-6) { unsupported['VIEWPORT 3D'] = (unsupported['VIEWPORT 3D'] || 0) + 1; continue; }
      if (!(vp.viewHeight > 0) || !(vp.height > 0)) continue;
      if (Math.abs(vp.viewTwistAngle || 0) > 1e-6) unsupported['VIEWPORT twist'] = (unsupported['VIEWPORT twist'] || 0) + 1;
      if (vp.clippingBoundaryId && !/^0*$/.test(String(vp.clippingBoundaryId))) unsupported['VIEWPORT clip non-persegi'] = (unsupported['VIEWPORT clip non-persegi'] || 0) + 1;
      const k = vp.height / vp.viewHeight;
      const mc = vp.displayCenter || { x: 0, y: 0 }, tp = vp.targetPoint || { x: 0, y: 0 };
      const Mv = mul(tr(vp.viewportCenter.x, vp.viewportCenter.y), mul(scl(k, k), tr(-(mc.x + tp.x), -(mc.y + tp.y))));
      const start = prims.length;
      emit(modelEnts, Mv, ctx0, 0);
      const hw = vp.width / 2, hh = vp.height / 2;
      clipPrimsRect(prims, start, [vp.viewportCenter.x - hw, vp.viewportCenter.y - hh, vp.viewportCenter.x + hw, vp.viewportCenter.y + hh]);
      nVp++;
    }
    emit(ents.filter(e => e.type !== 'VIEWPORT'), I, ctx0, 0);
    // batas dihitung ulang setelah pemotongan
    bounds.x0 = bounds.y0 = 1e300; bounds.x1 = bounds.y1 = -1e300;
    for (const q of prims) { const bb = primBox(q); grow(bb[0], bb[1]); grow(bb[2], bb[3]); }
  } else emit(modelEnts, I, ctx0, 0);
  const insunits = db.header?.INSUNITS ?? 0;
  const paperMm = (db.header?.MEASUREMENT === 0) ? 25.4 : 1;
  const res = { prims, bounds, unsupported, unitMm: isLayout ? paperMm : (UNIT_MM[insunits] || 1), insunits, dropped: 0, name, isLayout, viewports: nVp };
  if (!isLayout && (opt.extents || 'auto') === 'auto') dropOutliers(res);
  if (!isFinite(res.bounds.x0)) res.bounds = { x0: 0, y0: 0, x1: 1, y1: 1 };
  return res;
}

// ---------------------------------------------------------------- PDF
export const PAPERS = { A4: [297, 210], A3: [420, 297], A2: [594, 420], A1: [841, 594], A0: [1189, 841] };
const PT = 72 / 25.4;

let _m;
function textWidth1000(s) {
  if (!_m) { const c = document.createElement('canvas'); _m = c.getContext('2d'); _m.font = '1000px Helvetica, Arial, "Liberation Sans", sans-serif'; }
  return _m.measureText(s).width / 1000;
}
const f2 = n => (Math.round(n * 100) / 100).toString();
const f3 = n => (Math.round(n * 1000) / 1000).toString();

export function planLayout(scene, o) {
  const { x0, y0, x1, y1 } = scene.bounds;
  const dx = Math.max(x1 - x0, 1e-9), dy = Math.max(y1 - y0, 1e-9);
  const margin = o.margin ?? 10;
  const fixed = o.scale && o.scale !== 'fit' ? Number(o.scale) : null; // penyebut skala, mis. 50
  let paper = o.paper || 'A3', landscape;
  const mmPerUnit = scene.unitMm;
  let s; // mm kertas per satuan gambar
  const pick = (W, H) => fixed ? (mmPerUnit / fixed) : Math.min((W - 2 * margin) / dx, (H - 2 * margin) / dy);
  const land = o.orient === 'auto' || !o.orient ? dx >= dy : o.orient === 'landscape';
  if (paper === 'auto') {
    if (!fixed) paper = 'A3';
    else {
      const sFixed = mmPerUnit / fixed; paper = 'A0';
      for (const k of ['A4', 'A3', 'A2', 'A1', 'A0']) {
        const [w, h] = PAPERS[k];
        const [W, H] = (land ? [w, h] : [h, w]);
        if (dx * sFixed <= W - 2 * margin && dy * sFixed <= H - 2 * margin) { paper = k; break; }
      }
    }
  }
  const [pw, ph] = PAPERS[paper];
  landscape = land;
  const W = landscape ? pw : ph, H = landscape ? ph : pw;
  s = pick(W, H);
  const ox = (W - dx * s) / 2, oy = (H - dy * s) / 2;
  const overflow = fixed ? (dx * s > W - 2 * margin + 1e-6 || dy * s > H - 2 * margin + 1e-6) : false;
  return { W, H, s, ox, oy, paper, landscape, overflow, margin, ratio: mmPerUnit / s };
}

function winAnsi(str) {
  const out = [];
  for (const ch of str) {
    let c = ch.codePointAt(0);
    if (c === 0x2013 || c === 0x2014) c = 45; else if (c === 0x2018 || c === 0x2019) c = 39; else if (c === 0x201c || c === 0x201d) c = 34; else if (c === 0x2022) c = 0x95; else if (c === 0x20ac) c = 0x80;
    else if (c === 0x2205) c = 0xd8; else if (c === 0x2300) c = 0xd8;
    if (c > 255) c = 63;
    if (c < 32) c = 32;
    out.push(c);
  }
  return out;
}
const esc = bytes => bytes.map(b => (b === 40 || b === 41 || b === 92) ? '\\' + String.fromCharCode(b) : (b > 126 || b < 32) ? '\\' + b.toString(8).padStart(3, '0') : String.fromCharCode(b)).join('');

export function buildPdfContent(scene, L, o) {
  const { x0, y0 } = scene.bounds;
  const sp = L.s * PT; // pt per satuan gambar
  const X = x => (L.ox + (x - x0) * L.s) * PT;
  const Y = y => (L.oy + (y - y0) * L.s) * PT;
  const lwMode = o.lw || 'drawing';
  const lineW = w => {
    let v = w;
    if (lwMode === 'thin') v = 0.1;
    else if (lwMode === 'medium') v = Math.max(0.18, w);
    else if (lwMode === 'bold') v = Math.max(0.35, w * 1.5);
    return Math.max(v, 0.05) * PT;
  };
  const col = (c, st) => `${f3(c[0] / 255)} ${f3(c[1] / 255)} ${f3(c[2] / 255)} ${st}\n`;
  let out = '1 J 1 j\n';
  const fills = [], lines = [], texts = [];
  for (const p of scene.prims) (p.t === 'f' ? fills : p.t === 'l' ? lines : texts).push(p);
  for (const p of fills) {
    const c = p.tint < 1 ? p.c.map(v => Math.round(255 - (255 - v) * p.tint)) : p.c;
    out += col(c, 'rg');
    for (const lp of p.loops) {
      out += `${f2(X(lp[0]))} ${f2(Y(lp[1]))} m `;
      for (let i = 2; i < lp.length; i += 2) out += `${f2(X(lp[i]))} ${f2(Y(lp[i + 1]))} l `;
      out += 'h ';
    }
    out += 'f*\n';
  }
  let lastKey = '';
  for (const p of lines) {
    const w = f3(lineW(p.w));
    let dash = '[] 0 d';
    if (p.dash) {
      const d = p.dash.map((v, i) => f3(Math.max(v * sp, i % 2 ? 0.2 : 0.01)));
      const tot = p.dash.reduce((a, b) => a + b, 0) * sp;
      if (tot > 0.8 && tot < 2000) dash = `[${d.join(' ')}] 0 d`;
    }
    const key = `${p.c}|${w}|${dash}`;
    if (key !== lastKey) { out += col(p.c, 'RG') + `${w} w ${dash}\n`; lastKey = key; }
    const q = p.pts;
    out += `${f2(X(q[0]))} ${f2(Y(q[1]))} m `;
    for (let i = 2; i < q.length; i += 2) out += `${f2(X(q[i]))} ${f2(Y(q[i + 1]))} l `;
    out += (p.closed ? 'h ' : '') + 'S\n';
  }
  for (const t of texts) {
    const lines_ = t.s.split('\n');
    const size = (t.h * sp) / 0.72;
    if (size < 0.5) continue;
    const step = t.mt ? t.h * 1.667 : 0;
    const n = lines_.length;
    const total = t.h + (n - 1) * step;
    const cs = Math.cos(t.rot), sn = Math.sin(t.rot);
    out += col(t.c, 'rg');
    for (let i = 0; i < n; i++) {
      const s = lines_[i];
      if (!s) continue;
      const w = textWidth1000(s) * (t.h / 0.72) * t.wf; // satuan gambar
      let lx = t.ha === 1 ? -w / 2 : t.ha === 2 ? -w : 0;
      let ly;
      if (t.mt) {
        const first = t.va === 't' ? -t.h : t.va === 'm' ? total / 2 - t.h : (n - 1) * step;
        ly = first - i * step;
      } else ly = t.va === 3 ? -t.h : t.va === 2 ? -t.h / 2 : 0;
      const wx = t.x + lx * cs - ly * sn, wy = t.y + lx * sn + ly * cs;
      out += `BT /F1 ${f2(size)} Tf ${t.wf !== 1 ? f2(t.wf * 100) + ' Tz ' : ''}${f3(cs)} ${f3(sn)} ${f3(-sn)} ${f3(cs)} ${f2(X(wx))} ${f2(Y(wy))} Tm (${esc(winAnsi(s))}) Tj ET\n`;
    }
  }
  return out;
}

async function deflate(bytes) {
  if (typeof CompressionStream === 'undefined') return null;
  const cs = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(cs).arrayBuffer());
}
export async function makePdf(scenes, o) {
  if (!Array.isArray(scenes)) scenes = [scenes];
  const enc = new TextEncoder();
  const parts = [], offs = [];
  let pos = 0;
  const add = d => { const b = typeof d === 'string' ? enc.encode(d) : d; parts.push(b); pos += b.length; };
  add('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const obj = (n, body) => { offs[n] = pos; add(`${n} 0 obj\n`); add(body); add('\nendobj\n'); };
  const N = scenes.length;
  const pageNo = i => 4 + 2 * i, contNo = i => 5 + 2 * i;
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Kids [${scenes.map((_, i) => pageNo(i) + ' 0 R').join(' ')}] /Count ${N} >>`);
  obj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const layouts = [];
  for (let i = 0; i < N; i++) {
    const L = planLayout(scenes[i], o);
    layouts.push(L);
    let stream = enc.encode(buildPdfContent(scenes[i], L, o)), filter = '';
    const z = await deflate(stream);
    if (z) { stream = z; filter = '/Filter /FlateDecode '; }
    obj(pageNo(i), `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f2(L.W * PT)} ${f2(L.H * PT)}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contNo(i)} 0 R >>`);
    offs[contNo(i)] = pos; add(`${contNo(i)} 0 obj\n<< ${filter}/Length ${stream.length} >>\nstream\n`); add(stream); add('\nendstream\nendobj\n');
  }
  const total = 4 + 2 * N;
  const xref = pos;
  let xr = `xref\n0 ${total}\n0000000000 65535 f \n`;
  for (let i = 1; i < total; i++) xr += String(offs[i]).padStart(10, '0') + ' 00000 n \n';
  add(xr + `trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return { blob: new Blob(parts, { type: 'application/pdf' }), layouts };
}

// ---------------------------------------------------------------- DXF (R12) dari primitif PDF
export function writeDxf(items, layerNames = ['PDF-GARIS', 'PDF-TEKS']) {
  const o = [];
  const g = (c, v) => o.push(String(c), String(v));
  g(0, 'SECTION'); g(2, 'HEADER'); g(9, '$ACADVER'); g(1, 'AC1009'); g(9, '$INSUNITS'); g(70, 4); g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'TABLES');
  g(0, 'TABLE'); g(2, 'LTYPE'); g(70, 1); g(0, 'LTYPE'); g(2, 'CONTINUOUS'); g(70, 0); g(3, 'Solid line'); g(72, 65); g(73, 0); g(40, 0); g(0, 'ENDTAB');
  g(0, 'TABLE'); g(2, 'LAYER'); g(70, layerNames.length);
  for (const n of layerNames) { g(0, 'LAYER'); g(2, n); g(70, 0); g(62, 7); g(6, 'CONTINUOUS'); }
  g(0, 'ENDTAB');
  g(0, 'TABLE'); g(2, 'STYLE'); g(70, 1); g(0, 'STYLE'); g(2, 'STANDARD'); g(70, 0); g(40, 0); g(41, 1); g(50, 0); g(71, 0); g(42, 2.5); g(3, 'txt'); g(4, ''); g(0, 'ENDTAB');
  g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'ENTITIES');
  const d = v => (Math.round(v * 10000) / 10000);
  for (const it of items) {
    if (it.k === 'l') {
      const p = it.pts, n = p.length / 2;
      if (n === 2 && !it.closed) { g(0, 'LINE'); g(8, it.layer); g(62, it.aci); g(10, d(p[0])); g(20, d(p[1])); g(30, 0); g(11, d(p[2])); g(21, d(p[3])); g(31, 0); }
      else {
        g(0, 'POLYLINE'); g(8, it.layer); g(62, it.aci); g(66, 1); g(10, 0); g(20, 0); g(30, 0); g(70, it.closed ? 1 : 0);
        for (let i = 0; i < n; i++) { g(0, 'VERTEX'); g(8, it.layer); g(10, d(p[2 * i])); g(20, d(p[2 * i + 1])); g(30, 0); }
        g(0, 'SEQEND'); g(8, it.layer);
      }
    } else if (it.k === 't') {
      g(0, 'TEXT'); g(8, it.layer); g(62, it.aci); g(10, d(it.x)); g(20, d(it.y)); g(30, 0); g(40, d(it.h)); g(1, it.s.replace(/[\r\n]+/g, ' '));
      if (it.rot) g(50, d(it.rot * 180 / Math.PI));
      g(7, 'STANDARD');
    }
  }
  g(0, 'ENDSEC'); g(0, 'EOF');
  return o.join('\r\n') + '\r\n';
}
