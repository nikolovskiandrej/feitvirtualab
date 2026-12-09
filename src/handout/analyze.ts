// Reading the facts of a lab handout from its assembled lines: course, exercise number and title, components
// with their values, numbered tasks and sections, truth tables, Boolean functions, generator settings,
// measured/computed quantities with their formulas, and the evidence for the bench the handout describes.
// Every fact keeps the page and line it came from; anything uncertain is marked for the student to confirm.
import { CHIPS } from '../catalog/chips';
import { parse as parseBool, Expr } from '../logic/boolexpr';
import { parseEng } from '../core/units';
import { normForValues } from './text';
import type { Extracted, Line, PageRect, SourceSpot } from './types';

export type Confidence = 'high' | 'medium' | 'low';
export interface Found<T> {
  value: T;
  src: SourceSpot[];
  confidence: Confidence;
  /** why the value needs a look (shown in the review) */
  flag?: { mk: string; en: string };
}

export interface ChipFact {
  /** as written in the handout, e.g. "7400", "CD4071", "74LS164" */
  text: string;
  /** catalog component type, e.g. "ic.74LS00" (null: not in the catalog) */
  type: string | null;
  /** function the handout states in parentheses, e.g. "NAND2", "NOR2", "Inverter" */
  described?: string;
  /** gate function of the catalog part: nand, nor, and, or, xor, not … (null for other ICs) */
  fn: string | null;
}

export interface ValueFact {
  /** designator as written (R1, RC, CS1, VCC, T) */
  name: string;
  kind: 'R' | 'C' | 'L' | 'V' | 'Q' | 'D';
  /** SI value (Ω, F, H, V) or a part number for Q/D */
  value: number | string;
  text: string;
}

export interface FgFact {
  task: string;
  shape?: 'sine' | 'square' | 'triangle';
  freq?: number;
  vpp?: number;
  /** amplitude as written without peak-to-peak (Vi = 100 mV) */
  amp?: number;
  offset?: number;
}

export interface TableFact {
  id: string;
  caption: string;
  task: string;
  columns: string[];
  rows: number[][];
}

export interface ExprFact {
  task: string;
  /** output name (F) */
  out: string;
  /** the expression as normalised text (A', ·, +) */
  text: string;
  expr: Expr;
  /** chips the task allows ("само 7400", "CD4071 и CD4069") as written */
  chips: string[];
}

export interface QuantityFact {
  name: string;
  /** task the quantity is asked in */
  task: string;
  /** measured with an instrument, or computed from other values */
  how: 'measure' | 'compute';
  formula?: string;
  unit?: string;
}

export interface TaskFact {
  id: string;
  /** section heading (I. TTL …, Б) ЛАБОРАТОРИСКА ЗАДАЧА) */
  section?: string;
  /** home preparation (simulation) rather than bench work */
  prep: boolean;
  text: string;
  /** bullet points inside the task */
  bullets: string[];
  page: number;
  figures: string[];
}

export type EnvId = 'ni-elvis-2plus' | 'breadboard-830' | '2d' | 'arduino' | 'pico';

export interface Analysis {
  course: Found<string | null>;
  labNo: Found<string | null>;
  title: Found<string | null>;
  env: Found<EnvId | null> & { reasons: Array<{ env: EnvId; text: string; src: SourceSpot }> };
  chips: Array<Found<ChipFact>>;
  values: Array<Found<ValueFact>>;
  /** resistor values printed without a designator near an LED (e.g. the 220 Ω of a load) */
  looseR: Array<Found<number>>;
  hasLed: Found<boolean>;
  fg: Array<Found<FgFact>>;
  tables: Array<Found<TableFact>>;
  exprs: Array<Found<ExprFact>>;
  quantities: Array<Found<QuantityFact>>;
  tasks: Array<Found<TaskFact>>;
  /** instruments named in the text */
  instruments: Array<Found<string>>;
  /** labs found in a multi-lab document: heading line and first/last page */
  labs: Array<{ no: string; title: string; from: number; to: number }>;
  /** numbered task headings as printed („ЗАДАЧА 2.“, „3. (во лабораторија)“): where each task starts */
  heads: Array<Found<string>>;
}

// ───────────── helpers ─────────────

export function spot(ex: Extracted, l: Line): SourceSpot {
  const p = ex.pages.find((q) => q.n === l.page);
  const W = p?.width ?? 595;
  const H = p?.height ?? 842;
  const rect: PageRect = [Math.max(0, l.x / W), Math.max(0, l.top / H), Math.min(1, l.w / W), Math.min(1, l.h / H)];
  return { page: l.page, text: l.text, rect };
}

