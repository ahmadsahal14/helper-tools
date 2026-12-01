# Pemberitahuan pihak ketiga

`dist/konverter-cad.html` adalah satu file yang memuat komponen berikut. Tiap komponen tetap berada di bawah lisensinya sendiri.

| Komponen | Versi | Lisensi | Sumber |
|---|---|---|---|
| LibreDWG (dikompilasi ke WebAssembly) | 0.13.x | GPL-3.0-atau-lebih-baru | https://github.com/LibreDWG/libredwg |
| @mlightcad/libredwg-web (pembungkus JavaScript untuk LibreDWG) | 0.9.7 | GPL-3.0 | https://github.com/mlightcad/libredwg-web |
| pdf.js (`pdfjs-dist`, pembaca PDF) | 3.11.174 | Apache-2.0 | https://github.com/mozilla/pdf.js |

Alat build (tidak ikut terdistribusi sebagai kode runtime): esbuild (MIT).

## Kewajiban GPL-3.0
Karena hasil build menyertakan LibreDWG (GPL-3.0), proyek ini didistribusikan di bawah **GPL-3.0** (lihat `LICENSE`). Kode sumber proyek ini lengkap di repositori ini (`src/`, `build.mjs`), dan kode sumber komponen GPL tersedia di tautan di atas. Perintah `npm install && npm run build` membangun ulang file `dist/konverter-cad.html` dari sumber.

Teks lisensi Apache-2.0 untuk pdf.js tertanam pada kepala kode pdf.js di dalam file hasil build.
