# Konverter CAD Browser

Konversi **DWG/DXF → PDF** (vektor) dan **PDF → DXF** langsung di browser. Tanpa server, tanpa AutoCAD; file tidak pernah meninggalkan perangkat.

Hasil build: satu file **`dist/konverter-cad.html`** (≈3,5 MB). Buka dengan klik ganda di Chrome/Edge, atau taruh di hosting statis (GitHub Pages, Netlify, server intranet).

## Fitur
- Baca DWG (R2000–R2018) dan DXF memakai LibreDWG (WebAssembly).
- PDF vektor dengan kertas A4–A0, skala 1:N atau fit, orientasi, hitam-putih, tebal garis.
- **Model space** dan **layout paper space** (satu halaman per layout) dengan **viewport** berskala dan terpotong ke bingkai.
- Blok, dimensi, arsir (solid & pola), spline, elips, teks/MTEXT, tipe garis.
- DWG → DXF penuh; PDF → DXF (garis + teks, tiap warna menjadi layer).
- Pratinjau dengan pan/zoom, pilih tampilan Model/Layout.

## Batasan
- Menulis DWG tidak tersedia (format tertutup); gunakan DXF.
- Viewport 3D/miring, twist, bingkai non-persegi, dan layer beku per viewport belum diterapkan.
- Belum dirender: MULTILEADER, tabel, objek 3D, gambar tempelan, POINT/XLINE/RAY.
- Teks memakai Helvetica; karakter non-Latin menjadi "?".
- PDF hasil scan (raster) tidak bisa dikonversi ke CAD.

## Build
```bash
npm install
npm run build        # -> dist/konverter-cad.html
```

Struktur: `src/cad.js` (scene, viewport, PDF), `src/pdfimport.js` (PDF→DXF), `src/main.js` (UI), `src/template.html`, `build.mjs` (esbuild + inline WASM/pdf.js terkompresi).

## Lisensi
Proyek ini berlisensi **GPL-3.0** (lihat [`LICENSE`](LICENSE)) karena menyertakan LibreDWG. Rincian komponen pihak ketiga dan tautan sumbernya ada di [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
