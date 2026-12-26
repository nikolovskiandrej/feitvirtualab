// Pure editing operations on the physical bench document (shared by the SVG board view and the 3D view).
// Placement and wiring reuse the lesson action interpreter, so a learner's click and a “Покажи ми” demo produce
// identical documents.
import { applyAction, ActionState } from '../../lessons/actions';
import { BenchDoc, BenchPart, dipHoles, picoHoles, terminalsOf } from '../../bench/benchdoc';
import { BOARDS, HoleDef, MODULES, ModuleId } from '../../bench/boards';
import { COMPONENT_BY_TYPE, defaultParams } from '../../catalog/components';
import { emptyDoc, newId, ParamValue } from '../../circuit/doc';
import type { PinDef } from '../../catalog/types';

const NO_ROLES: ActionState = { roles: {}, answers: {} };

function act(bench: BenchDoc, a: Parameters<typeof applyAction>[2]): BenchDoc {
  return applyAction({ doc: emptyDoc('bench'), bench }, NO_ROLES, a).work.bench!;
}

/** parts that can go on a breadboard (physical packages; schematic-only symbols are excluded) */
export function benchPlaceable(type: string): boolean {
  const def = COMPONENT_BY_TYPE[type];
  if (!def || def.instrument) return false;
  if (def.pkg) return true;
  return ['switch', 'pushbutton', 'switch.spdt'].includes(type);
}

export function isDip(type: string): boolean {
  const k = COMPONENT_BY_TYPE[type]?.pkg?.kind;
  return k === 'dip' || k === 'sevenseg';
}

/** pins of a part in the order the learner places them */
export function pinOrder(type: string, params?: Record<string, ParamValue>): PinDef[] {
  const def = COMPONENT_BY_TYPE[type];
  if (!def) return [];
  return def.pins({ ...defaultParams(def), ...(params ?? {}) });
}

export function holeExists(bench: BenchDoc, id: string): boolean {
  const board = BOARDS[bench.board];
  if (id.startsWith('T:')) return terminalsOf(board).some((t) => t.id === id);
  if (board.holes.some((h) => h.id === id)) return true;
  return /^M:[^:]+:./.test(id); // a module pin (the 830 board's own holes are M:<col><row>)
}

/** hole → "R1.1" style owner (part leads and wire ends) */
export function occupancy(bench: BenchDoc): Map<string, string> {
  const m = new Map<string, string>();
  for (const p of bench.parts) for (const [pin, h] of Object.entries(p.pins)) m.set(h, `${p.ref}.${pin}`);
  for (const w of bench.wires) {
    if (!m.has(w.a)) m.set(w.a, 'wire');
    if (!m.has(w.b)) m.set(w.b, 'wire');
  }
  return m;
}

export type PlaceResult = { ok: true; bench: BenchDoc; id: string } | { ok: false; code: 'HOLE_INVALID' | 'HOLE_OCCUPIED' | 'DIP_NEEDS_GAP' | 'SAME_HOLE'; detail?: string };

export function placePart(bench: BenchDoc, type: string, pins: Record<string, string> | { dip: string }, params?: Record<string, ParamValue>): PlaceResult {
  const occ = occupancy(bench);
  let map: Record<string, string>;
  if ('dip' in pins) {
    const n = pinOrder(type, params).length;
    const holes = dipHoles(BOARDS[bench.board], String(pins.dip), n);
    if (!holes) return { ok: false, code: 'DIP_NEEDS_GAP', detail: String(pins.dip) };
    map = holes;
  } else map = pins as Record<string, string>;
  const seen = new Set<string>();
  for (const h of Object.values(map)) {
    if (!holeExists(bench, h)) return { ok: false, code: 'HOLE_INVALID', detail: h };
    if (!h.startsWith('T:') && occ.has(h)) return { ok: false, code: 'HOLE_OCCUPIED', detail: `${h} (${occ.get(h)})` };
    if (seen.has(h)) return { ok: false, code: 'SAME_HOLE', detail: h };
    seen.add(h);
  }
  const before = new Set(bench.parts.map((p) => p.id));
  const role = `u${bench.parts.length + 1}_${Math.random().toString(36).slice(2, 6)}`;
  const nb = act(bench, { op: 'place', role, type, params, pins: map });
  const id = nb.parts.find((p) => !before.has(p.id))!.id;
  return { ok: true, bench: nb, id };
}

export function addWire(bench: BenchDoc, a: string, b: string, color?: string): BenchDoc | null {
  if (a === b || !holeExists(bench, a) || !holeExists(bench, b)) return null;
  return act(bench, { op: 'wire', a, b, color });
}

export function removePart(bench: BenchDoc, id: string): BenchDoc {
  return { ...bench, revision: bench.revision + 1, parts: bench.parts.filter((p) => p.id !== id) };
}

