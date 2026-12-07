// Target (reference) vs attempt (learner) circuit comparison by electrical connectivity.
// Equivalent wiring is accepted regardless of geometry, wire colours, hole rows or net names:
// - parts are matched by type (and, optionally, value);
// - two-terminal non-polar parts may be inserted either way round;
// - gates of the same type are interchangeable (any gate of any package of that type), and the inputs of
//   one gate are interchangeable; the package supply pins form a separate unit;
// - unconnected target pins are "don't care".
// The result names the missing connections (a target node split in the attempt) and unexpected ones
// (two target nodes merged — e.g. a short), with the pins involved.
import { CircuitDoc, ParamValue } from './doc';
import { CHIP_BY_ID } from '../catalog/chips';
import { buildNetlist } from './netlist';

export interface SidePart {
  id: string;
  type: string;
  ref: string;
  params: Record<string, ParamValue>;
}

export interface Side {
  parts: SidePart[];
  /** part id → pin id → net name; '0' is ground on both sides */
  pinNet: Record<string, Record<string, string>>;
}

export interface CompareOptions {
  /** target net name → attempt net name that must correspond (e.g. VCC → +5V) */
  netAlias?: Record<string, string>;
  /** match parts also by their primary value (R, C, L, V, model) */
  matchValues?: boolean;
  /** part types to ignore on both sides (e.g. instruments) */
  ignoreTypes?: (type: string) => boolean;
  /** search budget (node expansions) */
  budget?: number;
}

export interface PinKey {
  part: string;
  ref: string;
  pin: string;
}

export interface CompareResult {
  equivalent: boolean;
  /** target unit → attempt unit */
  mapping: Record<string, string>;
  missingParts: string[];
  extraParts: string[];
  /** target node whose pins are split across several attempt nodes */
  missing: Array<{ targetNet: string; groups: PinKey[][] }>;
  /** attempt node joining pins of several target nodes */
  merged: Array<{ attemptNet: string; targetNets: string[]; pins: PinKey[] }>;
  cost: number;
  exhaustive: boolean;
}

/** a matchable unit: a whole part, one gate of a gate package, or a package's supply pins */
interface Unit {
  key: string;
  part: string;
  ref: string;
  cls: string;
  /** canonical pin id → net */
  pins: Record<string, string>;
  /** alternative pin permutations: canonical pin → canonical pin of the other unit */
  variants: Array<Record<string, string>>;
}

const SYMMETRIC2 = new Set(['resistor', 'capacitor', 'inductor', 'switch', 'pushbutton', 'switch.timed']);

function permutations<T>(xs: T[]): T[][] {
  if (xs.length <= 1) return [xs.slice()];
  const out: T[][] = [];
  xs.forEach((x, i) => {
    for (const p of permutations([...xs.slice(0, i), ...xs.slice(i + 1)])) out.push([x, ...p]);
  });
  return out;
}

function primaryValue(p: SidePart): string {
  for (const k of ['R', 'C', 'L', 'V', 'I', 'model']) if (p.params[k] !== undefined) return `${k}=${String(p.params[k])}`;
  return '';
}

