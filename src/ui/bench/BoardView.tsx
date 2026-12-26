// Top view of the physical bench (SVG, board millimetres). Shares the bench document, editing operations and
// simulation with the 3D view; works without WebGL. Holes are hit-tested geometrically (one path draws them all),
// so the NI board's ~1800 holes stay cheap to render and to pick.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStore, isStale } from '../store';
import { t, tr } from '../../i18n/i18n';
import { BOARDS, HoleDef, holeIndex, MODULES, PITCH } from '../../bench/boards';
import { benchToCircuit, BenchDoc, BenchPart, dipHoles, picoHoles, terminalsOf } from '../../bench/benchdoc';
import { COMPONENT_BY_TYPE, defaultParams } from '../../catalog/components';
import { parseEng, formatEng } from '../../core/units';
import * as B from './benchEdit';
import { ledLevel, nodeV, segmentsLit } from '../results';
import { PlayChip } from './playback';
import { lessonTargetsBench } from '../lessons/targets';
import { benchClick, BenchMessage, benchToolHint, deleteBenchSelection, endpointInfo, placementPreview, toggleSwitch } from './benchActions';

type Pt = { x: number; y: number };
type Locale = 'mk' | 'en';

const BAND = ['#1b1b1b', '#7b4a24', '#d32f2f', '#f57c00', '#fbc02d', '#388e3c', '#1976d2', '#7b1fa2', '#757575', '#f5f5f5'];
const GOLD = '#c9a227';
const SILVER = '#b0b0b0';

/** 4-band resistor colour code (2 significant digits, multiplier, 5 % gold) */
export function resistorBands(R: number): string[] {
  if (!Number.isFinite(R) || R <= 0) return [BAND[0], BAND[0], BAND[0], GOLD];
  let e = Math.floor(Math.log10(R)) - 1;
  let d = Math.round(R / 10 ** e);
  if (d >= 100) {
    d = Math.round(d / 10);
    e += 1;
  }
  const mult = e === -1 ? GOLD : e === -2 ? SILVER : BAND[Math.max(0, Math.min(9, e))];
  return [BAND[Math.floor(d / 10)], BAND[d % 10], mult, GOLD];
}

/** angle of a potentiometer's knob: −135° at 0 %, +135° at 100 % */
export function knobAngle(pos: unknown): number {
  const r = parseEng(String(pos ?? '50'), '%');
  return ((-135 + 2.7 * (r.ok ? Math.max(0, Math.min(100, r.value)) : 50)) * Math.PI) / 180;
}

const LED_COLORS: Record<string, string> = { RED: '#e53935', GREEN: '#43a047', YELLOW: '#fdd835', BLUE: '#1e88e5', WHITE: '#f5f5f5', ORANGE: '#fb8c00' };
function ledColor(p: BenchPart): string {
  const m = String(p.params.model ?? 'LED_RED').toUpperCase();
  const k = Object.keys(LED_COLORS).find((c) => m.includes(c));
  return LED_COLORS[k ?? 'RED'];
}

const SEG_PATHS: Record<string, string> = {
  a: 'M-2.2 -5.2H2.2',
  b: 'M2.6 -4.8V-0.4',
  c: 'M2.6 0.4V4.8',
  d: 'M-2.2 5.2H2.2',
  e: 'M-2.6 0.4V4.8',
  f: 'M-2.6 -4.8V-0.4',
  g: 'M-2.2 0H2.2',
};

interface PartGeo {
  pins: Record<string, Pt>;
  c: Pt;
  /** unit vector of the part's main axis */
  u: Pt;
  len: number;
}

function geo(part: BenchPart, pos: (id: string) => Pt | null): PartGeo | null {
  const pins: Record<string, Pt> = {};
  for (const [pin, h] of Object.entries(part.pins)) {
    const p = pos(h);
    if (!p) return null;
    pins[pin] = p;
  }
  const pts = Object.values(pins);
  if (!pts.length) return null;
  const c = { x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length };
  const a = pts[0];
  const b = pts[pts.length - 1];
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const u = len > 1e-6 ? { x: (b.x - a.x) / len, y: (b.y - a.y) / len } : { x: 1, y: 0 };
  return { pins, c, u, len };
}

const deg = (u: Pt) => (Math.atan2(u.y, u.x) * 180) / Math.PI;

