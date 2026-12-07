// Project file format, validation, migrations and checksummed export/import.
// Imported files are data only: no field is ever evaluated or executed; sizes and values are bounded.
import { CircuitDoc, defaultAnalysis, emptyDoc, newId } from '../circuit/doc';
import { COMPONENT_BY_TYPE } from '../catalog/components';
import { BenchDoc, defaultInstruments, emptyBench } from '../bench/benchdoc';
import { BOARDS } from '../bench/boards';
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
    if (!str(p.id) || ids.has(p.id as string)) e.push(`${w}: missing or duplicate id`);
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
  if (!str(b.board) || !(b.board as string in BOARDS)) e.push('bench: unknown board');
  if (!Array.isArray(b.parts) || b.parts.length > LIMITS.parts) e.push('bench: parts');
  if (!Array.isArray(b.wires) || b.wires.length > LIMITS.wires) e.push('bench: wires');
  if (e.length) return false;
  (b.parts as unknown[]).forEach((p, i) => {
    if (!isObj(p) || !str(p.id) || !str(p.type) || !COMPONENT_BY_TYPE[p.type as string] || !isObj(p.pins)) e.push(`bench part ${i + 1}: invalid`);
    else {
      checkParams(p.params, `bench part ${i + 1}`, e);
      for (const v of Object.values(p.pins)) if (!str(v, 80)) e.push(`bench part ${i + 1}: pin hole`);
    }
  });
  (b.wires as unknown[]).forEach((w, i) => {
    if (!isObj(w) || !str(w.id) || !str(w.a, 80) || !str(w.b, 80) || !str(w.color, 30)) e.push(`bench wire ${i + 1}: invalid`);
  });
  return e.length === 0;
}

/** bring an older (or partial) project to the current shape; reject newer versions */
export function migrateProject(raw: unknown): { ok: true; project: Project } | { ok: false; errors: string[] } {
  const e: Errors = [];
  if (!isObj(raw)) return { ok: false, errors: ['not a project object'] };
  if (raw.format !== PROJECT_FORMAT) return { ok: false, errors: [`not a FEIT Virtual Lab project (format "${String(raw.format).slice(0, 40)}")`] };
  if (!finite(raw.version)) return { ok: false, errors: ['missing version'] };
  if (raw.version > PROJECT_VERSION) return { ok: false, errors: [`project version ${raw.version} is newer than this app (${PROJECT_VERSION}); update the app to open it`] };
  const doc = raw.doc as Record<string, unknown>;
  if (isObj(doc)) {
    // fill fields introduced after the first drafts
    doc.analysis = { ...defaultAnalysis(), ...(isObj(doc.analysis) ? doc.analysis : {}) };
    doc.instruments = isObj(doc.instruments) ? doc.instruments : {};
    doc.probes = Array.isArray(doc.probes) ? doc.probes : [];
    doc.junctions = Array.isArray(doc.junctions) ? doc.junctions : [];
    doc.labels = Array.isArray(doc.labels) ? doc.labels : [];
    doc.revision = finite(doc.revision) ? doc.revision : 0;
  }
  validateCircuitDoc(doc, e);
  if (raw.bench !== null && raw.bench !== undefined) {
    const b = raw.bench as Record<string, unknown>;
    if (isObj(b)) {
      b.instruments = { ...defaultInstruments(), ...(isObj(b.instruments) ? b.instruments : {}) };
      b.modules = Array.isArray(b.modules) ? b.modules : [];
      b.cables = Array.isArray(b.cables) ? b.cables : [];
      b.power = isObj(b.power) ? b.power : { workstation: false, board: false };
      b.revision = finite(b.revision) ? b.revision : 0;
    }
    validateBench(b, e);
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
  return { ok: true, project: p, warnings };
}
