// Canvas plot for waveforms, sweeps and frequency responses: engineering-unit axes (linear or log x), min/max
// decimation of dense traces, a draggable/keyboard cursor with per-series readouts, wheel zoom and reset.
import { useEffect, useMemo, useRef, useState } from 'react';
import { formatEng } from '../../core/units';
import { decimateMinMax, sampleAt } from '../../measure/waveform';
import { Rich } from '../Rich';

export interface Series {
  id: string;
  label: string;
  x: ArrayLike<number>;
  y: ArrayLike<number>;
  color: string;
  unit: string;
  dashed?: boolean;
  /** step-wise (digital) rendering */
  step?: boolean;
}

interface Props {
  series: Series[];
  xUnit: string;
  yUnit?: string;
  logX?: boolean;
  height?: number;
  cursor?: number | null;
  onCursor?: (x: number | null) => void;
  title?: string;
  /** fixed y range */
  yRange?: [number, number];
  xRange?: [number, number];
  /** shaded x-intervals (e.g. diode conduction) */
  bands?: Array<{ x0: number; x1: number; color: string; label?: string }>;
  emptyText?: string;
}

function niceStep(span: number, n: number): number {
  const raw = span / Math.max(1, n);
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const m = raw / p;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
}

export function ticks(lo: number, hi: number, n: number): number[] {
  if (!(hi > lo)) return [lo];
  const s = niceStep(hi - lo, n);
  const out: number[] = [];
  for (let v = Math.ceil(lo / s) * s; v <= hi + s * 1e-9; v += s) out.push(Math.abs(v) < s * 1e-9 ? 0 : v);
  return out;
}

function range(series: Series[], key: 'x' | 'y', x0?: number, x1?: number): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const s of series) {
    const a = s[key];
    for (let i = 0; i < a.length; i++) {
      if (key === 'y' && x0 !== undefined && x1 !== undefined) {
        const xv = s.x[i];
        if (xv < x0 || xv > x1) continue;
      }
      const v = a[i];
      if (!Number.isFinite(v)) continue;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
  }
  if (!Number.isFinite(lo)) return [0, 1];
  if (hi - lo < 1e-12) {
    const m = Math.max(Math.abs(lo) * 0.1, 1e-3);
    return [lo - m, hi + m];
  }
  return [lo, hi];
}

