// Pure editing operations on the 2D circuit document. Every function returns a new document (inputs are never
// modified), so the store can keep whole-document snapshots for undo/redo and the operations are unit-testable.
import { CircuitDoc, Junction, NetLabel, newId, ParamValue, PartInst, ProbeDef, Pt, ptEq, Rot, Wire, xform, onSegmentInterior } from '../../circuit/doc';
import { COMPONENT_BY_TYPE, defaultParams } from '../../catalog/components';
import { buildNetlist, pinPositions } from '../../circuit/netlist';

export interface Selection {
  parts: string[];
  wires: string[];
  labels: string[];
  probes: string[];
  junctions: string[];
}

export const emptySel = (): Selection => ({ parts: [], wires: [], labels: [], probes: [], junctions: [] });
export const selCount = (s: Selection): number => s.parts.length + s.wires.length + s.labels.length + s.probes.length + s.junctions.length;

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
export const snap = (v: number): number => Math.round(v);
export const snapPt = (p: Pt): Pt => ({ x: snap(p.x), y: snap(p.y) });

export function touch(doc: CircuitDoc): CircuitDoc {
  return { ...doc, revision: doc.revision + 1, updatedAt: new Date().toISOString() };
}

export function nextRef(doc: CircuitDoc, prefix: string): string {
  const used = new Set(doc.parts.map((p) => p.ref));
  let k = 1;
  while (used.has(`${prefix}${k}`)) k++;
  return `${prefix}${k}`;
}

export function addPart(doc: CircuitDoc, type: string, at: Pt, rot: Rot = 0, flip = false, params?: Record<string, ParamValue>): { doc: CircuitDoc; id: string } {
  const def = COMPONENT_BY_TYPE[type];
  if (!def) throw new Error(`unknown part type ${type}`);
  const id = newId('p');
  const part: PartInst = { id, type, ref: nextRef(doc, def.refPrefix), x: snap(at.x), y: snap(at.y), rot, flip, params: { ...defaultParams(def), ...(params ?? {}) } };
  return { doc: touch({ ...doc, parts: [...doc.parts, part] }), id };
}

/** add a polyline as wire segments (zero-length segments are skipped) */
export function addWirePath(doc: CircuitDoc, pts: Pt[], color?: string): { doc: CircuitDoc; ids: string[] } {
  const wires: Wire[] = [];
  for (let k = 1; k < pts.length; k++) {
    const a = snapPt(pts[k - 1]);
    const b = snapPt(pts[k]);
    if (ptEq(a, b)) continue;
    // skip an exact duplicate of an existing wire
    if (doc.wires.some((w) => (ptEq(w.a, a) && ptEq(w.b, b)) || (ptEq(w.a, b) && ptEq(w.b, a)))) continue;
    wires.push({ id: newId('w'), a, b, ...(color ? { color } : {}) });
  }
  if (!wires.length) return { doc, ids: [] };
  return { doc: touch({ ...doc, wires: [...doc.wires, ...wires] }), ids: wires.map((w) => w.id) };
}

/** orthogonal route from a to b: horizontal first ('hv') or vertical first ('vh') */
export function route(a: Pt, b: Pt, mode: 'hv' | 'vh'): Pt[] {
  if (a.x === b.x || a.y === b.y) return [a, b];
  const corner = mode === 'hv' ? { x: b.x, y: a.y } : { x: a.x, y: b.y };
  return [a, corner, b];
}

export function addLabel(doc: CircuitDoc, at: Pt, name: string): { doc: CircuitDoc; id: string } {
  const id = newId('l');
  const l: NetLabel = { id, at: snapPt(at), name: name.trim().slice(0, 40) };
  return { doc: touch({ ...doc, labels: [...doc.labels, l] }), id };
}

export const PROBE_COLORS = ['#e6a700', '#00a3b4', '#d81b60', '#43a047', '#5e35b1', '#f4511e', '#3949ab', '#6d4c41'];