function unitsOf(side: Side, opts: CompareOptions, singletons: Set<string>): Unit[] {
  const units: Unit[] = [];
  for (const p of side.parts) {
    if (opts.ignoreTypes?.(p.type)) continue;
    const pn = side.pinNet[p.id] ?? {};
    const value = opts.matchValues ? `|${primaryValue(p)}` : '';
    const chip = p.type.startsWith('ic.') ? CHIP_BY_ID[p.type.slice(3)] : undefined;
    if (chip && (chip.kind === 'gates' || chip.kind === 'buffer')) {
      // gates by numeric prefix ("1A 1B 1Y"), supply pins as their own unit
      const slots = new Map<string, { ins: string[]; outs: string[] }>();
      const power: Record<string, string> = {};
      for (const cp of chip.pins) {
        const id = String(cp.num);
        if (cp.role === 'vcc' || cp.role === 'gnd') {
          if (pn[id]) power[cp.role] = pn[id];
          continue;
        }
        const m = /^(\d+)([A-Z]+)$/.exec(cp.name);
        if (!m) continue;
        const s = slots.get(m[1]) ?? { ins: [], outs: [] };
        if (cp.role === 'in') s.ins.push(id);
        else s.outs.push(id);
        slots.set(m[1], s);
      }
      units.push({ key: `${p.id}#pwr`, part: p.id, ref: p.ref, cls: `${p.type}#pwr`, pins: { vcc: power.vcc, gnd: power.gnd }, variants: [{ vcc: 'vcc', gnd: 'gnd' }] });
      for (const [k, s] of slots) {
        const pins: Record<string, string> = {};
        s.ins.forEach((id, i) => (pins[`in${i}`] = pn[id]));
        s.outs.forEach((id, i) => (pins[`out${i}`] = pn[id]));
        // skip an unused gate (all pins unconnected)
        if (Object.values(pins).every((n) => !n || singletons.has(n))) continue;
        const inNames = s.ins.map((_, i) => `in${i}`);
        // inputs of a logic gate are interchangeable; a buffer's enable and data inputs are not
        const variants = (chip.kind === 'gates' ? permutations(inNames) : [inNames]).map((perm) => {
          const v: Record<string, string> = {};
          inNames.forEach((nm, i) => (v[nm] = perm[i]));
          s.outs.forEach((_, i) => (v[`out${i}`] = `out${i}`));
          return v;
        });
        units.push({ key: `${p.id}#g${k}`, part: p.id, ref: `${p.ref}/${k}`, cls: `${p.type}#gate`, pins, variants });
      }
      continue;
    }
    const pins: Record<string, string> = { ...pn };
    const ids = Object.keys(pins);
    const ident: Record<string, string> = Object.fromEntries(ids.map((i) => [i, i]));
    const variants = [ident];
    if (SYMMETRIC2.has(p.type) && ids.length === 2) variants.push({ [ids[0]]: ids[1], [ids[1]]: ids[0] });
    if (p.type === 'pot') variants.push({ '1': '2', W: 'W', '2': '1' });
    units.push({ key: p.id, part: p.id, ref: p.ref, cls: p.type + value, pins, variants });
  }
  return units;
}

function singletonNets(side: Side): Set<string> {
  const count = new Map<string, number>();
  for (const pins of Object.values(side.pinNet)) for (const n of Object.values(pins)) count.set(n, (count.get(n) ?? 0) + 1);
  const out = new Set<string>();
  for (const [n, c] of count) if (c === 1 && n !== '0') out.add(n);
  return out;
}

