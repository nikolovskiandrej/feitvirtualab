// Project file format, validation, migrations and checksummed export/import.
// Imported files are data only: no field is ever evaluated or executed; sizes and values are bounded.
import { AnalysisSettings, CircuitDoc, defaultAnalysis, emptyDoc, newId } from '../circuit/doc';
import { COMPONENT_BY_TYPE } from '../catalog/components';
import { BenchDoc, BenchInstruments, BenchModule, defaultInstruments, emptyBench } from '../bench/benchdoc';
import { BOARDS, MODULES } from '../bench/boards';
import type { LessonProgress } from '../lessons/session';

export const PROJECT_FORMAT = 'feit-vlab.project';
export const PROJECT_VERSION = 1;

// lesson progress is defined by the lesson session (one definition for storage, worker and UI)
export type { LessonProgress };

export interface Project {
  format: typeof PROJECT_FORMAT;
  version: number;
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  /** 2D schematic (freeform design, or the learner's schematic in a lesson) */
  doc: CircuitDoc;
  /** 3D bench attempt (null when the project has no bench) */
  bench: BenchDoc | null;
  /** which view the project opened in last */
  view: '2d' | '3d';
  lesson?: LessonProgress;
  /**
   * Save revision: grows by one with every change the editor marks for saving (edits, undo, rename, lesson
   * progress). It orders the autosave and the crash journal independently of the clock. Projects saved before
   * 2026-12-07 have none; they are ordered by `updatedAt` instead.
   */
  rev?: number;
  /** the browser tab (random id of its session) that made revision `rev`: tells two tabs editing one project apart */
  by?: string;
}

/** the save revision of a project (0 for projects saved before revisions existed) */
export const revOf = (p: Pick<Project, 'rev'>): number => p.rev ?? 0;

export function newProject(title = 'Нов проект', view: '2d' | '3d' = '2d'): Project {
  const now = new Date().toISOString();
  return {
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    id: newId('prj'),
    title,
    createdAt: now,
    updatedAt: now,
    doc: emptyDoc(title),
    bench: view === '3d' ? emptyBench() : null,
    view,
  };
}

// ───────────── validation ─────────────

export const LIMITS = { parts: 2000, wires: 10000, labels: 2000, junctions: 5000, probes: 64, str: 200, notes: 20000, coord: 1e5, fileBytes: 20 * 1024 * 1024 };

type Errors = string[];

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const str = (x: unknown, max = LIMITS.str): x is string => typeof x === 'string' && x.length <= max;
/** an id used as a key of result tables: names every object already has (`__proto__`, `constructor`) are refused */
const idOk = (x: unknown): x is string => str(x) && !(x in {});
const pt = (x: unknown): boolean => isObj(x) && finite(x.x) && finite(x.y) && Math.abs(x.x as number) <= LIMITS.coord && Math.abs(x.y as number) <= LIMITS.coord;

function checkParams(p: unknown, where: string, e: Errors): void {
  if (!isObj(p)) {
    e.push(`${where}: params must be an object`);
    return;
  }
  if (Object.keys(p).length > 64) e.push(`${where}: too many params`);
  for (const [k, v] of Object.entries(p)) {
    if (!str(k, 40)) e.push(`${where}: bad param key`);
    if (!(str(v, 200) || finite(v) || typeof v === 'boolean')) e.push(`${where}.${k}: value must be text, number or true/false`);
  }
}

