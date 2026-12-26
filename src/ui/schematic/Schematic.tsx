// SVG schematic editor: place, wire, label, probe, select, move, rotate, mirror, pan/zoom, with live result
// overlays (node voltages, conventional current direction, device states, meter readings) and lesson targets.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CircuitDoc, PartInst, Pt } from '../../circuit/doc';
import { ptEq } from '../../circuit/doc';
import { buildNetlist, pinPositions } from '../../circuit/netlist';
import { COMPONENT_BY_TYPE } from '../../catalog/components';
import { formatEng } from '../../core/units';
import { cabs, cargDeg } from '../../core/complex';
import { useStore, isStale } from '../store';
import { t, tr } from '../../i18n/i18n';
import * as E from './edit';
import { PartSymbol, STROKE } from './Symbol';
import { ledLevel, nodeV, partState, pinI, segmentsLit, STATE_TEXT, logicLevel } from '../results';
import type { AnalysisResult } from '../../sim/run';
import { lessonTargets2d } from '../lessons/targets';

const TWO_PIN = new Set(['resistor', 'capacitor', 'capacitor.elec', 'inductor', 'diode', 'zener', 'led', 'vdc', 'vsrc', 'idc', 'isrc', 'switch', 'pushbutton', 'switch.timed', 'meter.a', 'fgen']);

type Drag =
  | { kind: 'pan'; sx: number; sy: number; px: number; py: number }
  | { kind: 'move'; start: Pt; dx: number; dy: number; moved: boolean }
  | { kind: 'box'; start: Pt; cur: Pt }
  | null;

function readingText(r: { value: number | null; unit: string; status: string; mode: string } | undefined): string {
  if (!r) return '—';
  if (r.status === 'ok' && r.value !== null) return formatEng(r.value, r.unit, 4);
  if (r.status === 'OL') return 'OL';
  if (r.status === 'open') return t('off') === 'Off' ? 'open' : 'отворено';
  if (r.status === 'powered') return t('off') === 'Off' ? 'powered!' : 'под напон!';
  if (r.status === 'needs-tran') return '~';
  return 'ERR';
}

