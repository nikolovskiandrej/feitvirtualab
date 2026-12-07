// Physical board definitions: every hole has an id, a position (mm, board plane, x → right, y → down),
// and a connectivity group. Groups carry the board signal (if any) that the bench converter turns into
// electrical sources/loads. Geometry is separate from electrical meaning.
//
// Evidence (docs/sources/SOURCES.md): NI ELVIS II Series User Manual 374629C — Fig. 2-5 board sections,
// Table 2-2 signal list (row order below follows that table), p. 2-9/2-15 supplies, p. 2-5 DMM/scope not
// routed to the board; LD-2 p. 5 photo: each distribution-strip signal row = 4 connected holes; user LED
// silkscreen "220 Ohm — LED — Vf=2V, Imax: 20mA". Breadboard row counts of the NI board are approximated
// from the reseller photo (docs/sources/conflicts.md C-12).
import type { Tr } from '../catalog/types';

export const PITCH = 2.54;

export type GroupKind = 'strip' | 'bus' | 'signal' | 'header' | 'terminal';

export interface HoleDef {
  id: string;
  x: number;
  y: number;
  group: string;
}

export interface GroupDef {
  id: string;
  label: string;
  kind: GroupKind;
  /** board signal driven/read by the converter (e.g. '+5V', 'GROUND', 'FGEN', 'LED0', 'DIO3', 'AI0+') */
  signal?: string;
  /** colour hint for bus strips */
  tint?: 'red' | 'blue';
}

export interface BoardLabel {
  x: number;
  y: number;
  text: string;
  size?: number;
  anchor?: 'start' | 'middle' | 'end';
}

export interface Zone {
  x: number;
  y: number;
  w: number;
  h: number;
  kind: 'breadboard' | 'strip' | 'header' | 'panel' | 'leds' | 'connector';
  label?: string;
}

export type BoardId = 'ni-elvis-2plus' | 'breadboard-830' | 'breadboard-830-split';

export interface BoardDef {
  id: BoardId;
  title: Tr;
  w: number;
  h: number;
  holes: HoleDef[];
  groups: Record<string, GroupDef>;
  labels: BoardLabel[];
  zones: Zone[];
  /** has the NI-style built-in supplies/instruments routed to signal rows */
  builtIn: boolean;
  evidence: string[];
  notes: Tr;
  /** strip columns accepting DIP packages across the centre gap: [left column letter index, right] */
  dipColumns?: Array<{ block: string; left: number; right: number }>;
}

const COLS = 'abcdefghij';

interface Builder {
  holes: HoleDef[];
  groups: Record<string, GroupDef>;
  labels: BoardLabel[];
  zones: Zone[];
}

function group(b: Builder, g: GroupDef): void {
  b.groups[g.id] = g;
}

/** a terminal-strip block: rows × (a–e | gap | f–j), rows run downwards */
function stripBlock(b: Builder, name: string, x0: number, y0: number, rows: number): void {
  b.zones.push({ x: x0 - 1.5, y: y0 - 2, w: 13 * PITCH, h: rows * PITCH + 2.5, kind: 'breadboard', label: name });
  for (let r = 0; r < rows; r++) {
    for (const side of ['L', 'R'] as const) {
      const gid = `${name}:${r + 1}${side}`;
      group(b, { id: gid, label: `${name} ${r + 1}${side === 'L' ? 'a–e' : 'f–j'}`, kind: 'strip' });
      for (let k = 0; k < 5; k++) {
        const col = side === 'L' ? k : k + 5;
        const x = x0 + (side === 'L' ? k : k + 7) * PITCH;
        b.holes.push({ id: `${name}:${COLS[col]}${r + 1}`, x, y: y0 + r * PITCH, group: gid });
      }
    }
    if (r % 5 === 0) b.labels.push({ x: x0 - 1.2, y: y0 + r * PITCH + 0.6, text: String(r + 1), size: 1.4, anchor: 'end' });
  }
  for (let k = 0; k < 10; k++) b.labels.push({ x: x0 + (k < 5 ? k : k + 2) * PITCH, y: y0 - 1.6, text: COLS[k], size: 1.4, anchor: 'middle' });
}