export function compareCircuits(target: Side, attempt: Side, opts: CompareOptions = {}): CompareResult {
  const tSingle = singletonNets(target);
  const aSingle = singletonNets(attempt);
  const T = unitsOf(target, opts, tSingle);
  const A = unitsOf(attempt, opts, aSingle);
  const byClass = new Map<string, Unit[]>();
  for (const u of A) byClass.set(u.cls, [...(byClass.get(u.cls) ?? []), u]);
  // most constrained target units first
  T.sort((x, y) => (byClass.get(x.cls)?.length ?? 0) - (byClass.get(y.cls)?.length ?? 0) || x.key.localeCompare(y.key));
  const alias = opts.netAlias ?? {};
  const fixed = new Map<string, string>([['0', '0'], ...Object.entries(alias)]);

  // incremental cost: distinct attempt nets per target net + distinct target nets per attempt net
  const t2a = new Map<string, Map<string, number>>();
  const a2t = new Map<string, Map<string, number>>();
  let cost = 0;
  // cost of a key = (number of distinct partners − 1); returns the change caused by this update
  const bump = (m: Map<string, Map<string, number>>, k: string, v: string, d: number): number => {
    let inner = m.get(k);
    if (!inner) m.set(k, (inner = new Map()));
    const before = inner.size;
    const c = (inner.get(v) ?? 0) + d;
    if (c <= 0) inner.delete(v);
    else inner.set(v, c);
    return Math.max(0, inner.size - 1) - Math.max(0, before - 1);
  };
  const link = (tn: string, an: string, d: number) => {
    cost += bump(t2a, tn, an, d);
    cost += bump(a2t, an, tn, d);
  };
  // pin pairs added for a unit assignment (skip "don't care" target pins)
  const pairsFor = (tu: Unit, au: Unit, v: Record<string, string>): Array<[string, string]> => {
    const out: Array<[string, string]> = [];
    for (const [tp, tn] of Object.entries(tu.pins)) {
      if (!tn || tSingle.has(tn)) continue;
      const an = au.pins[v[tp] ?? tp] ?? `__open:${au.key}:${tp}`;
      out.push([tn, an]);
    }
    return out;
  };
  // fixed correspondences (ground, aliases) as pseudo pins
  for (const [tn, an] of fixed) link(tn, an, 1);

  const used = new Set<string>();
  const assign: Array<{ t: Unit; a: Unit | null; v: Record<string, string> | null }> = [];
  let best: { cost: number; assign: typeof assign } = { cost: Infinity, assign: [] };
  let expansions = 0;
  const budget = opts.budget ?? 200000;
  let exhaustive = true;
  const missingPenalty = (tu: Unit) => Object.values(tu.pins).filter((n) => n && !tSingle.has(n)).length;

  const rec = (k: number, extra: number): void => {
    if (cost + extra >= best.cost) return;
    if (++expansions > budget) {
      exhaustive = false;
      return;
    }
    if (k === T.length) {
      best = { cost: cost + extra, assign: assign.map((x) => ({ ...x })) };
      return;
    }
    const tu = T[k];
    const cands = (byClass.get(tu.cls) ?? []).filter((a) => !used.has(a.key));
    for (const au of cands) {
      for (const v of tu.variants) {
        const pairs = pairsFor(tu, au, v);
        for (const [tn, an] of pairs) link(tn, an, 1);
        used.add(au.key);
        assign.push({ t: tu, a: au, v });
        rec(k + 1, extra);
        assign.pop();
        used.delete(au.key);
        for (const [tn, an] of pairs) link(tn, an, -1);
        if (best.cost === 0) return;
      }
    }
    // leave this target unit unmatched (missing part)
    assign.push({ t: tu, a: null, v: null });
    rec(k + 1, extra + missingPenalty(tu) + 1);
    assign.pop();
  };
  rec(0, 0);

  // rebuild the best assignment's discrepancy report
  const mapping: Record<string, string> = {};
  const missingParts: string[] = [];
  const tNetPins = new Map<string, Map<string, PinKey[]>>();
  const aNetPins = new Map<string, Map<string, PinKey[]>>();
  const add = (m: Map<string, Map<string, PinKey[]>>, k: string, v: string, pk: PinKey) => {
    const inner = m.get(k) ?? new Map();
    inner.set(v, [...(inner.get(v) ?? []), pk]);
    m.set(k, inner);
  };
  for (const { t, a, v } of best.assign) {
    if (!a || !v) {
      missingParts.push(t.key);
      continue;
    }
    mapping[t.key] = a.key;
    for (const [tp, tn] of Object.entries(t.pins)) {
      if (!tn || tSingle.has(tn)) continue;
      const ap = v[tp] ?? tp;
      const an = a.pins[ap] ?? `(open ${a.ref}.${ap})`;
      const pk: PinKey = { part: a.part, ref: a.ref, pin: ap };
      add(tNetPins, tn, an, pk);
      add(aNetPins, an, tn, pk);
    }
  }
  const missing: CompareResult['missing'] = [];
  for (const [tn, groups] of tNetPins) {
    const g = [...groups.entries()];
    const fixedA = fixed.get(tn);
    if (g.length > 1 || (fixedA && g.length === 1 && g[0][0] !== fixedA)) missing.push({ targetNet: tn, groups: g.map(([, pks]) => pks) });
  }
  const merged: CompareResult['merged'] = [];
  for (const [an, tns] of aNetPins) {
    const names = [...tns.keys()];
    for (const [tn, fa] of fixed) if (fa === an && !names.includes(tn)) names.push(tn);
    if (names.length > 1) merged.push({ attemptNet: an, targetNets: names, pins: [...tns.values()].flat() });
  }
  const mappedA = new Set(Object.values(mapping).map((k) => k.split('#')[0]));
  const extraParts = attempt.parts.filter((p) => !opts.ignoreTypes?.(p.type) && !mappedA.has(p.id)).map((p) => p.id);
  return {
    equivalent: missingParts.length === 0 && missing.length === 0 && merged.length === 0,
    mapping,
    missingParts,
    extraParts,
    missing,
    merged,
    cost: best.cost,
    exhaustive,
  };
}

/** comparison side from a schematic document */
export function sideFromDoc(doc: CircuitDoc): Side {
  const nl = buildNetlist(doc);
  return { parts: doc.parts.map((p) => ({ id: p.id, type: p.type, ref: p.ref, params: p.params })), pinNet: nl.pinNet };
}
