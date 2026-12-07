// Authoring helpers for the built-in course library. They only build plain exercise data; the result is
// validated by `validateExercise` like any imported lab.
import type { Tr } from '../../catalog/types';
import { CircuitDoc, emptyDoc } from '../../circuit/doc';
import { BenchDoc, emptyBench } from '../../bench/benchdoc';
import type { BoardId } from '../../bench/boards';
import { applyActions } from '../actions';
import type { Action, Check, Endpoint, Exercise, Expect, Question, Step } from '../schema';
import { EXERCISE_FORMAT, EXERCISE_VERSION } from '../schema';

export const tr = (mk: string, en: string): Tr => ({ mk, en });

type Base = Omit<Exercise, 'format' | 'version' | 'lang' | 'prerequisites' | 'topics' | 'instruments' | 'inventory' | 'roles' | 'setup' | 'objectives' | 'sources'> &
  Partial<Pick<Exercise, 'prerequisites' | 'topics' | 'instruments' | 'inventory' | 'roles' | 'setup' | 'objectives' | 'sources'>>;

export function exercise(b: Base): Exercise {
  const ex: Exercise = {
    format: EXERCISE_FORMAT,
    version: EXERCISE_VERSION,
    lang: 'mk',
    prerequisites: [],
    topics: [],
    instruments: [],
    inventory: [],
    roles: [],
    setup: {},
    objectives: [],
    sources: [],
    ...b,
  };
  // parts a demo places only for support (ground symbols, rails) get a typed role automatically
  const known = new Set(ex.roles.map((r) => r.role));
  for (const st of ex.steps)
    for (const a of st.demo ?? [])
      if ((a.op === 'place' || a.op === 'place2d') && !known.has(a.role)) {
        known.add(a.role);
        ex.roles = [...ex.roles, { role: a.role, type: a.type }];
      }
  return ex;
}

// ───────────── endpoints ─────────────
export const pin = (role: string, p: string | number, slot?: string): Endpoint => (slot ? { role, pin: String(p), slot } : { role, pin: String(p) });
export const sig = (s: string): Endpoint => ({ signal: s });
export const GND: Endpoint = { gnd: true };

// ───────────── checks ─────────────
export const conn = (a: Endpoint, b: Endpoint): Check => ({ kind: 'connected', a, b });
export const notConn = (a: Endpoint, b: Endpoint): Check => ({ kind: 'not-connected', a, b });
export const all = (...checks: Check[]): Check => ({ kind: 'all', checks });
export const any = (...checks: Check[]): Check => ({ kind: 'any', checks });
export const part = (role: string): Check => ({ kind: 'part', role });
export const setting = (path: string, c: { eq?: string | number | boolean; min?: number; max?: number }): Check => ({ kind: 'setting', path, ...c });
export const power = (workstation?: boolean, board?: boolean): Check => ({ kind: 'power', workstation, board });
export const answer = (id: string): Check => ({ kind: 'answer', id });
export const record = (table: string): Check => ({ kind: 'record', table });
export const near = (value: number, tolRel = 0.02, tolAbs = 0): Expect => ({ value, tolRel, tolAbs });

export const numQ = (id: string, prompt: Tr, unit: string, expect: Expect, demo: string, explain?: Tr): Question => ({ id, prompt, type: 'number', unit, expect, demo, explain });
export const exprQ = (id: string, prompt: Tr, vars: string[], equals: string, demo: string, dontCare?: number[], explain?: Tr): Question => ({ id, prompt, type: 'expr', expr: { vars, equals, dontCare }, demo, explain });
export const choiceQ = (id: string, prompt: Tr, choices: Array<[string, Tr]>, correct: string[], explain?: Tr): Question => ({
  id,
  prompt,
  type: 'choice',
  choices: choices.map(([cid, text]) => ({ id: cid, text })),
  correct,
  demo: correct.join(','),
  explain,
});
export const textQ = (id: string, prompt: Tr, demo: string): Question => ({ id, prompt, type: 'text', demo });

let stepSeq = 0;
/** step with an automatic id when none is given */
export function step(s: Omit<Step, 'id'> & { id?: string }): Step {
  return { id: s.id ?? `s${++stepSeq}`, ...s } as Step;
}

// ───────────── physical bench geometry ─────────────

/** hole of a 5-hole strip row on the same side as `hole`, at column `col` (a–e or f–j) */
export function rowHole(hole: string, col: string): string {
  const m = /^([A-Z0-9]+):([a-j])(\d+)$/.exec(hole);
  if (!m) throw new Error(`not a strip hole: ${hole}`);
  return `${m[1]}:${col}${m[3]}`;
}

/** hole of DIP pin `n` (pin 1 at column e, row r0) */
export function dipPinHole(pin1: string, pins: number, n: number): string {
  const m = /^([A-Z0-9]+):e(\d+)$/.exec(pin1);
  if (!m) throw new Error('pin 1 must be in column e');
  const r0 = Number(m[2]);
  const half = pins / 2;
  return n <= half ? `${m[1]}:e${r0 + n - 1}` : `${m[1]}:f${r0 + (pins - n)}`;
}

/** a free hole in the strip row of DIP pin n: column a/b/c/d (left side) or g/h/i/j (right side) */
export function nearPin(pin1: string, pins: number, n: number, k = 0): string {
  const h = dipPinHole(pin1, pins, n);
  const left = n <= pins / 2;
  return rowHole(h, (left ? 'dcba' : 'ghij')[k]);
}

export const bus = (n: 1 | 2 | 3, col: 0 | 1, row: number): string => `BUS${n}:${col}:${row}`;
export const sigHole = (s: string, k = 1): string => `sig:${s}:${k}`;

/** build a bench state from a sequence of actions (author-time); returns bench + role map */
export function benchFrom(board: BoardId, actions: Action[]): { bench: BenchDoc; roles: Record<string, string> } {
  const r = applyActions({ doc: emptyDoc('bench'), bench: emptyBench(board) }, { roles: {}, answers: {} }, actions);
  return { bench: r.work.bench!, roles: r.st.roles };
}

/** build a 2D schematic from place2d / wire2d / label2d actions */
export function schematic(title: string, actions: Action[]): CircuitDoc {
  const r = applyActions({ doc: emptyDoc(title), bench: null }, { roles: {}, answers: {} }, actions);
  const d = r.work.doc;
  d.revision = 0;
  return d;
}