export function Plot({ series, xUnit, yUnit, logX, height = 200, cursor, onCursor, title, yRange, xRange, bands, emptyText }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const [w, setW] = useState(600);
  const [zoom, setZoom] = useState<[number, number] | null>(null);
  const dragging = useRef(false);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const full = useMemo<[number, number]>(() => xRange ?? range(series, 'x'), [series, xRange]);
  useEffect(() => setZoom(null), [full[0], full[1]]);
  const [xl, xh] = zoom ?? full;
  const [yl0, yh0] = useMemo(() => yRange ?? range(series, 'y', xl, xh), [series, yRange, xl, xh]);
  const pad = (yh0 - yl0) * 0.08;
  const yl = yRange ? yl0 : yl0 - pad;
  const yh = yRange ? yh0 : yh0 + pad;
  const L = 62;
  const R = 12;
  const T = title ? 20 : 8;
  const Bm = 26;
  const H = height;
  const pw = Math.max(10, w - L - R);
  const ph = Math.max(10, H - T - Bm);
  const lx = (v: number) => (logX ? Math.log10(Math.max(v, 1e-30)) : v);
  const X = (v: number) => L + ((lx(v) - lx(xl)) / (lx(xh) - lx(xl) || 1)) * pw;
  const Y = (v: number) => T + (1 - (v - yl) / (yh - yl || 1)) * ph;
  const invX = (px: number) => {
    const f = (px - L) / pw;
    const v = lx(xl) + f * (lx(xh) - lx(xl));
    return logX ? Math.pow(10, v) : v;
  };

  useEffect(() => {
    const c = cv.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(w * dpr);
    c.height = Math.round(H * dpr);
    const g = c.getContext('2d');
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, H);
    const css = getComputedStyle(c);
    const ink = css.getPropertyValue('--ink').trim() || '#222';
    const grid = css.getPropertyValue('--plotgrid').trim() || '#e5e7eb';
    const muted = css.getPropertyValue('--muted').trim() || '#666';
    g.font = '11px system-ui, sans-serif';
    // bands
    for (const b of bands ?? []) {
      g.fillStyle = b.color;
      const a = Math.max(L, X(b.x0));
      const z = Math.min(L + pw, X(b.x1));
      if (z > a) g.fillRect(a, T, z - a, ph);
    }
    // grid + ticks
    g.strokeStyle = grid;
    g.lineWidth = 1;
    g.fillStyle = muted;
    g.textAlign = 'right';
    g.textBaseline = 'middle';
    for (const v of ticks(yl, yh, Math.max(2, Math.floor(ph / 34)))) {
      const y = Math.round(Y(v)) + 0.5;
      g.beginPath();
      g.moveTo(L, y);
      g.lineTo(L + pw, y);
      g.stroke();
      g.fillText(formatEng(v, yUnit ?? '', 3), L - 4, y);
    }
    g.textAlign = 'center';
    g.textBaseline = 'top';
    // x labels stay inside the canvas (the last one used to be cut at the right edge of a narrow plot); decade
    // labels are placed first and an intermediate label is dropped where it would overlap; recorded for tests
    const cand: Array<{ text: string; x: number; major: boolean }> = [];
    if (logX) {
      for (let d = Math.floor(Math.log10(xl)); d <= Math.ceil(Math.log10(xh)); d++) {
        for (const m of [1, 2, 5]) {
          const v = m * Math.pow(10, d);
          if (v < xl || v > xh) continue;
          const x = Math.round(X(v)) + 0.5;
          g.strokeStyle = m === 1 ? grid : grid + '80';
          g.beginPath();
          g.moveTo(x, T);
          g.lineTo(x, T + ph);
          g.stroke();
          if (m === 1 || pw > 500) cand.push({ text: formatEng(v, xUnit, 2), x, major: m === 1 });
        }
      }
    } else
      for (const v of ticks(xl, xh, Math.max(2, Math.floor(pw / 80)))) {
        const x = Math.round(X(v)) + 0.5;
        g.beginPath();
        g.moveTo(x, T);
        g.lineTo(x, T + ph);
        g.stroke();
        cand.push({ text: formatEng(v, xUnit, 3), x, major: true });
      }
    const drawn: Array<{ text: string; left: number; right: number; cx: number }> = [];
    const place = (c: { text: string; x: number }) => {
      const tw = g.measureText(c.text).width;
      const cx = Math.min(Math.max(c.x, tw / 2 + 1), w - tw / 2 - 1);
      const left = cx - tw / 2;
      const right = cx + tw / 2;
      if (drawn.some((p) => left < p.right + 4 && right > p.left - 4)) return;
      drawn.push({ text: c.text, left, right, cx });
    };
    cand.filter((c) => c.major).forEach(place);
    cand.filter((c) => !c.major).forEach(place);
    drawn.sort((a, b) => a.cx - b.cx);
    for (const d of drawn) g.fillText(d.text, d.cx, T + ph + 4);
    c.dataset.xlabels = JSON.stringify(drawn.map((d) => ({ text: d.text, left: Math.round(d.left), right: Math.round(d.right) })));
    // zero line
    if (yl < 0 && yh > 0) {
      g.strokeStyle = muted;
      g.beginPath();
      g.moveTo(L, Math.round(Y(0)) + 0.5);
      g.lineTo(L + pw, Math.round(Y(0)) + 0.5);
      g.stroke();
    }
    g.strokeStyle = ink;
    g.strokeRect(L + 0.5, T + 0.5, pw, ph);
    // the title is typeset above the canvas (see .plot-title)
    // traces
    g.save();
    g.beginPath();
    g.rect(L, T, pw, ph);
    g.clip();
    for (const s of series) {
      if (!s.x.length) continue;
      let xs: ArrayLike<number> = s.x;
      let ys: ArrayLike<number> = s.y;
      if (!logX && !s.step && s.x.length > pw * 3) {
        const d = decimateMinMax(s.x, s.y, xl, xh, Math.floor(pw));
        xs = d.t;
        ys = d.y;
      }
      g.strokeStyle = s.color;
      g.lineWidth = 1.6;
      g.setLineDash(s.dashed ? [5, 4] : []);
      g.beginPath();
      let started = false;
      let py = 0;
      for (let i = 0; i < xs.length; i++) {
        const xv = xs[i];
        const yv = ys[i];
        if (!Number.isFinite(yv) || (logX && xv <= 0)) {
          started = false;
          continue;
        }
        const x = X(xv);
        const y = Y(yv);
        if (!started) {
          g.moveTo(x, y);
          started = true;
        } else if (s.step) {
          g.lineTo(x, py);
          g.lineTo(x, y);
        } else g.lineTo(x, y);
        py = y;
      }
      g.stroke();
    }
    g.setLineDash([]);
    // cursor
    if (cursor !== null && cursor !== undefined && cursor >= xl && cursor <= xh) {
      const x = Math.round(X(cursor)) + 0.5;
      g.strokeStyle = ink;
      g.setLineDash([3, 3]);
      g.beginPath();
      g.moveTo(x, T);
      g.lineTo(x, T + ph);
      g.stroke();
      g.setLineDash([]);
      for (const s of series) {
        const v = sampleAt(s.x, s.y, cursor);
        if (!Number.isFinite(v)) continue;
        g.fillStyle = s.color;
        g.beginPath();
        g.arc(x, Y(v), 3, 0, 2 * Math.PI);
        g.fill();
      }
    }
    g.restore();
  }, [series, w, H, xl, xh, yl, yh, cursor, logX, xUnit, yUnit, title, bands, L, T, pw, ph]);

  const setFromEvent = (e: React.PointerEvent | React.MouseEvent) => {
    const r = cv.current!.getBoundingClientRect();
    const px = e.clientX - r.left;
    if (px < L || px > L + pw) return;
    onCursor?.(invX(px));
  };

  const readouts = cursor !== null && cursor !== undefined ? series.map((s) => ({ s, v: sampleAt(s.x, s.y, cursor) })) : [];
  const summary = series.map((s) => {
    const [lo, hi] = range([s], 'y');
    return `${s.label}: ${formatEng(lo, s.unit, 3)} … ${formatEng(hi, s.unit, 3)}`;
  });

  return (
    <div className="plot" ref={wrap}>
      {title && series.length ? (
        <div className="plot-title" style={{ left: L }}>
          <Rich text={title} />
        </div>
      ) : null}
      {series.length === 0 ? (
        <div className="plot-empty" style={{ height: H }}>
          {emptyText ?? '—'}
        </div>
      ) : (
        <canvas
          ref={cv}
          style={{ width: w, height: H }}
          role="img"
          aria-label={`${title ?? ''} ${summary.join('; ')}`}
          tabIndex={0}
          onPointerDown={(e) => {
            dragging.current = true;
            (e.target as Element).setPointerCapture(e.pointerId);
            setFromEvent(e);
          }}
          onPointerMove={(e) => {
            if (dragging.current || e.pointerType === 'mouse') setFromEvent(e);
          }}
          onPointerUp={() => (dragging.current = false)}
          onWheel={(e) => {
            if (logX) return;
            const r = cv.current!.getBoundingClientRect();
            const c = invX(e.clientX - r.left);
            const f = Math.exp(e.deltaY * 0.002);
            const a = Math.max(full[0], c - (c - xl) * f);
            const b = Math.min(full[1], c + (xh - c) * f);
            setZoom(b - a > (full[1] - full[0]) * 1e-5 ? [a, b] : zoom);
          }}
          onDoubleClick={() => setZoom(null)}
          onKeyDown={(e) => {
            const step = (xh - xl) / 200;
            const cur = cursor ?? (xl + xh) / 2;
            if (e.key === 'ArrowRight') onCursor?.(Math.min(xh, logX ? cur * 1.02 : cur + step)), e.preventDefault();
            if (e.key === 'ArrowLeft') onCursor?.(Math.max(xl, logX ? cur / 1.02 : cur - step)), e.preventDefault();
            if (e.key === 'Escape') onCursor?.(null);
          }}
        />
      )}
      {series.length ? (
        <div className="plot-legend">
          {series.map((s) => (
            <span key={s.id} className="leg">
              <i style={{ background: s.color, borderStyle: s.dashed ? 'dashed' : 'solid' }} />
              <Rich text={s.label} />
            </span>
          ))}
          {readouts.length ? (
            <span className="readout" aria-live="polite">
              @ <Rich text={formatEng(cursor!, xUnit, 4)} />:{' '}
              {readouts.map(({ s, v }) => (
                <b key={s.id} style={{ color: s.color }}>
                  <Rich text={`${s.label} = ${Number.isFinite(v) ? formatEng(v, s.unit, 4) : '—'}`} />{' '}
                </b>
              ))}
            </span>
          ) : null}
          {zoom ? (
            <button className="mini" onClick={() => setZoom(null)}>
              ⤢
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
