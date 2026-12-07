// A learner attempt seen through one interface, whether it was built in the 2D editor or on the physical
// bench: learner parts, the net of every part pin, board signals and holes. The canonical circuit document
// (`doc`) is what gets simulated, so lesson checks use the same simulation path as everything else.
import type { CircuitDoc, ParamValue } from '../circuit/doc';
import { buildNetlist, GROUND_NAMES } from '../circuit/netlist';
import { benchToCircuit, BenchConversion, BenchDoc, terminalsOf } from '../bench/benchdoc';
import { BOARDS } from '../bench/boards';
import { CHIP_BY_ID } from '../catalog/chips';
import { COMPONENT_BY_TYPE } from '../catalog/components';

export interface AttemptPart {
  id: string;
  type: string;
  ref: string;
  params: Record<string, ParamValue>;
}

export interface Attempt {
  kind: '2d' | 'bench';
  doc: CircuitDoc;
  bench?: BenchDoc;
  conv?: BenchConversion;
  /** learner parts (board resources and instruments created by the converter are excluded) */
  parts: AttemptPart[];
  pinNet(partId: string, pin: string): string | null;
  netOfSignal(sig: string): string | null;
  netOfHole(hole: string): string | null;
  /** learner part pins on each net */
  netPins: Map<string, Array<{ part: string; pin: string }>>;
  issues: Array<{ code: string; severity: string; detail?: string; part?: string; holes?: string[] }>;
}

function indexNetPins(parts: AttemptPart[], pinNet: (p: string, pin: string) => string | null): Map<string, Array<{ part: string; pin: string }>> {
  const m = new Map<string, Array<{ part: string; pin: string }>>();
  for (const p of parts) {
    const def = COMPONENT_BY_TYPE[p.type];
    if (!def) continue;
    for (const pd of def.pins(p.params)) {
      const n = pinNet(p.id, pd.id);
      if (!n) continue;
      if (!m.has(n)) m.set(n, []);
      m.get(n)!.push({ part: p.id, pin: pd.id });
    }
  }
  return m;
}

export function attemptFrom2d(doc: CircuitDoc): Attempt {
  const nl = buildNetlist(doc);
  const parts = doc.parts.map((p) => ({ id: p.id, type: p.type, ref: p.ref, params: p.params }));
  const pinNet = (pid: string, pin: string) => nl.pinNet[pid]?.[pin] ?? null;
  return {
    kind: '2d',
    doc,
    parts,
    pinNet,
    netOfSignal: (sig) => {
      if (GROUND_NAMES.has(sig) || sig === 'GROUND') return '0';
      return nl.netByName.has(sig) ? sig : null;
    },
    netOfHole: () => null,
    netPins: indexNetPins(parts, pinNet),
    issues: nl.issues.map((i) => ({ code: i.code, severity: i.severity, detail: i.detail, part: i.partId })),
  };
}

export function attemptFromBench(bench: BenchDoc): Attempt {
  const conv = benchToCircuit(bench);
  const board = BOARDS[bench.board];
  const parts = bench.parts.filter((p) => COMPONENT_BY_TYPE[p.type]).map((p) => ({ id: p.id, type: p.type, ref: p.ref, params: p.params }));
  const pinNet = (pid: string, pin: string) => conv.partPins[pid]?.[pin] ?? null;
  // first hole of each signal row / terminal role
  const sigHole = new Map<string, string>();
  for (const h of board.holes) {
    const s = board.groups[h.group]?.signal;
    if (s && !sigHole.has(s)) sigHole.set(s, h.id);
  }
  for (const t of terminalsOf(board)) if (!sigHole.has(t.role)) sigHole.set(t.role, t.id);
  return {
    kind: 'bench',
    doc: conv.doc,
    bench,
    conv,
    parts,
    pinNet,
    netOfSignal: (sig) => {
      if (sig === 'GROUND' || sig === '0' || sig === 'GND') return '0';
      const h = sigHole.get(sig);
      return h ? conv.netOf(h) : null;
    },
    netOfHole: (hole) => conv.netOf(hole),
    netPins: indexNetPins(parts, pinNet),
    issues: conv.issues.map((i) => ({ code: i.code, severity: i.severity, detail: i.detail, part: i.part, holes: i.holes })),
  };
}

/** resolve a pin reference of a part type: pin id, package pin number, chip pin name, or slot gate pin (k + name) */
export function resolvePin(type: string, pin: string, slot?: number): string | null {
  const name = slot !== undefined ? `${slot}${pin}` : pin;
  const def = COMPONENT_BY_TYPE[type];
  if (!def) return null;
  if (type.startsWith('ic.')) {
    const chip = CHIP_BY_ID[type.slice(3)];
    if (/^\d+$/.test(name)) return name;
    const cp = chip?.pins.find((p) => p.name === name || `~${p.name}` === name);
    return cp ? String(cp.num) : null;
  }
  const pins = def.pins({});
  const byId = pins.find((p) => p.id === name);
  if (byId) return byId.id;
  const byName = pins.find((p) => p.name === name || (p.num !== undefined && String(p.num) === name));
  return byName ? byName.id : null;
}

/** number of gate slots (k = 1…n with pins kA/kY) of a gate/buffer package */
export function slotCount(type: string): number {
  if (!type.startsWith('ic.')) return 0;
  const chip = CHIP_BY_ID[type.slice(3)];
  if (!chip) return 0;
  let n = 0;
  for (const p of chip.pins) {
    const m = /^(\d)Y$/.exec(p.name);
    if (m) n = Math.max(n, Number(m[1]));
  }
  return n;
}
