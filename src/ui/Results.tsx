// Bottom panel: plots (transient / sweep / Bode / phasors / logic timing), measurements, diagnosis (What / Why /
// Next) and the truth table of a logic schematic. All values come from the current analysis result.
import { useMemo, useState } from 'react';
import type { AnalysisResult, TranRes, AcRes, PhasorRes, DigitalRes, SweepRes, OpRes } from '../sim/run';
import { buildNetlist } from '../circuit/netlist';
import type { CircuitDoc } from '../circuit/doc';
import { formatEng } from '../core/units';
import { cabs, cargDeg, cdiv, Cx } from '../core/complex';
import { vpp, vmax, vmin, mean, rms, periodic } from '../measure/waveform';
import { useStore, isStale, openDiagnosis } from './store';
import { t, tr } from '../i18n/i18n';
import type { Locale } from '../i18n/i18n';
import { Plot, Series } from './plots/Plot';
import { diagnose, Finding } from '../diag/diagnose';
import { schematicTruthTable } from '../logic/digisim';
import { benchToCircuit } from '../bench/benchdoc';
import { COMPONENT_BY_TYPE } from '../catalog/components';
import { BenchInstruments } from './instruments/Instruments';
import { MeasList, Rich, Tex } from './Rich';

const PAL = ['#e6a700', '#00a3b4', '#d81b60', '#43a047', '#5e35b1', '#f4511e'];

function probeSeries(doc: CircuitDoc, res: TranRes | SweepRes, x: Float64Array, prev = false, locale: Locale = 'mk'): Series[] {
  const nl = buildNetlist(doc);
  const out: Series[] = [];
  const zero = new Float64Array(x.length);
  const sources = doc.probes.length
    ? doc.probes.map((p) => ({ name: p.name, net: nl.netAt(p.at), ref: p.ref ? nl.netAt(p.ref) : '0', color: p.color }))
    : doc.labels
        .filter((l) => !['GND', '0', 'gnd'].includes(l.name))
        .filter((l, i, a) => a.findIndex((m) => m.name === l.name) === i)
        .slice(0, 6)
        .map((l, i) => ({ name: l.name, net: l.name, ref: '0', color: PAL[i % PAL.length] }));
  for (const s of sources) {
    if (!s.net) continue;
    const a = s.net === '0' ? zero : res.v[s.net];
    const b = !s.ref || s.ref === '0' ? zero : res.v[s.ref];
    if (!a || !b) continue;
    const y = new Float64Array(x.length);
    for (let i = 0; i < y.length; i++) y[i] = a[i] - b[i];
    out.push({ id: `${prev ? 'prev_' : ''}${s.name}`, label: `${s.name}${prev ? (locale === 'mk' ? ' (претходно)' : ' (previous)') : ''}`, x, y, color: s.color, unit: 'V', dashed: prev });
  }
  return out;
}