const found = <T>(value: T, src: SourceSpot[], confidence: Confidence = 'high', flag?: Found<T>['flag']): Found<T> => ({ value, src, confidence, ...(flag ? { flag } : {}) });

const HEADER_RE = /^(ИМЕ И ПРЕЗИМЕ|ИНДЕКС|СТУДЕНТИ|ФЕИТ|ИНСТИТУТ|\d+\s*\.?\s*_{4,})/;

/**
 * Lines that carry content: page headers/footers (name fields, page numbers alone on their row at the top or
 * bottom of the page) are dropped; a short enumerator split from its text by a tab ("I." | "TTL …") is
 * joined back to the rest of its row.
 */
export function contentLines(ex: Extracted): Line[] {
  const out: Line[] = [];
  for (const p of ex.pages) {
    const rows = new Map<number, Line[]>();
    for (const l of p.lines) rows.set(l.row, [...(rows.get(l.row) ?? []), l]);
    for (const l of p.lines) {
      const t = l.text.trim();
      if (HEADER_RE.test(t) || /^_+$/.test(t)) continue;
      const row = rows.get(l.row)!;
      if (/^\d{1,3}$/.test(t) && row.length === 1 && (l.top > 0.85 * p.height || l.top < 0.08 * p.height)) continue;
      const prev = out[out.length - 1];
      if (prev && prev.page === l.page && prev.row === l.row && /^(?:[IVX]{1,4}\.|\d{1,2}\.|[а-еА-Е]\)|[•·-])$/.test(prev.text.trim())) {
        out[out.length - 1] = { ...prev, text: `${prev.text.trim()} ${t}`, w: l.x + l.w - prev.x };
        continue;
      }
      out.push(l);
    }
  }
  return out;
}

/** sentence case for an all-caps Cyrillic title; Latin acronyms stay upper case */
export function sentenceCase(s: string): string {
  const letters = s.replace(/[^A-Za-zА-Яа-яЀ-ӿ]/g, '');
  const upper = letters.replace(/[^A-ZА-ЯЀ-Џ]/g, '').length;
  if (letters.length === 0 || upper / letters.length < 0.8) return s.trim();
  const words = s.trim().split(/\s+/);
  return words
    .map((w, i) => {
      if (/^[A-Z0-9()/-]+$/.test(w) && /[A-Z]/.test(w)) return w; // Latin acronym: TTL, CMOS, SHIFT
      const low = w.toLocaleLowerCase('mk');
      return i === 0 ? low.charAt(0).toLocaleUpperCase('mk') + low.slice(1) : low;
    })
    .join(' ');
}

// ───────────── chips ─────────────

/** catalog lookup key of a part number: 74xx/54xx → "74:<digits>", CD4xxx/4xxx → "40:<digits>" */
function chipKey(s: string): string | null {
  const t = s.toUpperCase().replace(/\s+/g, '');
  let m = /^(?:SN)?(?:74|54)(?:LS|HCT|HC|ALS|AS|S|F|ACT|AC|LV)?(\d{2,3})/.exec(t);
  if (m) return `74:${m[1]}`;
  m = /^(?:CD|MC1?|HEF)?(4\d{3})(?:B|UB|BE|BCP|BP)?/.exec(t);
  if (m) return `40:${m[1]}`;
  return null;
}
const CHIP_INDEX = new Map<string, string>();
for (const c of CHIPS) {
  if (c.abstract) continue;
  const k = chipKey(c.id);
  if (k && !CHIP_INDEX.has(k)) CHIP_INDEX.set(k, `ic.${c.id}`);
}

const FN_WORDS: Array<[RegExp, string]> = [
  [/\bXNOR|ЕКСКЛУЗИВНО\s+НИЛИ/i, 'xnor'],
  [/\bXOR|ЕКСКЛУЗИВНО\s+ИЛИ/i, 'xor'],
  [/\bNAND|\bНИ\b/i, 'nand'],
  [/\bNOR|НИЛИ/i, 'nor'],
  [/\bAND|\bИ\b/i, 'and'],
  [/\bOR\b|\bOR\d|\bИЛИ/i, 'or'],
  [/INVERT|\bNOT|ИНВЕРТОР|\bНЕ\b/i, 'not'],
];
export function fnOfText(s: string): string | null {
  for (const [re, f] of FN_WORDS) if (re.test(s)) return f;
  return null;
}
/** gate function of a catalog chip from its English title */
export function chipFn(type: string | null): string | null {
  if (!type) return null;
  const c = CHIPS.find((x) => `ic.${x.id}` === type);
  if (!c || c.kind !== 'gates') return null;
  const t = c.title.en;
  if (/XNOR/i.test(t)) return 'xnor';
  if (/XOR/i.test(t)) return 'xor';
  if (/NAND/i.test(t)) return 'nand';
  if (/NOR/i.test(t)) return 'nor';
  if (/AND/i.test(t)) return 'and';
  if (/\bOR\b/i.test(t)) return 'or';
  if (/inverter/i.test(t)) return 'not';
  return null;
}
export function chipType(text: string): string | null {
  const k = chipKey(text);
  return k ? (CHIP_INDEX.get(k) ?? null) : null;
}
const CHIP_RE = /\b((?:SN)?(?:74|54)(?:LS|HCT|HC|ALS|AS|S|F|ACT|AC)?\d{2,3}|CD4\d{3}(?:B|UB|BE)?|HEF4\d{3}B?)\b(?:\s*\(([^)]{1,40})\))?/g;

