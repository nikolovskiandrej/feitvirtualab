// Persisted circuit document. Logical state only — no selection, camera or simulation arrays.
export interface Pt {
  x: number;
  y: number;
}

export type Rot = 0 | 1 | 2 | 3;
export type ParamValue = string | number | boolean;

export interface PartInst {
  id: string;
  type: string;
  ref: string;
  x: number;
  y: number;
  rot: Rot;
  flip: boolean;
  params: Record<string, ParamValue>;
}

export interface Wire {
  id: string;
  a: Pt;
  b: Pt;
  color?: string;
}

export interface Junction {
  id: string;
  at: Pt;
}

export interface NetLabel {
  id: string;
  at: Pt;
  name: string;
}

export interface ProbeDef {
  id: string;
  name: string;
  /** probe point on the schematic; resolved to a net */
  at: Pt;
  /** optional reference point (differential); default ground */
  ref?: Pt;
  color: string;
}

export type AnalysisKind = 'op' | 'dcsweep' | 'tran' | 'ac' | 'phasor' | 'digital' | 'bench';

export interface AnalysisSettings {
  kind: AnalysisKind;
  tran: { tstop: number; tstep: number; maxStep?: number; uic: boolean };
  dc: { source: string; param: string; start: number; stop: number; points: number };
  ac: { fstart: number; fstop: number; points: number; scale: 'log' | 'lin'; input?: string; output?: string };
  phasor: { freq: number; rms: boolean };
  startupLogic: '0' | 'X';
  strictLogic: boolean;
}

export interface CircuitDoc {
  format: 'feit-vlab.circuit';
  version: 1;
  id: string;
  title: string;
  revision: number;
  parts: PartInst[];
  wires: Wire[];
  junctions: Junction[];
  labels: NetLabel[];
  probes: ProbeDef[];
  analysis: AnalysisSettings;
  /** instrument panel settings stored with the project */
  instruments: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  notes?: string;
  /** origin lesson/template id, if any */
  template?: string;
}

export const defaultAnalysis = (): AnalysisSettings => ({
  kind: 'op',
  tran: { tstop: 10e-3, tstep: 10e-6, uic: false },
  dc: { source: '', param: 'dc', start: 0, stop: 10, points: 101 },
  ac: { fstart: 10, fstop: 1e6, points: 201, scale: 'log' },
  phasor: { freq: 50, rms: true },
  startupLogic: '0',
  strictLogic: false,
});

let idCounter = 0;
/** Stable random-ish id with a type prefix. Deterministic seeds are not needed for persisted ids. */
export function newId(prefix: string): string {
  idCounter = (idCounter + 1) % 1679616;
  const rnd = Math.floor(Math.random() * 2176782336).toString(36).padStart(6, '0');
  return `${prefix}_${Date.now().toString(36)}${idCounter.toString(36)}${rnd}`;
}

export function emptyDoc(title = 'Ново коло'): CircuitDoc {
  const now = new Date().toISOString();
  return {
    format: 'feit-vlab.circuit',
    version: 1,
    id: newId('c'),
    title,
    revision: 0,
    parts: [],
    wires: [],
    junctions: [],
    labels: [],
    probes: [],
    analysis: defaultAnalysis(),
    instruments: {},
    createdAt: now,
    updatedAt: now,
  };
}

export const ptKey = (p: Pt): string => `${Math.round(p.x * 1000)},${Math.round(p.y * 1000)}`;
export const ptEq = (a: Pt, b: Pt): boolean => Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6;

/** rotate/flip a symbol-local point into document coordinates */
export function xform(p: Pt, part: { x: number; y: number; rot: Rot; flip: boolean }): Pt {
  let x = part.flip ? -p.x : p.x;
  let y = p.y;
  for (let i = 0; i < part.rot; i++) {
    const nx = -y;
    const ny = x;
    x = nx;
    y = ny;
  }
  return { x: x + part.x, y: y + part.y };
}

/** is p strictly inside segment ab (axis-aligned or general), excluding endpoints */
export function onSegmentInterior(p: Pt, a: Pt, b: Pt): boolean {
  if (ptEq(p, a) || ptEq(p, b)) return false;
  const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  if (Math.abs(cross) > 1e-6) return false;
  const dot = (p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y);
  const len2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
  return dot > 1e-9 && dot < len2 - 1e-9;
}