export function validateCircuitDoc(d: unknown, e: Errors = []): d is CircuitDoc {
  if (!isObj(d)) {
    e.push('circuit: not an object');
    return false;
  }
  if (d.format !== 'feit-vlab.circuit') e.push('circuit: wrong format');
  if (!finite(d.version) || d.version > 1) e.push(`circuit: unsupported version ${String(d.version)} (this app reads version 1)`);
  if (!str(d.id) || !str(d.title)) e.push('circuit: id/title');
  for (const [k, max] of [
    ['parts', LIMITS.parts],
    ['wires', LIMITS.wires],
    ['junctions', LIMITS.junctions],
    ['labels', LIMITS.labels],
    ['probes', LIMITS.probes],
  ] as const) {
    if (!Array.isArray(d[k])) e.push(`circuit: ${k} must be a list`);
    else if ((d[k] as unknown[]).length > max) e.push(`circuit: too many ${k} (max ${max})`);
  }
  if (e.length) return false;
  const ids = new Set<string>();
  (d.parts as unknown[]).forEach((p, i) => {
    const w = `part ${i + 1}`;
    if (!isObj(p)) return void e.push(`${w}: not an object`);
    if (!idOk(p.id) || ids.has(p.id)) e.push(`${w}: missing or duplicate id`);
    ids.add(p.id as string);
    if (!str(p.type) || !COMPONENT_BY_TYPE[p.type as string]) e.push(`${w}: unknown component type "${String(p.type).slice(0, 40)}"`);
    if (!str(p.ref, 40)) e.push(`${w}: ref`);
    if (!finite(p.x) || !finite(p.y) || Math.abs(p.x as number) > LIMITS.coord || Math.abs(p.y as number) > LIMITS.coord) e.push(`${w}: position`);
    if (![0, 1, 2, 3].includes(p.rot as number)) e.push(`${w}: rotation`);
    if (typeof p.flip !== 'boolean') e.push(`${w}: flip`);
    checkParams(p.params, w, e);
  });
  (d.wires as unknown[]).forEach((w, i) => {
    if (!isObj(w) || !str(w.id) || !pt(w.a) || !pt(w.b)) e.push(`wire ${i + 1}: invalid`);
  });
  (d.junctions as unknown[]).forEach((j, i) => {
    if (!isObj(j) || !str(j.id) || !pt(j.at)) e.push(`junction ${i + 1}: invalid`);
  });
  (d.labels as unknown[]).forEach((l, i) => {
    if (!isObj(l) || !str(l.id) || !pt(l.at) || !str(l.name, 60) || (l.name as string).trim() === '') e.push(`label ${i + 1}: invalid`);
  });
  (d.probes as unknown[]).forEach((p, i) => {
    if (!isObj(p) || !str(p.id) || !pt(p.at) || !str(p.name, 40)) e.push(`probe ${i + 1}: invalid`);
  });
  if (d.notes !== undefined && !str(d.notes, LIMITS.notes)) e.push('circuit: notes too long');
  return e.length === 0;
}

export function validateBench(b: unknown, e: Errors = []): b is BenchDoc {
  if (!isObj(b)) {
    e.push('bench: not an object');
    return false;
  }
  if (b.format !== 'feit-vlab.bench') e.push('bench: wrong format');
  if (!finite(b.version) || b.version > 1) e.push(`bench: unsupported version ${String(b.version)}`);
  if (!str(b.board) || !Object.hasOwn(BOARDS, b.board)) e.push('bench: unknown board');
  if (!Array.isArray(b.parts) || b.parts.length > LIMITS.parts) e.push('bench: parts');
  if (!Array.isArray(b.wires) || b.wires.length > LIMITS.wires) e.push('bench: wires');
  if (e.length) return false;
  const ids = new Set<string>();
  (b.parts as unknown[]).forEach((p, i) => {
    if (!isObj(p) || !idOk(p.id) || ids.has(p.id) || !str(p.ref, 40) || !str(p.type) || !COMPONENT_BY_TYPE[p.type as string] || !isObj(p.pins)) e.push(`bench part ${i + 1}: invalid`);
    else {
      ids.add(p.id);
      checkParams(p.params, `bench part ${i + 1}`, e);
      for (const v of Object.values(p.pins)) if (!str(v, 80)) e.push(`bench part ${i + 1}: pin hole`);
    }
  });
  (b.wires as unknown[]).forEach((w, i) => {
    if (!isObj(w) || !str(w.id) || !str(w.a, 80) || !str(w.b, 80) || !str(w.color, 30)) e.push(`bench wire ${i + 1}: invalid`);
  });
  return e.length === 0;
}

/**
 * Settings read from a file, field by field: a value is taken only when it has the type of the default (numbers finite,
 * lists of the same length), otherwise the default stays. So a damaged settings block can neither stop the project from
 * opening nor reach the simulator or the views. Fields the defaults do not have are kept when they are plain values.
 */
function withDefaults<T>(def: T, x: unknown): T {
  if (Array.isArray(def)) {
    const list = Array.isArray(x) && x.length === def.length ? x : [];
    return def.map((d, i) => (typeof list[i] === typeof d ? withDefaults(d, list[i]) : d)) as T;
  }
  if (isObj(def)) {
    const src = isObj(x) ? x : {};
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(src)) if (!(k in def) && k !== '__proto__' && (finite(v) || typeof v === 'boolean' || str(v))) out[k] = v;
    for (const [k, d] of Object.entries(def)) out[k] = withDefaults(d, src[k]);
    return out as T;
  }
  if (typeof def === 'number') return (finite(x) ? x : def) as T;
  if (typeof def === 'string') return (str(x) ? x : def) as T;
  return (typeof x === typeof def ? x : def) as T;
}
const oneOf = <T,>(x: unknown, list: readonly T[], d: T): T => (list.includes(x as T) ? (x as T) : d);