export function Schematic({ readOnlyDoc }: { readOnlyDoc?: CircuitDoc }) {
  const project = useStore((s) => s.project);
  const docLive = project?.doc;
  const doc = readOnlyDoc ?? docLive;
  const readOnly = !!readOnlyDoc;
  const tool = useStore((s) => s.tool);
  const sel = useStore((s) => s.sel);
  const run = useStore((s) => s.run);
  const overlays = useStore((s) => s.overlays);
  const cursorT = useStore((s) => s.cursorT);
  const lesson = useStore((s) => s.lesson);
  const hoverNet = useStore((s) => s.hoverNet);
  const locale = useStore((s) => s.locale);
  const S = useStore.getState;

  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [view, setView] = useState({ z: 16, x: 80, y: 80 });
  const [mouse, setMouse] = useState<Pt | null>(null);
  const [drag, setDrag] = useState<Drag>(null);
  const [wireFrom, setWireFrom] = useState<Pt | null>(null);
  const [routeMode, setRouteMode] = useState<'hv' | 'vh'>('hv');
  const [labelAt, setLabelAt] = useState<Pt | null>(null);
  const [labelText, setLabelText] = useState('');
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d: number; z: number } | null>(null);
  const fitted = useRef<string | null>(null);

  // container size
  useEffect(() => {
    const el = svgRef.current?.parentElement;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  const fit = useCallback(() => {
    if (!doc) return;
    const b = E.docBox(doc);
    if (!b) {
      setView({ z: 16, x: size.w / 2, y: size.h / 2 });
      return;
    }
    const m = 4;
    const w = b.x1 - b.x0 + 2 * m;
    const h = b.y1 - b.y0 + 2 * m;
    const z = Math.max(4, Math.min(40, Math.min(size.w / w, size.h / h)));
    setView({ z, x: size.w / 2 - ((b.x0 + b.x1) / 2) * z, y: size.h / 2 - ((b.y0 + b.y1) / 2) * z });
  }, [doc, size.w, size.h]);

  // fit once per document
  useEffect(() => {
    if (!doc || size.w < 50) return;
    if (fitted.current !== doc.id) {
      fitted.current = doc.id;
      fit();
    }
  }, [doc, fit, size.w]);

  useEffect(() => {
    const h = () => fit();
    window.addEventListener('feit:fit', h);
    return () => window.removeEventListener('feit:fit', h);
  }, [fit]);

  const nl = useMemo(() => (doc ? buildNetlist(doc) : null), [doc]);
  const res: AnalysisResult | null = !readOnly && run.target === '2d' && run.result && run.result.ok ? run.result : null;
  const stale = isStale({ run, project });

  const toDoc = useCallback(
    (cx: number, cy: number): Pt => {
      const r = svgRef.current!.getBoundingClientRect();
      return { x: (cx - r.left - view.x) / view.z, y: (cy - r.top - view.y) / view.z };
    },
    [view],
  );

  const snapToPin = (p: Pt): Pt => {
    if (!doc) return E.snapPt(p);
    let best: Pt | null = null;
    let bd = 0.7;
    for (const part of doc.parts)
      for (const q of pinPositions(part)) {
        const d = Math.hypot(q.at.x - p.x, q.at.y - p.y);
        if (d < bd) {
          bd = d;
          best = q.at;
        }
      }
    return best ?? E.snapPt(p);
  };

  // ───────────── keyboard ─────────────
  useEffect(() => {
    if (readOnly) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
      if (document.querySelector('.modal')) return;
      const s = S();
      if (s.screen !== 'work' || s.view !== '2d' || !s.project) return;
      const k = e.key;
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl) {
        if (k === 'c' || k === 'x') {
          const clip = E.copySel(s.project.doc, s.sel);
          if (clip) {
            useStore.setState({ clipboard: clip });
            if (k === 'x') {
              s.editDoc((d) => E.deleteSel(d, s.sel));
              s.setSel(E.emptySel());
            }
          }
          e.preventDefault();
        } else if (k === 'v' || k === 'd') {
          const clip = k === 'd' ? E.copySel(s.project.doc, s.sel) : s.clipboard;
          if (clip) {
            let out: { doc: CircuitDoc; sel: E.Selection } | null = null;
            s.editDoc((d) => {
              out = E.pasteClip(d, clip, 4, 4);
              return out.doc;
            });
            if (out) s.setSel((out as { sel: E.Selection }).sel);
          }
          e.preventDefault();
        } else if (k === 'a') {
          const d = s.project.doc;
          s.setSel({ parts: d.parts.map((p) => p.id), wires: d.wires.map((w) => w.id), labels: d.labels.map((l) => l.id), probes: d.probes.map((p) => p.id), junctions: d.junctions.map((j) => j.id) });
          e.preventDefault();
        }
        return;
      }
      // keyboard placement: a part picked in the library (Enter) is placed by a second Enter at the centre of the
      // view, clear of parts already there, and selected so the arrows move it and R rotates it
      if (k === 'Enter' && s.tool.kind === 'place' && ((el as Element) === document.body || (el as Element) === svgRef.current || !!el?.closest?.('.libitem'))) {
        const tl = s.tool;
        let at = E.snapPt({ x: (size.w / 2 - view.x) / view.z, y: (size.h / 2 - view.y) / view.z });
        for (let n = 0; n < 40 && s.project.doc.parts.some((q) => Math.abs(q.x - at.x) < 4 && Math.abs(q.y - at.y) < 4); n++) at = { x: at.x + 6, y: at.y };
        let id = '';
        s.editDoc((d) => {
          const r = E.addPart(d, tl.type, at, tl.rot, tl.flip, tl.params);
          id = r.id;
          return r.doc;
        });
        s.setSel({ ...E.emptySel(), parts: [id] });
        s.setTool({ kind: 'select' });
        s.say(s.locale === 'mk' ? 'Поставено во средината на погледот. Стрелки: поместување · R: ротација · Delete: бришење.' : 'Placed at the centre of the view. Arrows: move · R: rotate · Delete: remove.');
        e.preventDefault();
        return;
      }
      if (k === 'Escape') {
        if (wireFrom) setWireFrom(null);
        else if (s.tool.kind !== 'select') s.setTool({ kind: 'select' });
        else s.setSel(E.emptySel());
        setLabelAt(null);
        e.preventDefault();
      } else if (k === 'Delete' || k === 'Backspace') {
        if (E.selCount(s.sel)) {
          s.editDoc((d) => E.deleteSel(d, s.sel));
          s.setSel(E.emptySel());
          e.preventDefault();
        }
      } else if (k === 'r' || k === 'R') {
        if (s.tool.kind === 'place') s.setTool({ ...s.tool, rot: ((s.tool.rot + 1) % 4) as 0 | 1 | 2 | 3 });
        else if (s.sel.parts.length) s.editDoc((d) => E.transformParts(d, s.sel.parts, 'rotate'));
        e.preventDefault();
      } else if (k === 'm' || k === 'M') {
        if (s.tool.kind === 'place') s.setTool({ ...s.tool, flip: !s.tool.flip });
        else if (s.sel.parts.length) s.editDoc((d) => E.transformParts(d, s.sel.parts, 'flip'));
        e.preventDefault();
      } else if (k === 'w' || k === 'W') s.setTool({ kind: 'wire' });
      else if (k === 'v' || k === 'V' || k === 's' || k === 'S') s.setTool({ kind: 'select' });
      else if (k === 'l' || k === 'L') s.setTool({ kind: 'label' });
      else if (k === 'p' || k === 'P') s.setTool({ kind: 'probe' });
      else if (k === 'j' || k === 'J') s.setTool({ kind: 'junction' });
      else if (k === 'f' || k === 'F' || k === 'Home') fit();
      else if (k === '+' || k === '=') setView((v) => zoomAt(v, size.w / 2, size.h / 2, 1.25));
      else if (k === '-') setView((v) => zoomAt(v, size.w / 2, size.h / 2, 0.8));
      else if (k === '/') setRouteMode((m) => (m === 'hv' ? 'vh' : 'hv'));
      else if (k.startsWith('Arrow')) {
        const dx = k === 'ArrowLeft' ? -1 : k === 'ArrowRight' ? 1 : 0;
        const dy = k === 'ArrowUp' ? -1 : k === 'ArrowDown' ? 1 : 0;
        if (E.selCount(s.sel)) s.editDoc((d) => E.moveSel(d, s.sel, dx, dy));
        else setView((v) => ({ ...v, x: v.x - dx * 40, y: v.y - dy * 40 }));
        e.preventDefault();
      } else if (k === 'Enter' && wireFrom) setWireFrom(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [readOnly, wireFrom, fit, size.w, size.h, view, S]);

  // reset transient tool state when the tool changes
  useEffect(() => {
    setWireFrom(null);
    setLabelAt(null);
  }, [tool.kind]);

  if (!doc) return null;

  // ───────────── pointer handling ─────────────
  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), z: view.z };
      setDrag(null);
      return;
    }
    const p = toDoc(e.clientX, e.clientY);
    if (e.button === 1 || e.button === 2 || (e.button === 0 && e.altKey) || readOnly) {
      setDrag({ kind: 'pan', sx: e.clientX, sy: e.clientY, px: view.x, py: view.y });
      return;
    }
    const s = S();
    const tl = s.tool;
    const hit = E.hitTest(doc, p, Math.max(0.5, 7 / view.z));
    if (tl.kind === 'place') {
      let id = '';
      s.editDoc((d) => {
        const r = E.addPart(d, tl.type, E.snapPt(p), tl.rot, tl.flip, tl.params);
        id = r.id;
        return r.doc;
      });
      s.setSel({ ...E.emptySel(), parts: [id] });
      if (!e.shiftKey && e.pointerType === 'touch') s.setTool({ kind: 'select' });
      return;
    }
    if (tl.kind === 'wire' || (tl.kind === 'select' && hit?.kind === 'pin' && !e.shiftKey)) {
      const at = hit?.kind === 'pin' ? hit.at : snapToPin(p);
      if (!wireFrom) {
        if (tl.kind === 'select') s.setTool({ kind: 'wire' });
        setWireFrom(at);
        return;
      }
      if (ptEq(at, wireFrom)) {
        setWireFrom(null);
        return;
      }
      const pts = E.route(wireFrom, at, routeMode);
      // stop at a connection point (pin, wire, label), otherwise keep drawing from the end
      const end = E.isConnectionPoint(doc, at);
      s.editDoc((d) => E.addWirePath(d, pts).doc);
      setWireFrom(end ? null : at);
      return;
    }
    if (tl.kind === 'label') {
      // keep the focus change of the following mousedown from blurring (and so closing) the new name field
      e.preventDefault();
      setLabelAt(snapToPin(p));
      setLabelText('');
      return;
    }
    if (tl.kind === 'probe') {
      let id = '';
      s.editDoc((d) => {
        const r = E.addProbe(d, snapToPin(p));
        id = r.id;
        return r.doc;
      });
      s.setSel({ ...E.emptySel(), probes: [id] });
      return;
    }
    if (tl.kind === 'junction') {
      s.editDoc((d) => E.addJunction(d, snapToPin(p)));
      return;
    }
    // select tool
    if (!hit || hit.kind === 'pin') {
      if (!e.shiftKey) s.setSel(E.emptySel());
      if (e.pointerType === 'touch') setDrag({ kind: 'pan', sx: e.clientX, sy: e.clientY, px: view.x, py: view.y });
      else setDrag({ kind: 'box', start: p, cur: p });
      return;
    }
    const key = hit.kind === 'part' ? 'parts' : hit.kind === 'wire' ? 'wires' : hit.kind === 'label' ? 'labels' : hit.kind === 'probe' ? 'probes' : 'junctions';
    const id = hit.id;
    const already = (s.sel[key] as string[]).includes(id);
    let ns: E.Selection;
    if (e.shiftKey) ns = { ...s.sel, [key]: already ? (s.sel[key] as string[]).filter((x) => x !== id) : [...(s.sel[key] as string[]), id] };
    else ns = already ? s.sel : { ...E.emptySel(), [key]: [id] };
    s.setSel(ns);
    setDrag({ kind: 'move', start: E.snapPt(p), dx: 0, dy: 0, moved: false });
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const r = svgRef.current!.getBoundingClientRect();
      const cx = (a.x + b.x) / 2 - r.left;
      const cy = (a.y + b.y) / 2 - r.top;
      setView((v) => zoomAt(v, cx, cy, (pinch.current!.z * (d / pinch.current!.d)) / v.z));
      return;
    }
    const p = toDoc(e.clientX, e.clientY);
    setMouse(p);
    if (!drag) {
      if (nl && !readOnly) S().setHoverNet(nl.netAt(E.snapPt(p)));
      return;
    }
    if (drag.kind === 'pan') setView((v) => ({ ...v, x: drag.px + e.clientX - drag.sx, y: drag.py + e.clientY - drag.sy }));
    else if (drag.kind === 'box') setDrag({ ...drag, cur: p });
    else if (drag.kind === 'move') {
      const q = E.snapPt(p);
      const dx = q.x - drag.start.x;
      const dy = q.y - drag.start.y;
      if (dx !== drag.dx || dy !== drag.dy) setDrag({ ...drag, dx, dy, moved: drag.moved || dx !== 0 || dy !== 0 });
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    if (!drag) return;
    const s = S();
    if (drag.kind === 'box') {
      const b = { x0: Math.min(drag.start.x, drag.cur.x), y0: Math.min(drag.start.y, drag.cur.y), x1: Math.max(drag.start.x, drag.cur.x), y1: Math.max(drag.start.y, drag.cur.y) };
      if (b.x1 - b.x0 > 0.5 || b.y1 - b.y0 > 0.5) {
        const add = E.selectBox(doc, b);
        s.setSel(e.shiftKey ? { parts: [...s.sel.parts, ...add.parts], wires: [...s.sel.wires, ...add.wires], labels: [...s.sel.labels, ...add.labels], probes: [...s.sel.probes, ...add.probes], junctions: [...s.sel.junctions, ...add.junctions] } : add);
      }
    } else if (drag.kind === 'move' && drag.moved) s.editDoc((d) => E.moveSel(d, s.sel, drag.dx, drag.dy));
    setDrag(null);
  };

  const onWheel = (e: React.WheelEvent) => {
    const r = svgRef.current!.getBoundingClientRect();
    setView((v) => zoomAt(v, e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.0015)));
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    if (readOnly) return;
    const p = toDoc(e.clientX, e.clientY);
    const s = S();
    if (s.tool.kind === 'wire') {
      setWireFrom(null);
      return;
    }
    const hit = E.hitTest(doc, p, Math.max(0.5, 7 / view.z));
    if (hit?.kind === 'part') {
      const part = doc.parts.find((q) => q.id === hit.id)!;
      const def = COMPONENT_BY_TYPE[part.type];
      const live = def?.params.find((x) => x.live && x.kind !== 'number');
      if (live) {
        const cur = part.params[live.key];
        let next: string | boolean;
        if (live.kind === 'bool') next = !(cur === true || cur === 'true');
        else if (part.type === 'logic.in') next = String(cur) === '1' ? '0' : '1';
        else {
          const opts = typeof live.options === 'function' ? live.options() : (live.options ?? []);
          const i = opts.findIndex((o) => o.value === String(cur));
          next = opts.length ? opts[(i + 1) % opts.length].value : String(cur);
        }
        s.editDoc((d) => E.setParam(d, part.id, live.key, next));
      }
    }
  };

  const onDrop = (e: React.DragEvent) => {
    const type = e.dataTransfer.getData('application/x-feit-part');
    if (!type || readOnly) return;
    e.preventDefault();
    const p = toDoc(e.clientX, e.clientY);
    let id = '';
    S().editDoc((d) => {
      const r = E.addPart(d, type, E.snapPt(p));
      id = r.id;
      return r.doc;
    });
    S().setSel({ ...E.emptySel(), parts: [id] });
  };

  const commitLabel = () => {
    if (labelAt && labelText.trim()) S().editDoc((d) => E.addLabel(d, labelAt, labelText).doc);
    setLabelAt(null);
  };

  // ───────────── derived render data ─────────────
  const shown = drag?.kind === 'move' && drag.moved ? E.moveSel(doc, sel, drag.dx, drag.dy) : doc;
  const selP = new Set(sel.parts);
  const selW = new Set(sel.wires);
  const selL = new Set(sel.labels);
  const selR = new Set(sel.probes);
  const hoverWires = new Set(hoverNet && nl ? (nl.netByName.get(hoverNet)?.wires ?? []) : []);
  const tAt = res?.kind === 'tran' ? cursorT : null;
  const showValues = overlays && res && (res.kind === 'op' || (res.kind === 'tran' && cursorT !== null) || res.kind === 'phasor' || res.kind === 'digital');

  const netTags: Array<{ at: Pt; text: string; net: string }> = [];
  if (showValues && nl && res) {
    for (const n of nl.nets) {
      if (n.ground) continue;
      let at: Pt | null = null;
      const lab = shown.labels.find((l) => n.labels.includes(l.id));
      if (lab) at = { x: lab.at.x, y: lab.at.y + 1.6 };
      else {
        let best = -1;
        for (const wid of n.wires) {
          const w = shown.wires.find((x) => x.id === wid);
          if (!w) continue;
          const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
          if (L > best) {
            best = L;
            at = { x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 - 0.5 };
          }
        }
        if (!at && n.pins.length > 1) at = { x: n.pins[0].at.x + 0.4, y: n.pins[0].at.y - 0.5 };
      }
      if (!at) continue;
      let text = '';
      if (res.kind === 'phasor') {
        const c = res.v[n.name];
        if (!c) continue;
        // the same magnitude the phasor table shows (peak or RMS), marked as such
        const rmsTag = !!shown.analysis?.phasor?.rms;
        text = `${formatEng(cabs(c) * (rmsTag ? Math.SQRT1_2 : 1), 'V', 3)} ${rmsTag ? 'RMS' : locale === 'mk' ? 'врв.' : 'pk'}∠${cargDeg(c).toFixed(1)}°`;
      } else if (res.kind === 'digital') {
        const L = res.final[n.name];
        if (L === undefined) continue;
        text = '01XZ'[L];
      } else {
        const v = nodeV(res, n.name, tAt);
        if (v === null) continue;
        text = formatEng(v, 'V', 3);
      }
      netTags.push({ at, text, net: n.name });
    }
  }

  const currentArrows: Array<{ at: Pt; ang: number; text: string }> = [];
  if (showValues && res && (res.kind === 'op' || res.kind === 'tran')) {
    for (const part of shown.parts) {
      if (!TWO_PIN.has(part.type)) continue;
      const pins = pinPositions(part);
      if (pins.length !== 2) continue;
      const i1 = pinI(res, part.id, pins[0].def.id, tAt);
      if (i1 === null || Math.abs(i1) < 1e-12) continue;
      const [a, b] = i1 > 0 ? [pins[0].at, pins[1].at] : [pins[1].at, pins[0].at];
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const off = { x: -Math.sin(ang) * 1.9, y: Math.cos(ang) * 1.9 };
      currentArrows.push({ at: { x: mid.x + off.x, y: mid.y + off.y }, ang, text: formatEng(Math.abs(i1), 'A', 3) });
    }
  }

  const targets = lesson && !readOnly ? lessonTargets2d(shown, lesson) : [];
  const ghost: PartInst | null = !readOnly && tool.kind === 'place' && mouse ? { id: '__ghost', type: tool.type, ref: '', x: Math.round(mouse.x), y: Math.round(mouse.y), rot: tool.rot, flip: tool.flip, params: { ...(tool.params ?? {}) } } : null;
  if (ghost) {
    const def = COMPONENT_BY_TYPE[ghost.type];
    if (def) for (const p of def.params) if (ghost.params[p.key] === undefined) ghost.params[p.key] = p.default;
  }
  const wirePreview = wireFrom && mouse ? E.route(wireFrom, snapToPin(mouse), routeMode) : null;
  const hoverPin = !readOnly && mouse && (tool.kind === 'wire' || tool.kind === 'select') ? E.hitTest(shown, mouse, Math.max(0.5, 7 / view.z)) : null;

  const cursorCls = tool.kind === 'select' ? (drag?.kind === 'pan' ? 'grabbing' : 'default') : 'crosshair';
  const empty = shown.parts.length === 0 && shown.wires.length === 0;

  return (
    <div className="canvas-wrap" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
      <svg
        ref={svgRef}
        className="schematic"
        width={size.w}
        height={size.h}
        style={{ cursor: cursorCls }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={() => setMouse(null)}
        onWheel={onWheel}
        onDoubleClick={onDoubleClick}
        onContextMenu={(e) => e.preventDefault()}
        role="application"
        tabIndex={readOnly ? -1 : 0}
        aria-label={`${t('view2d')}: ${shown.parts.length} ${t('parts').toLowerCase()}, ${shown.wires.length} ${locale === 'mk' ? 'жици' : 'wires'}`}
        data-testid="schematic"
      >
        <defs>
          <pattern id="grid1" width={view.z} height={view.z} patternUnits="userSpaceOnUse" x={view.x} y={view.y}>
            <circle cx={0} cy={0} r={view.z > 9 ? 0.9 : 0.5} fill="var(--grid)" />
          </pattern>
          <radialGradient id="ledGlow">
            <stop offset="0%" stopColor="#ff5252" stopOpacity="0.9" />
            <stop offset="100%" stopColor="#ff5252" stopOpacity="0" />
          </radialGradient>
          <marker id="arrowI" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto">
            <path d="M0 0L10 5L0 10z" fill="var(--current)" />
          </marker>
        </defs>
        <rect x={0} y={0} width={size.w} height={size.h} fill="url(#grid1)" />
        <g transform={`translate(${view.x} ${view.y}) scale(${view.z})`}>
          {/* wires */}
          {shown.wires.map((w) => (
            <line
              key={w.id}
              x1={w.a.x}
              y1={w.a.y}
              x2={w.b.x}
              y2={w.b.y}
              className={`wire${selW.has(w.id) ? ' sel' : ''}${hoverWires.has(w.id) ? ' hot' : ''}`}
              strokeWidth={STROKE * 1.1}
              data-wire={w.id}
            />
          ))}
          {nl?.junctionDots.map((p, i) => <circle key={`jd${i}`} cx={p.x} cy={p.y} r={0.32} className="jdot" />)}
          {shown.junctions.map((j) => (
            <circle key={j.id} cx={j.at.x} cy={j.at.y} r={0.36} className={`jdot${sel.junctions.includes(j.id) ? ' sel' : ''}`} />
          ))}
          {/* parts */}
          {shown.parts.map((p) => {
            const glow = res && (p.type === 'led' || p.type === 'opto.4n25') ? ledLevel(res, p.id, tAt, p.type === 'led' ? 'A' : '1') : null;
            const segs = res && p.type === 'display.7seg' ? segmentsLit(res, p.id, tAt) : null;
            return <PartSymbol key={p.id} part={p} selected={selP.has(p.id)} glow={glow} litSegments={segs} showPins={tool.kind === 'wire'} />;
          })}
          {/* labels */}
          {shown.labels.map((l) => {
            const w = Math.max(2, l.name.length * 0.72 + 1.2);
            return (
              <g key={l.id} className={`netlabel${selL.has(l.id) ? ' sel' : ''}`}>
                <path d={`M${l.at.x} ${l.at.y}l0.8 -0.8h${w}v1.6h-${w}z`} />
                <text x={l.at.x + 1.2} y={l.at.y + 0.4} fontSize={1}>
                  {l.name}
                </text>
              </g>
            );
          })}
          {/* probes */}
          {shown.probes.map((p) => (
            <g key={p.id} className={`probe${selR.has(p.id) ? ' sel' : ''}`} data-probe={p.name}>
              <path d={`M${p.at.x} ${p.at.y}l0.5 -1.2h1.4v-1.8h-1.8v1.8`} stroke={p.color} fill="none" strokeWidth={0.18} />
              <circle cx={p.at.x} cy={p.at.y} r={0.3} fill={p.color} />
              <text x={p.at.x + 2.2} y={p.at.y - 1.6} fontSize={1} fill={p.color} fontWeight={600}>
                {p.name}
              </text>
              {p.ref ? <path d={`M${p.ref.x - 0.5} ${p.ref.y}h1M${p.ref.x} ${p.ref.y - 0.5}v1`} stroke={p.color} strokeWidth={0.15} /> : null}
            </g>
          ))}
          {/* result overlays */}
          {netTags.map((n) => (
            <g key={`nt${n.net}`} className={`vtag${stale ? ' stale' : ''}`} data-net={n.net}>
              <rect x={n.at.x - 0.1} y={n.at.y - 0.95} width={n.text.length * 0.56 + 0.4} height={1.2} rx={0.2} />
              <text x={n.at.x + 0.1} y={n.at.y} fontSize={0.9}>
                {n.text}
              </text>
            </g>
          ))}
          {currentArrows.map((c, i) => (
            <g key={`ia${i}`} className={`itag${stale ? ' stale' : ''}`}>
              <line x1={c.at.x - Math.cos(c.ang) * 1.1} y1={c.at.y - Math.sin(c.ang) * 1.1} x2={c.at.x + Math.cos(c.ang) * 1.1} y2={c.at.y + Math.sin(c.ang) * 1.1} markerEnd="url(#arrowI)" />
              <text x={c.at.x} y={c.at.y + (Math.abs(Math.sin(c.ang)) > 0.5 ? 0.3 : -0.4)} dx={Math.abs(Math.sin(c.ang)) > 0.5 ? 0.9 : 0} fontSize={0.8} textAnchor={Math.abs(Math.sin(c.ang)) > 0.5 ? 'start' : 'middle'}>
                {c.text}
              </text>
            </g>
          ))}
          {res &&
            shown.parts.map((p) => {
              const st = ['diode', 'zener', 'led', 'npn', 'pnp', 'nmos', 'pmos', 'opamp', 'comparator'].includes(p.type) ? partState(res, p.id, tAt) : null;
              const meter = (res.kind === 'op' || res.kind === 'tran' || res.kind === 'phasor') && COMPONENT_BY_TYPE[p.type]?.instrument && p.type !== 'scope.probe' && p.type !== 'fgen' && p.type !== 'vps' ? res.meters[p.id] : undefined;
              const lp = p.type === 'logic.probe' ? (res.kind === 'digital' ? res.final[res.pinNet[p.id]?.A ?? ''] : logicLevel(nodeV(res, res.pinNet[p.id]?.A, tAt))) : undefined;
              if (!st && !meter && lp === undefined) return null;
              const b = E.partBox(p);
              return (
                <g key={`st${p.id}`}>
                  {st && STATE_TEXT[st] ? (
                    <text x={b.x0} y={b.y1 + 1.1} fontSize={0.8} className="statetag" data-ref={p.ref} data-state={st}>
                      {tr(STATE_TEXT[st], locale)}
                    </text>
                  ) : null}
                  {meter ? (
                    <g className={`lcd${stale ? ' stale' : ''}`} data-meter={p.id}>
                      <rect x={b.x1 + 0.4} y={b.y0 - 0.2} width={7.6} height={1.8} rx={0.25} />
                      <text x={b.x1 + 0.7} y={b.y0 + 1.15} fontSize={1.05}>
                        {readingText(meter)}
                      </text>
                    </g>
                  ) : null}
                  {lp !== undefined ? (
                    <text x={p.x + 0.8} y={p.y - 1.4} fontSize={1.1} className={`lptag l${lp ?? 'x'}`}>
                      {lp === null || lp === undefined ? 'X' : typeof lp === 'number' ? '01XZ'[lp] : 'X'}
                    </text>
                  ) : null}
                </g>
              );
            })}
          {/* lesson targets */}
          {targets.map((p, i) => (
            <circle key={`tg${i}`} cx={p.x} cy={p.y} r={0.9} className="target" />
          ))}
          {/* tool previews */}
          {ghost ? <PartSymbol part={ghost} ghost /> : null}
          {wirePreview ? <polyline points={wirePreview.map((q) => `${q.x},${q.y}`).join(' ')} className="wire preview" strokeWidth={STROKE} /> : null}
          {hoverPin?.kind === 'pin' ? <circle cx={hoverPin.at.x} cy={hoverPin.at.y} r={0.55} className="snapring" /> : null}
          {mouse && tool.kind === 'wire' && hoverPin?.kind !== 'pin' ? <circle cx={Math.round(mouse.x)} cy={Math.round(mouse.y)} r={0.3} className="snapdot" /> : null}
          {drag?.kind === 'box' ? (
            <rect x={Math.min(drag.start.x, drag.cur.x)} y={Math.min(drag.start.y, drag.cur.y)} width={Math.abs(drag.cur.x - drag.start.x)} height={Math.abs(drag.cur.y - drag.start.y)} className="selbox" />
          ) : null}
        </g>
      </svg>
      {labelAt ? (
        <input
          className="label-input"
          autoFocus
          style={{ left: labelAt.x * view.z + view.x + 8, top: labelAt.y * view.z + view.y - 14 }}
          placeholder={locale === 'mk' ? 'име на јазол (пр. OUT)' : 'net name (e.g. OUT)'}
          value={labelText}
          aria-label={t('label')}
          onChange={(e) => setLabelText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commitLabel();
            if (e.key === 'Escape') setLabelAt(null);
          }}
          onBlur={commitLabel}
        />
      ) : null}
      {empty && !readOnly ? <div className="empty-hint">{t('emptyCanvas')}</div> : null}
      <div className="canvas-hud" aria-hidden>
        {mouse ? `x ${Math.round(mouse.x)}  y ${Math.round(mouse.y)}` : ''} · {Math.round(view.z * 6.25)}%{tool.kind === 'wire' ? ` · ${routeMode === 'hv' ? '⌐' : '¬'} (/)` : ''}
        {hoverNet ? ` · ${locale === 'mk' ? 'јазол' : 'net'} ${hoverNet === '0' ? (locale === 'mk' ? '0 (маса)' : '0 (ground)') : hoverNet}` : ''}
      </div>
    </div>
  );
}

function zoomAt(v: { z: number; x: number; y: number }, cx: number, cy: number, f: number) {
  const z = Math.max(3, Math.min(60, v.z * f));
  const k = z / v.z;
  return { z, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k };
}