/** a vertical bus pair (two columns); split = separate upper/lower halves */
function busPair(b: Builder, name: string, x0: number, y0: number, holes: number, split: boolean, tints: ['red' | 'blue', 'red' | 'blue'] = ['red', 'blue']): void {
  b.zones.push({ x: x0 - 1.5, y: y0 - 2, w: 2 * PITCH + 3, h: holes * PITCH + 2.5, kind: 'breadboard' });
  for (let c = 0; c < 2; c++) {
    const pol = tints[c] === 'red' ? '+' : '−';
    for (let k = 0; k < holes; k++) {
      // standard bus strips: groups of 5 holes with a blank position between groups
      const y = y0 + k * PITCH + Math.floor(k / 5) * 0; // continuous spacing; grouping drawn by the renderer
      const half = split && k >= holes / 2 ? 2 : 1;
      const gid = split ? `${name}:${c}:${half}` : `${name}:${c}`;
      if (!b.groups[gid]) group(b, { id: gid, label: `${name} ${pol}${split ? (half === 1 ? ' (горе)' : ' (долу)') : ''}`, kind: 'bus', tint: tints[c] });
      b.holes.push({ id: `${name}:${c}:${k + 1}`, x: x0 + c * PITCH, y, group: gid });
    }
  }
}

/** NI distribution strip: each signal row = 4 connected holes */
function signalRows(b: Builder, x0: number, y0: number, signals: Array<string | null>, side: 'left' | 'right'): void {
  let y = y0;
  for (const s of signals) {
    if (s === null) {
      y += PITCH;
      continue;
    }
    const gid = `sig:${s}`;
    group(b, { id: gid, label: s, kind: 'signal', signal: s });
    for (let k = 0; k < 4; k++) b.holes.push({ id: `${gid}:${k + 1}`, x: x0 + k * PITCH, y, group: gid });
    b.labels.push(side === 'left' ? { x: x0 - 1.4, y: y + 0.55, text: s, size: 1.35, anchor: 'end' } : { x: x0 + 3 * PITCH + 1.4, y: y + 0.55, text: s, size: 1.35, anchor: 'start' });
    y += PITCH;
  }
}

