// Real-time replay of a slow bench result: while the live bench run of a circuit with a slow clock (the window is at
// least 0.4 s long, e.g. counters at 3–5 Hz) is the current result, `playT` walks through the simulated window in real
// time and starts again at its end; the board, the 3D bench and the user LEDs show their state at `playT` instead of
// the window average. Any other result sets `playT` back to null.
import { useEffect } from 'react';
import { useStore } from '../store';
import type { AnalysisResult } from '../../sim/run';

const MIN_SPAN = 0.4;
const TICK_MS = 80;

/** the replayable span [t0, t1] of a result, or null */
export function replaySpan(res: AnalysisResult | null): [number, number] | null {
  if (!res || !res.ok || res.kind !== 'tran' || res.requested !== 'bench' || res.time.length < 2) return null;
  const t0 = res.t0;
  const t1 = res.time[res.time.length - 1];
  return t1 - t0 >= MIN_SPAN ? [t0, t1] : null;
}

export function useBenchPlayback(): void {
  const res = useStore((s) => s.run.result);
  const bench = useStore((s) => !!s.project?.bench);
  useEffect(() => {
    const S = useStore.getState;
    const span = bench ? replaySpan(res) : null;
    if (!span) {
      if (S().playT !== null) S().set('playT', null);
      return;
    }
    const [t0, t1] = span;
    const start = performance.now();
    const tick = () => S().set('playT', t0 + (((performance.now() - start) / 1000) % (t1 - t0)));
    tick();
    const id = window.setInterval(tick, TICK_MS);
    return () => window.clearInterval(id);
  }, [res, bench]);
}

/** a small read-out of the replay time, shown in the bench views */
export function PlayChip({ locale }: { locale: 'mk' | 'en' }) {
  const t = useStore((s) => s.playT);
  const res = useStore((s) => s.run.result);
  const span = replaySpan(res);
  if (t === null || !span) return null;
  const txt = `${(t - span[0]).toFixed(1).replace('.', locale === 'mk' ? ',' : '.')} / ${(span[1] - span[0]).toFixed(1).replace('.', locale === 'mk' ? ',' : '.')} s`;
  return (
    <span className="pill play" data-testid="play-chip" title={locale === 'mk' ? 'Симулацијата се прикажува во реално време и се повторува' : 'The simulation is replayed in real time, in a loop'}>
      <span className="play-dot" aria-hidden /> {locale === 'mk' ? 'во живо' : 'live'} {txt}
    </span>
  );
}
