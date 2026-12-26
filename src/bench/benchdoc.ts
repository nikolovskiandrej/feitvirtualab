// 3D bench document (physical placement) and its conversion into the canonical circuit document.
// The converter is the only place where board semantics (hole groups, built-in supplies, instrument
// terminals, modules) become electrical parts, so the 2D editor, the 3D bench, instruments and lesson
// checks all share one simulation path.
import { CircuitDoc, emptyDoc, ParamValue, PartInst } from '../circuit/doc';
import { defaultParams, getComponent, COMPONENT_BY_TYPE } from '../catalog/components';
import { pinPositions } from '../circuit/netlist';
import { BOARDS, BoardDef, BoardId, CLASSIC_TERMINALS, MODULES, ModuleId, NI_TERMINALS, PICO_PINS, Terminal, PITCH } from './boards';

export interface BenchPart {
  id: string;
  type: string;
  ref: string;
  params: Record<string, ParamValue>;
  /** pin id → hole id (board hole, 'T:…' terminal or 'M:<module>:<pin>') */
  pins: Record<string, string>;
}

export interface BenchWire {
  id: string;
  a: string;
  b: string;
  /** colours organise the wiring only; they carry no electrical meaning */
  color: string;
}

export type GpioMode = 'off' | 'out' | 'in' | 'pwm' | 'adc';

export interface GpioState {
  mode: GpioMode;
  value?: 0 | 1;
  /** PWM duty in % */
  duty?: number;
}

export interface BenchModule {
  id: string;
  module: ModuleId;
  /** Pico: hole of physical pin 1 (the module straddles the centre gap) */
  at?: string;
  io: Record<string, GpioState>;
}

export interface BenchInstruments {
  vps: { vpos: number; vneg: number; on: boolean };
  fgen: { shape: 'sine' | 'square' | 'triangle'; freq: number; vpp: number; offset: number; duty: number; on: boolean; route: 'board' | 'bnc' };
  dmm: { mode: string };
  /** NI DIO 0–23: direction and output level */
  dio: { dir: Array<'in' | 'out'>; out: Array<0 | 1> };
  /** classic bench supply (dual, 0…30 V) */
  ps: { vpos: number; vneg: number; on: boolean };
  /** oscilloscope display settings (Y-T or X-Y with CH1 on X); the traces themselves come from the simulation */
  scope: {
    mode: 'yt' | 'xy';
    tdiv: number;
    v1: number;
    v2: number;
    cpl1: 'DC' | 'AC' | 'GND';
    cpl2: 'DC' | 'AC' | 'GND';
    /** NI ELVISmx scope channel sources (AI0…AI7, BNC1, BNC2); classic bench: fixed CH1/CH2 leads */
    src1?: string;
    src2?: string;
    /** vertical positions in divisions */
    pos1?: number;
    pos2?: number;
    /** trigger: channel, level (V) and slope; display only (the simulation is not affected) */
    trig?: 1 | 2;
    tlevel?: number;
    slope?: 'rise' | 'fall';
    on1?: boolean;
    on2?: boolean;
  };
}

export interface BenchDoc {
  format: 'feit-vlab.bench';
  version: 1;
  board: BoardId;
  revision: number;
  parts: BenchPart[];
  wires: BenchWire[];
  modules: BenchModule[];
  power: { workstation: boolean; board: boolean };
  cables: Array<{ from: 'SCOPE_CH0' | 'SCOPE_CH1' | 'FGEN_BNC'; to: 'BNC1' | 'BNC2' }>;
  instruments: BenchInstruments;
}

export function defaultInstruments(): BenchInstruments {
  return {
    vps: { vpos: 5, vneg: -5, on: false },
    fgen: { shape: 'sine', freq: 1000, vpp: 1, offset: 0, duty: 50, on: false, route: 'board' },
    dmm: { mode: 'DCV' },
    dio: { dir: Array(24).fill('in'), out: Array(24).fill(0) },
    ps: { vpos: 12, vneg: -12, on: false },
    scope: { mode: 'yt', tdiv: 1e-3, v1: 1, v2: 1, cpl1: 'DC', cpl2: 'DC' },
  };
}

