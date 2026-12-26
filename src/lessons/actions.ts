// Demo actions (“Покажи ми”): typed edits applied to the learner's own state, visibly and undoably.
// The same functions build the starting state of authored lessons, so a lesson's reference wiring is
// produced by the code path the learner's actions use.
import { CircuitDoc, newId, ParamValue, PartInst, Pt } from '../circuit/doc';
import { COMPONENT_BY_TYPE, defaultParams } from '../catalog/components';
import { pinPositions } from '../circuit/netlist';
import { BenchDoc, BenchPart, dipHoles } from '../bench/benchdoc';
import { BOARDS } from '../bench/boards';
import type { Action, P2 } from './schema';

export interface Work {
  doc: CircuitDoc;
  bench: BenchDoc | null;
}

export interface ActionState {
  /** role → part id chosen by demos (preferred binding) */
  roles: Record<string, string>;
  answers: Record<string, string>;
}

const WIRE_COLORS = ['#1e88e5', '#43a047', '#fb8c00', '#8e24aa', '#00897b', '#6d4c41', '#fdd835', '#546e7a'];

export class ActionError extends Error {}

function clone<T>(x: T): T {
  return JSON.parse(JSON.stringify(x)) as T;
}

function nextRef(refs: string[], prefix: string): string {
  let k = 1;
  while (refs.includes(`${prefix}${k}`)) k++;
  return `${prefix}${k}`;
}

function setPath(obj: any, path: string, value: unknown): void {
  const keys = path.split('.');
  let cur = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    if (!Object.hasOwn(cur, keys[i]) || cur[keys[i]] === null || typeof cur[keys[i]] !== 'object') throw new ActionError(`no setting ${path}`);
    cur = cur[keys[i]];
  }
  const last = keys[keys.length - 1];
  if (last === '__proto__') throw new ActionError(`no setting ${path}`);
  const prev = cur[last];
  if (typeof prev === 'number') cur[last] = Number(value);
  else if (typeof prev === 'boolean') cur[last] = value === true || value === 'true' || value === 1;
  else cur[last] = value;
}

function point2d(doc: CircuitDoc, roles: Record<string, string>, p: P2): Pt {
  if ('x' in p) return { x: p.x, y: p.y };
  const pid = roles[p.role];
  const part = doc.parts.find((q) => q.id === pid);
  if (!part) throw new ActionError(`role ${p.role} is not placed`);
  const pin = pinPositions(part).find((q) => q.def.id === p.pin || q.def.name === p.pin);
  if (!pin) throw new ActionError(`pin ${p.role}.${p.pin} not found`);
  return pin.at;
}

function wireColorFor(bench: BenchDoc, a: string, b: string): string {
  const sig = (h: string) => {
    const board = BOARDS[bench.board];
    const g = board.holes.find((x) => x.id === h)?.group;
    return g ? (board.groups[g]?.signal ?? board.groups[g]?.tint ?? '') : h;
  };
  const s = `${sig(a)} ${sig(b)}`;
  if (/GROUND|blue|COM|GND|FGG|CH\dG/.test(s)) return '#212121';
  if (/\+5V|SUPPLY\+|\+15V|red|PS\+/.test(s)) return '#d32f2f';
  return WIRE_COLORS[bench.wires.length % WIRE_COLORS.length];
}