function PartBody({ part, g, sel, lit, segs, onToggle }: { part: BenchPart; g: PartGeo; sel: boolean; lit: number | null; segs: Set<string> | null; onToggle?: (key: string) => void }) {
  const def = COMPONENT_BY_TYPE[part.type];
  const pkg = def?.pkg;
  const params = { ...(def ? defaultParams(def) : {}), ...part.params };
  const pinPts = Object.entries(g.pins);
  const leads = (
    <g className="leads">
      {pinPts.map(([pin, p]) => (
        <rect key={pin} x={p.x - 0.35} y={p.y - 0.35} width={0.7} height={0.7} className="lead" />
      ))}
    </g>
  );
  const stroke = sel ? 'var(--sel)' : '#333';
  const sw = sel ? 0.35 : 0.15;
  const ref = <text className="pref" x={g.c.x} y={g.c.y - 2.6} textAnchor="middle">{part.ref}</text>;
  if (!pkg) return <g data-part={part.id}>{leads}</g>;
  switch (pkg.kind) {
    case 'axial':
    case 'inductor': {
      const a = g.pins[Object.keys(g.pins)[0]];
      const b = g.pins[Object.keys(g.pins)[1]];
      const L = Math.min(Math.max(g.len - 1.6, 2.4), 6.4);
      const body = pkg.kind === 'inductor' ? '#2e7d32' : pkg.body === 'resistor' ? '#d9c3a0' : pkg.body === 'zener' ? '#e0a96d' : '#222';
      const R = pkg.kind === 'axial' && pkg.body === 'resistor' ? parseEng(String(params.R ?? ''), 'Ω') : null;
      const bands = R && R.ok ? resistorBands(R.value) : null;
      // cathode band: towards pin K
      const kSide = pkg.kind === 'axial' && pkg.body !== 'resistor' ? (Object.keys(g.pins)[1] === 'K' ? 1 : -1) : 0;
      return (
        <g data-part={part.id} className="bpart">
          <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="wireleg" />
          <g transform={`translate(${g.c.x} ${g.c.y}) rotate(${deg(g.u)})`}>
            <rect x={-L / 2} y={-1.05} width={L} height={2.1} rx={0.9} fill={body} stroke={stroke} strokeWidth={sw} />
            {bands?.map((c, i) => <rect key={i} x={-L / 2 + 0.9 + i * ((L - 2.2) / 3.4) + (i === 3 ? 0.5 : 0)} y={-1.05} width={0.45} height={2.1} fill={c} />)}
            {kSide ? <rect x={kSide > 0 ? L / 2 - 1.2 : -L / 2 + 0.7} y={-1.05} width={0.5} height={2.1} fill={pkg.kind === 'axial' && pkg.body === 'zener' ? '#222' : '#cfcfcf'} /> : null}
            {pkg.kind === 'inductor' ? <text className="ptext light" x={0} y={0.55} textAnchor="middle">L</text> : null}
          </g>
          {leads}
          {ref}
        </g>
      );
    }
    case 'radial': {
      const keys = Object.keys(g.pins);
      const elec = pkg.body === 'electrolytic';
      const neg = elec ? g.pins['-'] : null;
      return (
        <g data-part={part.id} className="bpart">
          {pinPts.map(([pin, p]) => (
            <line key={pin} x1={p.x} y1={p.y} x2={g.c.x} y2={g.c.y} className="wireleg" />
          ))}
          {elec ? (
            <>
              <circle cx={g.c.x} cy={g.c.y} r={2.6} fill="#1a3d7c" stroke={stroke} strokeWidth={sw} />
              {neg ? <path d={`M${g.c.x + (neg.x - g.c.x) * 0.55 - 0.6} ${g.c.y + (neg.y - g.c.y) * 0.55}h1.2`} stroke="#ddd" strokeWidth={0.4} /> : null}
              {neg ? <circle cx={g.c.x + (neg.x - g.c.x) * 0.62} cy={g.c.y + (neg.y - g.c.y) * 0.62} r={1.1} fill="none" stroke="#c9d6ee" strokeWidth={0.35} /> : null}
            </>
          ) : (
            <ellipse cx={g.c.x} cy={g.c.y} rx={2.2} ry={1.3} transform={`rotate(${deg(g.u)} ${g.c.x} ${g.c.y})`} fill="#d98c2b" stroke={stroke} strokeWidth={sw} />
          )}
          {leads}
          {ref}
          <title>{keys.join('/')}</title>
        </g>
      );
    }
    case 'led': {
      const col = ledColor(part);
      const k = g.pins['K'];
      const kv = k ? { x: k.x - g.c.x, y: k.y - g.c.y } : { x: 1, y: 0 };
      const kl = Math.hypot(kv.x, kv.y) || 1;
      const nx = kv.x / kl;
      const ny = kv.y / kl;
      const r = 2.5;
      // flat on the cathode side
      const fx = g.c.x + nx * r * 0.82;
      const fy = g.c.y + ny * r * 0.82;
      return (
        <g data-part={part.id} className="bpart">
          {pinPts.map(([pin, p]) => (
            <line key={pin} x1={p.x} y1={p.y} x2={g.c.x} y2={g.c.y} className="wireleg" />
          ))}
          {lit ? <circle cx={g.c.x} cy={g.c.y} r={r * (1.6 + lit)} fill={col} opacity={0.18 + 0.35 * lit} className="ledglow" /> : null}
          <circle cx={g.c.x} cy={g.c.y} r={r} fill={col} fillOpacity={lit ? 0.95 : 0.45} stroke={stroke} strokeWidth={sw} />
          <line x1={fx - ny * 2} y1={fy + nx * 2} x2={fx + ny * 2} y2={fy - nx * 2} stroke="#222" strokeWidth={0.35} />
          {leads}
          {k ? (
            <text className="ptext" x={k.x + nx * 1.4} y={k.y + ny * 1.4 + 0.5} textAnchor="middle">
              K
            </text>
          ) : null}
          {g.pins['A'] ? (
            <text className="ptext" x={g.pins['A'].x - nx * 1.4} y={g.pins['A'].y - ny * 1.4 + 0.5} textAnchor="middle">
              A
            </text>
          ) : null}
          {ref}
        </g>
      );
    }
    case 'to92': {
      const n = { x: -g.u.y, y: g.u.x };
      const w = Math.max(g.len + 2.2, 4.6);
      return (
        <g data-part={part.id} className="bpart">
          <g transform={`translate(${g.c.x} ${g.c.y}) rotate(${deg(g.u)})`}>
            <path d={`M${-w / 2} 0.6H${w / 2}A${w / 2} ${w / 2.2} 0 0 0 ${-w / 2} 0.6Z`} fill="#222" stroke={stroke} strokeWidth={sw} />
          </g>
          {leads}
          {pinPts.map(([pin, p]) => (
            <text key={pin} className="ptext" x={p.x + n.x * 1.6} y={p.y + n.y * 1.6 + 0.5} textAnchor="middle">
              {pin}
            </text>
          ))}
          <text className="ptext light" x={g.c.x - n.x * 1.6} y={g.c.y - n.y * 1.6 + 0.4} textAnchor="middle">
            {String(params.model ?? pkg.label)}
          </text>
          {ref}
        </g>
      );
    }
    case 'pot': {
      const ang = knobAngle(params.pos);
      return (
        <g data-part={part.id} className="bpart">
          <rect x={g.c.x - 4.6} y={g.c.y - 4.6} width={9.2} height={9.2} rx={0.8} fill="#1e5aa8" stroke={stroke} strokeWidth={sw} />
          <circle cx={g.c.x} cy={g.c.y} r={3} fill="#eee" stroke="#555" strokeWidth={0.2} />
          <line x1={g.c.x} y1={g.c.y} x2={g.c.x + 2.6 * Math.sin(ang)} y2={g.c.y - 2.6 * Math.cos(ang)} stroke="#333" strokeWidth={0.5} />
          {leads}
          {pinPts.map(([pin, p]) => (
            <text key={pin} className="ptext" x={p.x} y={p.y + 1.9} textAnchor="middle">
              {pin}
            </text>
          ))}
          {ref}
        </g>
      );
    }
    case 'switch': {
      const closed = part.type === 'switch.spdt' ? params.pos === 'B' : !!params.closed;
      return (
        <g data-part={part.id} className="bpart toggleable" onPointerUp={onToggle ? () => onToggle(part.type === 'switch.spdt' ? 'pos' : 'closed') : undefined}>
          <g transform={`translate(${g.c.x} ${g.c.y}) rotate(${deg(g.u)})`}>
            <rect x={-Math.max(g.len / 2 + 1, 3)} y={-1.8} width={Math.max(g.len + 2, 6)} height={3.6} rx={0.6} fill={part.type === 'pushbutton' ? '#444' : '#2b2b2b'} stroke={stroke} strokeWidth={sw} />
            {part.type === 'pushbutton' ? <circle r={1.3} fill={closed ? '#e53935' : '#9e9e9e'} /> : <rect x={closed ? 0 : -2} y={-0.8} width={2} height={1.6} fill="#eee" />}
          </g>
          {leads}
          <text className="ptext" x={g.c.x} y={g.c.y + 3.4} textAnchor="middle">
            {part.type === 'switch.spdt' ? String(params.pos) : closed ? 'ON' : 'OFF'}
          </text>
          {ref}
        </g>
      );
    }
    case 'dip': {
      const n = Object.keys(g.pins).length;
      const p1 = g.pins['1'];
      const pN = g.pins[String(n)];
      const pHalf = g.pins[String(n / 2)];
      if (!p1 || !pN || !pHalf) return <g data-part={part.id}>{leads}</g>;
      const x0 = Math.min(p1.x, pN.x) + 0.7;
      const x1 = Math.max(p1.x, pN.x) - 0.7;
      const y0 = Math.min(p1.y, pHalf.y) - 1.4;
      const y1 = Math.max(p1.y, pHalf.y) + 1.4;
      const notchTop = p1.y <= pHalf.y;
      const cx = (x0 + x1) / 2;
      const dipsw = part.type === 'dipswitch8';
      return (
        <g data-part={part.id} className="bpart">
          <rect x={x0} y={y0} width={x1 - x0} height={y1 - y0} rx={0.4} fill={dipsw ? '#c62828' : '#2a2a2a'} stroke={stroke} strokeWidth={sw} />
          <path d={notchTop ? `M${cx - 1} ${y0}A1 1 0 0 0 ${cx + 1} ${y0}` : `M${cx - 1} ${y1}A1 1 0 0 1 ${cx + 1} ${y1}`} fill="#777" />
          <circle cx={p1.x + (p1.x < cx ? 1.2 : -1.2)} cy={p1.y} r={0.45} fill="#bbb" />
          {leads}
          {dipsw
            ? Array.from({ length: 8 }, (_, k) => {
                const pa = g.pins[String(k + 1)];
                if (!pa) return null;
                const on = !!params[`s${k + 1}`];
                return (
                  <g key={k} className="toggleable" onPointerUp={onToggle ? () => onToggle(`s${k + 1}`) : undefined}>
                    <rect x={cx - 1.6} y={pa.y - 0.8} width={3.2} height={1.6} fill="#fafafa" />
                    <rect x={on ? cx + 0.1 : cx - 1.5} y={pa.y - 0.7} width={1.4} height={1.4} fill="#333" />
                    <title>{`S${k + 1}: ${on ? 'ON' : 'OFF'}`}</title>
                  </g>
                );
              })
            : null}
          {!dipsw ? (
            <text className="ptext light chip" x={cx} y={(y0 + y1) / 2} textAnchor="middle" transform={`rotate(90 ${cx} ${(y0 + y1) / 2})`}>
              {pkg.label}
            </text>
          ) : (
            <text className="ptext light" x={cx} y={y0 - 0.5} textAnchor="middle">
              ON →
            </text>
          )}
          <text className="pref" x={x1 + 1} y={y0 + 1} textAnchor="start">
            {part.ref}
          </text>
        </g>
      );
    }
    case 'sevenseg': {
      const pts = Object.values(g.pins);
      const x0 = Math.min(...pts.map((p) => p.x)) - 2.2;
      const x1 = Math.max(...pts.map((p) => p.x)) + 2.2;
      const y0 = Math.min(...pts.map((p) => p.y)) - 2.4;
      const y1 = Math.max(...pts.map((p) => p.y)) + 2.4;
      const cx = (x0 + x1) / 2;
      const cy = (y0 + y1) / 2;
      const sc = Math.min((x1 - x0) / 8, (y1 - y0) / 13);
      return (
        <g data-part={part.id} className="bpart">
          <rect x={x0} y={y0} width={x1 - x0} height={y1 - y0} rx={0.5} fill="#1d1d1d" stroke={stroke} strokeWidth={sw} />
          <g transform={`translate(${cx} ${cy}) scale(${sc}) skewX(-8)`}>
            {Object.entries(SEG_PATHS).map(([s, d]) => (
              <path key={s} d={d} stroke={segs?.has(s) ? '#ff3b30' : '#3a2a2a'} strokeWidth={1.1} strokeLinecap="round" className={segs?.has(s) ? 'seg on' : 'seg'} />
            ))}
            <circle cx={3.6} cy={5.4} r={0.6} fill={segs?.has('dp') ? '#ff3b30' : '#3a2a2a'} />
          </g>
          {leads}
          <text className="pref" x={x1 + 1} y={y0 + 1}>
            {part.ref}
          </text>
        </g>
      );
    }
  }
}

