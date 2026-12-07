// Resolve the visual targets of the current lesson step (and of the last check's outcomes) to schematic points,
// board holes and instrument controls, using the role bindings of the learner's attempt.
import type { CircuitDoc, Pt } from '../../circuit/doc';
import { pinPositions } from '../../circuit/netlist';
import type { BenchDoc } from '../../bench/benchdoc';
import { terminalsOf } from '../../bench/benchdoc';
import { BOARDS } from '../../bench/boards';
import { resolvePin } from '../../lessons/attempt';
import type { Target } from '../../lessons/schema';
import type { LessonUI } from '../store';

function currentTargets(L: LessonUI): Target[] {
  const st = L.ex.steps[L.view];
  const out: Target[] = [...(st?.targets ?? [])];
  if (L.last && L.last.step.id === st?.id) {
    for (const o of L.last.outcomes) if (!o.ok) out.push(...o.targets);
    for (const r of L.last.regressions) out.push(...r.outcome.targets);
  }
  return out;
}

function bound(L: LessonUI, role: string): string | undefined {
  return L.last?.binding[role] ?? L.progress.roles[role];
}

export function lessonTargets2d(doc: CircuitDoc, L: LessonUI): Pt[] {
  const pts: Pt[] = [];
  for (const tg of currentTargets(L)) {
    if ('role' in tg) {
      const part = doc.parts.find((p) => p.id === bound(L, tg.role));
      if (!part) continue;
      if (tg.pin) {
        const k = tg.slot ? Number(bound(L, tg.slot)) : undefined;
        const pid = resolvePin(part.type, tg.pin, Number.isFinite(k) ? k : undefined) ?? tg.pin;
        const q = pinPositions(part).find((x) => x.def.id === pid);
        if (q) pts.push(q.at);
      } else pts.push({ x: part.x, y: part.y });
    } else if ('signal' in tg) {
      for (const l of doc.labels) if (l.name === tg.signal) pts.push(l.at);
    }
  }
  return pts;
}

export function lessonTargetsBench(bench: BenchDoc, L: LessonUI): { holes: string[]; controls: string[] } {
  const holes: string[] = [];
  const controls: string[] = [];
  const board = BOARDS[bench.board];
  for (const tg of currentTargets(L)) {
    if ('hole' in tg) holes.push(tg.hole);
    else if ('control' in tg) controls.push(tg.control);
    else if ('signal' in tg) {
      const term = terminalsOf(board).find((x) => x.role === tg.signal || x.id === tg.signal);
      if (term) holes.push(term.id);
      else {
        const g = Object.values(board.groups).find((x) => x.signal === tg.signal);
        if (g) {
          const h = board.holes.find((x) => x.group === g.id);
          if (h) holes.push(h.id);
        }
      }
    } else if ('role' in tg) {
      const part = bench.parts.find((p) => p.id === bound(L, tg.role));
      if (!part) continue;
      if (tg.pin) {
        const k = tg.slot ? Number(bound(L, tg.slot)) : undefined;
        const pid = resolvePin(part.type, tg.pin, Number.isFinite(k) ? k : undefined) ?? tg.pin;
        if (part.pins[pid]) holes.push(part.pins[pid]);
      } else holes.push(...Object.values(part.pins));
    }
  }
  return { holes, controls };
}
