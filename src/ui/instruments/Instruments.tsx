// Bench instrument panels. Original designs that follow the NI ELVISmx workflow (VPS, FGEN, DMM, oscilloscope,
// digital writer/reader) for the NI ELVIS II+ profile, and the classic E1 bench (dual supply, generator, scope,
// DMM). Every control writes the persisted bench document; every reading comes from the bench simulation.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore, isStale } from '../store';
import { t } from '../../i18n/i18n';
import * as B from '../bench/benchEdit';
import { benchToCircuit, BenchConversion, BenchDoc } from '../../bench/benchdoc';
import { BOARDS } from '../../bench/boards';
import type { AnalysisResult, TranRes } from '../../sim/run';
import { formatEng, formatEngExact, parseEng } from '../../core/units';
import { crossings, mean, periodic, rms, vpp } from '../../measure/waveform';
import { ledLevel, logicLevel, nodeV } from '../results';
import { lessonTargetsBench } from '../lessons/targets';
import { Rich } from '../Rich';

type Locale = 'mk' | 'en';

function useBench() {
  const project = useStore((s) => s.project);
  const run = useStore((s) => s.run);
  const bench = project?.bench ?? null;
  const conv = useMemo(() => (bench ? benchToCircuit(bench) : null), [bench]);
  const res = run.target === 'bench' && run.result?.ok ? run.result : null;
  return { bench, conv, res, stale: isStale({ run, project }) };
}

function useControlTargets(): Set<string> {
  const lesson = useStore((s) => s.lesson);
  const bench = useStore((s) => s.project?.bench);
  return useMemo(() => new Set(lesson && bench ? lessonTargetsBench(bench, lesson).controls : []), [lesson, bench]);
}

const set = (path: string, v: string | number | boolean) => useStore.getState().editBench((b) => B.setInstrument(b, path, v));