function wirePath(a: Pt, b: Pt): string {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const L = Math.hypot(dx, dy) || 1;
  const lift = Math.min(5, 0.12 * L + 0.6);
  // arch to the upper left side so parallel jumpers stay distinguishable
  const nx = -dy / L;
  const ny = dx / L;
  const s = ny > 0 ? -1 : 1;
  return `M${a.x} ${a.y}Q${mx + nx * lift * s} ${my + ny * lift * s} ${b.x} ${b.y}`;
}

export function BoardView({ readOnlyBench }: { readOnlyBench?: BenchDoc }) {
  const project = useStore((s) => s.project);
  const bench = readOnlyBench ?? project?.bench ?? null;
  const readOnly = !!readOnlyBench;
  const tool = useStore((s) => s.benchTool);
  const sel = useStore((s) => s.benchSel);
  const run = useStore((s) => s.run);
  const lesson = useStore((s) => s.lesson);
  const connOverlay = useStore((s) => s.connOverlay);
  const locale = useStore((s) => s.locale) as Locale;
  const S = useStore.getState;
  const svgRef = useRef<SVGSVGElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [view, setView] = useState({ z: 4, x: 40, y: 20 });
  const [hover, setHover] = useState<string | null>(null);
  const [mouse, setMouse] = useState<Pt | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const drag = useRef<{ x: number; y: number; vx: number; vy: number; moved: boolean; id: number } | null>(null);
  const pointers = useRef(new Map<number, Pt>());
  const consumed = useRef(false);
  const pinch = useRef<{ d: number; z: number; cx: number; cy: number; vx: number; vy: number } | null>(null);
  const fitted = useRef<string | null>(null);

  const board = bench ? BOARDS[bench.board] : null;
  const holeMap = useMemo(() => (board ? holeIndex(board) : new Map<string, HoleDef>()), [board]);
  const conv = useMemo(() => (bench ? benchToCircuit(bench) : null), [bench]);
  const occ = useMemo(() => (bench ? B.occupancy(bench) : new Map<string, string>()), [bench]);
  const terms = board ? terminalsOf(board) : [];
  const res = !readOnly && run.target === 'bench' && run.result?.ok ? run.result : null;
  const playT = useStore((s) => (readOnly ? null : s.playT));
  const stale = !readOnly && isStale({ run, project });
  const targets = useMemo(() => (lesson && bench && !readOnly ? lessonTargetsBench(bench, lesson).holes : []), [lesson, bench, readOnly]);

  // every pickable endpoint: board holes, instrument terminals, off-board module pins
  const endpoints = useMemo(() => {
    if (!bench || !board) return [] as Array<{ id: string; x: number; y: number }>;
    const list: Array<{ id: string; x: number; y: number }> = board.holes.map((h) => ({ id: h.id, x: h.x, y: h.y }));
    for (const tm of terms) list.push({ id: tm.id, x: tm.x, y: tm.y });
    for (const m of bench.modules) {
      if (m.module === 'pico') continue;
      for (const p of MODULES[m.module].pins) {
        const q = B.endpointPos(bench, `M:${m.id}:${p.id}`, holeMap);
        if (q) list.push({ id: `M:${m.id}:${p.id}`, ...q });
      }
    }
    return list;
  }, [bench, board, holeMap, terms]);

  const pos = useCallback((id: string): Pt | null => (bench ? B.endpointPos(bench, id, holeMap) : null), [bench, holeMap]);

  const bounds = useMemo(() => {
    if (!bench || !board) return { x0: 0, y0: 0, x1: 100, y1: 100 };
    let x0 = Math.min(0, ...terms.map((t) => t.x - 26));
    let x1 = board.w;
    let y1 = board.h;
    for (const m of bench.modules) {
      if (m.module === 'pico') continue;
      const o = B.moduleOrigin(bench, m.module);
      x1 = Math.max(x1, o.x + MODULES[m.module].w + 4);
      y1 = Math.max(y1, o.y + MODULES[m.module].h + 4);
    }
    if (board.builtIn) x1 = Math.max(x1, board.w + 10);
    x0 -= 2;
    return { x0, y0: -4, x1: x1 + 2, y1: y1 + 2 };
  }, [bench, board, terms]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  const fit = useCallback(() => {
    const w = bounds.x1 - bounds.x0;
    const h = bounds.y1 - bounds.y0;
    const z = Math.max(0.5, Math.min(40, Math.min(size.w / w, size.h / h) * 0.96));
    setView({ z, x: (size.w - w * z) / 2 - bounds.x0 * z, y: (size.h - h * z) / 2 - bounds.y0 * z });
  }, [bounds, size.w, size.h]);

  useEffect(() => {
    const key = `${bench?.board}:${size.w}x${size.h}:${readOnly}`;
    if (fitted.current !== key && size.w > 50) {
      fitted.current = key;
      fit();
    }
  }, [bench?.board, size.w, size.h, fit, readOnly]);

  useEffect(() => {
    const f = () => fit();
    window.addEventListener('feit:fit', f);
    return () => window.removeEventListener('feit:fit', f);
  }, [fit]);

  const toWorld = (cx: number, cy: number): Pt => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: (cx - r.left - view.x) / view.z, y: (cy - r.top - view.y) / view.z };
  };

  const nearest = (p: Pt): string | null => {
    let best: string | null = null;
    let bd = Math.max(1.4, 9 / view.z) ** 2;
    for (const e of endpoints) {
      const d = (e.x - p.x) ** 2 + (e.y - p.y) ** 2;
      if (d < bd) {
        bd = d;
        best = e.id;
      }
    }
    return best;
  };

  const msgTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(msgTimer.current), []);
  const flash = (m: BenchMessage) => {
    window.clearTimeout(msgTimer.current);
    setMsg(m.text);
    S().say(m.text);
    // a progress note clears itself: it is drawn over the board, where the learner clicks next
    if (m.transient) msgTimer.current = window.setTimeout(() => setMsg((cur) => (cur === m.text ? null : cur)), 2500);
  };

  const act = (hole: string | null) => {
    if (!bench || readOnly) return;
    const m = benchClick(hole);
    if (m) flash(m);
  };

  // keyboard (only while this view is mounted and focus is not in a form field)
  useEffect(() => {
    if (readOnly) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const st = S();
      if (e.key === 'Escape') {
        if (st.benchTool.kind !== 'select') st.setBenchTool({ kind: 'select' });
        else st.setBenchSel({});
        setMsg(null);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (!deleteBenchSelection()) return;
        e.preventDefault();
      } else if (e.key === 'f' || e.key === 'F' || e.key === 'Home') fit();
      else if (e.key === 'w' || e.key === 'W') st.setBenchTool({ kind: 'wire', color: st.benchTool.kind === 'wire' ? st.benchTool.color : B.WIRE_PALETTE[0] });
      else if (e.key === 'v' || e.key === 'V' || e.key === 's' || e.key === 'S') st.setBenchTool({ kind: 'select' });
      else return;
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [readOnly, fit, S]);

  const holesPath = useMemo(() => (board ? board.holes : []).map((h) => `M${(h.x - 0.4).toFixed(2)} ${(h.y - 0.4).toFixed(2)}h0.8v0.8h-0.8z`).join(''), [board]);

  // bus strip coloured lines
  const busLines = useMemo(() => {
    const out: Array<{ x: number; y0: number; y1: number; tint: string }> = [];
    if (!board) return out;
    const byGroup = new Map<string, HoleDef[]>();
    for (const h of board.holes) {
      const g = board.groups[h.group];
      if (g?.kind !== 'bus') continue;
      if (!byGroup.has(g.id)) byGroup.set(g.id, []);
      byGroup.get(g.id)!.push(h);
    }
    for (const [gid, hs] of byGroup) {
      const g = board.groups[gid];
      const x = hs[0].x;
      const y0 = Math.min(...hs.map((h) => h.y));
      const y1 = Math.max(...hs.map((h) => h.y));
      const isLeftCol = /:0(:|$)/.test(gid);
      out.push({ x: x + (isLeftCol ? -1.35 : 1.35), y0: y0 - 0.8, y1: y1 + 0.8, tint: g.tint === 'red' ? '#d32f2f' : '#1565c0' });
    }
    return out;
  }, [board]);

  if (!bench || !board || !conv) return null;

  // Pointer capture starts only once a drag begins, so a plain click still reaches the wire, part, handle or switch
  // under the pointer; those handlers mark the click as consumed instead of stopping propagation, which keeps the
  // pointer bookkeeping below intact (stale touch ids would otherwise turn the next tap into a pinch).
  const onPointerDown = (e: React.PointerEvent) => {
    consumed.current = false;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [p, q] = [...pointers.current.values()];
      pinch.current = { d: Math.hypot(p.x - q.x, p.y - q.y), z: view.z, cx: (p.x + q.x) / 2, cy: (p.y + q.y) / 2, vx: view.x, vy: view.y };
      drag.current = null;
      return;
    }
    drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false, id: e.pointerId };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && pointers.current.size === 2) {
      const [p, q] = [...pointers.current.values()];
      const d = Math.hypot(p.x - q.x, p.y - q.y);
      const z = Math.max(0.5, Math.min(60, (pinch.current.z * d) / pinch.current.d));
      const r = svgRef.current!.getBoundingClientRect();
      const cx = pinch.current.cx - r.left;
      const cy = pinch.current.cy - r.top;
      setView({ z, x: cx - ((cx - pinch.current.vx) * z) / pinch.current.z, y: cy - ((cy - pinch.current.vy) * z) / pinch.current.z });
      return;
    }
    const w = toWorld(e.clientX, e.clientY);
    setMouse(w);
    const d = drag.current;
    if (d && d.id === e.pointerId) {
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      if (!d.moved && Math.hypot(dx, dy) > 5) {
        d.moved = true;
        try {
          svgRef.current?.setPointerCapture(e.pointerId);
        } catch {
          /* pointer already released */
        }
      }
      if (d.moved) {
        setView((v) => ({ ...v, x: d.vx + dx, y: d.vy + dy }));
        return;
      }
    }
    const h = nearest(w);
    if (h !== hover) setHover(h);
  };
  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    const d = drag.current;
    drag.current = null;
    if (consumed.current) {
      consumed.current = false;
      return;
    }
    if (!d || d.moved || d.id !== e.pointerId) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const w = toWorld(e.clientX, e.clientY);
    act(nearest(w));
  };
  // a touch the system took over (a second hand, a notification) is not a click, and must not count as a held finger
  const onPointerCancel = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    pinch.current = null;
    drag.current = null;
    consumed.current = false;
  };
  const onWheel = (e: React.WheelEvent) => {
    const r = svgRef.current!.getBoundingClientRect();
    const cx = e.clientX - r.left;
    const cy = e.clientY - r.top;
    const f = Math.exp(-e.deltaY * 0.0015);
    setView((v) => {
      const z = Math.max(0.5, Math.min(60, v.z * f));
      return { z, x: cx - ((cx - v.x) * z) / v.z, y: cy - ((cy - v.y) * z) / v.z };
    });
  };

  // highlighted holes: the hovered hole's row group, and (overlay on) every hole on the same net
  const hoverGroup = hover ? holeMap.get(hover)?.group : undefined;
  const hoverNet = hover ? conv.netOf(hover) : null;
  const groupHoles = hoverGroup ? board.holes.filter((h) => h.group === hoverGroup) : [];
  const netHoles = connOverlay && hoverNet ? conv.holesOf(hoverNet).filter((id) => holeMap.get(id)?.group !== hoverGroup) : [];
  const selPart = sel.part ? bench.parts.find((p) => p.id === sel.part) : undefined;
  const selPartNets = selPart ? new Set(Object.values(selPart.pins).map((h) => conv.netOf(h))) : null;

  const toolHint = benchToolHint(locale, readOnly);
  const hoverInfo = hover ? endpointInfo(bench, conv, holeMap, hover, res, locale) : null;

  // wire preview (wire tool) and placement preview
  const fromPt = tool.kind === 'wire' && tool.from ? pos(tool.from) : tool.kind === 'move-end' ? (() => { const w = bench.wires.find((x) => x.id === tool.wire); return w ? pos(tool.end === 'a' ? w.b : w.a) : null; })() : null;
  const hoverPt = hover ? pos(hover) : mouse;
  const ghost = readOnly ? null : placementPreview(bench, hover);

  const toggle = (part: BenchPart) => (key: string) => {
    if (readOnly || tool.kind !== 'select' || drag.current?.moved) return;
    consumed.current = true;
    toggleSwitch(part, key);
  };

  const powered = board.builtIn ? bench.power.workstation && bench.power.board : true;

  return (
    <div className="canvas-wrap board-wrap" ref={wrapRef} data-testid="board-view">
      <svg
        ref={svgRef}
        className={`board ${tool.kind}`}
        width={size.w}
        height={size.h}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onPointerLeave={() => {
          setHover(null);
          setMouse(null);
        }}
        onWheel={onWheel}
        onContextMenu={(e) => e.preventDefault()}
        role="application"
        aria-label={`${tr(board.title, locale)}. ${toolHint}`}
      >
        <g transform={`translate(${view.x} ${view.y}) scale(${view.z})`}>
          <rect x={-2} y={-2} width={board.w + 4} height={board.h + 4} rx={2.5} className={`pcb ${board.builtIn ? 'ni' : 'generic'}`} />
          {board.zones.map((z, i) => (
            <g key={i}>
              <rect x={z.x} y={z.y} width={z.w} height={z.h} rx={0.8} className={`zone ${z.kind}`} />
              {z.label && z.kind === 'strip' ? (
                <text x={z.x + z.w / 2} y={z.y - 0.8} className="zlabel" textAnchor="middle">
                  {z.label}
                </text>
              ) : null}
            </g>
          ))}
          {busLines.map((l, i) => (
            <line key={i} x1={l.x} y1={l.y0} x2={l.x} y2={l.y1} stroke={l.tint} strokeWidth={0.3} opacity={0.8} />
          ))}
          {board.labels.map((l, i) => (
            <text key={i} x={l.x} y={l.y} fontSize={l.size ?? 1.6} textAnchor={l.anchor ?? 'start'} className="blabel">
              {l.text}
            </text>
          ))}
          <path d={holesPath} className="holes" />
          {/* group and net highlight */}
          {netHoles.map((id) => {
            const h = holeMap.get(id);
            return h ? <rect key={`n${id}`} x={h.x - 0.75} y={h.y - 0.75} width={1.5} height={1.5} className="hl-net" /> : null;
          })}
          {groupHoles.map((h) => (
            <rect key={`g${h.id}`} x={h.x - 0.75} y={h.y - 0.75} width={1.5} height={1.5} className="hl-group" />
          ))}
          {selPartNets
            ? board.holes
                .filter((h) => selPartNets.has(conv.netOf(h.id)))
                .map((h) => <rect key={`s${h.id}`} x={h.x - 0.7} y={h.y - 0.7} width={1.4} height={1.4} className="hl-sel" />)
            : null}
          {/* NI user LEDs (LED0–7, through 220 Ω on the board) */}
          {board.builtIn
            ? Array.from({ length: 8 }, (_, k) => {
                const row = board.holes.find((h) => board.groups[h.group]?.signal === `LED${k}`);
                if (!row) return null;
                const lv = ledLevel(res, `__led${k}`, playT);
                const x = Math.max(...board.holes.filter((h) => h.group === row.group).map((h) => h.x)) + 10.5;
                return (
                  <g key={`uled${k}`}>
                    {lv ? <circle cx={x} cy={row.y} r={2.4} fill="#ff5252" opacity={0.35 * lv + 0.15} /> : null}
                    <rect x={x - 1} y={row.y - 0.7} width={2} height={1.4} rx={0.3} fill={lv ? '#ff3b30' : '#6d2b2b'} />
                  </g>
                );
              })
            : null}
          {/* instrument terminals */}
          {terms.map((tm) => (
            <g key={tm.id} className="terminal">
              <circle cx={tm.x} cy={tm.y} r={2.2} fill={tm.color} stroke="#111" strokeWidth={0.3} />
              <circle cx={tm.x} cy={tm.y} r={0.8} fill="#ddd" />
              <text x={tm.x - 3} y={tm.y + 0.6} className="tlabel" textAnchor="end">
                {tm.label}
              </text>
            </g>
          ))}
          {/* modules */}
          {bench.modules.map((m) => {
            const def = MODULES[m.module];
            if (m.module === 'pico') {
              const holes = m.at ? picoHoles(board, m.at) : null;
              if (!holes) return null;
              const p1 = holeMap.get(holes['1'])!;
              const p40 = holeMap.get(holes['40'])!;
              const p20 = holeMap.get(holes['20'])!;
              return (
                <g key={m.id} className="module" data-module={m.id}>
                  <rect x={p1.x - 2} y={p1.y - 4} width={p40.x - p1.x + 4} height={p20.y - p1.y + 6} rx={1} fill="#1b5e20" stroke="#0d3311" strokeWidth={0.3} opacity={0.92} />
                  <rect x={(p1.x + p40.x) / 2 - 2} y={p1.y - 5} width={4} height={3} fill="#bbb" />
                  {Object.entries(holes).map(([n, h]) => {
                    const q = holeMap.get(h)!;
                    const pin = def.pins.find((x) => x.id === n)!;
                    const io = m.io[pin.fn];
                    return (
                      <g key={n}>
                        <circle cx={q.x} cy={q.y} r={0.6} fill={io?.mode === 'out' ? (io.value ? '#ff5252' : '#333') : '#d4af37'} />
                        {view.z > 6 ? (
                          <text x={q.x + (Number(n) <= 20 ? 1.2 : -1.2)} y={q.y + 0.4} className="mlabel" textAnchor={Number(n) <= 20 ? 'start' : 'end'}>
                            {pin.label}
                          </text>
                        ) : null}
                      </g>
                    );
                  })}
                  <text x={(p1.x + p40.x) / 2} y={(p1.y + p20.y) / 2} className="mtitle" textAnchor="middle" transform={`rotate(90 ${(p1.x + p40.x) / 2} ${(p1.y + p20.y) / 2})`}>
                    Raspberry Pi Pico
                  </text>
                </g>
              );
            }
            const o = B.moduleOrigin(bench, m.module);
            return (
              <g key={m.id} className="module" data-module={m.id}>
                <rect x={o.x - 2} y={o.y - 2} width={def.w + 4} height={def.h + 4} rx={2} fill="#00838f" stroke="#004d55" strokeWidth={0.4} />
                <text x={o.x + def.w / 2} y={o.y + def.h / 2} className="mtitle" textAnchor="middle">
                  Arduino Uno R3
                </text>
                <text x={o.x + def.w / 2} y={o.y + def.h / 2 + 4} className="mlabel" textAnchor="middle">
                  {locale === 'mk' ? 'виртуелни В/И (без фирмвер)' : 'virtual I/O (no firmware)'}
                </text>
                {def.pins.map((p) => {
                  const io = m.io[p.fn];
                  return (
                    <g key={p.id}>
                      <rect x={o.x + p.x - 1} y={o.y + p.y - 1} width={2} height={2} fill="#222" />
                      <circle cx={o.x + p.x} cy={o.y + p.y} r={0.5} fill={io?.mode === 'out' ? (io.value ? '#ff5252' : '#555') : io?.mode === 'pwm' ? '#ffb300' : '#888'} />
                      <text x={o.x + p.x} y={o.y + p.y + (p.y < 10 ? 3.2 : -2.2)} className="mlabel" textAnchor="middle" transform={`rotate(-90 ${o.x + p.x} ${o.y + p.y + (p.y < 10 ? 3.2 : -2.2)})`}>
                        {p.label}
                      </text>
                    </g>
                  );
                })}
              </g>
            );
          })}
          {/* parts */}
          {bench.parts.map((p) => {
            const g = geo(p, pos);
            if (!g) return null;
            const lit = p.type === 'led' ? ledLevel(res, p.id, playT) : null;
            const segs = p.type === 'display.7seg' && res ? segmentsLit(res, p.id, playT) : null;
            return (
              <g
                key={p.id}
                data-ref={p.ref}
                data-type={p.type}
                data-selected={sel.part === p.id ? 'true' : undefined}
                onPointerUp={() => {
                  if (readOnly || tool.kind !== 'select' || drag.current?.moved) return;
                  consumed.current = true;
                  S().setBenchSel({ part: p.id });
                }}
              >
                <PartBody part={p} g={g} sel={sel.part === p.id} lit={lit} segs={segs} onToggle={readOnly ? undefined : toggle(p)} />
              </g>
            );
          })}
          {/* wires */}
          {bench.wires.map((w) => {
            const a = pos(w.a);
            const b = pos(w.b);
            if (!a || !b) return null;
            const d = wirePath(a, b);
            const isSel = sel.wire === w.id;
            return (
              <g
                key={w.id}
                className={`bwire${isSel ? ' sel' : ''}`}
                data-wire={w.id}
                data-a={w.a}
                data-b={w.b}
                onPointerUp={() => {
                  if (readOnly || tool.kind !== 'select' || drag.current?.moved) return;
                  consumed.current = true;
                  S().setBenchSel({ wire: w.id });
                }}
              >
                <path d={d} className="wout" />
                <path d={d} stroke={w.color} className="win" />
                <circle cx={a.x} cy={a.y} r={0.55} fill={w.color} stroke="#111" strokeWidth={0.15} />
                <circle cx={b.x} cy={b.y} r={0.55} fill={w.color} stroke="#111" strokeWidth={0.15} />
                {isSel && !readOnly
                  ? (['a', 'b'] as const).map((end) => {
                      const p = end === 'a' ? a : b;
                      return (
                        <circle
                          key={end}
                          cx={p.x}
                          cy={p.y}
                          r={1.3}
                          className="handle"
                          onPointerUp={() => {
                            if (drag.current?.moved) return;
                            consumed.current = true;
                            S().setBenchTool({ kind: 'move-end', wire: w.id, end });
                          }}
                        >
                          <title>{locale === 'mk' ? 'Помести го овој крај' : 'Move this end'}</title>
                        </circle>
                      );
                    })
                  : null}
              </g>
            );
          })}
          {/* previews */}
          {fromPt && hoverPt ? <path d={wirePath(fromPt, hoverPt)} className="wpreview" stroke={tool.kind === 'wire' ? tool.color : '#888'} /> : null}
          {ghost
            ? ghost.holes.map((h) => {
                const q = pos(h);
                return q ? <circle key={`gh${h}`} cx={q.x} cy={q.y} r={1} className={`ghosthole${ghost!.ok ? '' : ' bad'}`} /> : null;
              })
            : null}
          {tool.kind === 'place' && tool.holes.length && hoverPt
            ? (() => {
                const q = pos(tool.holes[tool.holes.length - 1]);
                return q ? <line x1={q.x} y1={q.y} x2={hoverPt.x} y2={hoverPt.y} className="wpreview" stroke="#666" /> : null;
              })()
            : null}
          {/* lesson targets */}
          {targets.map((h, i) => {
            const q = pos(h);
            return q ? <circle key={`t${i}`} cx={q.x} cy={q.y} r={1.8} className="target" /> : null;
          })}
          {hover && hoverPt ? <circle cx={hoverPt.x} cy={hoverPt.y} r={1.05} className="snapring" /> : null}
        </g>
      </svg>
      <div className="canvas-hud top">
        <span>{toolHint}</span>
        <PlayChip locale={locale} />
        {board.builtIn ? (
          <span className={`pill ${powered ? 'ok' : 'off'}`}>{powered ? (locale === 'mk' ? 'плочата е напојувана' : 'board powered') : locale === 'mk' ? 'плочата НЕ е напојувана' : 'board NOT powered'}</span>
        ) : null}
      </div>
      {/* a sibling of the hint, so it is placed in the canvas corner (inside the hint it covered the hint's text) */}
      {readOnly ? null : <Cables bench={bench} />}
      {msg ? (
        <div className="canvas-hud msg" role="status">
          {msg}
          <button className="mini" onClick={() => setMsg(null)} aria-label={t('close')}>
            ×
          </button>
        </div>
      ) : null}
      <div className="canvas-hud bottom mono">{hoverInfo ?? tr(board.notes, locale)}</div>
    </div>
  );
}