export function emptyBench(board: BoardId = 'ni-elvis-2plus'): BenchDoc {
  return {
    format: 'feit-vlab.bench',
    version: 1,
    board,
    revision: 0,
    parts: [],
    wires: [],
    modules: [],
    power: { workstation: false, board: false },
    cables: [],
    instruments: defaultInstruments(),
  };
}

export function terminalsOf(board: BoardDef): Terminal[] {
  return board.builtIn ? NI_TERMINALS : CLASSIC_TERMINALS;
}

// ───────────── package footprints ─────────────

/** holes occupied by a DIP package with pin 1 at `pin1` (column e or f of a block) */
export function dipHoles(board: BoardDef, pin1: string, n: number): Record<string, string> | null {
  const m = /^([A-Z0-9]+):([a-j])(\d+)$/.exec(pin1);
  if (!m) return null;
  const [, block, col, rowS] = m;
  const row = Number(rowS);
  const half = n / 2;
  const out: Record<string, string> = {};
  if (col === 'e') {
    // notch towards lower row numbers: pins 1..n/2 down column e, n/2+1..n up column f
    for (let k = 0; k < half; k++) out[String(k + 1)] = `${block}:e${row + k}`;
    for (let k = 0; k < half; k++) out[String(n - k)] = `${block}:f${row + k}`;
  } else if (col === 'f') {
    // rotated 180°: pin 1 in column f, pins run up the rows
    for (let k = 0; k < half; k++) out[String(k + 1)] = `${block}:f${row - k}`;
    for (let k = 0; k < half; k++) out[String(n - k)] = `${block}:e${row - k}`;
  } else return null;
  const holes = new Set(board.holes.map((h) => h.id));
  return Object.values(out).every((h) => holes.has(h)) ? out : null;
}

/** Pico on a breadboard: pins 1–20 in column c, 21–40 in column h (0.7" row spacing) */
export function picoHoles(board: BoardDef, pin1: string): Record<string, string> | null {
  const m = /^([A-Z0-9]+):c(\d+)$/.exec(pin1);
  if (!m) return null;
  const [, block, rowS] = m;
  const row = Number(rowS);
  const out: Record<string, string> = {};
  for (const { n } of PICO_PINS) out[String(n)] = n <= 20 ? `${block}:c${row + n - 1}` : `${block}:h${row + 40 - n}`;
  const holes = new Set(board.holes.map((h) => h.id));
  return Object.values(out).every((h) => holes.has(h)) ? out : null;
}

// ───────────── conversion ─────────────

export interface BenchIssue {
  code: string;
  severity: 'error' | 'warning' | 'info';
  holes?: string[];
  part?: string;
  detail?: string;
}

export interface BenchConversion {
  doc: CircuitDoc;
  /** hole / terminal id → net name */
  netOf(hole: string): string | null;
  /** net name → hole ids (for highlighting connected groups) */
  holesOf(net: string): string[];
  issues: BenchIssue[];
  /** board signal of each net (if any) */
  signalOfNet: Record<string, string>;
  /** part pin → net for the learner's parts (keyed by bench part id) */
  partPins: Record<string, Record<string, string>>;
  /** module GPIO pin function → net */
  gpioNet: Record<string, Record<string, string>>;
}

const SUPPLY_SIGNALS: Record<string, string> = { GROUND: '0', AIGND: '0', '+5V': '+5V', '+15V': '+15V', '-15V': '-15V' };
const UNSUPPORTED = /^(AO\d|PFI|AM|FM|BASE|DUT|BANANA|SCREW|DSUB|AISENSE)/;

class UF {
  p = new Map<string, string>();
  find(a: string): string {
    if (!this.p.has(a)) this.p.set(a, a);
    let x = a;
    while (this.p.get(x) !== x) x = this.p.get(x)!;
    let y = a;
    while (this.p.get(y) !== x) {
      const n = this.p.get(y)!;
      this.p.set(y, x);
      y = n;
    }
    return x;
  }
  union(a: string, b: string): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.p.set(ra, rb);
  }
}