function readAnalysis(x: unknown): AnalysisSettings {
  const d = defaultAnalysis();
  const a = withDefaults(d, x);
  a.kind = oneOf(a.kind, ['op', 'dcsweep', 'tran', 'ac', 'phasor', 'digital', 'bench'], d.kind);
  a.ac.scale = oneOf(a.ac.scale, ['log', 'lin'], d.ac.scale);
  a.startupLogic = oneOf(a.startupLogic, ['0', 'X'], d.startupLogic);
  return a;
}

function readInstruments(x: unknown): BenchInstruments {
  const d = defaultInstruments();
  const i = withDefaults(d, x);
  i.fgen.shape = oneOf(i.fgen.shape, ['sine', 'square', 'triangle'], d.fgen.shape);
  i.fgen.route = oneOf(i.fgen.route, ['board', 'bnc'], d.fgen.route);
  i.dio.dir = i.dio.dir.map((v) => oneOf(v, ['in', 'out'], 'in'));
  i.dio.out = i.dio.out.map((v) => (v === 1 ? 1 : 0));
  i.scope.mode = oneOf(i.scope.mode, ['yt', 'xy'], d.scope.mode);
  for (const k of ['cpl1', 'cpl2'] as const) i.scope[k] = oneOf(i.scope[k], ['DC', 'AC', 'GND'], 'DC');
  for (const k of ['tdiv', 'v1', 'v2'] as const) if (!(i.scope[k] > 0)) i.scope[k] = d.scope[k];
  for (const k of ['pos1', 'pos2', 'tlevel'] as const) if (!finite(i.scope[k])) delete i.scope[k];
  for (const k of ['src1', 'src2'] as const) if (!str(i.scope[k])) delete i.scope[k];
  for (const k of ['on1', 'on2'] as const) if (typeof i.scope[k] !== 'boolean') delete i.scope[k];
  if (i.scope.trig !== 1 && i.scope.trig !== 2) delete i.scope.trig;
  if (i.scope.slope !== 'rise' && i.scope.slope !== 'fall') delete i.scope.slope;
  return i;
}

/** modules and cables of a bench: known kinds only (anything else is left out) */
function readModules(x: unknown): BenchModule[] {
  if (!Array.isArray(x)) return [];
  return x.slice(0, 16).flatMap((m): BenchModule[] => {
    if (!isObj(m) || !idOk(m.id) || !str(m.module) || !Object.hasOwn(MODULES, m.module) || (m.at !== undefined && !str(m.at, 80))) return [];
    const io: BenchModule['io'] = {};
    if (isObj(m.io))
      for (const [pin, g] of Object.entries(m.io).slice(0, 100))
        if (isObj(g) && pin !== '__proto__')
          io[pin] = { mode: oneOf(g.mode, ['off', 'out', 'in', 'pwm', 'adc'], 'off'), ...(g.value === 0 || g.value === 1 ? { value: g.value } : {}), ...(finite(g.duty) ? { duty: Math.min(100, Math.max(0, g.duty)) } : {}) };
    return [{ id: m.id, module: m.module as BenchModule['module'], ...(m.at !== undefined ? { at: m.at as string } : {}), io }];
  });
}
function readCables(x: unknown): BenchDoc['cables'] {
  if (!Array.isArray(x)) return [];
  return x.slice(0, 8).filter((c): c is BenchDoc['cables'][number] => isObj(c) && ['SCOPE_CH0', 'SCOPE_CH1', 'FGEN_BNC'].includes(String(c.from)) && ['BNC1', 'BNC2'].includes(String(c.to)));
}

/** fill the fields a circuit or bench from a file may lack or have damaged (in place, before it is validated) */
export function completeDoc(doc: unknown): void {
  if (!isObj(doc)) return;
  doc.analysis = readAnalysis(doc.analysis);
  doc.instruments = isObj(doc.instruments) ? doc.instruments : {};
  for (const k of ['probes', 'junctions', 'labels']) doc[k] = Array.isArray(doc[k]) ? doc[k] : [];
  doc.revision = finite(doc.revision) ? doc.revision : 0;
}
export function completeBench(b: unknown): void {
  if (!isObj(b)) return;
  b.instruments = readInstruments(b.instruments);
  b.modules = readModules(b.modules);
  b.cables = readCables(b.cables);
  b.power = withDefaults({ workstation: false, board: false }, b.power);
  b.revision = finite(b.revision) ? b.revision : 0;
}

