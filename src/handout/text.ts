// Text-layer assembly: positioned pdf.js runs → reading-order lines. Sub/superscripts (smaller runs slightly off
// the baseline, e.g. V + "CC") join their line without a space; wide gaps split a baseline into column segments
// (table cells, two-column layouts). Glyphs set in a Symbol-type font arrive as Latin letters ("220W" is
// 220 Ω, "100mF" is 100 µF); they are mapped back and every such repair is reported as a TextNote.
import type { Line, PdfItem, TextNote } from './types';

/** Adobe Symbol encoding: Latin code → Greek glyph (only letters that occur in electrical handouts) */
const SYMBOL: Record<string, string> = {
  W: 'Ω',
  m: 'µ',
  b: 'β',
  a: 'α',
  p: 'π',
  w: 'ω',
  D: 'Δ',
  j: 'φ',
  f: 'φ',
  t: 'τ',
  l: 'λ',
  q: 'θ',
  d: 'δ',
  e: 'ε',
  h: 'η',
  r: 'ρ',
  s: 'σ',
  F: 'Φ',
  '»': '≈',
  '£': '≤',
  '³': '≥',
  '¹': '≠',
  '´': '×',
  '×': '·',
};

/** fonts whose runs are all one or two non-Cyrillic characters and that touch a number: Symbol-style fonts */
function symbolFonts(items: PdfItem[]): Set<string> {
  const byFont = new Map<string, PdfItem[]>();
  for (const it of items) {
    const l = byFont.get(it.font);
    if (l) l.push(it);
    else byFont.set(it.font, [it]);
  }
  const out = new Set<string>();
  for (const [font, list] of byFont) {
    if (font === 'ocr') continue;
    const short = list.every((it) => {
      const s = it.str.trim();
      return s.length > 0 && s.length <= 2 && !/[Ѐ-ӿ0-9]/.test(s) && [...s].every((c) => c in SYMBOL);
    });
    if (!short) continue;
    // at least one run must follow a digit on the same baseline (a value with a unit) to count as a symbol font
    const touches = list.some((it) =>
      items.some((o) => o !== it && o.font !== font && Math.abs(o.base - it.base) < 0.4 * Math.max(o.h, it.h) && /\d\s?$/.test(o.str) && Math.abs(o.x + o.w - it.x) < 0.6 * it.h),
    );
    if (touches) out.add(font);
  }
  return out;
}

interface Row {
  base: number;
  h: number;
  items: PdfItem[];
}

/** normalise one run: NFC, no-break and thin spaces become plain spaces */
/** private-use code points of Symbol/Wingdings fonts (U+F020…U+F0FF) → the Symbol glyph or a bullet */
function pua(c: string): string {
  const k = c.charCodeAt(0) - 0xf000;
  if ([0xb7, 0xa7, 0x6c, 0x6e, 0xfc, 0xd8, 0xa8, 0x76].includes(k)) return '•';
  const ch = String.fromCharCode(k);
  return SYMBOL[ch] ?? (k >= 0x30 && k <= 0x39 ? ch : '');
}

const clean = (s: string): string =>
  s
    .normalize('NFC')
    .replace(/[\u00A0\u2000-\u200B\u202F]/g, ' ')
    .replace(/[\uF020-\uF0FF]/g, pua);

/**
 * Assemble the runs of one page into lines. `notes` receives every symbol-font repair.
 * Runs are expected in page coordinates with the origin top-left (base = baseline distance from the top).
 */