// ───────────── values ─────────────

const VALUE_RE = /(?:^|[\s,;(])([RC][A-Za-z0-9]{0,3}|L\d{0,2}|V(?:CC|DD|EE|SS|BB)|Т|T|Q\d?|D\d?)\s*=\s*([^,;=_]{1,24}?)(?=\s*(?:,|;|$|\s{2,}|\s+[A-ZА-Я]\w*\s*=))/g;
const PART_NO = /^(BC\d{3}[A-C]?|2N\d{4}[A-Z]?|BD\d{3}|1N\d{4}|BAT\d{2}|BZX\S+|LM\d{3,4}|[µu]A\d{3}|TL0\d{2}|NE555)$/i;

function valueOf(name: string, raw: string): ValueFact | null {
  const t = normForValues(raw).trim().replace(/\s+/g, ' ');
  const k = name.charAt(0) === 'Т' ? 'T' : name.charAt(0);
  if (k === 'T' || k === 'Q' || (k === 'D' && PART_NO.test(t))) {
    if (!PART_NO.test(t.replace(/\s/g, ''))) return null;
    return { name: name === 'Т' ? 'T' : name, kind: k === 'D' ? 'D' : 'Q', value: t.replace(/\s/g, '').toUpperCase(), text: raw.trim() };
  }
  if (k === 'R') {
    const s = t.replace(/\s*(Ω|ohm|Ohm|W)$/, '').replace(/\s/g, '');
    const r = parseEng(s, 'Ω');
    return r.ok && r.value > 0 ? { name, kind: 'R', value: r.value, text: raw.trim() } : null;
  }
  if (k === 'C') {
    const r = parseEng(t.replace(/\s/g, ''), 'F');
    return r.ok && r.value > 0 && /F$/i.test(t) ? { name, kind: 'C', value: r.value, text: raw.trim() } : null;
  }
  if (k === 'L') {
    const r = parseEng(t.replace(/\s/g, ''), 'H');
    return r.ok && /H$/.test(t) ? { name, kind: 'L', value: r.value, text: raw.trim() } : null;
  }
  if (k === 'V') {
    const r = parseEng(t.replace(/\s/g, ''), 'V');
    return r.ok && /V$/.test(t) ? { name, kind: 'V', value: r.value, text: raw.trim() } : null;
  }
  return null;
}

// ───────────── generator settings ─────────────

function num(s: string, prefix?: string): number {
  const v = parseFloat(s.replace(',', '.'));
  const p = prefix === 'k' || prefix === 'K' ? 1e3 : prefix === 'M' ? 1e6 : prefix === 'm' ? 1e-3 : prefix === 'µ' || prefix === 'u' ? 1e-6 : 1;
  return v * p;
}

export function fgFrom(text: string, task: string): FgFact | null {
  const t = normForValues(text);
  if (!/генератор|FG\b|FGEN|сигнал|импулс|синус/i.test(t)) return null;
  const fg: FgFact = { task };
  if (/правоаголн|квадратн|square/i.test(t)) fg.shape = 'square';
  else if (/триаголн|triangle/i.test(t)) fg.shape = 'triangle';
  else if (/синус|sine/i.test(t)) fg.shape = 'sine';
  const f = /(?:\bf\s*=\s*|фреквенција\s+(?:од\s+)?)([\d.]+)\s*(k|K|M)?\s*H[zZ]/.exec(t);
  if (f) fg.freq = num(f[1], f[2]);
  const vpp = /V\s?PP\s*=\s*([\d.]+)\s*(m)?V/i.exec(t) ?? /врв[-\s]до[-\s]врв[^\d]{0,12}([\d.]+)\s*(m)?V/i.exec(t);
  if (vpp) fg.vpp = num(vpp[1], vpp[2]);
  const amp = /\bV\s?i\s*=\s*([\d.]+)\s*(m)?V/.exec(t);
  if (amp) fg.amp = num(amp[1], amp[2]);
  const off = /DC[-\s]*offset\s*=\s*([\d.]+)\s*V/i.exec(t);
  if (off) fg.offset = num(off[1]);
  else if (/DC[-\s]*OFFSET\s+(?:na\s+|на\s+)?OFF/i.test(t)) fg.offset = 0;
  return fg.shape || fg.freq !== undefined || fg.vpp !== undefined || fg.amp !== undefined ? fg : null;
}

// ───────────── the analysis ─────────────

export function analyse(ex: Extracted): Analysis {
  const lines = contentLines(ex);
  const S = (l: Line) => spot(ex, l);
  const first = ex.pages[0]?.lines ?? [];
  const all = lines.map((l) => l.text).join('\n');

  // ── course
  let course: Found<string | null> = found(null, [], 'low', { mk: 'Предметот не е препознаен.', en: 'The course was not recognised.' });
  const COURSES: Array<[RegExp, string]> = [
    [/ЛОГИЧКИ\s+ДИЗАЈН/i, 'LD'],
    [/ЕЛЕКТРОНИКА\s*(?:1|I)\b/i, 'E1'],
    [/ЕЛЕКТРОНИКА\s*(?:2|II)\b/i, 'E2'],
    [/ОСНОВИ\s+НА\s+ЕЛЕКТРОТЕХНИКА/i, 'OET'],
    [/ЕЛЕКТРИЧНИ\s+КОЛА/i, 'OEK'],
    [/МЕРЕЊА\s+ВО\s+ЕЛЕКТРОТЕХНИКА/i, 'MEP'],
    [/ИНДУСТРИСКА\s+ЕЛЕКТРОНИКА/i, 'DIE'],
  ];
  outer: for (const l of first.slice(0, 20))
    for (const [re, id] of COURSES)
      if (re.test(l.text)) {
        course = found(id, [S(l)]);
        break outer;
      }
  if (!course.value) {
    const m = /^(LD|LV\d+-E1|E1|E2|OET|OEK)/i.exec(ex.name);
    if (m) course = found(m[1].toUpperCase().startsWith('LV') ? 'E1' : m[1].toUpperCase(), [], 'low', { mk: 'Предметот е погоден од името на датотеката — потврдете.', en: 'The course was guessed from the file name — confirm.' });
  }

  // ── lab number and title
  let labNo: Found<string | null> = found(null, [], 'low', { mk: 'Бројот на вежбата не е најден.', en: 'The exercise number was not found.' });
  let title: Found<string | null> = found(null, [], 'low', { mk: 'Насловот не е најден — внесете го.', en: 'The title was not found — enter it.' });
  const labs: Analysis['labs'] = [];
  const LAB_RE = /ВЕЖБА\s+(?:БРОЈ|БР\.?)\s*(\d{1,2})/i;
  for (let i = 0; i < lines.length; i++) {
    const m = LAB_RE.exec(lines[i].text);
    if (!m) continue;
    const rest = lines[i].text.slice(m.index + m[0].length).replace(/^[\s:.–-]+/, '').trim();
    let tl: Line | null = null;
    let tt = rest;
    if (!tt) {
      for (let j = i + 1; j < Math.min(lines.length, i + 4); j++) {
        const t = lines[j].text.trim();
        if (/^[А-ЯA-Z]\)\s|^Компоненти|^I+\.|^\d+\./.test(t)) break;
        if (t.length >= 6) {
          tl = lines[j];
          tt = t;
          break;
        }
      }
    }
    labs.push({ no: m[1], title: sentenceCase(tt), from: lines[i].page, to: lines[i].page });
    if (!labNo.value) {
      labNo = found(m[1], [S(lines[i])]);
      if (tt) title = found(sentenceCase(tt), [S(tl ?? lines[i])], 'high');
    }
  }
  for (let k = 0; k < labs.length; k++) labs[k].to = k + 1 < labs.length ? Math.max(labs[k].from, labs[k + 1].from - 1) : ex.pages[ex.pages.length - 1]?.n ?? labs[k].from;
  if (!labNo.value) {
    const m = /(?:br|бр|LV|vezba)[._-]?(\d{1,2})/i.exec(ex.name);
    if (m) labNo = found(m[1], [], 'low', { mk: 'Бројот е земен од името на датотеката — потврдете.', en: 'The number was taken from the file name — confirm.' });
  }
  if (!title.value && ex.info.title && !/^Microsoft Word|\.docx?$/i.test(ex.info.title)) title = found(ex.info.title, [], 'low', { mk: 'Насловот е од метаподатоците на PDF — потврдете.', en: 'The title comes from the PDF metadata — confirm.' });

  // ── tasks and sections
  const tasks: Array<Found<TaskFact>> = [];
  let section: string | undefined;
  let prep = false;
  let cur: { fact: TaskFact; lines: Line[] } | null = null;
  const closeTask = () => {
    if (!cur) return;
    cur.fact.text = cur.lines.map((l) => l.text).join(' ').replace(/\s+/g, ' ').trim();
    cur.fact.figures = [...new Set([...cur.fact.text.matchAll(/(?:Слика|сл\.)\s*(\d+[а-я]?)/gi)].map((m) => m[1]))];
    tasks.push(found(cur.fact, cur.lines.slice(0, 3).map(S)));
    cur = null;
  };
  for (const l of lines) {
    const t = l.text.trim();
    const roman = /^(I{1,3}|IV|V|VI{1,3})\.\s+(.{4,})$/.exec(t);
    const letter = /^([АБВГДЕ])\)\s+(.{4,})$/.exec(t);
    if (roman || letter) {
      closeTask();
      section = (roman ? `${roman[1]}. ${roman[2]}` : `${letter![1]}) ${letter![2]}`).trim();
      prep = /ПОДГОТОВКА|ЗА\s+ДОМА|ДОМАШН/i.test(section);
      continue;
    }
    const item = /^(\d{1,2})\s*\.\s*(?!_)(.*)$/.exec(t);
    if (item && /[A-Za-zА-Яа-я]{3}/.test(item[2]) && l.x < 140) {
      closeTask();
      const sec = section ? section.split(/[.)]/)[0].trim() : '';
      const homeTask = /^\s*\(?\s*(За\s+дома|дома)\b/i.test(item[2]);
      cur = { fact: { id: sec ? `${sec}.${item[1]}` : item[1], section, prep: prep || homeTask, text: '', bullets: [], page: l.page, figures: [] }, lines: [{ ...l, text: item[2] }] };
      continue;
    }
    if (!cur) continue;
    if (/^[•·-]\s+/.test(t)) cur.fact.bullets.push(t.replace(/^[•·-]\s+/, ''));
    cur.lines.push(l);
  }
  closeTask();

  const taskOf = (l: Line): string => {
    // the last task that starts at or before this line (by page and position)
    let id = tasks[0]?.value.id ?? '1';
    for (const tk of tasks) {
      const s = tk.src[0];
      if (!s) continue;
      if (s.page < l.page || (s.page === l.page && (s.rect?.[1] ?? 0) * (ex.pages.find((p) => p.n === l.page)?.height ?? 842) <= l.top + 0.5)) id = tk.value.id;
    }
    return id;
  };

  // ── chips: components list first, then any other mention
  const chips: Array<Found<ChipFact>> = [];
  const addChip = (text: string, described: string | undefined, l: Line, conf: Confidence) => {
    const type = chipType(text);
    const key = type ?? text.toUpperCase();
    if (chips.some((c) => (c.value.type ?? c.value.text.toUpperCase()) === key)) return;
    const fn = chipFn(type);
    const said = described ? fnOfText(described) : null;
    let flag: Found<ChipFact>['flag'];
    if (!type) flag = { mk: `${text} не е во каталогот на симулаторот.`, en: `${text} is not in the simulator catalogue.` };
    else if (said && fn && said !== fn && !(said === 'not' && fn === 'not'))
      flag = { mk: `Изворот го опишува ${text} како „${described}“, а ${text} е ${fn.toUpperCase()} (според каталогот/податочниот лист). Потврдете.`, en: `The handout calls ${text} “${described}”, but ${text} is ${fn.toUpperCase()} (catalogue/datasheet). Confirm.` };
    else if (type && !text.toUpperCase().includes(type.slice(3).replace(/^74(LS|HC|HCT)/, '74').replace(/B$|UB$/, '')) && /74LS|74HC/.test(type))
      flag = undefined;
    const famNote = type && /^74LS/.test(text.toUpperCase()) && /74HC/.test(type) ? { mk: `${text} се симулира како ${type.slice(3)} (иста пин-конфигурација; друга логичка фамилија).`, en: `${text} is simulated as ${type.slice(3)} (same pinout; another logic family).` } : undefined;
    chips.push(found({ text, type, described, fn }, [S(l)], flag ? 'medium' : conf, flag ?? famNote));
  };
  for (const l of lines) {
    const comp = /^Компоненти\s*:\s*(.+)$/i.exec(l.text);
    if (comp) for (const m of comp[1].matchAll(CHIP_RE)) addChip(m[1], m[2], l, 'high');
  }
  for (const l of lines) for (const m of l.text.matchAll(CHIP_RE)) addChip(m[1], m[2], l, 'medium');

  // ── values with designators; loose resistor values (220Ω next to an LED figure)
  const values: Array<Found<ValueFact>> = [];
  const looseR: Array<Found<number>> = [];
  for (const l of lines) {
    const t = normForValues(l.text);
    for (const m of t.matchAll(VALUE_RE)) {
      const v = valueOf(m[1], m[2]);
      if (!v || values.some((x) => x.value.name === v.name)) continue;
      values.push(found(v, [S(l)]));
    }
    // a resistor named in the text (“преку отпорник 330Ω”) is certain; a lone figure label is not
    for (const m of t.matchAll(/отпорник\p{L}*\s+(?:од\s+)?([\d.]+)\s*(k|K|M)?\s*Ω/giu)) looseR.unshift(found(num(m[1], m[2]), [S(l)], 'high'));
    const lone = /^([\d.]+)\s*(k|K|M)?\s*Ω$/.exec(t.trim());
    if (lone) looseR.push(found(num(lone[1], lone[2]), [S(l)], 'medium', { mk: `Вредноста ${l.text} е ознака на слика; проверете на кој отпорник се однесува.`, en: `${l.text} is a figure label; check which resistor it belongs to.` }));
  }
  const ledLine = lines.find((l) => /\bLED\b|диод[аи]/i.test(l.text));
  const hasLed = ledLine ? found(true, [S(ledLine)]) : found(false, [], 'medium');

  // ── generator settings per task (sentences may span lines: work on the task text)
  const fg: Array<Found<FgFact>> = [];
  for (const tk of tasks) {
    const parts = tk.value.text.split(/(?=\(б\)|\(в\)|\bПотоа,?\s+подесете|\bПодесете)/);
    parts.forEach((p, k) => {
      const f = fgFrom(p, tk.value.id);
      if (!f) return;
      const srcLine = lines.find((l) => l.page >= tk.value.page && /генератор|kHz|kHZ|Hz|VPP|offset/i.test(l.text) && taskOf(l) === tk.value.id && (k === 0 || /триаголн|\(б\)/.test(l.text)));
      const missing = [!f.shape && 'облик', f.freq === undefined && 'фреквенција', f.vpp === undefined && f.amp === undefined && 'амплитуда'].filter(Boolean) as string[];
      let flag: Found<FgFact>['flag'];
      if (missing.length) flag = { mk: `Недостасува: ${missing.join(', ')} — дополнете.`, en: `Missing: ${missing.join(', ')} — complete it.` };
      else if (f.amp !== undefined && f.vpp === undefined) flag = { mk: `„Vi = ${f.amp * 1000} mV“ не кажува дали е врвна, врв-до-врв или ефективна вредност. Потврдете.`, en: `“Vi = ${f.amp * 1000} mV” does not say whether it is peak, peak-to-peak or RMS. Confirm.` };
      fg.push(found({ ...f, task: tk.value.id + (k ? `#${k}` : '') }, srcLine ? [S(srcLine)] : tk.src, flag ? 'medium' : 'high', flag));
    });
  }

  // ── truth tables
  const tables: Array<Found<TableFact>> = [];
  for (let i = 0; i < lines.length; i++) {
    const cap = /^Табела\s*(\d+)\s*\.?\s*(.*)$/i.exec(lines[i].text);
    if (!cap) continue;
    const page = lines[i].page;
    const header: string[] = [];
    const rows: number[][] = [];
    for (let j = i + 1; j < lines.length && lines[j].page === page && j < i + 30; j++) {
      const rowSegs = lines.filter((l) => l.page === page && l.row === lines[j].row);
      const segs = rowSegs.map((l) => l.text.trim());
      if (segs.every((s) => /^-?\d+(?:[.,]\d+)?$/.test(s))) {
        rows.push(segs.map((s) => parseFloat(s.replace(',', '.'))));
        j += rowSegs.length - 1;
        continue;
      }
      if (rows.length) break;
      if (/^Табела/i.test(lines[j].text)) break;
      if (!header.length && segs.some((s) => /^V?[A-Z]\b/.test(s))) header.push(...segs.flatMap((s) => s.split(/\s+(?=V?[A-Z](?:\(|$|\s))/)));
      j += rowSegs.length - 1;
    }
    if (!rows.length) continue;
    let text = cap[2];
    for (let j = i + 1; j < lines.length && j < i + 2 && !/^(VA|V[A-Z])\b/.test(lines[j].text); j++) if (/[а-я]/i.test(lines[j].text) && !/^\(/.test(lines[j].text)) text += ' ' + lines[j].text;
    tables.push(found({ id: `t${cap[1]}`, caption: `Табела ${cap[1]}. ${text}`.trim(), task: taskOf(lines[i]), columns: header, rows }, [S(lines[i])]));
  }

  // ── Boolean functions named in the text
  const exprs: Array<Found<ExprFact>> = [];
  for (const tk of tasks) {
    const t = normForValues(tk.value.text);
    const re = /(?:функција|израз)\s*:?\s*(?:([A-Z])\s*=\s*)?((?:[A-Z]'?|[()'·+⊕\s])+?)(?=\s+(?:ако|aко|со|за|и\s|на\s)|\s*[.,;]|$)/g;
    for (const m of t.matchAll(re)) {
      const raw = m[2].trim();
      if (!/[A-Z]/.test(raw) || raw.length < 3) continue;
      let expr: Expr;
      try {
        expr = parseBool(raw);
      } catch {
        continue;
      }
      if (exprs.some((e) => e.value.task === tk.value.id && e.value.text === raw)) continue;
      const after = t.slice(m.index! + m[0].length, m.index! + m[0].length + 260);
      const allowed = /располагање|само|користејќи|со\s+помош/i.test(after) ? [...after.matchAll(CHIP_RE)].map((c) => c[1]) : [];
      const srcLine = lines.find((l) => l.page >= tk.value.page && normForValues(l.text).includes(raw.slice(0, Math.min(raw.length, 8))));
      exprs.push(found({ task: tk.value.id, out: m[1] ?? 'F', text: raw, expr, chips: [...new Set(allowed)] }, srcLine ? [S(srcLine)] : tk.src, raw.length > 40 ? 'medium' : 'high'));
    }
  }

  // ── quantities: measured (potentials) and computed (formulas); the mode follows the nearest heading
  const quantities: Array<Found<QuantityFact>> = [];
  let mode: 'measure' | 'compute' | null = null;
  for (const l of lines) {
    const t = normForValues(l.text);
    // the mode follows the last cue in reading order ("да се измерат … и да се пресметаат" ends in compute)
    const cues = [...t.matchAll(/(се\s+мер|измер|Измерени|Мерени)|(се\s+пресмет|пресмет|Пресметани)/gi)];
    if (cues.length) mode = cues[cues.length - 1][1] ? 'measure' : 'compute';
    for (const m of t.matchAll(/(β|h[a-z]{2}|[VIA][A-Za-z0-9]{0,4}(?:\(dB\)|\([01]\))?)\s*=\s*([^=_]*?)\s*=?\s*_{3,}\s*([a-zA-ZµΩ]*)/g)) {
      const name = m[1];
      const formula = m[2].trim().replace(/=$/, '').trim();
      if (quantities.some((q) => q.value.name === name)) continue;
      const how: 'measure' | 'compute' = formula ? 'compute' : (mode ?? 'measure');
      let flag: Found<QuantityFact>['flag'];
      const vv = /^V([A-Z])([A-Z])$/.exec(name);
      const ff = /^V([A-Z]{1,2})\s*-\s*V([A-Z]{1,2})$/.exec(formula.replace(/\s+/g, ' '));
      if (vv && ff && (ff[1] !== vv[1] || ff[2] !== vv[2]))
        flag = { mk: `Формулата „${name} = ${formula}“ не одговара на ознаката; очекувано ${name} = V${vv[1]} − V${vv[2]}. Потврдете ја исправката.`, en: `The formula “${name} = ${formula}” does not match the symbol; expected ${name} = V${vv[1]} − V${vv[2]}. Confirm the correction.` };
      quantities.push(found({ name, task: taskOf(l), how, formula: formula || undefined, unit: m[3] || undefined }, [S(l)], flag ? 'medium' : 'high', flag));
    }
  }

  // ── environment evidence
  const reasons: Analysis['env']['reasons'] = [];
  const EV: Array<[RegExp, EnvId]> = [
    [/NI\s*ELVIS/i, 'ni-elvis-2plus'],
    [/\bVPS\b|Variable Power Supply/i, 'ni-elvis-2plus'],
    [/\bAI[0-7]\b/, 'ni-elvis-2plus'],
    [/\bDIO\s?\d/i, 'ni-elvis-2plus'],
    [/\bLED[0-7]\b/, 'ni-elvis-2plus'],
    [/виртуел\S*\s+(?:инструмент|осцилоскоп)/i, 'ni-elvis-2plus'],
    [/Arduino/i, 'arduino'],
    [/Raspberry\s*Pi\s*Pico|\bPico\b/i, 'pico'],
    [/протобор\S*|breadboard/i, 'breadboard-830'],
    [/мултиметар|DMM\b|волтметар/i, 'breadboard-830'],
    [/Multisim|CircuitVerse|Logisim/i, '2d'],
  ];
  for (const l of lines)
    for (const [re, env] of EV) {
      const m = re.exec(l.text);
      if (m && !reasons.some((r) => r.env === env && r.text === m[0])) reasons.push({ env, text: m[0], src: S(l) });
    }
  const score = (e: EnvId) => reasons.filter((r) => r.env === e).length;
  const benchPrep = (e: EnvId) => reasons.filter((r) => r.env === e && !tasks.some((tk) => tk.value.prep && tk.value.text.includes(r.text)));
  let env: Analysis['env'];
  if (score('arduino') || score('pico')) {
    const e: EnvId = score('arduino') >= score('pico') ? 'arduino' : 'pico';
    env = { ...found<EnvId | null>(e, reasons.filter((r) => r.env === e).map((r) => r.src), 'medium', { mk: `Изворот спомнува ${e === 'arduino' ? 'Arduino' : 'Raspberry Pi Pico'}; лекциите за таа плоча не се автоматизирани — потврдете ја околината.`, en: 'The handout names a microcontroller board; confirm the environment.' }), reasons };
  } else if (score('ni-elvis-2plus') >= 1) {
    env = { ...found<EnvId | null>('ni-elvis-2plus', reasons.filter((r) => r.env === 'ni-elvis-2plus').map((r) => r.src), score('ni-elvis-2plus') >= 2 ? 'high' : 'medium'), reasons };
  } else if (benchPrep('breadboard-830').length || ['E1', 'E2', 'OET', 'OEK', 'MEP'].includes(course.value ?? '')) {
    const ev = reasons.filter((r) => r.env === 'breadboard-830');
    env = { ...found<EnvId | null>('breadboard-830', ev.map((r) => r.src), ev.length ? 'medium' : 'low', ev.length ? undefined : { mk: 'Изворот не ја именува плочата; предлог според предметот: протоборд со лабораториски инструменти.', en: 'The handout does not name the board; suggested from the course: breadboard with bench instruments.' }), reasons };
  } else if (course.value === 'LD') {
    env = { ...found<EnvId | null>('ni-elvis-2plus', [], 'low', { mk: 'Изворот не ја именува опремата; предлог според предметот: NI ELVIS II+.', en: 'The handout does not name the equipment; suggested from the course: NI ELVIS II+.' }), reasons };
  } else if (score('2d')) {
    env = { ...found<EnvId | null>('2d', reasons.filter((r) => r.env === '2d').map((r) => r.src), 'medium'), reasons };
  } else env = { ...found<EnvId | null>(null, [], 'low', { mk: 'Околината не може да се одреди — изберете.', en: 'The environment cannot be determined — choose one.' }), reasons };

  // ── instruments named
  const instruments: Array<Found<string>> = [];
  const INS: Array<[RegExp, string]> = [
    [/осцилоскоп|\bOSC\b|\bCH[12]\b/i, 'scope'],
    [/функциск\S*\s+генератор|\bFG\b|FGEN/i, 'fgen'],
    [/волтметар|мултиметар|DMM/i, 'dmm'],
    [/\bVPS\b/, 'vps'],
    [/напојување|извор\s+на\s+напон|VCC\s*=\s*\d/i, 'ps'],
  ];
  for (const [re, id] of INS) {
    const l = lines.find((x) => re.test(x.text));
    if (l) instruments.push(found(id, [S(l)]));
  }

  void all;
  // ── numbered task headings (first occurrence of each number)
  const heads: Array<Found<string>> = [];
  for (const l of lines) {
    const m = /^\s*(?:ЗАДАЧА|Задача)\s+(\d{1,2})\b/.exec(l.text) ?? /^\s*(\d{1,2})\.\s*\(?\s*(?:во\s+лабораторија|за\s+дома)/i.exec(l.text);
    if (m && !heads.some((h) => h.value === m[1])) heads.push(found(m[1], [S(l)]));
  }

  return { course, labNo, title, env, chips, values, looseR, hasLed, fg, tables, exprs, quantities, tasks, instruments, labs, heads };
}