/** NI ELVIS II: BNC cables between the workstation (scope CH0/CH1, FGEN) and the board's BNC1/BNC2 connectors */
export function Cables({ bench }: { bench: BenchDoc }) {
  const locale = useStore((s) => s.locale) as Locale;
  if (!BOARDS[bench.board].builtIn) return null;
  const S = useStore.getState;
  const sel = (from: 'SCOPE_CH0' | 'SCOPE_CH1' | 'FGEN_BNC', label: string) => (
    <label className="small">
      {label}{' '}
      <select value={bench.cables.find((c) => c.from === from)?.to ?? ''} onChange={(e) => S().editBench((b) => B.setCable(b, from, (e.target.value || null) as 'BNC1' | 'BNC2' | null))} data-testid={`cable-${from}`}>
        <option value="">—</option>
        <option value="BNC1">BNC1</option>
        <option value="BNC2">BNC2</option>
      </select>
    </label>
  );
  return (
    <details className="cables">
      <summary>{locale === 'mk' ? 'BNC кабли' : 'BNC cables'}</summary>
      {sel('SCOPE_CH0', 'SCOPE CH0 →')}
      {sel('SCOPE_CH1', 'SCOPE CH1 →')}
      {sel('FGEN_BNC', 'FGEN →')}
      <p className="muted small">{locale === 'mk' ? 'Осцилоскопот и DMM не се рутирани на плочата: потребен е кабел до BNC1/BNC2 или банана-приклучоците.' : 'The scope and DMM are not routed to the board: a cable to BNC1/BNC2 or the banana jacks is required.'}</p>
    </details>
  );
}

export { PITCH };