export function addProbe(doc: CircuitDoc, at: Pt, ref?: Pt): { doc: CircuitDoc; id: string } {
  const id = newId('pr');
  const used = new Set(doc.probes.map((p) => p.name));
  let k = 1;
  while (used.has(`P${k}`)) k++;
  const p: ProbeDef = { id, name: `P${k}`, at: snapPt(at), ...(ref ? { ref: snapPt(ref) } : {}), color: PROBE_COLORS[(k - 1) % PROBE_COLORS.length] };
  return { doc: touch({ ...doc, probes: [...doc.probes, p] }), id };
}

export function addJunction(doc: CircuitDoc, at: Pt): CircuitDoc {
  const p = snapPt(at);
  if (doc.junctions.some((j) => ptEq(j.at, p))) return doc;
  const j: Junction = { id: newId('j'), at: p };
  return touch({ ...doc, junctions: [...doc.junctions, j] });
}

export function deleteSel(doc: CircuitDoc, s: Selection): CircuitDoc {
  if (!selCount(s)) return doc;
  const P = new Set(s.parts);
  const W = new Set(s.wires);
  const L = new Set(s.labels);
  const R = new Set(s.probes);
  const J = new Set(s.junctions);
  return touch({
    ...doc,
    parts: doc.parts.filter((p) => !P.has(p.id)),
    wires: doc.wires.filter((w) => !W.has(w.id)),
    labels: doc.labels.filter((l) => !L.has(l.id)),
    probes: doc.probes.filter((p) => !R.has(p.id)),
    junctions: doc.junctions.filter((j) => !J.has(j.id)),
  });
}

/** pin points of the given parts (document coordinates) */
function pinPoints(parts: PartInst[]): Pt[] {
  return parts.flatMap((p) => pinPositions(p).map((q) => q.at));
}

/** move a wire endpoint that sat on `from` to `to` (rubber-banding wires attached to moved pins) */
function dragEnds(wires: Wire[], moves: Array<{ from: Pt; to: Pt }>, skip: Set<string>): Wire[] {
  return wires.map((w) => {
    if (skip.has(w.id)) return w;
    let a = w.a;
    let b = w.b;
    for (const m of moves) {
      if (ptEq(w.a, m.from)) a = m.to;
      if (ptEq(w.b, m.from)) b = m.to;
    }
    return a === w.a && b === w.b ? w : { ...w, a, b };
  });
}

export function moveSel(doc: CircuitDoc, s: Selection, dx: number, dy: number): CircuitDoc {
  if (!selCount(s) || (dx === 0 && dy === 0)) return doc;
  const P = new Set(s.parts);
  const W = new Set(s.wires);
  const moved = doc.parts.filter((p) => P.has(p.id));
  const before = pinPoints(moved);
  const parts = doc.parts.map((p) => (P.has(p.id) ? { ...p, x: p.x + dx, y: p.y + dy } : p));
  const sh = (p: Pt): Pt => ({ x: p.x + dx, y: p.y + dy });
  // fully selected wires move; other wires keep their far end and follow moved pins / moved wire ends
  let wires = doc.wires.map((w) => (W.has(w.id) ? { ...w, a: sh(w.a), b: sh(w.b) } : w));
  const ends = new Map<string, Pt>();
  for (const p of before) ends.set(`${p.x},${p.y}`, p);
  for (const w of doc.wires) if (W.has(w.id)) for (const e of [w.a, w.b]) ends.set(`${e.x},${e.y}`, e);
  wires = dragEnds(wires, [...ends.values()].map((p) => ({ from: p, to: sh(p) })), W);
  const L = new Set(s.labels);
  const R = new Set(s.probes);
  const J = new Set(s.junctions);
  return touch({
    ...doc,
    parts,
    wires: wires.filter((w) => !ptEq(w.a, w.b)),
    labels: doc.labels.map((l) => (L.has(l.id) ? { ...l, at: sh(l.at) } : l)),
    probes: doc.probes.map((p) => (R.has(p.id) ? { ...p, at: sh(p.at), ...(p.ref ? { ref: sh(p.ref) } : {}) } : p)),
    junctions: doc.junctions.map((j) => (J.has(j.id) ? { ...j, at: sh(j.at) } : j)),
  });
}