/** NI ELVIS II/II+ prototyping board (signal rows from Table 2-2, user LEDs, two breadboard blocks with bus pairs) */
function niElvis2(): BoardDef {
  const b: Builder = { holes: [], groups: {}, labels: [], zones: [] };
  const AI: string[] = [];
  for (let k = 0; k < 8; k++) AI.push(`AI${k}+`, `AI${k}-`);
  const left: Array<string | null> = [
    ...AI,
    'AISENSE',
    'AIGND',
    null,
    'PFI0',
    'PFI1',
    'PFI2',
    'PFI5',
    'PFI6',
    'PFI7',
    null,
    'BASE',
    'DUT+',
    'DUT-',
    null,
    'AO0',
    'AO1',
    'FGEN',
    'SYNC',
    'AM',
    'FM',
    null,
    'BANANA A',
    'BANANA B',
    'BANANA C',
    'BANANA D',
    'BNC1+',
    'BNC1-',
    'BNC2+',
    'BNC2-',
    'SCREW1',
    'SCREW2',
    null,
    'SUPPLY+',
    'GROUND',
    'SUPPLY-',
    '+15V',
    '-15V',
    'GROUND',
    '+5V',
  ];
  const right: Array<string | null> = [
    ...Array.from({ length: 24 }, (_, k) => `DIO${k}`),
    null,
    'PFI8/CTR0_SRC',
    'PFI9/CTR0_GATE',
    'PFI12/CTR0_OUT',
    'PFI3/CTR1_SRC',
    'PFI4/CTR1_GATE',
    'PFI13/CTR1_OUT',
    'PFI14/FREQ_OUT',
    null,
    ...Array.from({ length: 8 }, (_, k) => `LED${k}`),
    null,
    'DSUB SHIELD',
    ...Array.from({ length: 9 }, (_, k) => `DSUB${k + 1}`),
    null,
    '+5V',
    'GROUND',
  ];
  // rows labelled GROUND / +5V appear more than once: same signal (same electrical meaning), distinct groups.
  // The first occurrence keeps the plain name; repeats get "#2", "#3" … in their group/hole ids only.
  const seen = new Map<string, number>();
  const dedupe = (list: Array<string | null>, _tag: string) =>
    list.map((s) => {
      if (s === null) return s;
      const n = (seen.get(s) ?? 0) + 1;
      seen.set(s, n);
      return n === 1 ? s : `${s}#${n}`;
    });
  const L = dedupe(left, 'L');
  const R = dedupe(right, 'R');
  const x0 = 28;
  const y0 = 18;
  b.zones.push({ x: x0 - 22, y: y0 - 3, w: 4 * PITCH + 24, h: L.length * PITCH + 5, kind: 'strip', label: 'AI / PFI / DMM / AO / FGEN / VPS / DC' });
  signalRows(b, x0, y0, L, 'left');
  const bx = x0 + 4 * PITCH + 7;
  const rows = 54;
  busPair(b, 'BUS1', bx, y0, rows, false);
  stripBlock(b, 'A', bx + 2 * PITCH + 4, y0, rows);
  busPair(b, 'BUS2', bx + 2 * PITCH + 4 + 12 * PITCH + 3, y0, rows, false);
  stripBlock(b, 'B', bx + 2 * PITCH + 4 + 12 * PITCH + 3 + 2 * PITCH + 4, y0, rows);
  const rbx = bx + 2 * PITCH + 4 + 12 * PITCH + 3 + 2 * PITCH + 4 + 12 * PITCH + 3;
  busPair(b, 'BUS3', rbx, y0, rows, false);
  const rx = rbx + 2 * PITCH + 7;
  b.zones.push({ x: rx - 2, y: y0 - 3, w: 4 * PITCH + 26, h: R.length * PITCH + 5, kind: 'strip', label: 'DIO / PFI / LEDs / D-SUB' });
  signalRows(b, rx, y0, R, 'right');
  // fix labels for deduplicated rows (show the plain signal name)
  for (const l of b.labels) l.text = l.text.replace(/#\d+$/, '');
  for (const g of Object.values(b.groups)) {
    if (g.signal) {
      g.signal = g.signal.replace(/#\d+$/, '');
      g.label = g.signal;
    }
  }
  // user LED bodies next to their rows (drawn, not holes)
  const ledRow0 = R.indexOf('LED0');
  b.zones.push({ x: rx + 4 * PITCH + 18, y: y0 + ledRow0 * PITCH - 2, w: 6, h: 8 * PITCH + 2, kind: 'leds', label: 'LED 0–7' });
  b.labels.push({ x: 120, y: 8, text: 'NI ELVIS II SERIES PROTOTYPING BOARD', size: 3, anchor: 'middle' });
  b.labels.push({ x: 120, y: y0 + rows * PITCH + 7, text: '60 VDC or 20 Vrms MAX', size: 2, anchor: 'middle' });
  return {
    id: 'ni-elvis-2plus',
    title: { mk: 'NI ELVIS II+ (плоча за прототипови)', en: 'NI ELVIS II+ (prototyping board)' },
    w: rx + 4 * PITCH + 34,
    h: y0 + rows * PITCH + 12,
    holes: b.holes,
    groups: b.groups,
    labels: b.labels,
    zones: b.zones,
    builtIn: true,
    evidence: ['NI-374629C Fig. 2-5, Table 2-2, p. 2-9, 2-15', 'LAB-PHOTO-LD2p5', 'ROOT-SCREENSHOT'],
    notes: {
      mk: 'Редовите на сигналите следат Табела 2-2 од упатството. Бројот на редови на прототипната површина е приближен според фотографија; шините се моделирани како непрекинати (непотврдено).',
      en: 'Signal rows follow manual Table 2-2. Breadboard row count approximated from a photo; bus strips modelled as continuous (unverified).',
    },
    dipColumns: [
      { block: 'A', left: 4, right: 5 },
      { block: 'B', left: 4, right: 5 },
    ],
  };
}

/** generic 830-point breadboard (63 rows); optional split power rails */
function breadboard830(split: boolean): BoardDef {
  const b: Builder = { holes: [], groups: {}, labels: [], zones: [] };
  const rows = 63;
  const x0 = 10;
  const y0 = 10;
  busPair(b, 'P1', x0, y0, rows - 3, split, ['blue', 'red']);
  stripBlock(b, 'M', x0 + 2 * PITCH + 4, y0, rows);
  busPair(b, 'P2', x0 + 2 * PITCH + 4 + 12 * PITCH + 4, y0, rows - 3, split, ['red', 'blue']);
  return {
    id: split ? 'breadboard-830-split' : 'breadboard-830',
    title: split ? { mk: 'Општа прототипна плоча 830 (поделени шини)', en: 'Generic breadboard 830 (split rails)' } : { mk: 'Општа прототипна плоча 830', en: 'Generic breadboard 830' },
    w: x0 + 2 * PITCH + 4 + 12 * PITCH + 4 + 2 * PITCH + 10,
    h: y0 + rows * PITCH + 8,
    holes: b.holes,
    groups: b.groups,
    labels: b.labels,
    zones: b.zones,
    builtIn: false,
    evidence: ['generic practice profile (no specific product)'],
    notes: split
      ? { mk: 'Шините се поделени на половина: горната и долната половина НЕ се поврзани без мостик.', en: 'Rails are split in the middle: upper and lower halves are NOT connected without a jumper.' }
      : { mk: 'Општ профил за вежбање: шините се непрекинати по должина.', en: 'Generic practice profile: rails are continuous.' },
    dipColumns: [{ block: 'M', left: 4, right: 5 }],
  };
}

export const BOARDS: Record<BoardId, BoardDef> = {
  'ni-elvis-2plus': niElvis2(),
  'breadboard-830': breadboard830(false),
  'breadboard-830-split': breadboard830(true),
};

export function holeIndex(board: BoardDef): Map<string, HoleDef> {
  return new Map(board.holes.map((h) => [h.id, h]));
}

// ───────────── bench instrument terminals (outside the board) ─────────────

export interface Terminal {
  id: string;
  label: string;
  /** electrical role for the converter */
  role: string;
  x: number;
  y: number;
  color: string;
}

/** NI ELVIS II workstation: DMM banana jacks and scope/FGEN BNC on the left side (manual p. 2-5) */
export const NI_TERMINALS: Terminal[] = [
  { id: 'T:DMM_V', label: 'DMM VΩ', role: 'DMM_V', x: -14, y: 30, color: '#c62828' },
  { id: 'T:DMM_COM', label: 'DMM COM', role: 'DMM_COM', x: -14, y: 40, color: '#212121' },
  { id: 'T:DMM_A', label: 'DMM A', role: 'DMM_A', x: -14, y: 50, color: '#c62828' },
];

/** classic bench (E1 labs, 2013–14): bench supply, generator and scope leads, DMM (all instrument grounds chassis-tied) */
export const CLASSIC_TERMINALS: Terminal[] = [
  { id: 'T:PS+', label: 'Напојување +', role: 'PS+', x: -16, y: 14, color: '#c62828' },
  { id: 'T:PSCOM', label: 'Напојување COM', role: 'PSCOM', x: -16, y: 22, color: '#212121' },
  { id: 'T:PS-', label: 'Напојување −', role: 'PS-', x: -16, y: 30, color: '#1565c0' },
  { id: 'T:FG+', label: 'Генератор (врв)', role: 'FG+', x: -16, y: 46, color: '#c62828' },
  { id: 'T:FGG', label: 'Генератор ⏚', role: 'FGG', x: -16, y: 54, color: '#212121' },
  { id: 'T:CH1', label: 'Осцилоскоп CH1', role: 'CH1', x: -16, y: 70, color: '#f9a825' },
  { id: 'T:CH1G', label: 'CH1 ⏚', role: 'CH1G', x: -16, y: 78, color: '#212121' },
  { id: 'T:CH2', label: 'Осцилоскоп CH2', role: 'CH2', x: -16, y: 94, color: '#00838f' },
  { id: 'T:CH2G', label: 'CH2 ⏚', role: 'CH2G', x: -16, y: 102, color: '#212121' },
  { id: 'T:DMM_V', label: 'DMM VΩ', role: 'DMM_V', x: -16, y: 118, color: '#c62828' },
  { id: 'T:DMM_COM', label: 'DMM COM', role: 'DMM_COM', x: -16, y: 126, color: '#212121' },
  { id: 'T:DMM_A', label: 'DMM A', role: 'DMM_A', x: -16, y: 134, color: '#c62828' },
];

// ───────────── modules placed on/next to the board ─────────────

export type ModuleId = 'arduino-uno-r3' | 'pico';

export interface ModulePin {
  id: string;
  label: string;
  /** electrical function */
  fn: string;
  x: number;
  y: number;
}

export interface ModuleDef {
  id: ModuleId;
  title: Tr;
  pins: ModulePin[];
  /** pins that are electrically one node on the module */
  shorted: string[][];
  w: number;
  h: number;
  logicV: number;
  evidence: string[];
  notes: Tr;
}

/** Arduino Uno R3 female headers (board-local mm). Pin functions per the Arduino Uno R3 pinout. */
function arduinoUno(): ModuleDef {
  const pins: ModulePin[] = [];
  const power = ['NC', 'IOREF', 'RESET', '3V3', '5V', 'GND', 'GND', 'VIN'];
  power.forEach((p, k) => pins.push({ id: `PWR${k + 1}`, label: p, fn: p, x: 27.9 + k * PITCH, y: 50.8 }));
  for (let k = 0; k < 6; k++) pins.push({ id: `A${k}`, label: `A${k}`, fn: `A${k}`, x: 50.8 + k * PITCH, y: 50.8 });
  for (let k = 0; k < 8; k++) pins.push({ id: `D${k}`, label: k === 0 ? 'D0/RX' : k === 1 ? 'D1/TX' : [3, 5, 6].includes(k) ? `~D${k}` : `D${k}`, fn: `D${k}`, x: 63.5 - k * PITCH, y: 2.5 });
  const high = ['D8', 'D9', 'D10', 'D11', 'D12', 'D13', 'GND', 'AREF', 'SDA', 'SCL'];
  high.forEach((p, k) => pins.push({ id: `H${k + 1}`, label: ['D9', 'D10', 'D11'].includes(p) ? `~${p}` : p, fn: p, x: 41.9 - k * PITCH, y: 2.5 }));
  return {
    id: 'arduino-uno-r3',
    title: { mk: 'Arduino Uno R3 (виртуелни В/И)', en: 'Arduino Uno R3 (virtual I/O)' },
    pins,
    shorted: [
      ['PWR6', 'PWR7', 'H7'],
      ['A4', 'H9'],
      ['A5', 'H10'],
    ],
    w: 68.6,
    h: 53.3,
    logicV: 5,
    evidence: ['Arduino Uno R3 official pinout (docs.arduino.cc, A000066)'],
    notes: {
      mk: 'Виртуелни влезно-излезни пинови: без извршување фирмвер. Излез 0/5 V, ШИМ на ~3, ~5, ~6, ~9, ~10, ~11; аналогни влезови A0–A5 (10 бита, 0–5 V). SDA/SCL се исти јазли со A4/A5.',
      en: 'Virtual I/O pins: no firmware execution. Output 0/5 V, PWM on ~3, ~5, ~6, ~9, ~10, ~11; analog inputs A0–A5 (10-bit, 0–5 V). SDA/SCL are the same nodes as A4/A5.',
    },
  };
}

/** Raspberry Pi Pico 40-pin footprint: physical pin n, GP numbers and power pins per the Pico datasheet */
export const PICO_PINS: Array<{ n: number; fn: string }> = [
  ['GP0', 'GP1', 'GND', 'GP2', 'GP3', 'GP4', 'GP5', 'GND', 'GP6', 'GP7', 'GP8', 'GP9', 'GND', 'GP10', 'GP11', 'GP12', 'GP13', 'GND', 'GP14', 'GP15'],
  ['GP16', 'GP17', 'GND', 'GP18', 'GP19', 'GP20', 'GP21', 'GND', 'GP22', 'RUN', 'GP26/ADC0', 'GP27/ADC1', 'AGND', 'GP28/ADC2', 'ADC_VREF', '3V3(OUT)', '3V3_EN', 'GND', 'VSYS', 'VBUS'],
]
  .flat()
  .map((fn, k) => ({ n: k + 1, fn }));

function pico(): ModuleDef {
  // pins 1–20 down the left side, 21–40 up the right side (USB at the top), 0.7" between rows
  const pins: ModulePin[] = PICO_PINS.map(({ n, fn }) => ({
    id: String(n),
    label: fn,
    fn,
    x: n <= 20 ? 0 : 7 * PITCH,
    y: n <= 20 ? (n - 1) * PITCH : (40 - n) * PITCH,
  }));
  return {
    id: 'pico',
    title: { mk: 'Raspberry Pi Pico (виртуелни В/И)', en: 'Raspberry Pi Pico (virtual I/O)' },
    pins,
    shorted: [PICO_PINS.filter((p) => p.fn === 'GND' || p.fn === 'AGND').map((p) => String(p.n))],
    w: 21,
    h: 51,
    logicV: 3.3,
    evidence: ['Raspberry Pi Pico datasheet (pinout, 3.3 V GPIO, ADC on GP26–GP28)'],
    notes: {
      mk: 'Виртуелни GPIO (3,3 V логика): без извршување фирмвер. Не поврзувајте 5 V на GPIO. ADC0–ADC2 на GP26–GP28 (12 бита, 0–3,3 V).',
      en: 'Virtual GPIO (3.3 V logic): no firmware execution. Do not connect 5 V to a GPIO. ADC0–ADC2 on GP26–GP28 (12-bit, 0–3.3 V).',
    },
  };
}

export const MODULES: Record<ModuleId, ModuleDef> = { 'arduino-uno-r3': arduinoUno(), pico: pico() };
