// Timing diagram of a lab step: the expected waveforms from the lab sheet and, after a check, the same signals as the
// simulator observed them in the learner's circuit, aligned at the offset where they agree best. Levels are drawn per
// sample (`perPeriod` samples per clock period); mismatching samples are marked.
import { useMemo } from 'react';
import type { TimingSpec } from '../../lessons/schema';
import type { CheckOutcome } from '../../lessons/checks';
import type { Locale } from '../../i18n/i18n';
import { tr } from '../../i18n/i18n';

type Trace = NonNullable<CheckOutcome['trace']>;

/** offset (in samples) of the expected lanes that best matches the observed lanes, and the mismatches per lane */
export function alignTiming(spec: TimingSpec, trace: Trace): { off: number; bad: Record<string, number> } {
  const lanes = spec.lanes.map((l) => ({ l, obs: trace.lanes.find((o) => o.name === l.name)?.v })).filter((x): x is { l: TimingSpec['lanes'][number]; obs: Array<0 | 1 | null> } => !!x.obs);
  const cycle = spec.lanes.reduce((m, l) => Math.max(m, l.expect.length), 1);
  let best = { off: 0, n: Infinity };
  for (let off = 0; off < cycle; off++) {
    let n = 0;
    for (const { l, obs } of lanes) obs.forEach((v, k) => (n += v === l.expect[(off + k) % l.expect.length] ? 0 : 1));
    if (n < best.n) best = { off, n };
  }
  const bad: Record<string, number> = {};
  for (const { l, obs } of lanes) bad[l.name] = obs.filter((v, k) => v !== l.expect[(best.off + k) % l.expect.length]).length;
  return { off: best.off, bad };
}

const LABEL_W = 40;
const LANE_H = 30;
const AMP = 16;

function stepPath(levels: Array<0 | 1 | null>, x0: number, dx: number, y0: number): string {
  let d = '';
  let prev: number | null = null;
  levels.forEach((v, k) => {
    const x = x0 + k * dx;
    const y = v === 1 ? y0 : v === 0 ? y0 + AMP : y0 + AMP / 2;
    if (prev === null) d += `M${x} ${y}`;
    else if (y !== prev) d += `V${y}`;
    d += `H${x + dx}`;
    prev = y;
  });
  return d;
}

export function TimingDiagram({ spec, trace, locale, testId }: { spec: TimingSpec; trace?: Trace; locale: Locale; testId?: string }) {
  const mk = locale === 'mk';
  const per = spec.perPeriod;
  const n = spec.periods * per;
  const fit = useMemo(() => (trace ? alignTiming(spec, trace) : null), [spec, trace]);
  const off = fit?.off ?? 0;
  const W = 360;
  const dx = (W - LABEL_W - 6) / n;
  const H = 20 + spec.lanes.length * LANE_H + 6;
  const obsOf = (name: string) => trace?.lanes.find((l) => l.name === name)?.v.slice(0, n);
  const badLanes = fit ? Object.entries(fit.bad).filter(([, k]) => k > 0).map(([name]) => name) : [];
  const exp = (l: TimingSpec['lanes'][number]) => Array.from({ length: n }, (_, k) => l.expect[(off + k) % l.expect.length] as 0 | 1);
  const describe = spec.lanes
    .map((l) => `${l.name}: ${exp(l).filter((_, k) => k % per === 0).join('')}${obsOf(l.name) ? ` / ${(obsOf(l.name) ?? []).filter((_, k) => k % per === 0).map((v) => (v === null ? 'X' : v)).join('')}` : ''}`)
    .join('; ');
  return (
    <figure className="timing" data-testid={testId ?? 'timing'} data-match={fit ? String(badLanes.length === 0) : undefined}>
      <figcaption>
        <strong>{spec.title ? tr(spec.title, locale) : mk ? 'Временски дијаграм' : 'Timing diagram'}</strong>
        <span className="timing-legend">
          <span className="sw exp" aria-hidden /> {mk ? 'очекувано (лист)' : 'expected (sheet)'}
          {trace ? (
            <>
              <span className="sw obs" aria-hidden /> {mk ? 'симулација на вашето коло' : 'your circuit, simulated'}
            </>
          ) : null}
        </span>
      </figcaption>
      <div className="timing-scroll">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${mk ? 'Временски дијаграм' : 'Timing diagram'} — ${describe}`}>
          {Array.from({ length: spec.periods }, (_, p) => {
            const x = LABEL_W + p * per * dx;
            return (
              <g key={p} className="tick">
                <line x1={x} x2={x} y1={14} y2={H - 4} />
                <text x={x + 1.5} y={10}>
                  {p + 1}
                </text>
              </g>
            );
          })}
          {spec.lanes.map((l, i) => {
            const y0 = 20 + i * LANE_H + 4;
            const obs = obsOf(l.name);
            const e = exp(l);
            return (
              <g key={l.name} className={`lane${badLanes.includes(l.name) ? ' bad' : ''}`} data-lane={l.name}>
                <text className="name" x={2} y={y0 + 12}>
                  {l.name}
                  {l.note ? <title>{tr(l.note, locale)}</title> : null}
                </text>
                {obs
                  ? obs.map((v, k) =>
                      v !== e[k] ? <rect key={k} className="miss" x={LABEL_W + k * dx} y={y0 - 2} width={dx} height={AMP + 4} /> : null,
                    )
                  : null}
                <path className="exp" d={stepPath(e, LABEL_W, dx, y0)} />
                {obs ? <path className="obs" d={stepPath(obs, LABEL_W, dx, y0)} /> : null}
              </g>
            );
          })}
        </svg>
      </div>
      {spec.lanes.some((l) => l.note) ? (
        <p className="timing-notes small muted">
          {spec.lanes
            .filter((l) => l.note)
            .map((l) => `${l.name}: ${tr(l.note, locale)}`)
            .join(' · ')}
        </p>
      ) : null}
      {fit ? (
        <p className={`small ${badLanes.length ? 'err' : 'ok-text'}`} role="status">
          {badLanes.length
            ? mk
              ? `Не се совпаѓаат: ${badLanes.join(', ')}.`
              : `Not matching: ${badLanes.join(', ')}.`
            : mk
              ? `Сите ${spec.lanes.length} сигнали се совпаѓаат со листот.`
              : `All ${spec.lanes.length} signals match the sheet.`}
        </p>
      ) : (
        <p className="small muted">{mk ? '„Провери“ ги снима сигналите од вашето коло и ги црта врз очекуваните.' : '“Check” records the signals of your circuit and draws them over the expected ones.'}</p>
      )}
    </figure>
  );
}