export function assembleLines(items: PdfItem[], page: number, notes: TextNote[] = []): Line[] {
  const runs = items.map((it) => ({ ...it, str: clean(it.str) })).filter((it) => it.str.trim().length > 0 && it.h > 0.5);
  const sym = symbolFonts(runs);
  // ── rows by baseline: the tallest run fixes the baseline; smaller runs within half its height join it
  runs.sort((a, b) => a.base - b.base || a.x - b.x);
  const rows: Row[] = [];
  for (const it of runs) {
    let best: Row | null = null;
    let bestD = Infinity;
    for (let k = rows.length - 1; k >= 0 && k >= rows.length - 6; k--) {
      const r = rows[k];
      const d = Math.abs(r.base - it.base);
      const tol = 0.5 * Math.max(r.h, it.h);
      // a run of similar size must sit on the same baseline; a smaller one (sub/superscript) may be offset
      const sameSize = Math.abs(r.h - it.h) < 0.15 * Math.max(r.h, it.h);
      if (d <= (sameSize ? Math.min(tol, 0.3 * it.h) : tol) && d < bestD) {
        best = r;
        bestD = d;
      }
    }
    if (best) {
      best.items.push(it);
      if (it.h > best.h * 1.05) {
        best.base = it.base;
        best.h = it.h;
      }
    } else rows.push({ base: it.base, h: it.h, items: [it] });
  }
  rows.sort((a, b) => a.base - b.base);
  // the dominant size of a row (most characters) is its text size; bullets and symbols may be taller
  for (const r of rows) {
    const weight = new Map<number, number>();
    for (const it of r.items) {
      const k = Math.round(it.h * 2) / 2;
      weight.set(k, (weight.get(k) ?? 0) + it.str.trim().length);
    }
    let bestH = r.h;
    let bestW = -1;
    for (const [h, w] of weight) if (w > bestW || (w === bestW && h > bestH)) [bestH, bestW] = [h, w];
    r.h = bestH;
    const main = r.items.filter((it) => Math.abs(it.h - bestH) <= 0.5);
    if (main.length) r.base = main[0].base;
  }
  // ── segments within a row, split at wide gaps; runs joined with spaces where the gap is a word gap
  const lines: Line[] = [];
  rows.forEach((r, rowIdx) => {
    r.items.sort((a, b) => a.x - b.x);
    let seg: PdfItem[] = [];
    const flush = () => {
      if (!seg.length) return;
      let text = '';
      let prev: PdfItem | null = null;
      for (let k = 0; k < seg.length; k++) {
        const it = seg[k];
        let s = it.str;
        if (sym.has(it.font)) {
          const t = [...s.trim()].map((c) => SYMBOL[c] ?? c).join('');
          if (t !== s.trim()) notes.push({ page, from: s.trim(), to: t, why: 'symbol-font' });
          s = t;
        }
        if (prev) {
          const gap = it.x - (prev.x + prev.w);
          const small = it.h < 0.85 * r.h;
          const prevSmall = prev.h < 0.85 * r.h;
          const glue = small || (prevSmall && gap < 0.15 * r.h) || sym.has(it.font);
          if (!glue && gap > 0.18 * Math.min(prev.h, it.h) && !/\s$/.test(text) && !/^\s/.test(s)) text += ' ';
        }
        text += s;
        prev = it;
      }
      const x0 = seg[0].x;
      const x1 = Math.max(...seg.map((it) => it.x + it.w));
      const tidy = text.replace(/\s+/g, ' ').trim();
      if (tidy) lines.push({ page, row: rowIdx, text: tidy, x: x0, top: r.base - 0.8 * r.h, w: x1 - x0, h: 1.05 * r.h });
      seg = [];
    };
    for (const it of r.items) {
      const last = seg[seg.length - 1];
      if (last && it.x - (last.x + last.w) > Math.max(2.2 * r.h, 20)) flush();
      seg.push(it);
    }
    flush();
  });
  return lines;
}

/** full page text in reading order (rows top to bottom, segments left to right) */
export function pageText(lines: Line[]): string {
  const out: string[] = [];
  let row = -1;
  for (const l of lines) {
    if (l.row !== row) {
      out.push(l.text);
      row = l.row;
    } else out[out.length - 1] += '\t' + l.text;
  }
  return out.join('\n');
}

/**
 * Text prepared for value parsing: decimal commas between digits become points, typographic minus/dash
 * signs become '-', the bullet operator and middle dots become '·', and the two micro signs agree.
 */
export function normForValues(s: string): string {
  return s
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/[\u2219\u22C5\u2022]/g, '\u00B7')
    .replace(/μ/g, 'µ')
    .replace(/[‘’ʼ′]/g, "'");
}
