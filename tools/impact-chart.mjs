// Draws assets/impact-price-reductions.svg: weekly price reductions agreed with owners, 2026 vs 2025.
// Values are an index (100 = 2025 weekly average), digitised and rounded from the original internal dashboard,
// so the chart shows the shape and the growth without disclosing the company's absolute volumes.
// Usage: node tools/impact-chart.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
// Weekly counts read off the dashboard (approximate), first week of January to the first week of December
const Y2026 = [42, 154, 142, 146, 132, 152, 162, 120, 152, 179, 172, 134, 135, 123, 173, 180, 176, 160, 158, 221, 186, 196, 196, 186, 140,
  185, 152, 168, 131, 100, 72, 50, 67, 65, 100, 177, 191, 176, 182, 194, 171, 214, 203, 205, 222, 186, 169, 151, 115];
const Y2025 = [75, 125, 112, 103, 103, 120, 139, 132, 120, 108, 100, 101, 106, 130, 125, 74, 104, 93, 136, 141, 143, 143, 130, 110, 115,
  150, 155, 130, 132, 80, 80, 42, 44, 50, 85, 115, 130, 119, 140, 156, 135, 126, 145, 123, 136, 140, 138, 138, 97];
const base = Y2025.reduce((a, b) => a + b, 0) / Y2025.length;
const idx = a => a.map(v => Math.round(100 * v / base));
const A = idx(Y2026), B = idx(Y2025);
// Official year-to-date growth (+33.5 %) is quoted from the dashboard; this one is only a check of the digitised curve
const growth = (Y2026.reduce((a, b) => a + b, 0) / Y2025.reduce((a, b) => a + b, 0) - 1) * 100;

const W = 960, H = 440, L = 64, R = 120, T = 92, Bm = 56, max = 200;
const x = i => L + (W - L - R) * i / (A.length - 1), y = v => T + (H - T - Bm) * (1 - v / max);
const path = a => a.map((v, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1)).join(' ');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const goLive = 5;   // first week of February 2026
const F = 'font-family="Segoe UI,Helvetica,Arial,sans-serif"', S = 'font-family="Palatino Linotype,Palatino,Georgia,serif"';

let g = '';
for (const v of [0, 50, 100, 150, 200]) g += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="${v ? (v === 100 ? '#c9c2b6' : '#ebe6dd') : '#9aa0a5'}" ${v === 100 ? 'stroke-dasharray="2 3"' : ''}/><text x="${L - 10}" y="${y(v) + 4}" text-anchor="end" font-size="12" fill="#5f676e" ${F}>${v}</text>`;
MONTHS.forEach((m, k) => { const i = Math.round(k * (A.length - 1) / 11); g += `<text x="${x(i)}" y="${H - Bm + 22}" text-anchor="middle" font-size="12" fill="#5f676e" ${F}>${m}</text>`; });

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Weekly price reductions agreed with owners, 2026 against 2025, indexed">
<rect width="${W}" height="${H}" fill="#ffffff"/>
<text x="${L - 40}" y="34" font-size="22" fill="#1b232a" ${S}>Price reductions agreed with owners, week by week</text>
<text x="${L - 40}" y="58" font-size="13" fill="#5f676e" ${F}>2026 against 2025 · index, 100 = average week of 2025 · +33.5 % in the year to date</text>
<rect x="${x(goLive)}" y="${T}" width="${(x(A.length - 1) - x(goLive)).toFixed(1)}" height="${H - T - Bm}" fill="#f7f1e7"/>
${g}
<line x1="${x(goLive)}" x2="${x(goLive)}" y1="${T - 10}" y2="${H - Bm}" stroke="#a07a45" stroke-width="1.5"/>
<text x="${x(goLive) + 8}" y="${T - 2}" font-size="12" font-weight="600" fill="#a07a45" ${F}>System live · February 2026</text>
<path d="${path(B)}" fill="none" stroke="#9aa0a5" stroke-width="2" stroke-dasharray="5 4" stroke-linejoin="round"/>
<path d="${path(A)}" fill="none" stroke="#17324a" stroke-width="2.5" stroke-linejoin="round"/>
<circle cx="${x(A.length - 1)}" cy="${y(A[A.length - 1])}" r="4" fill="#17324a" stroke="#fff" stroke-width="2"/>
<text x="${x(A.length - 1) + 10}" y="${y(A[A.length - 1]) - 6}" font-size="13" font-weight="600" fill="#17324a" ${F}>2026</text>
<text x="${x(B.length - 1) + 10}" y="${y(B[B.length - 1]) + 16}" font-size="13" fill="#5f676e" ${F}>2025</text>
<g transform="translate(${W - R - 170},${T - 40})"><line x1="0" x2="22" y1="0" y2="0" stroke="#17324a" stroke-width="2.5"/><text x="28" y="4" font-size="12" fill="#1b232a" ${F}>2026</text>
<line x1="80" x2="102" y1="0" y2="0" stroke="#9aa0a5" stroke-width="2" stroke-dasharray="5 4"/><text x="108" y="4" font-size="12" fill="#1b232a" ${F}>2025</text></g>
<text x="${L - 40}" y="${H - 10}" font-size="11" fill="#9aa0a5" ${F}>Values digitised and rounded from the company dashboard; absolute volumes are not disclosed. Correlation: other factors also play a part.</text>
</svg>
`;
writeFileSync(join(ROOT, 'assets', 'impact-price-reductions.svg'), svg);
console.log('assets/impact-price-reductions.svg · YTD growth ' + growth.toFixed(1) + ' %');
