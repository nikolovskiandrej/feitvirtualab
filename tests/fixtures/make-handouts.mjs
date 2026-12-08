// Synthetic handout PDFs for the PDF → exercise regression tests (our own text, not course material):
//   ld-variant.pdf       LD-style lab: NAND gate table with a 330 Ω LED load, F = (A + B)’ from 7400 only
//   e1-variant.pdf       E1-style BJT bias lab with other values (R1 47k, R2 4k7, RC 2k2, RE 220 Ω, VCC 15 V, BC109B)
//   e1-scanned.pdf       the E1 variant as an image-only page (no text layer → OCR)
//   not-a-pdf.pdf        text file with a .pdf name;  empty.pdf  0 bytes;  damaged.pdf  PDF header + garbage
//   encrypted.pdf        a PDF that needs a password (Standard security handler)
// Run: node tests/fixtures/make-handouts.mjs   (uses Playwright's Chromium to print HTML to PDF)
import { chromium } from 'playwright-core';
import { writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

const OUT = fileURLToPath(new URL('./handouts/', import.meta.url));
const cache = join(homedir(), '.cache', 'ms-playwright');
const dir = readdirSync(cache).filter((d) => d.startsWith('chromium-')).sort().pop();
const exe = process.env.PW_EXECUTABLE ?? join(cache, dir, 'chrome-linux64', 'chrome');
if (!existsSync(exe)) throw new Error(`Chromium not found: ${exe}`);

const css = `body{font-family:'DejaVu Serif','Noto Serif',serif;font-size:11pt;margin:18mm 18mm;color:#000}
h1,h2,h3{font-size:12pt;margin:6pt 0}.c{text-align:center}.b{font-weight:bold}table{border-collapse:collapse;margin:6pt 0}
td,th{border:1px solid #000;padding:2pt 8pt;font-size:10pt;text-align:center}p{margin:4pt 0}ul{margin:2pt 0 2pt 16pt;padding:0}`;

const ld = `<!doctype html><meta charset="utf-8"><style>${css}</style>
<p>ИМЕ И ПРЕЗИМЕ: ______________________________ ИНДЕКС: ____________</p>
<p class="c b">ЛОГИЧКИ ДИЗАЈН</p><p class="c">ЗИМСКИ СЕМЕСТАР, 2026/2027</p>
<p class="c b">ЛАБОРАТОРИСКА ВЕЖБА БРОЈ 7:</p>
<p class="c b">РЕАЛИЗАЦИЈА НА НИЛИ ФУНКЦИЈА СО НИ ПОРТИ</p>
<p>Компоненти: 7400(NAND2), LED диода</p>
<p class="b">I. TTL (Transistor Transistor Logic) ЛОГИЧКИ ПОРТИ</p>
<p>1. На слика 1 е дадена пин конфигурацијата на интегрираното коло 7400 во кое се интегрирани 4 двовлезни НИ порти.
Одберете една од овие логички порти и поврзете ја според шемата. Излезот поврзете го преку отпорник 330Ω и LED диода на маса.</p>
<ul><li>• На протобордот на линиите за напојување (bus strips) со виртуелниот инструмент VPS (Variable Power Supply) доведете 5V во една од колоните и маса во соседната колона.</li>
<li>• Поврзете ги соодветните пинови за маса и напојување на чипот.</li>
<li>• Со волтметар измерете ги излезните напонски нивоа и тоа во два случаи:</li>
<li>• (а) кога излезот не е оптоварен (излезот лебди – не се поврзува ништо)</li>
<li>• (б). кога излезот е оптоварен (поврзи во серија отпорник и диода).</li></ul>
<p>Табела 1. Таблица на вистинитост за НИ порта – ДА СЕ ПОПОЛНAT СО МЕРЕЊА</p>
<table><tr><th>VA</th><th>A</th><th>VB</th><th>B</th><th>VY(so D)</th><th>Y</th><th>VY(bez D)</th></tr>
<tr><td>0</td><td></td><td>0</td><td></td><td></td><td></td><td></td></tr><tr><td>0</td><td></td><td>5</td><td></td><td></td><td></td><td></td></tr>
<tr><td>5</td><td></td><td>0</td><td></td><td></td><td></td><td></td></tr><tr><td>5</td><td></td><td>5</td><td></td><td></td><td></td><td></td></tr></table>
<p>2. Нацртајте како ќе ги поврзете логичките порти за да ја реализирате логичката функција F = (A + B)’ ако на располагање го имате само интегрираното коло 7400.
Потоа реализирајте го колото и по пат на мерења да се пополни таблицата на вистинитост дадена во Табела 2.</p>
<p>Табела 2. Таблица на вистинитост за логичката функција : F = (A + B)’</p>
<table><tr><th>VA</th><th>A</th><th>VB</th><th>B</th><th>VF</th><th>F</th></tr>
<tr><td>0</td><td></td><td>0</td><td></td><td></td><td></td></tr><tr><td>0</td><td></td><td>5</td><td></td><td></td><td></td></tr>
<tr><td>5</td><td></td><td>0</td><td></td><td></td><td></td></tr><tr><td>5</td><td></td><td>5</td><td></td><td></td><td></td></tr></table>`;

const e1body = `<p>ФЕИТ-СКОПЈЕ &nbsp;&nbsp;&nbsp; СТУДЕНТИ: 1. ____________________</p>
<p>ИНСТИТУТ ЗА ЕЛЕКТРОНИКА</p>
<p class="c b">ЛАБОРАТОРИСКА ВЕЖБА ПО ЕЛЕКТРОНИКА 1</p><p class="c b">ВЕЖБА БР.6</p>
<p class="c b">СТАТИЧКИ КАРАКТЕРИСТИКИ НА БИПОЛАРЕН ТРАНЗИСТОР</p>
<p class="b">А) ПОДГОТОВКА</p>
<p>1. Со помош на програмскиот пакет Multisim симулирај ја точката 1 од лабораториската задача.</p>
<p class="b">Б) ЛАБОРАТОРИСКА ЗАДАЧА</p>
<p>1. За колото од сл. 1 на протобордот да се измерат еднонасочните напони со дигитален мултиметар и да се пресметаат струите. Да се одреди работната точка (ICQ,VCEQ).</p>
<p>R1=47k, R2=4k7, RC=2k2, RE = 220Ω, VCC = 15V, Т = BC109B</p>
<p>Потенцијали (се мерат):</p>
<p>VCC = _______ V</p><p>VC = _______ V</p><p>VE = _______ V</p><p>VB = _______ V</p>
<p>Напони (се пресметуваат):</p>
<p>VCE = VC ‒ VE = _______ V</p><p>VBE = VB ‒ VE = _______ V</p>
<p>Струи (се пресметуваат):</p>
<p>IR1 = (VCC ‒ VB) / R1 = ______ mA</p><p>IR2 = VB / R2 = ______ mA</p>
<p>IB = IR1 ‒ IR2 = ______ mA</p><p>IC = (VCC ‒ VC) / RC = ______ mA</p>
<p>Фактор на струјно засилување (се пресметува):</p><p>β = IC / IB = ______</p>`;
const e1 = `<!doctype html><meta charset="utf-8"><style>${css}</style>${e1body}`;

const browser = await chromium.launch({ executablePath: exe });
const page = await browser.newPage();
async function pdf(html, file) {
  await page.setContent(html, { waitUntil: 'load' });
  writeFileSync(join(OUT, file), await page.pdf({ format: 'A4', printBackground: true, tagged: false }));
  console.log('wrote', file);
}
await pdf(ld, 'ld-variant.pdf');
await pdf(e1, 'e1-variant.pdf');
// the scanned copy: a 200 dpi picture of the page, alone on an A4 page
const hi = await browser.newPage({ deviceScaleFactor: 2.1 });
await hi.setViewportSize({ width: 794, height: 1123 });
await hi.setContent(`<!doctype html><meta charset="utf-8"><style>${css.replace('margin:18mm 18mm', 'margin:68px 68px')}</style>${e1body}`);
const scan = await hi.screenshot({ type: 'png', fullPage: false });
await pdf(`<!doctype html><style>@page{size:A4;margin:0}body{margin:0}img{width:210mm;height:297mm;display:block}</style><img src="data:image/png;base64,${Buffer.from(scan).toString('base64')}">`, 'e1-scanned.pdf');
await browser.close();

writeFileSync(join(OUT, 'not-a-pdf.pdf'), 'Ова не е PDF-документ, туку обичен текст со наставка .pdf\n');
writeFileSync(join(OUT, 'empty.pdf'), new Uint8Array(0));
const junk = new Uint8Array(4096).map((_, i) => (i * 7919 + 13) % 251);
writeFileSync(join(OUT, 'damaged.pdf'), Buffer.concat([Buffer.from('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R'), Buffer.from(junk)]));
// encrypted: Standard handler; O/U do not match an empty user password, so a password is required
const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>', `<< /Filter /Standard /V 1 /R 2 /O <${'a1'.repeat(32)}> /U <${'5c'.repeat(32)}> /P -44 >>`];
let body = '%PDF-1.4\n';
const offs = [];
objs.forEach((o, i) => {
  offs.push(body.length);
  body += `${i + 1} 0 obj\n${o}\nendobj\n`;
});
const xref = body.length;
body += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
body += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Encrypt 4 0 R /ID [<${'0f'.repeat(16)}> <${'0f'.repeat(16)}>] >>\nstartxref\n${xref}\n%%EOF\n`;
writeFileSync(join(OUT, 'encrypted.pdf'), body);
console.log('done');