/** rotate (+90°) or mirror the selected parts about their own origins; attached wire ends follow the pins */
export function transformParts(doc: CircuitDoc, ids: string[], op: 'rotate' | 'flip'): CircuitDoc {
  if (!ids.length) return doc;
  const S = new Set(ids);
  const moves: Array<{ from: Pt; to: Pt }> = [];
  const parts = doc.parts.map((p) => {
    if (!S.has(p.id)) return p;
    const q: PartInst = op === 'rotate' ? { ...p, rot: ((p.rot + 1) % 4) as Rot } : { ...p, flip: !p.flip };
    const a = pinPositions(p);
    const b = pinPositions(q);
    a.forEach((x, k) => moves.push({ from: x.at, to: b[k].at }));
    return q;
  });
  const dragged = touch({ ...doc, parts, wires: dragEnds(doc.wires, moves, new Set()).filter((w) => !ptEq(w.a, w.b)) });
  // Wires that follow the pins can end up running through the part, over another pin or along another wire (a
  // mirrored diode would short itself). Keep that only when every terminal stays on its net; otherwise leave the
  // wires where they are, so the drawing shows exactly what is connected (a mirrored diode then points the other way).
  return sameConnectivity(doc, dragged) ? dragged : touch({ ...doc, parts });
}

/** every pin and net label mapped to a representative of its net, independent of how the nets are named */
function connectivity(doc: CircuitDoc): Map<string, string> {
  const nl = buildNetlist(doc);
  const first = new Map<string, string>();
  const out = new Map<string, string>();
  const add = (key: string, net: string | null | undefined) => {
    if (!net) return void out.set(key, `open:${key}`);
    if (!first.has(net)) first.set(net, key);
    out.set(key, first.get(net)!);
  };
  for (const p of doc.parts) for (const q of pinPositions(p)) add(`${p.id}:${q.def.id}`, nl.netAt(q.at));
  for (const l of doc.labels) add(`label:${l.id}`, nl.netAt(l.at));
  return out;
}

function sameConnectivity(a: CircuitDoc, b: CircuitDoc): boolean {
  const x = connectivity(a);
  const y = connectivity(b);
  if (x.size !== y.size) return false;
  for (const [k, v] of x) if (y.get(k) !== v) return false;
  return true;
}

/** The part turned half a turn, when that makes its two terminals trade places exactly; otherwise null. */
function reversedPart(p: PartInst): PartInst | null {
  const a = pinPositions(p);
  if (a.length !== 2) return null;
  const q: PartInst = { ...p, rot: ((p.rot + 2) % 4) as Rot };
  const b = pinPositions(q);
  return ptEq(a[0].at, b[1].at) && ptEq(a[1].at, b[0].at) ? q : null;
}

/** a two-terminal element whose terminals differ (diode, LED, electrolytic capacitor, source, meter) */
export function canReverse(p: PartInst): boolean {
  const pins = pinPositions(p);
  return pins.length === 2 && !pins.every((x) => /^\d+$/.test(x.def.id)) && reversedPart(p) !== null;
}

/**
 * Connect two-terminal elements the other way round: each terminal moves to where the other one was while the
 * wires stay put. (Rotate and mirror carry the attached wires along, so they never change the circuit.)
 */
export function reverseParts(doc: CircuitDoc, ids: string[]): CircuitDoc {
  const S = new Set(ids);
  let changed = false;
  const parts = doc.parts.map((p) => {
    if (!S.has(p.id) || !canReverse(p)) return p;
    const q = reversedPart(p);
    if (!q) return p;
    changed = true;
    return q;
  });
  return changed ? touch({ ...doc, parts }) : doc;
}