/** bring an older (or partial) project to the current shape; reject newer versions */
export function migrateProject(raw: unknown): { ok: true; project: Project } | { ok: false; errors: string[] } {
  const e: Errors = [];
  if (!isObj(raw)) return { ok: false, errors: ['not a project object'] };
  if (raw.format !== PROJECT_FORMAT) return { ok: false, errors: [`not a FEIT Virtual Lab project (format "${String(raw.format).slice(0, 40)}")`] };
  if (!finite(raw.version)) return { ok: false, errors: ['missing version'] };
  if (raw.version > PROJECT_VERSION) return { ok: false, errors: [`project version ${raw.version} is newer than this app (${PROJECT_VERSION}); update the app to open it`] };
  const doc = raw.doc;
  completeDoc(doc);
  validateCircuitDoc(doc, e);
  if (raw.bench !== null && raw.bench !== undefined) {
    completeBench(raw.bench);
    validateBench(raw.bench, e);
  }
  if (!str(raw.id) || !str(raw.title)) e.push('project: id/title');
  if (e.length) return { ok: false, errors: e.slice(0, 20) };
  const project: Project = {
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    id: raw.id as string,
    title: raw.title as string,
    createdAt: str(raw.createdAt) ? (raw.createdAt as string) : new Date().toISOString(),
    updatedAt: str(raw.updatedAt) ? (raw.updatedAt as string) : new Date().toISOString(),
    doc: doc as unknown as CircuitDoc,
    bench: (raw.bench ?? null) as BenchDoc | null,
    view: raw.view === '3d' ? '3d' : '2d',
    lesson: validLesson(raw.lesson) ? (raw.lesson as unknown as LessonProgress) : undefined,
  };
  if (Number.isSafeInteger(raw.rev) && (raw.rev as number) >= 0) project.rev = raw.rev as number;
  if (str(raw.by, 40)) project.by = raw.by;
  return { ok: true, project };
}

/** lesson progress from a file: plain bounded records only (anything else is dropped, never interpreted) */
function validLesson(x: unknown): boolean {
  if (!isObj(x) || !str(x.exerciseId, 80) || !finite(x.step) || !['demo', 'practice', 'review', 'free'].includes(String(x.mode))) return false;
  for (const k of ['done', 'answers', 'attempts', 'records', 'tables', 'roles', 'hints']) {
    const v = (x as Record<string, unknown>)[k];
    if (v === undefined) (x as Record<string, unknown>)[k] = {};
    else if (!isObj(v) || JSON.stringify(v).length > 200000) return false;
  }
  return true;
}

// ───────────── export / import envelope ─────────────

export interface ProjectFile {
  format: 'feit-vlab.project-file';
  version: 1;
  exportedAt: string;
  app: string;
  sha256: string;
  project: Project;
}

export async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const buf = await globalThis.crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function exportProject(p: Project, appVersion: string): Promise<string> {
  const body = JSON.stringify(p);
  const file: ProjectFile = { format: 'feit-vlab.project-file', version: 1, exportedAt: new Date().toISOString(), app: `feit-virtual-lab ${appVersion}`, sha256: await sha256Hex(body), project: p };
  return JSON.stringify(file, null, 1);
}

export type ImportResult = { ok: true; project: Project; warnings: string[] } | { ok: false; errors: string[] };

/** Parse and validate an exported project file. The imported project gets a fresh id (never overwrites). */
export async function importProject(text: string): Promise<ImportResult> {
  if (text.length > LIMITS.fileBytes) return { ok: false, errors: ['file is too large'] };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, errors: ['not valid JSON'] };
  }
  if (!isObj(raw)) return { ok: false, errors: ['not a project file'] };
  const warnings: string[] = [];
  let projRaw: unknown = raw;
  if (raw.format === 'feit-vlab.project-file') {
    if (!finite(raw.version) || raw.version > 1) return { ok: false, errors: [`file version ${String(raw.version)} is newer than this app`] };
    projRaw = raw.project;
    if (str(raw.sha256, 64)) {
      const sum = await sha256Hex(JSON.stringify(projRaw));
      if (sum !== raw.sha256) warnings.push('checksum mismatch: the file was modified after export');
    }
  }
  const m = migrateProject(projRaw);
  if (!m.ok) return m;
  const p = m.project;
  p.id = newId('prj');
  p.updatedAt = new Date().toISOString();
  p.rev = 0; // a new project in this browser: its save history starts here
  delete p.by;
  return { ok: true, project: p, warnings };
}