function BodePlots({ doc, res }: { doc: CircuitDoc; res: AcRes }) {
  const locale = useStore((s) => s.locale);
  const out = doc.analysis.ac.output ?? Object.keys(res.re).find((n) => doc.labels.some((l) => l.name === n)) ?? Object.keys(res.re)[0];
  const inp = doc.analysis.ac.input;
  const [cursor, setCursor] = useState<number | null>(null);
  if (!out || !res.re[out]) return <p className="muted pad">{locale === 'mk' ? 'Изберете излезен јазол во поставките на анализата.' : 'Choose an output net in the analysis settings.'}</p>;
  const n = res.freq.length;
  const mag = new Float64Array(n);
  const ph = new Float64Array(n);
  let prev = 0;
  for (let i = 0; i < n; i++) {
    const vo: Cx = { re: res.re[out][i], im: res.im[out][i] };
    const vi: Cx = inp && res.re[inp] ? { re: res.re[inp][i], im: res.im[inp][i] } : { re: 1, im: 0 };
    const h = cdiv(vo, vi);
    mag[i] = 20 * Math.log10(Math.max(cabs(h), 1e-30));
    let p = cargDeg(h);
    if (i > 0) while (p - prev > 180) p -= 360;
    if (i > 0) while (p - prev < -180) p += 360;
    ph[i] = p;
    prev = p;
  }
  // −3 dB point relative to the first frequency
  const ref = mag[0];
  let f3: number | null = null;
  for (let i = 1; i < n; i++)
    if ((mag[i - 1] - ref + 3.0103) * (mag[i] - ref + 3.0103) <= 0) {
      const a = mag[i - 1] - ref + 3.0103;
      const b = mag[i] - ref + 3.0103;
      const k = a / (a - b);
      f3 = Math.pow(10, Math.log10(res.freq[i - 1]) + k * (Math.log10(res.freq[i]) - Math.log10(res.freq[i - 1])));
      break;
    }
  const label = `${out}${inp ? ` / ${inp}` : ''}`;
  return (
    <div className="bode">
      <Plot title={`|H| ${label} [dB]`} series={[{ id: 'mag', label: `|H| (${label})`, x: res.freq, y: mag, color: '#1e88e5', unit: 'dB' }]} xUnit="Hz" yUnit="dB" logX height={170} cursor={cursor} onCursor={setCursor} />
      <Plot title={`φ ${label} [°]`} series={[{ id: 'ph', label: `φ (${label})`, x: res.freq, y: ph, color: '#d81b60', unit: '°' }]} xUnit="Hz" yUnit="°" logX height={150} cursor={cursor} onCursor={setCursor} />
      <p className="muted small bode-note">
        <Rich text={locale === 'mk' ? 'Конвенција: H = V(излез)/V(влез), фаза во степени (позитивна = предничи).' : 'Convention: H = V(out)/V(in), phase in degrees (positive = leads).'} />
        {f3 ? (
          <span data-testid="bode-f3">
            {' '}
            <Rich text={`f(−3 dB) ≈ ${formatEng(f3, 'Hz', 4)}`} />
          </span>
        ) : null}
      </p>
    </div>
  );
}