export function setParam(doc: CircuitDoc, partId: string, key: string, value: ParamValue): CircuitDoc {
  return touch({ ...doc, parts: doc.parts.map((p) => (p.id === partId ? { ...p, params: { ...p.params, [key]: value } } : p)) });
}

export function setRef(doc: CircuitDoc, partId: string, ref: string): CircuitDoc {
  const r = ref.trim().slice(0, 16);
  if (!r) return doc;
  return touch({ ...doc, parts: doc.parts.map((p) => (p.id === partId ? { ...p, ref: r } : p)) });
}

export function setLabelName(doc: CircuitDoc, id: string, name: string): CircuitDoc {
  return touch({ ...doc, labels: doc.labels.map((l) => (l.id === id ? { ...l, name: name.trim().slice(0, 40) } : l)) });
}

export function setProbe(doc: CircuitDoc, id: string, patch: Partial<ProbeDef>): CircuitDoc {
  return touch({ ...doc, probes: doc.probes.map((p) => (p.id === id ? { ...p, ...patch } : p)) });
}

// ───────────── clipboard ─────────────

export interface Clip {
  parts: PartInst[];
  wires: Wire[];
  labels: NetLabel[];
}

export function copySel(doc: CircuitDoc, s: Selection): Clip | null {
  const P = new Set(s.parts);
  const parts = doc.parts.filter((p) => P.has(p.id));
  const W = new Set(s.wires);
  // wires: selected ones plus wires whose both ends are pins of copied parts
  const pins = new Set(pinPoints(parts).map((p) => `${p.x},${p.y}`));
  const wires = doc.wires.filter((w) => W.has(w.id) || (pins.has(`${w.a.x},${w.a.y}`) && pins.has(`${w.b.x},${w.b.y}`)));
  const L = new Set(s.labels);
  const labels = doc.labels.filter((l) => L.has(l.id));
  if (!parts.length && !wires.length && !labels.length) return null;
  return clone({ parts, wires, labels });
}

export function pasteClip(doc: CircuitDoc, clip: Clip, dx: number, dy: number): { doc: CircuitDoc; sel: Selection } {
  let d = doc;
  const sel = emptySel();
  const parts: PartInst[] = [];
  for (const p of clip.parts) {
    const def = COMPONENT_BY_TYPE[p.type];
    if (!def) continue;
    const np: PartInst = { ...clone(p), id: newId('p'), ref: '', x: p.x + dx, y: p.y + dy };
    np.ref = nextRef({ ...d, parts: [...d.parts, ...parts] }, def.refPrefix);
    parts.push(np);
    sel.parts.push(np.id);
  }
  const wires = clip.wires.map((w) => ({ ...w, id: newId('w'), a: { x: w.a.x + dx, y: w.a.y + dy }, b: { x: w.b.x + dx, y: w.b.y + dy } }));
  sel.wires = wires.map((w) => w.id);
  const labels = clip.labels.map((l) => ({ ...l, id: newId('l'), at: { x: l.at.x + dx, y: l.at.y + dy } }));
  sel.labels = labels.map((l) => l.id);
  d = touch({ ...d, parts: [...d.parts, ...parts], wires: [...d.wires, ...wires], labels: [...d.labels, ...labels] });
  return { doc: d, sel };
}

// ───────────── geometry / hit testing ─────────────

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export function partBox(p: PartInst): Box {
  const def = COMPONENT_BY_TYPE[p.type];
  const bb = def ? def.symbol(p.params).bbox : [-2, -2, 2, 2];
  const pts = [
    { x: bb[0], y: bb[1] },
    { x: bb[2], y: bb[1] },
    { x: bb[0], y: bb[3] },
    { x: bb[2], y: bb[3] },
  ].map((q) => xform(q, p));
  // include pins
  for (const q of pinPositions(p)) pts.push(q.at);
  return { x0: Math.min(...pts.map((q) => q.x)), y0: Math.min(...pts.map((q) => q.y)), x1: Math.max(...pts.map((q) => q.x)), y1: Math.max(...pts.map((q) => q.y)) };
}