export function removeWire(bench: BenchDoc, id: string): BenchDoc {
  return { ...bench, revision: bench.revision + 1, wires: bench.wires.filter((w) => w.id !== id) };
}

export function setWireColor(bench: BenchDoc, id: string, color: string): BenchDoc {
  return { ...bench, revision: bench.revision + 1, wires: bench.wires.map((w) => (w.id === id ? { ...w, color } : w)) };
}

/** move one end of a wire to another hole (the visual route is recomputed; electrical identity follows the hole) */
export function moveWireEnd(bench: BenchDoc, id: string, end: 'a' | 'b', hole: string): BenchDoc | null {
  const wire = bench.wires.find((w) => w.id === id);
  if (!wire || !holeExists(bench, hole) || wire[end === 'a' ? 'b' : 'a'] === hole) return null; // both ends in one hole is no wire
  return { ...bench, revision: bench.revision + 1, wires: bench.wires.map((w) => (w.id === id ? { ...w, [end]: hole } : w)) };
}

export function setBenchParam(bench: BenchDoc, partId: string, key: string, value: ParamValue): BenchDoc {
  return { ...bench, revision: bench.revision + 1, parts: bench.parts.map((p) => (p.id === partId ? { ...p, params: { ...p.params, [key]: value } } : p)) };
}

export function setInstrument(bench: BenchDoc, path: string, value: ParamValue): BenchDoc {
  return act(bench, { op: 'set', path, value });
}

export function setPower(bench: BenchDoc, p: { workstation?: boolean; board?: boolean }): BenchDoc {
  return act(bench, { op: 'power', ...p });
}

export function setCable(bench: BenchDoc, from: 'SCOPE_CH0' | 'SCOPE_CH1' | 'FGEN_BNC', to: 'BNC1' | 'BNC2' | null): BenchDoc {
  return act(bench, { op: 'cable', from, to });
}

export function addModule(bench: BenchDoc, module: ModuleId, at?: string): { ok: true; bench: BenchDoc } | { ok: false; detail: string } {
  if (module === 'pico') {
    if (!at || !picoHoles(BOARDS[bench.board], at)) return { ok: false, detail: at ?? '' };
    const occ = occupancy(bench);
    const holes = Object.values(picoHoles(BOARDS[bench.board], at)!);
    const busy = holes.find((h) => occ.has(h));
    if (busy) return { ok: false, detail: `${busy} (${occ.get(busy)})` };
  }
  const id = module === 'pico' ? 'pico1' : 'uno1';
  return { ok: true, bench: act(bench, { op: 'module', module, id, at }) };
}

export function removeModule(bench: BenchDoc, id: string): BenchDoc {
  return { ...bench, revision: bench.revision + 1, modules: bench.modules.filter((m) => m.id !== id), wires: bench.wires.filter((w) => !w.a.startsWith(`M:${id}:`) && !w.b.startsWith(`M:${id}:`)) };
}

export function setGpio(bench: BenchDoc, module: string, pin: string, state: BenchDoc['modules'][number]['io'][string]): BenchDoc {
  return act(bench, { op: 'gpio', module, pin, state });
}

export function partOf(bench: BenchDoc, id: string): BenchPart | undefined {
  return bench.parts.find((p) => p.id === id);
}

/** board-local position of any endpoint (holes, instrument terminals, module pins) */
export function endpointPos(bench: BenchDoc, id: string, holeMap: Map<string, HoleDef>): { x: number; y: number } | null {
  const h = holeMap.get(id);
  if (h) return { x: h.x, y: h.y };
  if (id.startsWith('T:')) {
    const t = terminalsOf(BOARDS[bench.board]).find((x) => x.id === id);
    return t ? { x: t.x, y: t.y } : null;
  }
  const m = /^M:([^:]+):(.+)$/.exec(id);
  if (m) {
    const mod = bench.modules.find((x) => x.id === m[1]);
    if (!mod) return null;
    const def = MODULES[mod.module];
    const pin = def.pins.find((p) => p.id === m[2]);
    if (!pin) return null;
    const o = moduleOrigin(bench, mod.module);
    return { x: o.x + pin.x, y: o.y + pin.y };
  }
  return null;
}

/** where an off-board module is drawn (board-local mm) */
export function moduleOrigin(bench: BenchDoc, module: ModuleId): { x: number; y: number } {
  const board = BOARDS[bench.board];
  if (module === 'arduino-uno-r3') return { x: board.w + 14, y: 8 };
  return { x: board.w + 14, y: 70 };
}

export const WIRE_PALETTE = ['#d32f2f', '#212121', '#1e88e5', '#43a047', '#fb8c00', '#8e24aa', '#fdd835', '#ffffff'];

export { newId };