/** apply one action; returns new work and state (inputs are not modified) */
export function applyAction(work: Work, st: ActionState, a: Action): { work: Work; st: ActionState } {
  const w: Work = { doc: clone(work.doc), bench: work.bench ? clone(work.bench) : null };
  const s: ActionState = { roles: { ...st.roles }, answers: { ...st.answers } };
  const touchDoc = () => {
    w.doc.revision++;
    w.doc.updatedAt = new Date().toISOString();
  };
  const touchBench = () => {
    if (w.bench) w.bench.revision++;
  };
  const bench = (): BenchDoc => {
    if (!w.bench) throw new ActionError('this lesson has no bench');
    return w.bench;
  };
  switch (a.op) {
    case 'clear': {
      const B = bench();
      const keep = a.keep ?? [];
      const kept = (h: string) => keep.some((k) => h.startsWith(k));
      B.wires = B.wires.filter((x) => kept(x.a) && kept(x.b));
      B.parts = [];
      s.roles = {};
      touchBench();
      break;
    }
    case 'place': {
      const B = bench();
      const def = COMPONENT_BY_TYPE[a.type];
      if (!def) throw new ActionError(`unknown type ${a.type}`);
      const params = { ...defaultParams(def), ...(a.params ?? {}) };
      let pins = a.pins;
      if (a.dip) {
        const n = def.pins(params).length;
        pins = dipHoles(BOARDS[B.board], a.dip, n) ?? undefined;
        if (!pins) throw new ActionError(`cannot place a ${n}-pin package with pin 1 at ${a.dip}`);
      }
      if (!pins) throw new ActionError('place needs pins or dip');
      let id = `bp_${a.role.toLowerCase()}`;
      while (B.parts.some((p) => p.id === id)) id = newId('bp');
      const ref = a.ref ?? nextRef(B.parts.map((p) => p.ref), def.refPrefix);
      const part: BenchPart = { id, type: a.type, ref, params, pins: { ...pins } };
      B.parts.push(part);
      s.roles[a.role] = id;
      touchBench();
      break;
    }
    case 'remove': {
      const id = s.roles[a.role];
      if (w.bench) w.bench.parts = w.bench.parts.filter((p) => p.id !== id);
      w.doc.parts = w.doc.parts.filter((p) => p.id !== id);
      delete s.roles[a.role];
      touchBench();
      touchDoc();
      break;
    }
    case 'move': {
      const B = bench();
      const part = B.parts.find((p) => p.id === s.roles[a.role]);
      if (!part) throw new ActionError(`role ${a.role} is not placed`);
      if (a.dip) {
        const pins = dipHoles(BOARDS[B.board], a.dip, Object.keys(part.pins).length);
        if (!pins) throw new ActionError(`cannot move to ${a.dip}`);
        part.pins = pins;
      } else if (a.pins) part.pins = { ...a.pins };
      touchBench();
      break;
    }
    case 'wire': {
      const B = bench();
      B.wires.push({ id: newId('w'), a: a.a, b: a.b, color: a.color ?? wireColorFor(B, a.a, a.b) });
      touchBench();
      break;
    }
    case 'unwire': {
      const B = bench();
      const before = B.wires.length;
      B.wires = B.wires.filter((x) => !(a.b === undefined ? x.a === a.a || x.b === a.a : (x.a === a.a && x.b === a.b) || (x.a === a.b && x.b === a.a)));
      if (B.wires.length === before) throw new ActionError(`no wire at ${a.a}${a.b ? `–${a.b}` : ''}`);
      touchBench();
      break;
    }
    case 'power': {
      const B = bench();
      if (a.workstation !== undefined) B.power.workstation = a.workstation;
      if (a.board !== undefined) B.power.board = a.board;
      touchBench();
      break;
    }
    case 'set': {
      if (a.path.startsWith('analysis.')) {
        setPath(w.doc.analysis, a.path.slice(9), a.value);
        touchDoc();
      } else {
        setPath(bench().instruments, a.path, a.value);
        touchBench();
      }
      break;
    }
    case 'param': {
      const id = s.roles[a.role];
      const part = (w.bench?.parts.find((p) => p.id === id) ?? w.doc.parts.find((p) => p.id === id)) as BenchPart | PartInst | undefined;
      if (!part) throw new ActionError(`role ${a.role} is not placed`);
      part.params[a.key] = a.value;
      touchBench();
      touchDoc();
      break;
    }
    case 'cable': {
      const B = bench();
      B.cables = B.cables.filter((c) => c.from !== a.from);
      if (a.to) B.cables.push({ from: a.from, to: a.to });
      touchBench();
      break;
    }
    case 'module': {
      const B = bench();
      B.modules = B.modules.filter((m) => m.id !== a.id);
      B.modules.push({ id: a.id, module: a.module, at: a.at, io: {} });
      touchBench();
      break;
    }
    case 'gpio': {
      const m = bench().modules.find((x) => x.id === a.module);
      if (!m) throw new ActionError(`module ${a.module} not placed`);
      m.io[a.pin] = { ...a.state };
      touchBench();
      break;
    }
    case 'place2d': {
      const def = COMPONENT_BY_TYPE[a.type];
      if (!def) throw new ActionError(`unknown type ${a.type}`);
      let id = `p_${a.role.toLowerCase()}`;
      while (w.doc.parts.some((p) => p.id === id)) id = newId('p');
      const ref = a.ref ?? nextRef(w.doc.parts.map((p) => p.ref), def.refPrefix);
      w.doc.parts.push({ id, type: a.type, ref, x: a.x, y: a.y, rot: a.rot ?? 0, flip: a.flip ?? false, params: { ...defaultParams(def), ...(a.params ?? {}) } });
      s.roles[a.role] = id;
      touchDoc();
      break;
    }
    case 'wire2d': {
      const p = point2d(w.doc, s.roles, a.a);
      const q = point2d(w.doc, s.roles, a.b);
      const segs: Array<[Pt, Pt]> = [];
      if (p.x === q.x || p.y === q.y) segs.push([p, q]);
      else if ((a.route ?? 'hv') === 'hv') segs.push([p, { x: q.x, y: p.y }], [{ x: q.x, y: p.y }, q]);
      else segs.push([p, { x: p.x, y: q.y }], [{ x: p.x, y: q.y }, q]);
      for (const [u, v] of segs) w.doc.wires.push({ id: newId('w'), a: u, b: v });
      touchDoc();
      break;
    }
    case 'label2d':
      w.doc.labels.push({ id: newId('l'), at: point2d(w.doc, s.roles, a.at), name: a.name });
      touchDoc();
      break;
    case 'probe2d':
      w.doc.probes = w.doc.probes.filter((p) => p.name !== a.name);
      w.doc.probes.push({ id: newId('pr'), name: a.name, at: point2d(w.doc, s.roles, a.at), ref: a.ref ? point2d(w.doc, s.roles, a.ref) : undefined, color: a.color ?? WIRE_COLORS[w.doc.probes.length % WIRE_COLORS.length] });
      touchDoc();
      break;
    case 'junction2d':
      w.doc.junctions.push({ id: newId('j'), at: point2d(w.doc, s.roles, a.at) });
      touchDoc();
      break;
    case 'analysis': {
      w.doc.analysis.kind = a.kind;
      for (const [k, v] of Object.entries(a.settings ?? {})) setPath(w.doc.analysis, k, v);
      touchDoc();
      break;
    }
    case 'answer':
      s.answers[a.id] = a.value;
      break;
    case 'record':
      // recorded by the session (needs a simulation)
      break;
  }
  return { work: w, st: s };
}

export function applyActions(work: Work, st: ActionState, actions: Action[]): { work: Work; st: ActionState } {
  let cur = { work, st };
  for (const a of actions) cur = applyAction(cur.work, cur.st, a);
  return cur;
}

export type { ParamValue };
