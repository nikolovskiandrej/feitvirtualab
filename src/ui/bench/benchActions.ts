// Bench interaction shared by the SVG board view and the 3D bench: what a click on an endpoint does for the
// active tool, the tool hint line, the hover read-out and the placement preview. Both views therefore edit the
// bench identically (and through the same pure operations as the lesson demos).
import { useStore, isStale } from '../store';
import { t, tr } from '../../i18n/i18n';
import { BOARDS, HoleDef } from '../../bench/boards';
import { BenchConversion, BenchDoc, BenchPart, dipHoles, picoHoles, terminalsOf } from '../../bench/benchdoc';
import { COMPONENT_BY_TYPE } from '../../catalog/components';
import { formatEng } from '../../core/units';
import type { AnalysisResult } from '../../sim/run';
import { nodeV } from '../results';
import * as B from './benchEdit';

type Locale = 'mk' | 'en';

export function failText(code: string, detail: string | undefined, locale: Locale): string {
  const mk: Record<string, string> = {
    HOLE_INVALID: 'Тој отвор не постои на оваа плоча.',
    HOLE_OCCUPIED: `Отворот е зафатен${detail ? `: ${detail}` : ''}. Секој отвор прима само еден извод.`,
    DIP_NEEDS_GAP: 'Интегралното коло мора да го премости централниот канал: кликнете отвор во колона e (засек горе) или f (засек долу).',
    SAME_HOLE: 'Два изводи не можат да бидат во ист отвор.',
  };
  const en: Record<string, string> = {
    HOLE_INVALID: 'That hole does not exist on this board.',
    HOLE_OCCUPIED: `The hole is occupied${detail ? `: ${detail}` : ''}. Each hole takes one lead.`,
    DIP_NEEDS_GAP: 'The IC must straddle the centre channel: click a hole in column e (notch up) or f (notch down).',
    SAME_HOLE: 'Two leads cannot share one hole.',
  };
  return (locale === 'mk' ? mk : en)[code] ?? code;
}

/**
 * A message for the learner after a bench click. `transient` marks a progress note (wire started or finished, lead
 * placed): it is announced and then cleared, so it does not stay over the board where the next click goes. A problem
 * (occupied hole, wrong column) stays until it is closed.
 */
export interface BenchMessage {
  text: string;
  transient: boolean;
}
const note = (text: string): BenchMessage => ({ text, transient: true });
const problem = (text: string): BenchMessage => ({ text, transient: false });