function Knob({ label, unit, value, min, max, onSet, id, hot }: { label: string; unit: string; value: number; min: number; max: number; onSet: (v: number) => void; id: string; hot?: boolean }) {
  // exact display, and no commit for an untouched field (see Num in the inspector)
  const shown = formatEngExact(value).replace(/\s/g, '');
  const [txt, setTxt] = useState(shown);
  const [bad, setBad] = useState<string | null>(null);
  useEffect(() => setTxt(shown), [shown]);
  const commit = () => {
    if (txt === shown) return setBad(null);
    const r = parseEng(txt, unit);
    if (!r.ok) return setBad('?');
    if (r.value < min || r.value > max) return setBad(`${formatEng(min, unit, 3)} … ${formatEng(max, unit, 3)}`);
    setBad(null);
    if (r.value !== value) onSet(r.value);
  };
  return (
    <div className={`knob${hot ? ' target-ctl' : ''}`}>
      <label htmlFor={id}>
        {label} <span className="unit">[{unit}]</span>
      </label>
      <input id={id} value={txt} aria-invalid={!!bad} onChange={(e) => setTxt(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} data-testid={id} />
      {bad ? (
        <span className="err small" role="alert">
          {bad}
        </span>
      ) : null}
    </div>
  );
}

function Toggle({ on, label, onClick, id, hot }: { on: boolean; label: string; onClick: () => void; id: string; hot?: boolean }) {
  return (
    <button className={`toggle${on ? ' on' : ''}${hot ? ' target-ctl' : ''}`} aria-pressed={on} onClick={onClick} data-testid={id}>
      <i aria-hidden /> {label}
    </button>
  );
}

// ───────────── oscilloscope ─────────────

interface Chan {
  name: string;
  net: string | null;
  ref: string | null;
  color: string;
  vdiv: number;
  cpl: 'DC' | 'AC' | 'GND';
  pos: number;
  on: boolean;
  note?: string;
}

function chanData(res: AnalysisResult | null, c: Chan): { t: Float64Array; y: Float64Array } | null {
  if (!res || !c.net) return null;
  if (res.kind === 'op') {
    const v = nodeV(res, c.net) ?? 0;
    const r = c.ref ? (nodeV(res, c.ref) ?? 0) : 0;
    return { t: new Float64Array([0, 1]), y: new Float64Array([v - r, v - r]) };
  }
  if (res.kind !== 'tran') return null;
  const a = c.net === '0' ? null : res.v[c.net];
  const b = c.ref && c.ref !== '0' ? res.v[c.ref] : null;
  if (c.net !== '0' && !a) return null;
  const y = new Float64Array(res.time.length);
  for (let i = 0; i < y.length; i++) y[i] = (a ? a[i] : 0) - (b ? b[i] : 0);
  return { t: res.time, y };
}

/** what the channel shows and triggers on: the signal after its input coupling */
function coupled(c: Chan, d: { t: Float64Array; y: Float64Array }, t0: number): Float64Array {
  if (c.cpl === 'GND') return new Float64Array(d.y.length);
  if (c.cpl === 'AC') {
    const m = mean(d.t, d.y, t0, d.t[d.t.length - 1]);
    return d.y.map((v) => v - m);
  }
  return d.y;
}

function ScopeScreen({ res, chans, tdiv, mode, trig, tlevel, slope, locale }: { res: AnalysisResult | null; chans: Chan[]; tdiv: number; mode: 'yt' | 'xy'; trig: 1 | 2; tlevel: number; slope: 'rise' | 'fall'; locale: Locale }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const W = 400;
  const H = 320;
  const from = res?.kind === 'tran' ? res.t0 : 0; // the observed part (the settling time before it is not a reading)
  const data = chans.map((c) => {
    const d = chanData(res, c);
    return d ? { t: d.t, y: coupled(c, d, from) } : null;
  });
  // display window: triggered sweep within the simulated data
  let tStart = 0;
  let triggered: 'yes' | 'no' | 'dc' = 'dc';
  if (res?.kind === 'tran') {
    const tr = res as TranRes;
    const t1 = tr.time[tr.time.length - 1];
    tStart = Math.max(tr.time[0], t1 - 10 * tdiv);
    const d = data[trig - 1];
    if (d) {
      const lo = Math.max(tr.time[0], t1 - 20 * tdiv);
      const cr = crossings(d.t, d.y, tlevel, Math.max(1e-6, vpp(d.y) * 0.02)).filter((c) => c.dir === (slope === 'rise' ? 1 : -1) && c.t >= lo && c.t <= t1 - 10 * tdiv);
      if (cr.length) {
        tStart = cr[cr.length - 1].t;
        triggered = 'yes';
      } else triggered = 'no';
    }
  }
  useEffect(() => {
    const c = cv.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = W * dpr;
    c.height = H * dpr;
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#0b1410';
    g.fillRect(0, 0, W, H);
    g.strokeStyle = '#1f3b2c';
    g.lineWidth = 1;
    for (let i = 0; i <= 10; i++) {
      g.beginPath();
      g.moveTo((i * W) / 10 + 0.5, 0);
      g.lineTo((i * W) / 10 + 0.5, H);
      g.stroke();
    }
    for (let i = 0; i <= 8; i++) {
      g.beginPath();
      g.moveTo(0, (i * H) / 8 + 0.5);
      g.lineTo(W, (i * H) / 8 + 0.5);
      g.stroke();
    }
    g.strokeStyle = '#2f5a43';
    g.beginPath();
    g.moveTo(W / 2 + 0.5, 0);
    g.lineTo(W / 2 + 0.5, H);
    g.moveTo(0, H / 2 + 0.5);
    g.lineTo(W, H / 2 + 0.5);
    g.stroke();
    const yOf = (c: Chan, v: number) => H / 2 - (v / c.vdiv + c.pos) * (H / 8);
    if (mode === 'xy') {
      const a = data[0];
      const b = data[1];
      if (a && b && res?.kind === 'tran') {
        const ya = a.y;
        const yb = b.y;
        g.strokeStyle = '#ffd54f';
        g.lineWidth = 1.5;
        g.beginPath();
        let first = true;
        for (let i = 0; i < ya.length; i++) {
          if (a.t[i] < (res as TranRes).t0) continue;
          const x = W / 2 + (ya[i] / chans[0].vdiv + chans[0].pos) * (W / 10);
          const y = H / 2 - (yb[i] / chans[1].vdiv + chans[1].pos) * (H / 8);
          if (first) g.moveTo(x, y);
          else g.lineTo(x, y);
          first = false;
        }
        g.stroke();
      }
    } else
      chans.forEach((c, k) => {
        const d = data[k];
        if (!c.on || !d) return;
        const y = d.y;
        g.strokeStyle = c.color;
        g.lineWidth = 1.6;
        g.beginPath();
        if (res?.kind === 'op' || d.t.length === 2) {
          g.moveTo(0, yOf(c, y[0]));
          g.lineTo(W, yOf(c, y[0]));
        } else {
          let first = true;
          const t1 = tStart + 10 * tdiv;
          for (let i = 0; i < d.t.length; i++) {
            const tt = d.t[i];
            if (tt < tStart || tt > t1) continue;
            const x = ((tt - tStart) / (10 * tdiv)) * W;
            const yy = Math.max(-4, Math.min(H + 4, yOf(c, y[i])));
            if (first) g.moveTo(x, yy);
            else g.lineTo(x, yy);
            first = false;
          }
        }
        g.stroke();
        // ground marker
        g.fillStyle = c.color;
        g.fillText(`${k + 1}▸`, 2, yOf(c, 0) + 4);
      });
  }, [res, chans, tdiv, mode, tStart, data]);
  const states: string[] = [];
  for (const [k, c] of chans.entries()) {
    if (!c.on) continue;
    const d = data[k];
    if (!c.net) states.push(`${c.name}: ${c.note ?? (locale === 'mk' ? 'не е поврзан' : 'not connected')}`);
    else if (!d) states.push(`${c.name}: ${locale === 'mk' ? 'нема податоци (стартувај)' : 'no data (run)'}`);
    else {
      let amp = 0;
      for (const v of d.y) amp = Math.max(amp, Math.abs(v));
      if (amp / c.vdiv > 4 + Math.abs(c.pos)) states.push(`${c.name}: ${locale === 'mk' ? 'надвор од екранот — зголемете V/div' : 'off screen — increase V/div'}`);
    }
  }
  if (res?.kind === 'op') states.push(locale === 'mk' ? 'Нема променлив извор: прикажан е константен напон (валиден резултат).' : 'No time-varying source: a constant voltage is shown (a valid result).');
  if (res?.kind === 'tran' && mode === 'yt' && res.time[res.time.length - 1] - from < 9.9 * tdiv) states.push(locale === 'mk' ? 'Временската скала е предолга за овој сигнал: прикажан е само дел. Намалете Време/div.' : 'The time base is too slow for this signal: only part of the screen is filled. Lower Time/div.');
  if (triggered === 'no') states.push(locale === 'mk' ? 'Нема окидање на избраното ниво — прикажано без синхронизација (Auto).' : 'No trigger at the selected level — shown untriggered (Auto).');
  return (
    <div className="scope-screen">
      <canvas ref={cv} role="img" aria-label={`${locale === 'mk' ? 'Осцилоскоп' : 'Oscilloscope'} ${states.join('. ')}`} data-testid="scope-canvas" />
      <div className="scope-states" aria-live="polite">
        {states.map((s, i) => (
          <div key={i}>{s}</div>
        ))}
      </div>
    </div>
  );
}

function Scope({ classic }: { classic: boolean }) {
  const { bench, conv, res, stale } = useBench();
  const locale = useStore((s) => s.locale) as Locale;
  const [frozen, setFrozen] = useState<AnalysisResult | null>(null);
  const hot = useControlTargets();
  if (!bench || !conv) return null;
  const sc = bench.instruments.scope;
  const src1 = sc.src1 ?? 'AI0';
  const src2 = sc.src2 ?? 'AI1';
  const chanNet = (src: string): { net: string | null; ref: string | null; note?: string } => {
    if (classic) {
      const net = conv.netOf(src === 'CH1' ? 'T:CH1' : 'T:CH2');
      return { net: isLoose(bench, conv, src === 'CH1' ? 'T:CH1' : 'T:CH2') ? null : net, ref: null };
    }
    if (src.startsWith('AI')) {
      const k = src.slice(2);
      const plus = netOfSignal(bench, conv, `AI${k}+`);
      const minus = netOfSignal(bench, conv, `AI${k}-`);
      const plusUsed = plus && signalUsed(bench, conv, `AI${k}+`);
      const minusUsed = minus && signalUsed(bench, conv, `AI${k}-`);
      return { net: plusUsed ? plus : null, ref: minusUsed ? minus : null, note: plusUsed ? undefined : locale === 'mk' ? `редот AI${k}+ не е поврзан` : `row AI${k}+ not connected` };
    }
    const cable = bench.cables.find((c) => c.to === src);
    const n = netOfSignal(bench, conv, `${src}+`);
    return { net: cable && n ? n : null, ref: null, note: cable ? undefined : locale === 'mk' ? `нема кабел до ${src}` : `no cable to ${src}` };
  };
  const c1 = chanNet(classic ? 'CH1' : src1);
  const c2 = chanNet(classic ? 'CH2' : src2);
  const chans: Chan[] = [
    { name: classic ? 'CH1' : `CH0 (${src1})`, ...c1, color: '#ffd54f', vdiv: sc.v1, cpl: sc.cpl1, pos: sc.pos1 ?? 0, on: sc.on1 ?? true },
    { name: classic ? 'CH2' : `CH1 (${src2})`, ...c2, color: '#4dd0e1', vdiv: sc.v2, cpl: sc.cpl2, pos: sc.pos2 ?? 0, on: sc.on2 ?? true },
  ];
  const shown = frozen ?? res;
  const meas = chans.map((c) => {
    const d = chanData(shown, c);
    if (!d || !c.on) return null;
    const t0 = shown?.kind === 'tran' ? (shown as TranRes).t0 : 0;
    let a = 0;
    while (a < d.t.length && d.t[a] < t0) a++;
    const tt = d.t.subarray(a);
    const yy = d.y.subarray(a);
    if (yy.length < 2) return { vpp: 0, rms: Math.abs(d.y[0]), avg: d.y[0], f: null as number | null };
    const p = periodic(tt, yy);
    return { vpp: vpp(yy), rms: rms(tt, yy, tt[0], tt[tt.length - 1]), avg: mean(tt, yy, tt[0], tt[tt.length - 1]), f: p?.freq ?? null };
  });
  const autoscale = () => {
    const f = bench.instruments.fgen.on ? bench.instruments.fgen.freq : (meas.find((m) => m?.f)?.f ?? null);
    const pick = (x: number) => {
      const steps = [1e-6, 2e-6, 5e-6, 1e-5, 2e-5, 5e-5, 1e-4, 2e-4, 5e-4, 1e-3, 2e-3, 5e-3, 1e-2, 2e-2, 5e-2, 0.1, 0.2, 0.5, 1];
      return steps.find((s) => s >= x) ?? 1;
    };
    const vstep = (v: number) => [0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10].find((s) => s >= v) ?? 10;
    useStore.getState().editBench((b) => {
      let nb = b;
      if (f) nb = B.setInstrument(nb, 'scope.tdiv', pick(2.5 / f / 10));
      const m1 = meas[0];
      const m2 = meas[1];
      if (m1) nb = B.setInstrument(nb, 'scope.v1', vstep(Math.max(m1.vpp, Math.abs(m1.avg) * 2) / 6));
      if (m2) nb = B.setInstrument(nb, 'scope.v2', vstep(Math.max(m2.vpp, Math.abs(m2.avg) * 2) / 6));
      nb = B.setInstrument(nb, 'scope.tlevel', m1 ? m1.avg : 0);
      return nb;
    });
  };
  const vOpts = [0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10];
  const tOpts = [1e-6, 2e-6, 5e-6, 1e-5, 2e-5, 5e-5, 1e-4, 2e-4, 5e-4, 1e-3, 2e-3, 5e-3, 1e-2, 2e-2, 5e-2, 0.1, 0.2, 0.5, 1];
  const srcOpts = ['AI0', 'AI1', 'AI2', 'AI3', 'AI4', 'AI5', 'AI6', 'AI7', 'BNC1', 'BNC2'];
  return (
    <div className={`inst scope${hot.has('scope') ? ' target-ctl' : ''}`} data-testid="inst-scope">
      <h4>
        {locale === 'mk' ? 'Осцилоскоп' : 'Oscilloscope'} {stale ? <span className="badge warn">{t('stale')}</span> : null}
        {frozen ? <span className="badge">STOP</span> : null}
      </h4>
      <ScopeScreen res={shown} chans={chans} tdiv={sc.tdiv} mode={sc.mode} trig={sc.trig ?? 1} tlevel={sc.tlevel ?? 0} slope={sc.slope ?? 'rise'} locale={locale} />
      <div className="scope-ctl">
        {chans.map((c, k) => (
          <fieldset key={k} className="chan" style={{ borderColor: c.color }}>
            <legend>
              <label>
                <input type="checkbox" checked={c.on} onChange={(e) => set(`scope.on${k + 1}`, e.target.checked)} data-testid={`scope-on${k + 1}`} /> {c.name}
              </label>
            </legend>
            {!classic ? (
              <select aria-label={`${c.name} source`} value={k === 0 ? src1 : src2} onChange={(e) => set(`scope.src${k + 1}`, e.target.value)} data-testid={`scope-src${k + 1}`}>
                {srcOpts.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            ) : null}
            <select aria-label={`${c.name} V/div`} value={c.vdiv} onChange={(e) => set(`scope.v${k + 1}`, Number(e.target.value))} data-testid={`scope-v${k + 1}`}>
              {vOpts.map((v) => (
                <option key={v} value={v}>
                  {formatEng(v, 'V', 2)}/div
                </option>
              ))}
            </select>
            <select aria-label={`${c.name} coupling`} value={c.cpl} onChange={(e) => set(`scope.cpl${k + 1}`, e.target.value)} data-testid={`scope-cpl${k + 1}`}>
              {['DC', 'AC', 'GND'].map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
            <input type="number" step={0.5} min={-4} max={4} value={c.pos} aria-label={`${c.name} position (div)`} onChange={(e) => set(`scope.pos${k + 1}`, Math.max(-4, Math.min(4, Number(e.target.value))))} />
            {meas[k] ? (
              <div className="meas small">
                Vpp {formatEng(meas[k]!.vpp, 'V', 3)} · RMS {formatEng(meas[k]!.rms, 'V', 3)} · {locale === 'mk' ? 'ср.' : 'mean'} {formatEng(meas[k]!.avg, 'V', 3)}
                {meas[k]!.f ? ` · f ${formatEng(meas[k]!.f!, 'Hz', 4)}` : ''}
              </div>
            ) : null}
          </fieldset>
        ))}
        <div className="row wrap">
          <label>
            {locale === 'mk' ? 'Време/div' : 'Time/div'}{' '}
            <select value={sc.tdiv} onChange={(e) => set('scope.tdiv', Number(e.target.value))} data-testid="scope-tdiv">
              {tOpts.map((v) => (
                <option key={v} value={v}>
                  {formatEng(v, 's', 2)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {locale === 'mk' ? 'Режим' : 'Mode'}{' '}
            <select value={sc.mode} onChange={(e) => set('scope.mode', e.target.value)} data-testid="scope-mode">
              <option value="yt">Y–T</option>
              <option value="xy">X–Y (CH1 → X)</option>
            </select>
          </label>
          <label>
            {locale === 'mk' ? 'Окидање' : 'Trigger'}{' '}
            <select value={sc.trig ?? 1} onChange={(e) => set('scope.trig', Number(e.target.value))}>
              <option value={1}>{chans[0].name}</option>
              <option value={2}>{chans[1].name}</option>
            </select>
            <select value={sc.slope ?? 'rise'} onChange={(e) => set('scope.slope', e.target.value)} aria-label="slope">
              <option value="rise">↗</option>
              <option value="fall">↘</option>
            </select>
          </label>
          <Knob id="scope-tlevel" label={locale === 'mk' ? 'Ниво' : 'Level'} unit="V" value={sc.tlevel ?? 0} min={-50} max={50} onSet={(v) => set('scope.tlevel', v)} />
          <button onClick={autoscale}>{locale === 'mk' ? 'Автоскала' : 'Autoscale'}</button>
          <button onClick={() => setFrozen(frozen ? null : res)} aria-pressed={!!frozen}>
            {frozen ? 'Run' : 'Stop'}
          </button>
        </div>
      </div>
    </div>
  );
}

function isLoose(bench: BenchDoc, conv: BenchConversion, term: string): boolean {
  return !bench.wires.some((w) => w.a === term || w.b === term) && !!conv;
}

function netOfSignal(bench: BenchDoc, conv: BenchConversion, sig: string): string | null {
  const board = BOARDS[bench.board];
  const h = board.holes.find((x) => board.groups[x.group]?.signal === sig);
  return h ? conv.netOf(h.id) : null;
}

/** is a board signal row used by anything (a wire end or a part lead in that row's net)? */
function signalUsed(bench: BenchDoc, conv: BenchConversion, sig: string): boolean {
  const net = netOfSignal(bench, conv, sig);
  if (!net) return false;
  return bench.wires.some((w) => conv.netOf(w.a) === net || conv.netOf(w.b) === net) || bench.parts.some((p) => Object.values(p.pins).some((h) => conv.netOf(h) === net));
}

// ───────────── DMM ─────────────

function Dmm() {
  const { bench, res, stale } = useBench();
  const locale = useStore((s) => s.locale) as Locale;
  const hot = useControlTargets();
  if (!bench) return null;
  const mode = bench.instruments.dmm.mode;
  const m = res && 'meters' in res ? res.meters['__dmm'] : undefined;
  const modes: Array<[string, string]> = [
    ['DCV', 'V⎓'],
    ['ACV', 'V~'],
    ['DCA', 'A⎓'],
    ['ACA', 'A~'],
    ['OHM', 'Ω'],
    ['DIODE', '⊳|'],
  ];
  const off = BOARDS[bench.board].builtIn && !bench.power.workstation;
  let text = '----';
  if (off) text = '';
  else if (m) {
    if (m.status === 'ok' && m.value !== null) text = formatEng(m.value, m.unit, 5);
    else if (m.status === 'OL') text = 'OL';
    else if (m.status === 'open') text = locale === 'mk' ? 'отворени сонди' : 'open leads';
    else if (m.status === 'powered') text = locale === 'mk' ? 'колото е под напон!' : 'circuit is powered!';
    else if (m.status === 'needs-tran') text = '~';
    else text = 'Err';
  }
  return (
    <div className={`inst dmm${hot.has('dmm') ? ' target-ctl' : ''}`} data-testid="inst-dmm">
      <h4>DMM {stale ? <span className="badge warn">{t('stale')}</span> : null}</h4>
      <div className={`lcdbig${off ? ' off' : ''}`} data-testid="dmm-reading" aria-live="polite">
        {text}
      </div>
      <div className="modes" role="radiogroup" aria-label={locale === 'mk' ? 'Режим на мултиметарот' : 'DMM mode'}>
        {modes.map(([k, l]) => (
          <button key={k} role="radio" aria-checked={mode === k} className={mode === k ? 'on' : ''} onClick={() => set('dmm.mode', k)} title={k} data-testid={`dmm-mode-${k}`}>
            {l}
          </button>
        ))}
      </div>
      <p className="muted small">
        <Rich
          text={
            off
              ? locale === 'mk'
                ? 'Работната станица е исклучена.'
                : 'The workstation is off.'
              : mode === 'DCA' || mode === 'ACA'
                ? locale === 'mk'
                  ? 'Струја: амперметарот (`A` и `COM`) се вметнува во серија во гранката.'
                  : 'Current: the ammeter (`A` and `COM`) goes in series with the branch.'
                : mode === 'OHM' || mode === 'DIODE'
                  ? locale === 'mk'
                    ? 'Отпор/диода: мерете на безнапонско коло (исклучете ги изворите).'
                    : 'Resistance/diode: measure a de-energised circuit (sources off).'
                  : locale === 'mk'
                    ? 'Напон: `VΩ` и `COM` паралелно на елементот; влезна отпорност 10 MΩ.'
                    : 'Voltage: `VΩ` and `COM` across the element; 10 MΩ input resistance.'
          }
        />
      </p>
    </div>
  );
}

// ───────────── NI ELVIS II+ ─────────────

/** LED0–7 of the board; they follow the real-time replay of a slow circuit (playT) on their own */
function UserLeds({ res }: { res: AnalysisResult | null }) {
  const playT = useStore((s) => s.playT);
  return (
    <div className="userleds" aria-label="LED0–LED7">
      {Array.from({ length: 8 }, (_, k) => {
        const l = ledLevel(res, `__led${k}`, playT);
        return (
          <span key={k} className={`uled${l ? ' lit' : ''}`} style={l ? { opacity: 0.4 + 0.6 * l } : undefined} title={`LED${k}`}>
            {k}
          </span>
        );
      })}
    </div>
  );
}

/** a digital input as read now; like the board's LEDs it follows the real-time replay of a slow circuit */
function DioIn({ res, net, used }: { res: AnalysisResult | null; net: string | null; used: boolean }) {
  const playT = useStore((s) => s.playT);
  const v = used ? logicLevel(nodeV(res, net, playT)) : null;
  return <span className={`bit ro${v === 1 ? ' on' : ''}`}>{used ? (v === null ? 'X' : v) : '–'}</span>;
}

function NiPanels() {
  const { bench, conv, res } = useBench();
  const locale = useStore((s) => s.locale) as Locale;
  const hot = useControlTargets();
  if (!bench || !conv) return null;
  const I = bench.instruments;
  const powered = bench.power.workstation && bench.power.board;
  const S = useStore.getState;
  return (
    <div className="instruments">
      <div className="inst power" data-testid="inst-power">
        <h4>NI ELVIS II+</h4>
        <Toggle id="pw-ws" on={bench.power.workstation} hot={hot.has('power.workstation')} label={t('workstation')} onClick={() => S().editBench((b) => B.setPower(b, { workstation: !b.power.workstation }))} />
        <Toggle id="pw-board" on={bench.power.board} hot={hot.has('power.board')} label={t('boardPower')} onClick={() => S().editBench((b) => B.setPower(b, { board: !b.power.board }))} />
        <p className="muted small"><Rich text={powered ? (locale === 'mk' ? '+5 V, ±15 V, VPS, FGEN и DIO се достапни на плочата.' : '+5 V, ±15 V, VPS, FGEN and DIO are available on the board.') : locale === 'mk' ? 'Плочата нема напојување.' : 'The board is unpowered.'} /></p>
        <UserLeds res={res} />
      </div>
      <div className={`inst vps${hot.has('vps') || hot.has('vps.on') || hot.has('vps.vpos') ? ' target-ctl' : ''}`} data-testid="inst-vps">
        <h4>VPS</h4>
        <Knob id="vps-vpos" hot={hot.has('vps.vpos')} label="SUPPLY+" unit="V" value={I.vps.vpos} min={0} max={12} onSet={(v) => set('vps.vpos', v)} />
        <Knob id="vps-vneg" label="SUPPLY−" unit="V" value={I.vps.vneg} min={-12} max={0} onSet={(v) => set('vps.vneg', v)} />
        <Toggle id="vps-on" on={I.vps.on} hot={hot.has('vps.on')} label={I.vps.on ? 'Run' : 'Stop'} onClick={() => set('vps.on', !I.vps.on)} />
      </div>
      <div className={`inst fgen${hot.has('fgen') ? ' target-ctl' : ''}`} data-testid="inst-fgen">
        <h4>FGEN</h4>
        <div className="modes" role="radiogroup" aria-label={locale === 'mk' ? 'Бранова форма' : 'Waveform'}>
          {(['sine', 'square', 'triangle'] as const).map((w) => (
            <button key={w} role="radio" aria-checked={I.fgen.shape === w} className={I.fgen.shape === w ? 'on' : ''} onClick={() => set('fgen.shape', w)} data-testid={`fgen-shape-${w}`} aria-label={w}>
              {w === 'sine' ? '∿' : w === 'square' ? '⊓' : '⋀'}
            </button>
          ))}
        </div>
        <Knob id="fgen-freq" label={locale === 'mk' ? 'Фреквенција' : 'Frequency'} unit="Hz" value={I.fgen.freq} min={0.2} max={5e6} onSet={(v) => set('fgen.freq', v)} />
        <Knob id="fgen-vpp" label={locale === 'mk' ? 'Амплитуда (Vpp)' : 'Amplitude (Vpp)'} unit="V" value={I.fgen.vpp} min={0} max={20} onSet={(v) => set('fgen.vpp', v)} />
        <Knob id="fgen-offset" label={locale === 'mk' ? 'DC поместување' : 'DC offset'} unit="V" value={I.fgen.offset} min={-5} max={5} onSet={(v) => set('fgen.offset', v)} />
        {I.fgen.shape === 'square' ? <Knob id="fgen-duty" label={locale === 'mk' ? 'Работен циклус' : 'Duty cycle'} unit="%" value={I.fgen.duty} min={1} max={99} onSet={(v) => set('fgen.duty', v)} /> : null}
        <label className="small">
          {locale === 'mk' ? 'Излез' : 'Output'}{' '}
          <select value={I.fgen.route} onChange={(e) => set('fgen.route', e.target.value)} data-testid="fgen-route">
            <option value="board">{locale === 'mk' ? 'Плоча (ред FGEN)' : 'Board (FGEN row)'}</option>
            <option value="bnc">FGEN BNC</option>
          </select>
        </label>
        <Toggle id="fgen-on" on={I.fgen.on} hot={hot.has('fgen.on')} label={I.fgen.on ? 'Run' : 'Stop'} onClick={() => set('fgen.on', !I.fgen.on)} />
        <p className="muted small"><Rich text={locale === 'mk' ? 'Амплитудата е од врв до врв (Vpp); излезна отпорност 50 Ω.' : 'Amplitude is peak-to-peak (Vpp); 50 Ω output impedance.'} /></p>
      </div>
      <Dmm />
      <Scope classic={false} />
      <div className="inst dio" data-testid="inst-dio">
        <h4>{locale === 'mk' ? 'Дигитален запишувач / читач' : 'Digital writer / reader'}</h4>
        <table className="diotab">
          <tbody>
            {Array.from({ length: 8 }, (_, k) => {
              const dir = I.dio.dir[k];
              return (
                <tr key={k}>
                  <th>DIO{k}</th>
                  <td>
                    <button className={`mini${dir === 'out' ? ' on' : ''}`} onClick={() => set(`dio.dir.${k}`, dir === 'out' ? 'in' : 'out')} aria-label={`DIO${k} ${dir}`} data-testid={`dio-dir-${k}`} data-dir={dir}>
                      {dir === 'out' ? (locale === 'mk' ? 'излез' : 'out') : locale === 'mk' ? 'влез' : 'in'}
                    </button>
                  </td>
                  <td>
                    {dir === 'out' ? (
                      <button className={`bit${I.dio.out[k] ? ' on' : ''}`} onClick={() => set(`dio.out.${k}`, I.dio.out[k] ? 0 : 1)} aria-pressed={!!I.dio.out[k]} data-testid={`dio-${k}`}>
                        {I.dio.out[k]}
                      </button>
                    ) : (
                      <DioIn res={res} net={netOfSignal(bench, conv, `DIO${k}`)} used={signalUsed(bench, conv, `DIO${k}`)} />
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="muted small"><Rich text={locale === 'mk' ? 'Излезите се 0/5 V (TTL) само кога плочата е напојувана.' : 'Outputs are 0/5 V (TTL) only while the board is powered.'} /></p>
      </div>
    </div>
  );
}

// ───────────── classic E1 bench ─────────────

function ClassicPanels() {
  const { bench } = useBench();
  const locale = useStore((s) => s.locale) as Locale;
  const hot = useControlTargets();
  if (!bench) return null;
  const I = bench.instruments;
  return (
    <div className="instruments">
      <div className="inst ps" data-testid="inst-ps">
        <h4>{locale === 'mk' ? 'Двојно напојување' : 'Dual supply'}</h4>
        <Knob id="ps-vpos" label="V+" unit="V" value={I.ps.vpos} min={0} max={30} onSet={(v) => set('ps.vpos', v)} />
        <Knob id="ps-vneg" label="V−" unit="V" value={I.ps.vneg} min={-30} max={0} onSet={(v) => set('ps.vneg', v)} />
        <Toggle id="ps-on" on={I.ps.on} hot={hot.has('ps.on')} label={I.ps.on ? t('on') : t('off')} onClick={() => set('ps.on', !I.ps.on)} />
        <p className="muted small">{locale === 'mk' ? 'COM, масата на генераторот и на осцилоскопот се поврзани преку шасијата.' : 'COM, the generator ground and the scope ground are tied through the chassis.'}</p>
      </div>
      <div className={`inst fgen${hot.has('fgen') ? ' target-ctl' : ''}`} data-testid="inst-fgen">
        <h4>{locale === 'mk' ? 'Генератор на функции' : 'Function generator'}</h4>
        <div className="modes" role="radiogroup">
          {(['sine', 'square', 'triangle'] as const).map((w) => (
            <button key={w} role="radio" aria-checked={I.fgen.shape === w} className={I.fgen.shape === w ? 'on' : ''} onClick={() => set('fgen.shape', w)} data-testid={`fgen-shape-${w}`} aria-label={w}>
              {w === 'sine' ? '∿' : w === 'square' ? '⊓' : '⋀'}
            </button>
          ))}
        </div>
        <Knob id="fgen-freq" label={locale === 'mk' ? 'Фреквенција' : 'Frequency'} unit="Hz" value={I.fgen.freq} min={0.1} max={2e6} onSet={(v) => set('fgen.freq', v)} />
        <Knob id="fgen-vpp" label="Vpp" unit="V" value={I.fgen.vpp} min={0} max={20} onSet={(v) => set('fgen.vpp', v)} />
        <Knob id="fgen-offset" label="Offset" unit="V" value={I.fgen.offset} min={-10} max={10} onSet={(v) => set('fgen.offset', v)} />
        {I.fgen.shape === 'square' ? <Knob id="fgen-duty" label="Duty" unit="%" value={I.fgen.duty} min={1} max={99} onSet={(v) => set('fgen.duty', v)} /> : null}
        <Toggle id="fgen-on" on={I.fgen.on} label={I.fgen.on ? t('on') : t('off')} onClick={() => set('fgen.on', !I.fgen.on)} />
      </div>
      <Dmm />
      <Scope classic />
    </div>
  );
}

export function BenchInstruments() {
  const bench = useStore((s) => s.project?.bench);
  const id = useStore((s) => s.project?.id);
  if (!bench) return null;
  // keyed by project: a stopped scope never keeps another project's trace
  return BOARDS[bench.board].builtIn ? <NiPanels key={id} /> : <ClassicPanels key={id} />;
}