const DRIVEN = new Set(['+5V', '+15V', '-15V', 'SUPPLY+', 'SUPPLY-', 'FGEN', 'SYNC', 'AO0', 'AO1', 'PFI12/CTR0_OUT', 'PFI13/CTR1_OUT', 'PFI14/FREQ_OUT']);

/** true for a board signal that is an output: a supply, a generator, a DIO line set to “out”, a BNC with the FGEN cable */
function drives(signal: string, bench: BenchDoc): boolean {
  const dio = /^DIO(\d+)$/.exec(signal);
  if (dio) return bench.instruments.dio.dir[Number(dio[1])] === 'out';
  const { fgen } = bench.instruments;
  return DRIVEN.has(signal) || (fgen.route === 'bnc' && bench.cables.some((c) => c.from === 'FGEN_BNC' && `${c.to}+` === signal));
}

export function benchToCircuit(bench: BenchDoc): BenchConversion {
  const board = BOARDS[bench.board];
  const holeGroup = new Map(board.holes.map((h) => [h.id, h.group]));
  const terms = terminalsOf(board);
  const termIds = new Set(terms.map((t) => t.id));
  const issues: BenchIssue[] = [];
  const uf = new UF();
  // node key of any endpoint id
  const key = (id: string): string | null => {
    const g = holeGroup.get(id);
    if (g) return `G:${g}`;
    if (termIds.has(id)) return id;
    if (id.startsWith('M:')) return id;
    return null;
  };
  const powered = bench.power.workstation && bench.power.board;
  // same-signal rows are one node (e.g. the two +5V rows, GROUND rows, AIGND)
  const bySignal = new Map<string, string>();
  for (const g of Object.values(board.groups)) {
    if (!g.signal) continue;
    const sig = SUPPLY_SIGNALS[g.signal] === '0' ? 'GROUND' : g.signal;
    const prev = bySignal.get(sig);
    if (prev) uf.union(`G:${g.id}`, prev);
    else bySignal.set(sig, `G:${g.id}`);
  }
  const GROUND_KEY = '__GROUND__';
  uf.find(GROUND_KEY);
  if (bySignal.get('GROUND')) uf.union(bySignal.get('GROUND')!, GROUND_KEY);
  // classic bench: every instrument ground is chassis-tied (LV1 notes)
  if (!board.builtIn) for (const t of ['T:PSCOM', 'T:FGG', 'T:CH1G', 'T:CH2G']) uf.union(t, GROUND_KEY);
  // scope cables: BNC shield → ground
  for (const c of bench.cables) {
    if (c.from.startsWith('SCOPE') && bySignal.get(`${c.to}-`)) uf.union(bySignal.get(`${c.to}-`)!, GROUND_KEY);
  }
  // modules
  const modulePinHole: Record<string, Record<string, string>> = {};
  for (const m of bench.modules) {
    const def = MODULES[m.module];
    const map: Record<string, string> = {};
    if (m.module === 'pico') {
      const holes = m.at ? picoHoles(board, m.at) : null;
      if (!holes) {
        issues.push({ code: 'MODULE_NOT_PLACED', severity: 'error', part: m.id });
        continue;
      }
      Object.assign(map, holes);
    } else for (const p of def.pins) map[p.id] = `M:${m.id}:${p.id}`;
    modulePinHole[m.id] = map;
    for (const set of def.shorted) for (let k = 1; k < set.length; k++) uf.union(key(map[set[0]])!, key(map[set[k]])!);
    // module grounds are the common reference (USB ground)
    const gnd = def.pins.find((p) => p.fn === 'GND');
    if (gnd) uf.union(key(map[gnd.id])!, GROUND_KEY);
  }
  // wires
  for (const w of bench.wires) {
    const a = key(w.a);
    const b = key(w.b);
    if (!a || !b) {
      issues.push({ code: 'WIRE_END_INVALID', severity: 'error', holes: [w.a, w.b] });
      continue;
    }
    uf.union(a, b);
  }
  // part pins
  const occupied = new Map<string, string>();
  for (const p of bench.parts) {
    if (!COMPONENT_BY_TYPE[p.type]) {
      issues.push({ code: 'UNKNOWN_TYPE', severity: 'error', part: p.id, detail: p.type });
      continue;
    }
    for (const [pin, hole] of Object.entries(p.pins)) {
      if (!key(hole)) {
        issues.push({ code: 'PIN_HOLE_INVALID', severity: 'error', part: p.id, holes: [hole], detail: pin });
        continue;
      }
      const other = occupied.get(hole);
      if (other && !hole.startsWith('T:')) issues.push({ code: 'HOLE_OCCUPIED', severity: 'error', part: p.id, holes: [hole], detail: other });
      occupied.set(hole, `${p.ref}.${pin}`);
    }
  }
  // net names
  const rootName = new Map<string, string>();
  const roots = new Map<string, string[]>();
  const allKeys = new Set<string>([...board.holes.map((h) => `G:${h.group}`), ...terms.map((t) => t.id), GROUND_KEY]);
  for (const m of Object.values(modulePinHole)) for (const h of Object.values(m)) allKeys.add(key(h)!);
  for (const k of allKeys) {
    const r = uf.find(k);
    if (!roots.has(r)) roots.set(r, []);
    roots.get(r)!.push(k);
  }
  const signalOfNet: Record<string, string> = {};
  const used = new Set<string>();
  for (const [r, keys] of [...roots.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    let name: string | null = null;
    if (keys.includes(GROUND_KEY)) name = '0';
    else {
      const sigs = keys.map((k) => (k.startsWith('G:') ? board.groups[k.slice(2)]?.signal : undefined)).filter((s): s is string => !!s);
      if (sigs.length) name = sigs.sort()[0];
      else {
        const k0 = keys.slice().sort()[0];
        name = k0.startsWith('G:') ? `N:${k0.slice(2)}` : `N:${k0}`;
      }
      if (sigs.length > 1) {
        // an input (AI), a user LED or a passive connector on a source is a measurement; two sources are a conflict
        const distinct = [...new Set(sigs)].filter((s) => drives(s, bench));
        if (distinct.length > 1) issues.push({ code: 'SIGNALS_JOINED', severity: 'warning', detail: distinct.join(' + ') });
      }
    }
    let nm = name;
    for (let k = 2; used.has(nm) && nm !== '0'; k++) nm = `${name}~${k}`;
    used.add(nm);
    rootName.set(r, nm);
    for (const k of keys) if (k.startsWith('G:')) {
      const sig = board.groups[k.slice(2)]?.signal;
      if (sig) signalOfNet[nm] = signalOfNet[nm] ?? sig;
    }
  }
  const netOf = (hole: string): string | null => {
    const k = key(hole);
    return k ? (rootName.get(uf.find(k)) ?? null) : null;
  };

  // ── synthetic circuit document ──
  const doc = emptyDoc('bench');
  doc.id = `bench_${bench.board}`;
  doc.revision = bench.revision;
  let slot = 0;
  const addPart = (id: string, type: string, ref: string, params: Record<string, ParamValue>, pins: Record<string, string | null>): void => {
    const def = getComponent(type);
    const part: PartInst = { id, type, ref, x: 200 * ++slot, y: 0, rot: 0, flip: false, params: { ...defaultParams(def), ...params } };
    doc.parts.push(part);
    for (const { def: pd, at } of pinPositions(part)) {
      const net = pins[pd.id];
      if (!net) continue;
      doc.labels.push({ id: `l_${id}_${pd.id}`, at, name: net });
    }
  };
  const partPins: Record<string, Record<string, string>> = {};
  for (const p of bench.parts) {
    if (!COMPONENT_BY_TYPE[p.type]) continue;
    const pins: Record<string, string> = {};
    for (const [pin, hole] of Object.entries(p.pins)) {
      const n = netOf(hole);
      if (n) pins[pin] = n;
    }
    partPins[p.id] = pins;
    addPart(p.id, p.type, p.ref, p.params, pins);
  }
  // board-provided resources
  const sigNet = (s: string): string | null => {
    const k = bySignal.get(s);
    return k ? (rootName.get(uf.find(k)) ?? null) : null;
  };
  const I = bench.instruments;
  if (board.builtIn) {
    if (powered) {
      for (const [sig, v] of [
        ['+5V', 5],
        ['+15V', 15],
        ['-15V', -15],
      ] as const) {
        const n = sigNet(sig);
        if (n) addPart(`__rail${sig}`, 'rail', `PWR${sig}`, { V: String(v), name: n }, { V: n });
      }
      const sp = sigNet('SUPPLY+');
      const sm = sigNet('SUPPLY-');
      addPart('__vps', 'vps', 'VPS', { vpos: String(I.vps.vpos), vneg: String(I.vps.vneg), enabled: I.vps.on }, { '+': sp, G: '0', '-': sm });
      if (I.fgen.on) {
        const out = I.fgen.route === 'board' ? sigNet('FGEN') : null;
        const bncTo = bench.cables.find((c) => c.from === 'FGEN_BNC')?.to;
        const outB = I.fgen.route === 'bnc' && bncTo ? sigNet(`${bncTo}+`) : null;
        const target = out ?? outB;
        if (target)
          addPart('__fgen', 'fgen', 'FGEN', { shape: I.fgen.shape, freq: String(I.fgen.freq), vpp: String(I.fgen.vpp), offset: String(I.fgen.offset), duty: String(I.fgen.duty), enabled: true }, { '+': target, '-': '0' });
        const sync = sigNet('SYNC');
        if (sync) addPart('__sync', 'vsrc', 'SYNC', { shape: 'square', amp: '2.5', offset: '2.5', freq: String(I.fgen.freq), duty: '50' }, { '+': sync, '-': '0' });
      }
      for (let k = 0; k < 24; k++) {
        if (I.dio.dir[k] !== 'out') continue;
        const n = sigNet(`DIO${k}`);
        if (n) addPart(`__dio${k}`, 'logic.in', `DIO${k}`, { value: String(I.dio.out[k] ?? 0), name: `DIO${k}` }, { Y: n });
      }
    }
    // user LEDs: passive 220 Ω + LED to GROUND (board silkscreen)
    for (let k = 0; k < 8; k++) {
      const n = sigNet(`LED${k}`);
      if (!n) continue;
      const mid = `__led${k}_a`;
      addPart(`__ledR${k}`, 'resistor', `RLED${k}`, { R: '220' }, { '1': n, '2': mid });
      addPart(`__led${k}`, 'led', `LED${k}`, { model: 'LED_RED' }, { A: mid, K: '0' });
    }
    for (const c of bench.cables) {
      if (!c.from.startsWith('SCOPE')) continue;
      const n = sigNet(`${c.to}+`);
      if (n) addPart(`__scope_${c.from}`, 'scope.probe', c.from, { channel: c.from === 'SCOPE_CH0' ? 'CH0' : 'CH1' }, { S: n, R: '0' });
    }
  } else {
    // classic bench instruments (always available; supply output switch = ps.on)
    const t = (id: string) => netOf(id);
    if (I.ps.on) {
      addPart('__psp', 'vdc', 'PS+', { V: String(I.ps.vpos) }, { '+': t('T:PS+'), '-': '0' });
      addPart('__psn', 'vdc', 'PS-', { V: String(-I.ps.vneg) }, { '+': '0', '-': t('T:PS-') });
    }
    if (I.fgen.on) addPart('__fgen', 'fgen', 'FG', { shape: I.fgen.shape, freq: String(I.fgen.freq), vpp: String(I.fgen.vpp), offset: String(I.fgen.offset), duty: String(I.fgen.duty), enabled: true }, { '+': t('T:FG+'), '-': '0' });
    addPart('__ch1', 'scope.probe', 'CH1', { channel: 'CH0' }, { S: t('T:CH1'), R: '0' });
    addPart('__ch2', 'scope.probe', 'CH2', { channel: 'CH1' }, { S: t('T:CH2'), R: '0' });
  }
  // DMM (workstation instrument, independent of the board power switch)
  if (bench.power.workstation || !board.builtIn) {
    const dv = netOf('T:DMM_V');
    const dc = netOf('T:DMM_COM');
    const da = netOf('T:DMM_A');
    addPart('__dmm', 'dmm', 'DMM', { mode: I.dmm.mode, loading: true }, { V: dv, COM: dc, A: da });
  }
  // modules: supplies and virtual GPIO
  const gpioNet: Record<string, Record<string, string>> = {};
  for (const m of bench.modules) {
    const def = MODULES[m.module];
    const holes = modulePinHole[m.id];
    if (!holes) continue;
    const nets: Record<string, string> = {};
    for (const p of def.pins) {
      const n = netOf(holes[p.id]);
      if (n) nets[p.fn] = n;
    }
    gpioNet[m.id] = nets;
    const supply = (fn: string, v: number): void => {
      if (nets[fn]) addPart(`__${m.id}_${fn}`, 'rail', `${m.id}_${fn}`, { V: String(v), name: nets[fn] }, { V: nets[fn] });
    };
    if (m.module === 'arduino-uno-r3') {
      supply('5V', 5);
      supply('3V3', 3.3);
    } else {
      supply('3V3(OUT)', 3.3);
      supply('VBUS', 5);
    }
    for (const [fn, st] of Object.entries(m.io)) {
      const n = nets[fn] ?? nets[Object.keys(nets).find((k) => k.split('/')[0] === fn) ?? ''];
      if (!n) continue;
      const vhi = def.logicV;
      const rout = m.module === 'pico' ? 50 : 25;
      if (st.mode === 'out') {
        addPart(`__${m.id}_${fn}`, 'vdc', `${m.id}.${fn}`, { V: st.value === 1 ? String(vhi) : '0' }, { '+': `${n}__drv`, '-': '0' });
        addPart(`__${m.id}_${fn}_r`, 'resistor', `${m.id}.${fn}.Rout`, { R: String(rout) }, { '1': `${n}__drv`, '2': n });
      } else if (st.mode === 'pwm') {
        const f = m.module === 'pico' ? 1000 : fn === 'D5' || fn === 'D6' ? 980 : 490;
        addPart(`__${m.id}_${fn}`, 'vsrc', `${m.id}.${fn}`, { shape: 'square', amp: String(vhi / 2), offset: String(vhi / 2), freq: String(f), duty: String(st.duty ?? 50) }, { '+': `${n}__drv`, '-': '0' });
        addPart(`__${m.id}_${fn}_r`, 'resistor', `${m.id}.${fn}.Rout`, { R: String(rout) }, { '1': `${n}__drv`, '2': n });
      }
    }
  }
  // unsupported board signals used by the learner
  for (const [net, sig] of Object.entries(signalOfNet)) {
    if (!UNSUPPORTED.test(sig)) continue;
    const users = Object.entries(partPins).filter(([, pins]) => Object.values(pins).includes(net));
    if (users.length) issues.push({ code: 'BOARD_SIGNAL_UNSUPPORTED', severity: 'warning', detail: sig, part: users[0][0] });
  }
  if (board.builtIn && !powered && bench.parts.length > 0) issues.push({ code: 'BOARD_POWER_OFF', severity: 'info' });
  const holesOf = (net: string): string[] => {
    const out: string[] = [];
    for (const h of board.holes) if (netOf(h.id) === net) out.push(h.id);
    for (const t of terms) if (netOf(t.id) === net) out.push(t.id);
    return out;
  };
  return { doc, netOf, holesOf, issues, signalOfNet, partPins, gpioNet };
}

/** pitch-distance between two board holes (for lead-length checks) */
export function holeDistance(board: BoardDef, a: string, b: string): number {
  const ha = board.holes.find((h) => h.id === a);
  const hb = board.holes.find((h) => h.id === b);
  if (!ha || !hb) return Infinity;
  return Math.hypot(ha.x - hb.x, ha.y - hb.y) / PITCH;
}