/** perform the active bench tool's action on endpoint `hole`; returns a message for the learner (or null) */
export function benchClick(hole: string | null): BenchMessage | null {
  const st = useStore.getState();
  const bench = st.project?.bench;
  const locale = st.locale as Locale;
  const tool = st.benchTool;
  if (!bench) return null;
  if (tool.kind === 'select') {
    st.setBenchSel(hole ? { hole } : {});
    return null;
  }
  if (tool.kind === 'wire') {
    if (!hole) return null;
    if (!tool.from) {
      st.setBenchTool({ ...tool, from: hole });
      return note(locale === 'mk' ? `Почеток: ${hole}. Кликнете на крајниот отвор.` : `Start: ${hole}. Click the end hole.`);
    }
    if (tool.from === hole) {
      st.setBenchTool({ kind: 'wire', color: tool.color });
      return null;
    }
    st.editBench((b) => B.addWire(b, tool.from!, hole, tool.color));
    st.setBenchTool({ kind: 'wire', color: tool.color });
    return note(locale === 'mk' ? `Жица ${tool.from} → ${hole}` : `Wire ${tool.from} → ${hole}`);
  }
  if (tool.kind === 'move-end') {
    if (!hole) return null;
    const moved = B.moveWireEnd(bench, tool.wire, tool.end, hole);
    if (!moved) return problem(failText('SAME_HOLE', undefined, locale));
    st.editBench(() => moved);
    st.setBenchTool({ kind: 'select' });
    st.setBenchSel({ wire: tool.wire });
    return note(locale === 'mk' ? `Крајот на жицата е преместен на ${hole}` : `Wire end moved to ${hole}`);
  }
  if (tool.kind === 'module') {
    if (tool.module === 'pico') {
      if (!hole) return null;
      const r = B.addModule(bench, 'pico', hole);
      if (!r.ok) return problem(locale === 'mk' ? `Pico се поставува преку каналот: пин 1 во колона c (зафатено/невалидно: ${r.detail}).` : `The Pico straddles the channel: pin 1 in column c (busy/invalid: ${r.detail}).`);
      st.editBench(() => r.bench);
    } else {
      const r = B.addModule(bench, tool.module);
      if (r.ok) st.editBench(() => r.bench);
    }
    st.setBenchTool({ kind: 'select' });
    return null;
  }
  if (tool.kind === 'place') {
    if (!hole) return null;
    const occ = B.occupancy(bench);
    const order = B.pinOrder(tool.type, tool.params);
    if (B.isDip(tool.type)) {
      const r = B.placePart(bench, tool.type, { dip: hole }, tool.params);
      if (!r.ok) return problem(failText(r.code, r.detail, locale));
      st.editBench(() => r.bench);
      st.setBenchSel({ part: r.id });
      st.setBenchTool({ kind: 'select' });
      return note(locale === 'mk' ? 'Поставено. Пин 1 е означен со точка; засекот е на страната на пин 1.' : 'Placed. Pin 1 has a dot; the notch is on the pin-1 end.');
    }
    if (occ.has(hole) && !hole.startsWith('T:')) return problem(failText('HOLE_OCCUPIED', `${hole} (${occ.get(hole)})`, locale));
    if (tool.holes.includes(hole)) return problem(failText('SAME_HOLE', undefined, locale));
    const holes = [...tool.holes, hole];
    if (holes.length < order.length) {
      st.setBenchTool({ ...tool, holes });
      return note(`${order[holes.length - 1].name} → ${hole}. ${locale === 'mk' ? 'Следен извод' : 'Next lead'}: ${order[holes.length].name}`);
    }
    const pins: Record<string, string> = {};
    order.forEach((p, k) => (pins[p.id] = holes[k]));
    const r = B.placePart(bench, tool.type, pins, tool.params);
    if (!r.ok) {
      st.setBenchTool({ ...tool, holes: [] });
      return problem(failText(r.code, r.detail, locale));
    }
    st.editBench(() => r.bench);
    st.setBenchTool({ ...tool, holes: [] });
    st.setBenchSel({ part: r.id });
    return note(locale === 'mk' ? 'Поставено. Поставете уште еден ист дел или Esc за избор.' : 'Placed. Place another, or Esc to select.');
  }
  return null;
}

/** toggle a switch-like part parameter (SPST/pushbutton `closed`, SPDT `pos`, DIP switch `sN`) */
export function toggleSwitch(part: BenchPart, key: string): void {
  const st = useStore.getState();
  st.editBench((b) => {
    const p = b.parts.find((x) => x.id === part.id);
    if (!p) return null;
    const cur = p.params[key];
    return B.setBenchParam(b, part.id, key, key === 'pos' ? (cur === 'B' ? 'A' : 'B') : !cur);
  });
  st.setBenchSel({ part: part.id });
}