export function docBox(doc: CircuitDoc): Box | null {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const p of doc.parts) {
    const b = partBox(p);
    xs.push(b.x0, b.x1);
    ys.push(b.y0, b.y1);
  }
  for (const w of doc.wires) xs.push(w.a.x, w.b.x), ys.push(w.a.y, w.b.y);
  for (const l of doc.labels) xs.push(l.at.x, l.at.x + 4), ys.push(l.at.y - 1, l.at.y + 1);
  for (const p of doc.probes) xs.push(p.at.x, p.at.x + 3), ys.push(p.at.y - 3, p.at.y);
  if (!xs.length) return null;
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

export function distToSeg(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export type Hit =
  | { kind: 'pin'; part: string; pin: string; at: Pt }
  | { kind: 'part'; id: string }
  | { kind: 'wire'; id: string; at: Pt }
  | { kind: 'label'; id: string }
  | { kind: 'probe'; id: string }
  | { kind: 'junction'; id: string }
  | null;

/** topmost item under point p (document units); tol in document units */
export function hitTest(doc: CircuitDoc, p: Pt, tol: number): Hit {
  for (const pr of [...doc.probes].reverse()) if (Math.abs(p.x - (pr.at.x + 1)) < 1.2 && p.y < pr.at.y + 0.4 && p.y > pr.at.y - 3.2) return { kind: 'probe', id: pr.id };
  for (const part of [...doc.parts].reverse())
    for (const q of pinPositions(part)) if (Math.hypot(q.at.x - p.x, q.at.y - p.y) <= tol) return { kind: 'pin', part: part.id, pin: q.def.id, at: q.at };
  for (const l of [...doc.labels].reverse()) {
    const w = Math.max(2, l.name.length * 0.75 + 1);
    if (p.x >= l.at.x - 0.4 && p.x <= l.at.x + w && Math.abs(p.y - l.at.y) <= 0.9) return { kind: 'label', id: l.id };
  }
  for (const j of doc.junctions) if (Math.hypot(j.at.x - p.x, j.at.y - p.y) <= tol) return { kind: 'junction', id: j.id };
  for (const w of [...doc.wires].reverse()) if (distToSeg(p, w.a, w.b) <= tol * 0.8) return { kind: 'wire', id: w.id, at: snapPt(p) };
  for (const part of [...doc.parts].reverse()) {
    const b = partBox(part);
    if (p.x >= b.x0 - 0.3 && p.x <= b.x1 + 0.3 && p.y >= b.y0 - 0.3 && p.y <= b.y1 + 0.3) return { kind: 'part', id: part.id };
  }
  return null;
}

export function selectBox(doc: CircuitDoc, b: Box): Selection {
  const inside = (p: Pt) => p.x >= b.x0 && p.x <= b.x1 && p.y >= b.y0 && p.y <= b.y1;
  const s = emptySel();
  for (const p of doc.parts) {
    const pb = partBox(p);
    if (pb.x0 >= b.x0 && pb.x1 <= b.x1 && pb.y0 >= b.y0 && pb.y1 <= b.y1) s.parts.push(p.id);
  }
  for (const w of doc.wires) if (inside(w.a) && inside(w.b)) s.wires.push(w.id);
  for (const l of doc.labels) if (inside(l.at)) s.labels.push(l.id);
  for (const p of doc.probes) if (inside(p.at)) s.probes.push(p.id);
  for (const j of doc.junctions) if (inside(j.at)) s.junctions.push(j.id);
  return s;
}

/** is point p an "open end" for the wire tool to stop at (a pin, a wire end or a wire interior) */
export function isConnectionPoint(doc: CircuitDoc, p: Pt): boolean {
  for (const part of doc.parts) for (const q of pinPositions(part)) if (ptEq(q.at, p)) return true;
  for (const w of doc.wires) if (ptEq(w.a, p) || ptEq(w.b, p) || onSegmentInterior(p, w.a, w.b)) return true;
  for (const l of doc.labels) if (ptEq(l.at, p)) return true;
  return false;
}