export function PhasorDiagram({ doc, res }: { doc: CircuitDoc; res: PhasorRes }) {
  const locale = useStore((s) => s.locale);
  const rmsMode = doc.analysis.phasor.rms;
  const k = rmsMode ? 1 / Math.SQRT2 : 1;
  const nets = useMemo(() => {
    const names = new Set<string>();
    for (const l of doc.labels) if (res.v[l.name]) names.add(l.name);
    const nl = buildNetlist(doc);
    for (const p of doc.probes) {
      const n = nl.netAt(p.at);
      if (n && res.v[n]) names.add(n);
    }
    if (!names.size) Object.keys(res.v).slice(0, 6).forEach((n) => names.add(n));
    return [...names].filter((n) => n !== '0').slice(0, 8);
  }, [doc, res]);
  const currents = doc.parts
    .filter((p) => ['resistor', 'capacitor', 'inductor', 'vsrc', 'isrc'].includes(p.type))
    .map((p) => ({ ref: p.ref, i: res.i[p.id]?.['1'] ?? res.i[p.id]?.['+'] ?? res.i[p.id]?.to }))
    .filter((x): x is { ref: string; i: Cx } => !!x.i);
  const vmaxA = Math.max(1e-12, ...nets.map((n) => cabs(res.v[n])));
  const R = 90;
  return (
    <div className="phasor">
      <svg viewBox="-110 -110 220 220" width={240} height={240} role="img" aria-label={locale === 'mk' ? 'Фазорски дијаграм на напоните' : 'Voltage phasor diagram'}>
        <circle cx={0} cy={0} r={R} fill="none" stroke="var(--plotgrid)" />
        <line x1={-R - 10} y1={0} x2={R + 10} y2={0} stroke="var(--plotgrid)" />
        <line x1={0} y1={-R - 10} x2={0} y2={R + 10} stroke="var(--plotgrid)" />
        <text x={R + 6} y={-4} fontSize={9} fill="var(--muted)">
          Re
        </text>
        <text x={4} y={-R - 2} fontSize={9} fill="var(--muted)">
          Im
        </text>
        {nets.map((n, i) => {
          const v = res.v[n];
          const x = (v.re / vmaxA) * R;
          const y = (-v.im / vmaxA) * R;
          const c = PAL[i % PAL.length];
          return (
            <g key={n}>
              <line x1={0} y1={0} x2={x} y2={y} stroke={c} strokeWidth={2} markerEnd="url(#arrowI)" />
              <text x={x * 1.08} y={y * 1.08} fontSize={9} fill={c}>
                {n}
              </text>
            </g>
          );
        })}
      </svg>
      <table className="kv">
        <thead>
          <tr>
            <th>{locale === 'mk' ? 'Величина' : 'Quantity'}</th>
            <th>{rmsMode ? 'RMS' : locale === 'mk' ? 'Врвна' : 'Peak'}</th>
            <th>
              <Tex tex="\angle" plain="∠" />
            </th>
          </tr>
        </thead>
        <tbody>
          {nets.map((n) => (
            <tr key={n}>
              <th data-key={`V(${n})`}>
                <Rich text={`V(${n})`} />
              </th>
              <td>
                <Rich text={formatEng(cabs(res.v[n]) * k, 'V', 4)} />
              </td>
              <td>
                <Rich text={`${cargDeg(res.v[n]).toFixed(2)}°`} />
              </td>
            </tr>
          ))}
          {currents.map((c) => (
            <tr key={c.ref}>
              <th data-key={`I(${c.ref})`}>
                <Rich text={`I(${c.ref})`} />
              </th>
              <td>
                <Rich text={formatEng(cabs(c.i) * k, 'A', 4)} />
              </td>
              <td>
                <Rich text={`${cargDeg(c.i).toFixed(2)}°`} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted small">
        <Rich text={`f = ${formatEng(res.freq, 'Hz', 4)}. `} />
        <Rich text={locale === 'mk' ? 'Референца: синусна функција (фаза 0° = sin ωt). Струјата е во изводот 1 / + на елементот.' : 'Reference: sine (0° = sin ωt). Current flows into pin 1 / + of the element.'} />
      </p>
    </div>
  );
}

function LogicTraces({ res, doc }: { res: DigitalRes; doc: CircuitDoc }) {
  const locale = useStore((s) => s.locale);
  const lanes: Array<{ name: string; net: string }> = [];
  for (const p of doc.parts.filter((q) => q.type === 'logic.in' || q.type === 'logic.clock')) {
    const net = res.pinNet[p.id]?.Y;
    if (net) lanes.push({ name: String(p.params.name ?? p.ref), net });
  }
  for (const p of res.probes) lanes.push({ name: p.name, net: p.net });
  const W = 700;
  const lh = 26;
  const tEnd = Math.max(1, res.tEnd);
  const X = (tp: number) => 90 + (tp / tEnd) * (W - 100);
  return (
    <div className="logic-traces">
      <svg viewBox={`0 0 ${W} ${lanes.length * lh + 24}`} width="100%" role="img" aria-label={locale === 'mk' ? 'Временски дијаграм на логичките сигнали' : 'Logic timing diagram'}>
        {lanes.map((l, i) => {
          const tr0 = res.traces[l.net] ?? [];
          const y0 = i * lh + 6;
          let d = '';
          let lastX = 90;
          let lastY = y0 + 16;
          tr0.forEach(([tp, v], k) => {
            const x = X(tp);
            const y = v === 1 ? y0 + 2 : v === 0 ? y0 + 16 : y0 + 9;
            if (k === 0) d += `M${x} ${y}`;
            else d += `H${x}V${y}`;
            lastX = x;
            lastY = y;
          });
          d += `H${W - 10}`;
          void lastX;
          void lastY;
          return (
            <g key={l.name + i}>
              <text x={4} y={y0 + 13} fontSize={11} fill="var(--ink)">
                {l.name}
              </text>
              <path d={d} fill="none" stroke={i % 2 ? '#00a3b4' : '#e6a700'} strokeWidth={1.8} />
            </g>
          );
        })}
        <text x={90} y={lanes.length * lh + 20} fontSize={10} fill="var(--muted)">
          0
        </text>
        <text x={W - 10} y={lanes.length * lh + 20} fontSize={10} fill="var(--muted)" textAnchor="end">
          {formatEng(res.tEnd * 1e-12, 's', 3)}
        </text>
      </svg>
      {res.contention.length ? <p className="err">{locale === 'mk' ? 'Судир на излези на: ' : 'Output contention on: '}{res.contention.join(', ')}</p> : null}
      {res.oscillating ? <p className="err">{locale === 'mk' ? 'Колото осцилира (нема стабилна состојба).' : 'The circuit oscillates (no stable state).'}</p> : null}
    </div>
  );
}

function OpTable({ res }: { res: OpRes }) {
  const locale = useStore((s) => s.locale);
  const project = useStore((s) => s.project);
  const nets = Object.entries(res.v).filter(([n]) => !n.startsWith('__') && !n.includes('#'));
  return (
    <div className="optable">
      <table className="kv">
        <thead>
          <tr>
            <th>{locale === 'mk' ? 'Јазол' : 'Net'}</th>
            <th>{locale === 'mk' ? 'Напон (во однос на маса)' : 'Voltage (to ground)'}</th>
          </tr>
        </thead>
        <tbody>
          {nets.slice(0, 60).map(([n, v]) => (
            <tr key={n}>
              <th data-key={n}>{n}</th>
              <td>
                <Rich text={formatEng(v, 'V', 5)} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <table className="kv">
        <thead>
          <tr>
            <th>{locale === 'mk' ? 'Елемент' : 'Element'}</th>
            <th>{locale === 'mk' ? 'Струја (во извод 1/+)' : 'Current (into pin 1/+)'}</th>
            <th>
              <Tex tex="P" />
            </th>
          </tr>
        </thead>
        <tbody>
          {(project?.doc.parts ?? [])
            .filter((p) => res.i[p.id])
            .slice(0, 60)
            .map((p) => {
              const pins = Object.keys(res.i[p.id]);
              const i = res.i[p.id][pins[0]];
              return (
                <tr key={p.id}>
                  <th>
                    {p.ref}.{pins[0]}
                  </th>
                  <td>
                    <Rich text={formatEng(i, 'A', 4)} />
                  </td>
                  <td>{res.power[p.id] !== undefined ? <Rich text={formatEng(res.power[p.id], 'W', 3)} /> : ''}</td>
                </tr>
              );
            })}
        </tbody>
      </table>
    </div>
  );
}

function PlotsTab() {
  const project = useStore((s) => s.project)!;
  const run = useStore((s) => s.run);
  const cursorT = useStore((s) => s.cursorT);
  const sel = useStore((s) => s.sel);
  const locale = useStore((s) => s.locale);
  const [compare, setCompare] = useState(true);
  const res = run.target === '2d' ? run.result : null;
  const doc = project.doc;
  if (!res) return <p className="muted pad">{t('noResult')}. {locale === 'mk' ? 'Притиснете „Симулирај“ (F5).' : 'Press “Run” (F5).'}</p>;
  if (!res.ok)
    // the reason is explained in “Дијагноза” (the solver's code stays out of the result view)
    return (
      <p className="err pad" data-testid="plots-failed">
        {t('simFailed')}: {t('failedSeeDiag')}.{' '}
        <button className="mini" onClick={() => openDiagnosis()}>
          {t('openDiag')}
        </button>
      </p>
    );
  if (res.kind === 'tran') {
    const series = probeSeries(doc, res, res.time);
    const prev = compare && run.previous && run.previous.kind === 'tran' && run.previous.ok ? probeSeries(doc, run.previous, run.previous.time, true, locale) : [];
    // conduction intervals of a selected diode
    const bands: Array<{ x0: number; x1: number; color: string }> = [];
    const pid = sel.parts[0];
    const st = pid ? res.states[pid] : undefined;
    if (st) {
      let start: number | null = null;
      for (let i = 0; i < st.length; i++) {
        const on = st[i] === 'forward' || st[i] === 'breakdown' || st[i] === 'saturation' || st[i] === 'sat+' || st[i] === 'sat-';
        if (on && start === null) start = res.time[i];
        if ((!on || i === st.length - 1) && start !== null) {
          bands.push({ x0: start, x1: res.time[i], color: 'rgba(255,193,7,0.18)' });
          start = null;
        }
      }
    }
    return (
      <div>
        <Plot
          series={[...series, ...prev]}
          xUnit="s"
          yUnit="V"
          height={210}
          cursor={cursorT}
          onCursor={(x) => useStore.getState().setCursorT(x)}
          bands={bands}
          emptyText={locale === 'mk' ? 'Додадете сонда (алатка „Сонда“, P) на јазол за да ја видите брановата форма.' : 'Add a probe (Probe tool, P) on a net to see its waveform.'}
        />
        <div className="plot-tools">
          {run.previous ? (
            <label>
              <input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} /> {locale === 'mk' ? 'Спореди со претходната симулација (испрекинато)' : 'Compare with the previous run (dashed)'}
            </label>
          ) : null}
          {bands.length ? <span className="muted small">{locale === 'mk' ? 'Жолто: интервали кога избраниот елемент проводи.' : 'Yellow: intervals where the selected element conducts.'}</span> : null}
          <span className="muted small">{locale === 'mk' ? 'Повлечете по графикот за време; шемата ги покажува вредностите во тој миг.' : 'Drag along the plot to pick a time; the schematic shows values at that instant.'}</span>
        </div>
      </div>
    );
  }
  if (res.kind === 'dcsweep') {
    const series = probeSeries(doc, res, res.x);
    return <Plot series={series} xUnit={res.param.unit} yUnit="V" height={220} emptyText={locale === 'mk' ? 'Додадете сонда за да се прикаже кривата.' : 'Add a probe to show the curve.'} />;
  }
  if (res.kind === 'ac') return <BodePlots doc={doc} res={res} />;
  if (res.kind === 'phasor') return <PhasorDiagram doc={doc} res={res} />;
  if (res.kind === 'digital') return <LogicTraces res={res} doc={doc} />;
  return <OpTable res={res} />;
}

function waveStats(t0: number, t1: number, t: Float64Array, y: Float64Array) {
  const n = t.length;
  let a = 0;
  while (a < n && t[a] < t0) a++;
  const tt = t.subarray(a);
  const yy = y.subarray(a);
  const p = periodic(tt, yy);
  return { vpp: vpp(yy), vmax: vmax(yy), vmin: vmin(yy), avg: mean(tt, yy, tt[0], t1), rms: rms(tt, yy, tt[0], t1), freq: p?.freq ?? null, duty: p ? p.duty : null };
}

function MeasTab() {
  const project = useStore((s) => s.project)!;
  const run = useStore((s) => s.run);
  const view = useStore((s) => s.view);
  const locale = useStore((s) => s.locale);
  const res = run.result;
  if (!res || !res.ok) return <p className="muted pad">{t('noResult')}</p>;
  const rows: Array<[string, string, string]> = [];
  const meters = 'meters' in res ? res.meters : {};
  const doc = view === '2d' ? project.doc : null;
  for (const [pid, m] of Object.entries(meters)) {
    const ref = doc?.parts.find((p) => p.id === pid)?.ref ?? pid.replace(/^__/, '').toUpperCase();
    rows.push([`${ref} (${m.mode})`, m.value !== null ? formatEng(m.value, m.unit, 5) : m.status, locale === 'mk' ? 'читање на инструмент' : 'instrument reading']);
  }
  if (res.kind === 'tran' && doc) {
    for (const s of probeSeries(doc, res, res.time)) {
      const st = waveStats(res.t0, res.time[res.time.length - 1], res.time, s.y as Float64Array);
      rows.push([s.label, `Vpp ${formatEng(st.vpp, 'V', 4)} · max ${formatEng(st.vmax, 'V', 4)} · min ${formatEng(st.vmin, 'V', 4)} · avg ${formatEng(st.avg, 'V', 4)} · RMS ${formatEng(st.rms, 'V', 4)}${st.freq ? ` · f ${formatEng(st.freq, 'Hz', 4)}` : ''}${st.duty !== null && Number.isFinite(st.duty) ? ` · D ${(st.duty * 100).toFixed(1)} %` : ''}`, locale === 'mk' ? 'пресметано од симулацијата' : 'computed from the simulation']);
    }
  }
  if (res.kind === 'op' && doc) for (const l of doc.labels) if (res.v[l.name] !== undefined) rows.push([`V(${l.name})`, formatEng(res.v[l.name], 'V', 5), locale === 'mk' ? 'резултат од моделот' : 'model result']);
  return (
    <div className="pad">
      {rows.length ? (
        <table className="kv wide">
          <thead>
            <tr>
              <th>{locale === 'mk' ? 'Мерење' : 'Measurement'}</th>
              <th>{locale === 'mk' ? 'Вредност' : 'Value'}</th>
              <th>{locale === 'mk' ? 'Вид' : 'Kind'}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <th data-key={r[0]}>
                  <Rich text={r[0]} />
                </th>
                <td>
                  <Rich text={r[1]} />
                </td>
                <td className="muted small">
                  <Rich text={r[2]} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="muted">{locale === 'mk' ? 'Нема мерни точки. Додадете инструмент или сонда.' : 'No measurement points. Add an instrument or a probe.'}</p>
      )}
      {res.kind === 'op' ? <OpTable res={res} /> : null}
    </div>
  );
}

export function FindingCard({ f }: { f: Finding }) {
  const locale = useStore((s) => s.locale);
  const cert = f.certainty === 'certain' ? t('certain') : f.certainty === 'computed' ? t('numeric') : t('possible');
  return (
    <article className={`finding ${f.severity}`} data-code={f.code}>
      <header>
        <span className={`sev ${f.severity}`}>{f.severity === 'error' ? '⛔' : f.severity === 'warning' ? '⚠' : f.severity === 'ok' ? '✓' : 'ℹ'}</span>
        <b>
          <Rich text={tr(f.what, locale)} />
        </b>
        <span className="cert">{cert}</span>
      </header>
      <p>
        <em>{t('why')}</em> <Rich text={tr(f.why, locale)} />
      </p>
      <p>
        <em>{t('nextAction')}</em> <Rich text={tr(f.next, locale)} />
      </p>
      {f.measurements.length ? (
        <p className="small">
          <MeasList items={f.measurements} />
        </p>
      ) : null}
      {f.source ? (
        <footer className="muted small">
          {f.source}
        </footer>
      ) : null}
    </article>
  );
}

export function useFindings(): Finding[] {
  const project = useStore((s) => s.project);
  const run = useStore((s) => s.run);
  const view = useStore((s) => s.view);
  return useMemo(() => {
    if (!project) return [];
    const stale = isStale({ run, project });
    try {
      if (view !== '2d' && project.bench) {
        const conv = benchToCircuit(project.bench);
        return diagnose({ doc: conv.doc, result: run.target === 'bench' ? run.result : null, stale, bench: { doc: project.bench, conv } });
      }
      return diagnose({ doc: project.doc, result: run.target === '2d' ? run.result : null, stale });
    } catch {
      return [];
    }
  }, [project, run, view]);
}

function DiagTab() {
  const findings = useFindings();
  const sorted = [...findings].sort((a, b) => b.priority - a.priority);
  const [all, setAll] = useState(false);
  const shown = all ? sorted : sorted.slice(0, 3);
  return (
    <div className="pad diag">
      {sorted.length === 0 ? <p className="muted">{t('noFindings')}</p> : shown.map((f, i) => <FindingCard key={i} f={f} />)}
      {sorted.length > 3 ? (
        <button className="mini" onClick={() => setAll(!all)}>
          {all ? '−' : `+${sorted.length - 3}`}
        </button>
      ) : null}
    </div>
  );
}

function TruthTab() {
  const doc = useStore((s) => s.project?.doc);
  const locale = useStore((s) => s.locale);
  const tt = useMemo(() => {
    if (!doc || !doc.parts.some((p) => p.type === 'logic.in')) return null;
    if (!doc.parts.every((p) => COMPONENT_BY_TYPE[p.type]?.digital || p.type === 'ground' || p.type === 'rail' || p.type === 'vdc')) return null;
    try {
      return schematicTruthTable(doc, 8);
    } catch {
      return null;
    }
  }, [doc]);
  if (!tt) return <p className="muted pad">{locale === 'mk' ? 'Табела на вистинитост се прави за логичка шема со „Логички влез“ и „Логичка сонда“.' : 'A truth table is built for a logic schematic with “Logic input” and “Logic probe” parts.'}</p>;
  return (
    <div className="pad">
      <table className="truth">
        <thead>
          <tr>
            {tt.inputs.map((n) => (
              <th key={n}>
                <Rich text={n} />
              </th>
            ))}
            {tt.outputs.map((n) => (
              <th key={n} className="out">
                <Rich text={n} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {tt.rows.map((r, i) => (
            <tr key={i}>
              {r.in.map((v, k) => (
                <td key={k}>{v}</td>
              ))}
              {r.out.map((v, k) => (
                <td key={`o${k}`} className="out">
                  {v}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {tt.truncated ? <p className="muted small">{locale === 'mk' ? 'Прикажани се првите 8 влеза.' : 'First 8 inputs shown.'}</p> : null}
    </div>
  );
}

export function Results() {
  const tab = useStore((s) => s.bottomTab);
  const view = useStore((s) => s.view);
  const locale = useStore((s) => s.locale);
  const S = useStore.getState;
  const findings = useFindings();
  const nErr = findings.filter((f) => f.severity === 'error' || f.severity === 'warning').length;
  const bench = view !== '2d';
  const tabs: Array<[typeof tab, string]> = bench
    ? [
        ['instr', t('instruments')],
        ['meas', t('measurements')],
        ['diag', `${t('diagnosis')}${nErr ? ` (${nErr})` : ''}`],
      ]
    : [
        ['plots', t('plots')],
        ['meas', t('measurements')],
        ['diag', `${t('diagnosis')}${nErr ? ` (${nErr})` : ''}`],
        ['truth', locale === 'mk' ? 'Табела на вистинитост' : 'Truth table'],
      ];
  const cur = tabs.some(([k]) => k === tab) ? tab : tabs[0][0];
  return (
    <section className="results" aria-label={t('results')}>
      <div className="tabs" role="tablist">
        {tabs.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={cur === k} className={cur === k ? 'on' : ''} onClick={() => S().set('bottomTab', k)} data-testid={`tab-${k}`}>
            {label}
          </button>
        ))}
      </div>
      <div className="tabbody" role="tabpanel">
        {cur === 'plots' ? <PlotsTab /> : cur === 'meas' ? <MeasTab /> : cur === 'diag' ? <DiagTab /> : cur === 'truth' ? <TruthTab /> : <BenchInstruments />}
      </div>
    </section>
  );
}

export type { AnalysisResult };