export function benchToolHint(locale: Locale, readOnly: boolean): string {
  const tool = useStore.getState().benchTool;
  if (readOnly) return locale === 'mk' ? 'Референтно решение (само за читање)' : 'Reference solution (read-only)';
  if (tool.kind === 'wire') return tool.from ? `${t('wire')}: ${tool.from} → ?` : t('wireHint');
  if (tool.kind === 'place') {
    const def = COMPONENT_BY_TYPE[tool.type];
    const order = B.pinOrder(tool.type, tool.params);
    if (B.isDip(tool.type)) return `${tr(def?.title, locale)}: ${locale === 'mk' ? 'кликнете го отворот за пин 1 (колона e = засек горе, f = засек долу)' : 'click the hole for pin 1 (column e = notch up, f = notch down)'}`;
    return `${tr(def?.title, locale)}: ${t('placeHint')} ${order.map((p, k) => (k < tool.holes.length ? `✓${p.name}` : k === tool.holes.length ? `[${p.name}]` : p.name)).join(' → ')}`;
  }
  if (tool.kind === 'module') return tool.module === 'pico' ? (locale === 'mk' ? 'Pico: кликнете отвор во колона c за пин 1 (модулот го премостува каналот)' : 'Pico: click a column-c hole for pin 1 (the module straddles the channel)') : locale === 'mk' ? 'Arduino: кликнете каде било за да се постави до плочата' : 'Arduino: click anywhere to place it next to the board';
  if (tool.kind === 'move-end') return locale === 'mk' ? 'Кликнете го новиот отвор за крајот на жицата' : 'Click the new hole for the wire end';
  return locale === 'mk' ? 'Избор: кликнете дел, жица или отвор · W жица · Del брише · F прикажи сè' : 'Select: click a part, wire or hole · W wire · Del deletes · F fit';
}

/** one-line description of an endpoint: id, row group, occupant, net and its voltage */
export function endpointInfo(bench: BenchDoc, conv: BenchConversion, holeMap: Map<string, HoleDef>, id: string, res: AnalysisResult | null, locale: Locale): string {
  const board = BOARDS[bench.board];
  const h = holeMap.get(id);
  const g = h ? board.groups[h.group] : undefined;
  const term = terminalsOf(board).find((x) => x.id === id);
  const net = conv.netOf(id);
  const v = res && net ? nodeV(res, net) : null;
  const owner = B.occupancy(bench).get(id);
  const stale = isStale(useStore.getState());
  const parts = [id, g ? g.label : term ? term.label : '', owner ? `${locale === 'mk' ? 'зафатен' : 'used'}: ${owner}` : '', net ? `${locale === 'mk' ? 'јазол' : 'net'} ${net}` : '', v !== null ? `${formatEng(v, 'V', 4)}${stale ? ` (${t('stale')})` : ''}` : ''];
  return parts.filter(Boolean).join(' · ');
}

/** holes a placement at `hover` would occupy (preview), with whether it is allowed */
export function placementPreview(bench: BenchDoc, hover: string | null): { holes: string[]; ok: boolean } | null {
  const tool = useStore.getState().benchTool;
  const board = BOARDS[bench.board];
  if (!hover) return null;
  const occ = B.occupancy(bench);
  if (tool.kind === 'place') {
    if (B.isDip(tool.type)) {
      const n = B.pinOrder(tool.type, tool.params).length;
      const m = dipHoles(board, hover, n);
      return m ? { holes: Object.values(m), ok: Object.values(m).every((h) => !occ.has(h)) } : { holes: [hover], ok: false };
    }
    // hovering a hole this part already uses: show it once, as a rejected spot (a click there is refused: SAME_HOLE)
    if (tool.holes.includes(hover)) return { holes: [...tool.holes], ok: false };
    return { holes: [...tool.holes, hover], ok: !occ.has(hover) || hover.startsWith('T:') };
  }
  if (tool.kind === 'module' && tool.module === 'pico') {
    const m = picoHoles(board, hover);
    return m ? { holes: Object.values(m), ok: Object.values(m).every((h) => !occ.has(h)) } : { holes: [hover], ok: false };
  }
  return null;
}

/** delete the selected part or wire */
export function deleteBenchSelection(): boolean {
  const st = useStore.getState();
  const s = st.benchSel;
  if (s.part) st.editBench((b) => B.removePart(b, s.part!));
  else if (s.wire) st.editBench((b) => B.removeWire(b, s.wire!));
  else return false;
  st.setBenchSel({});
  return true;
}
