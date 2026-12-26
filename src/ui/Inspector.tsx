// Right-panel inspector: properties of the selection (2D parts, wires, labels, probes; bench parts, wires, holes),
// live values from the current result, and the analysis settings when nothing is selected.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ParamValue } from '../circuit/doc';
import { COMPONENT_BY_TYPE, inParamRange, paramRange } from '../catalog/components';
import type { ParamDef } from '../catalog/types';
import { parseEng, formatEng, formatEngExact } from '../core/units';
import { buildNetlist, pinPositions } from '../circuit/netlist';
import { useStore, isStale } from './store';
import { t, tr } from '../i18n/i18n';
import * as E from './schematic/edit';
import * as B from './bench/benchEdit';
import { nodeV, pinI, partState, STATE_TEXT } from './results';
import { benchToCircuit } from '../bench/benchdoc';
import { BOARDS, MODULES } from '../bench/boards';
import type { AnalysisSettings } from '../circuit/doc';
import { suggestKind } from '../sim/run';
import { Rich, Unit } from './Rich';

/** a typed value quoted in a message: shown exactly as typed (`…` = literal, never typeset) */
const lit = (s: string) => (s.trim() ? `\`${s.trim().replace(/`/g, 'ˋ')}\`` : '');

export function ParamEditor({ def, value, onChange, params }: { def: ParamDef; value: ParamValue | undefined; onChange: (v: ParamValue) => void; params: Record<string, ParamValue> }) {
  const locale = useStore((s) => s.locale);
  const [text, setText] = useState(String(value ?? def.default));
  const [err, setErr] = useState<string | null>(null);
  // Escape reverts and leaves the field; the blur that follows must not commit the abandoned text
  const cancelled = useRef(false);
  useEffect(() => {
    setText(String(value ?? def.default));
    setErr(null);
  }, [value, def.default]);
  if (def.showIf && !def.showIf(params)) return null;
  const id = `p_${def.key}`;
  const label = (
    <label htmlFor={id}>
      <Rich text={tr(def.label, locale)} />
      {def.unit ? (
        <span className="unit">
          {' ['}
          <Unit u={def.unit} />]
        </span>
      ) : null}
    </label>
  );
  if (def.kind === 'enum') {
    const opts = typeof def.options === 'function' ? def.options() : (def.options ?? []);
    return (
      <div className="field">
        {label}
        <select id={id} value={String(value ?? def.default)} onChange={(e) => onChange(e.target.value)}>
          {opts.map((o) => (
            <option key={o.value} value={o.value}>
              {/* an option can only hold text: the browser draws it outside the page */}
              {tr(o.label, locale)}
            </option>
          ))}
        </select>
      </div>
    );
  }
  if (def.kind === 'bool') {
    const on = value === true || value === 'true';
    return (
      <div className="field row">
        <input id={id} type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} />
        {label}
      </div>
    );
  }
  const commit = () => {
    if (cancelled.current) {
      cancelled.current = false;
      return;
    }
    if (def.kind === 'text') {
      onChange(text.slice(0, 120));
      return;
    }
    const r = parseEng(text, def.unit);
    if (!r.ok) {
      setErr(locale === 'mk' ? `Невалидна вредност (${lit(r.error ?? '')}). Пример: \`4.7k\`, \`100n\`, \`2,2\`` : `Invalid value (${lit(r.error ?? '')}). Example: \`4.7k\`, \`100n\`, \`2.2\``);
      return;
    }
    if (!inParamRange(def, r.value)) {
      // the same bounds the simulator enforces: the value is not applied and the part keeps its previous one
      const passiveNeg = def.gt === 0 && r.value < 0 && ['Ω', 'F', 'H'].includes(def.unit ?? '');
      const range = paramRange(def) ?? '';
      setErr(
        locale === 'mk'
          ? `${tr(def.label, 'mk')}: дозволено е ${range} (внесено: ${lit(text)}).${passiveNeg ? ' Пасивен елемент нема негативна вредност; за краток спој користете жица.' : ''} Пример: ${lit(String(def.default))}`
          : `${tr(def.label, 'en')}: allowed ${range} (entered: ${lit(text)}).${passiveNeg ? ' A passive part has no negative value; use a wire for a short circuit.' : ''} Example: ${lit(String(def.default))}`,
      );
      return;
    }
    setErr(null);
    if (text.trim() !== String(value)) onChange(text.trim());
  };
  return (
    <div className="field">
      {label}
      <input
        id={id}
        value={text}
        aria-invalid={!!err}
        aria-describedby={err ? `${id}_e` : undefined}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') {
            // revert and leave the field: the next Escape reaches the canvas (clears the selection)
            cancelled.current = true;
            setText(String(value ?? def.default));
            setErr(null);
            e.currentTarget.blur();
            e.preventDefault();
          }
        }}
        title={def.hint ? tr(def.hint, locale) : undefined}
      />
      {err ? (
        <div className="err" id={`${id}_e`} role="alert">
          <Rich text={err} />
        </div>
      ) : def.hint ? (
        <div className="muted small">{tr(def.hint, locale)}</div>
      ) : null}
    </div>
  );
}

function Values({ rows }: { rows: Array<[string, string]> }) {
  if (!rows.length) return null;
  return (
    <table className="kv">
      <tbody>
        {rows.map(([k, v], i) => (
          <tr key={i}>
            <th>
              <Rich text={k} />
            </th>
            <td>
              <Rich text={v} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function AnalysisPanel() {
  const project = useStore((s) => s.project);
  const locale = useStore((s) => s.locale);
  if (!project) return null;
  const a = project.doc.analysis;
  const S = useStore.getState;
  const upd = (patch: Partial<AnalysisSettings>) => S().editDoc((d) => E.touch({ ...d, analysis: { ...d.analysis, ...patch } }));
  const sources = project.doc.parts.filter((p) => ['vdc', 'vsrc', 'idc', 'isrc', 'resistor', 'pot'].includes(p.type));
  const auto = suggestKind(project.doc);
  return (
    <section className="panel-sec" aria-label={t('analysis')}>
      <h3>{t('analysis')}</h3>
      <div className="field">
        <label htmlFor="an-kind">{locale === 'mk' ? 'Вид' : 'Kind'}</label>
        <select id="an-kind" value={a.kind} onChange={(e) => upd({ kind: e.target.value as AnalysisSettings['kind'] })} data-testid="analysis-kind">
          {(['op', 'tran', 'ac', 'phasor', 'dcsweep', 'digital'] as const).map((k) => (
            <option key={k} value={k}>
              {t(`an.${k}` as 'an.op')}
              {k === auto ? (locale === 'mk' ? ' (препорачано)' : ' (suggested)') : ''}
            </option>
          ))}
        </select>
      </div>
      {a.kind === 'tran' ? (
        <div className="grid2">
          <Num label={locale === 'mk' ? 'Крај (tstop)' : 'Stop time'} path="tran.tstop" unit="s" value={a.tran.tstop} bounds={{ gt: 0, max: 100 }} onSet={(v) => upd({ tran: { ...a.tran, tstop: v } })} />
          <Num label={locale === 'mk' ? 'Чекор на запис' : 'Output step'} path="tran.tstep" unit="s" value={a.tran.tstep} bounds={{ gt: 0, max: a.tran.tstop }} onSet={(v) => upd({ tran: { ...a.tran, tstep: v } })} />
        </div>
      ) : null}
      {a.kind === 'ac' ? (
        <>
          <div className="grid2">
            <Num label="f start" path="ac.fstart" unit="Hz" value={a.ac.fstart} bounds={{ min: 1e-3, max: a.ac.fstop / 1.01 }} onSet={(v) => upd({ ac: { ...a.ac, fstart: v } })} />
            <Num label="f stop" path="ac.fstop" unit="Hz" value={a.ac.fstop} bounds={{ min: a.ac.fstart * 1.01, max: 1e9 }} onSet={(v) => upd({ ac: { ...a.ac, fstop: v } })} />
          </div>
          <div className="grid2">
            <NetPick label={locale === 'mk' ? 'Влез (референца)' : 'Input (reference)'} path="ac.input" value={a.ac.input ?? ''} onSet={(v) => upd({ ac: { ...a.ac, input: v || undefined } })} />
            <NetPick label={locale === 'mk' ? 'Излез' : 'Output'} path="ac.output" value={a.ac.output ?? ''} onSet={(v) => upd({ ac: { ...a.ac, output: v || undefined } })} />
          </div>
          <p className="muted small">{locale === 'mk' ? 'Изворите со „AC амплитуда“ се побуда; засилувањето е излез/влез (dB) и фазата во степени.' : 'Sources with an “AC magnitude” drive the circuit; gain is output/input (dB), phase in degrees.'}</p>
        </>
      ) : null}
      {a.kind === 'phasor' ? (
        <div className="grid2">
          <Num label={locale === 'mk' ? 'Фреквенција' : 'Frequency'} path="phasor.freq" unit="Hz" value={a.phasor.freq} bounds={{ min: 1e-3, max: 1e9 }} onSet={(v) => upd({ phasor: { ...a.phasor, freq: v } })} />
          <div className="field row">
            <input id="ph-rms" type="checkbox" checked={a.phasor.rms} onChange={(e) => upd({ phasor: { ...a.phasor, rms: e.target.checked } })} />
            <label htmlFor="ph-rms">{locale === 'mk' ? 'Ефективни вредности (RMS)' : 'RMS values'}</label>
          </div>
        </div>
      ) : null}
      {a.kind === 'dcsweep' ? (
        <>
          <div className="field">
            <label htmlFor="dc-src">{locale === 'mk' ? 'Извор/елемент' : 'Source/element'}</label>
            <select id="dc-src" value={a.dc.source} onChange={(e) => {
              const p = project.doc.parts.find((q) => q.id === e.target.value);
              const param = p ? (p.type === 'vdc' ? 'V' : p.type === 'idc' ? 'I' : p.type === 'resistor' ? 'R' : p.type === 'pot' ? 'pos' : 'dc') : 'dc';
              upd({ dc: { ...a.dc, source: e.target.value, param } });
            }}>
              <option value="">—</option>
              {sources.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.ref}
                </option>
              ))}
            </select>
          </div>
          <div className="grid2">
            <Num label={locale === 'mk' ? 'Од' : 'From'} path="dc.start" unit="" value={a.dc.start} onSet={(v) => upd({ dc: { ...a.dc, start: v } })} />
            <Num label={locale === 'mk' ? 'До' : 'To'} path="dc.stop" unit="" value={a.dc.stop} onSet={(v) => upd({ dc: { ...a.dc, stop: v } })} />
          </div>
          <Num path="dc.points" label={locale === 'mk' ? 'Точки' : 'Points'} unit="" value={a.dc.points} bounds={{ min: 2, max: 2001, integer: true }} onSet={(v) => upd({ dc: { ...a.dc, points: v } })} />
        </>
      ) : null}
      {a.kind === 'digital' ? (
        <div className="field">
          <label htmlFor="dg-start">{locale === 'mk' ? 'Почетна состојба' : 'Start-up state'}</label>
          <select id="dg-start" value={a.startupLogic} onChange={(e) => upd({ startupLogic: e.target.value as '0' | 'X' })}>
            <option value="0">0</option>
            <option value="X">X ({locale === 'mk' ? 'непознато' : 'unknown'})</option>
          </select>
        </div>
      ) : null}
    </section>
  );
}

interface NumBounds {
  min?: number;
  max?: number;
  gt?: number;
  integer?: boolean;
}

function Num({ label, unit, value, onSet, path, bounds = {} }: { label: string; unit: string; value: number; onSet: (v: number) => void; path: string; bounds?: NumBounds }) {
  const locale = useStore((s) => s.locale);
  // shown exactly and as short as exactness allows (159.15 stays 159.15, 2.5 ms is “2.5m”, not “2.500m”); leaving an
  // untouched field commits nothing, so the value never drifts to its display and a result is not made stale by a
  // mere focus change
  const shown = formatEngExact(value, '', 1).replace(/\s/g, '');
  const [txt, setTxt] = useState(shown);
  const [err, setErr] = useState<string | null>(null);
  const cancelled = useRef(false);
  useEffect(() => {
    setTxt(shown);
    setErr(null);
  }, [shown]);
  const id = `an_${path.replace(/\W/g, '_')}`;
  const commit = () => {
    if (cancelled.current) {
      cancelled.current = false;
      return;
    }
    if (txt === shown) return setErr(null);
    const r = parseEng(txt, unit || undefined);
    if (!r.ok) return setErr(locale === 'mk' ? `Невалидна вредност (${lit(r.error ?? '')}). Пример: \`10m\`, \`1k\`, \`2,5\`` : `Invalid value (${lit(r.error ?? '')}). Example: \`10m\`, \`1k\`, \`2.5\``);
    // an out-of-range setting is refused (never silently clamped): the analysis keeps its previous value
    const fmt = (x: number) => (bounds.integer ? String(x) : formatEngExact(x, unit, 1).replace(/\s+/g, ' '));
    const range = [bounds.gt !== undefined ? `> ${fmt(bounds.gt)}` : bounds.min !== undefined ? `≥ ${fmt(bounds.min)}` : '', bounds.max !== undefined ? `≤ ${fmt(bounds.max)}` : ''].filter(Boolean).join(locale === 'mk' ? ' и ' : ' and ');
    if (!inParamRange(bounds, r.value) || (bounds.integer && !Number.isInteger(r.value)))
      return setErr(locale === 'mk' ? `Дозволено: ${range}${bounds.integer ? ', цел број' : ''} (внесено: ${lit(txt)}). Поставката не е променета.` : `Allowed: ${range}${bounds.integer ? ', a whole number' : ''} (entered: ${lit(txt)}). The setting was not changed.`);
    setErr(null);
    if (r.value !== value) onSet(r.value);
  };
  return (
    <div className="field">
      <label htmlFor={id}>
        <Rich text={label} />
        {unit ? (
          <span className="unit">
            {' ['}
            <Unit u={unit} />]
          </span>
        ) : null}
      </label>
      <input
        id={id}
        value={txt}
        aria-invalid={!!err}
        aria-describedby={err ? `${id}_e` : undefined}
        onChange={(e) => setTxt(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          else if (e.key === 'Escape') {
            cancelled.current = true;
            setTxt(shown);
            setErr(null);
            e.currentTarget.blur();
            e.preventDefault();
          }
        }}
        data-testid={`an-${path}`}
      />
      {err ? (
        <div className="err" id={`${id}_e`} role="alert" data-testid={`an-${path}-err`}>
          <Rich text={err} />
        </div>
      ) : null}
    </div>
  );
}

function NetPick({ label, path, value, onSet }: { label: string; path: string; value: string; onSet: (v: string) => void }) {
  const doc = useStore((s) => s.project?.doc);
  const nets = useMemo(() => (doc ? buildNetlist(doc).nets.filter((n) => !n.ground).map((n) => n.name) : []), [doc]);
  // ids come from the setting path: a label with only Cyrillic letters would leave nothing after stripping \W
  const id = `np_${path.replace(/\W/g, '_')}`;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onSet(e.target.value)} data-testid={`an-${path}`}>
        <option value="">{path.endsWith('input') ? '(1 V)' : '—'}</option>
        {nets.map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
    </div>
  );
}

function Inspector2D() {
  const project = useStore((s) => s.project)!;
  const sel = useStore((s) => s.sel);
  const run = useStore((s) => s.run);
  const cursorT = useStore((s) => s.cursorT);
  const locale = useStore((s) => s.locale);
  const S = useStore.getState;
  const doc = project.doc;
  const res = run.target === '2d' && run.result?.ok ? run.result : null;
  const stale = isStale({ run, project });
  const n = E.selCount(sel);
  const nl = useMemo(() => buildNetlist(doc), [doc]);
  const tAt = res?.kind === 'tran' ? cursorT : null;

  if (n === 0)
    return (
      <>
        <section className="panel-sec">
          <h3>{t('inspector')}</h3>
          <p className="muted">{t('nothingSelected')}</p>
          <Values
            rows={[
              [t('parts'), String(doc.parts.length)],
              [locale === 'mk' ? 'Жици' : 'Wires', String(doc.wires.length)],
              [locale === 'mk' ? 'Јазли' : 'Nets', String(nl.nets.length)],
            ]}
          />
        </section>
        <AnalysisPanel />
      </>
    );
  if (n > 1)
    return (
      <section className="panel-sec">
        <h3>
          {n} {locale === 'mk' ? 'избрани елементи' : 'items selected'}
        </h3>
        <div className="btnrow">
          <button onClick={() => S().editDoc((d) => E.transformParts(d, sel.parts, 'rotate'))}>{t('rotate')} (R)</button>
          <button onClick={() => S().editDoc((d) => E.transformParts(d, sel.parts, 'flip'))}>{t('flip')} (M)</button>
          <button className="danger" onClick={() => (S().editDoc((d) => E.deleteSel(d, sel)), S().setSel(E.emptySel()))}>
            {t('delete')} (Del)
          </button>
        </div>
      </section>
    );
  if (sel.parts.length === 1) {
    const part = doc.parts.find((p) => p.id === sel.parts[0]);
    if (!part) return null;
    const def = COMPONENT_BY_TYPE[part.type];
    const pins = pinPositions(part);
    const rows: Array<[string, string]> = [];
    if (res) {
      for (const q of pins) {
        const net = nl.pinNet[part.id]?.[q.def.id];
        const v = nodeV(res, net, tAt);
        const i = pinI(res, part.id, q.def.id, tAt);
        rows.push([`${q.def.name}${q.def.num ? ` (${q.def.num})` : ''}`, `${net ?? '—'}${v !== null ? ` · ${formatEng(v, 'V', 4)}` : ''}${i !== null ? ` · I=${formatEng(i, 'A', 3)}` : ''}`]);
      }
      if (res.kind === 'op') {
        const pw = res.power[part.id];
        if (pw !== undefined) rows.push([locale === 'mk' ? 'Моќност (апсорбирана)' : 'Power (absorbed)', formatEng(pw, 'W', 3)]);
        const info = res.parts[part.id]?.[0];
        if (info?.values) for (const [k, v] of Object.entries(info.values)) if (Number.isFinite(v)) rows.push([k, formatEng(v, /^v/.test(k) ? 'V' : /^i/.test(k) ? 'A' : '', 4)]);
      }
      const st = partState(res, part.id, tAt);
      if (st) rows.push([locale === 'mk' ? 'Состојба' : 'State', tr(STATE_TEXT[st], locale) || st]);
      const m = 'meters' in res ? res.meters[part.id] : undefined;
      if (m) rows.push([t('reading'), m.value !== null ? formatEng(m.value, m.unit, 5) : m.status]);
    } else for (const q of pins) rows.push([`${q.def.name}${q.def.num ? ` (${q.def.num})` : ''}`, nl.pinNet[part.id]?.[q.def.id] ?? '—']);
    return (
      <section className="panel-sec" aria-label={t('inspector')}>
        <h3>
          <input className="refedit" defaultValue={part.ref} key={part.id + part.ref} aria-label="Ref" onBlur={(e) => S().editDoc((d) => E.setRef(d, part.id, e.target.value))} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
          <span>{def ? tr(def.title, locale) : part.type}</span>
        </h3>
        {def?.description ? <p className="muted small">{tr(def.description, locale)}</p> : null}
        {def?.params.map((pd) => (
          <ParamEditor key={`${part.id} ${pd.key}`} def={pd} value={part.params[pd.key]} params={part.params} onChange={(v) => S().editDoc((d) => E.setParam(d, part.id, pd.key, v))} />
        ))}
        <div className="btnrow">
          <button onClick={() => S().editDoc((d) => E.transformParts(d, [part.id], 'rotate'))}>{t('rotate')} (R)</button>
          <button onClick={() => S().editDoc((d) => E.transformParts(d, [part.id], 'flip'))}>{t('flip')} (M)</button>
          {E.canReverse(part) ? (
            <button onClick={() => S().editDoc((d) => E.reverseParts(d, [part.id]))} data-testid="btn-reverse" title={locale === 'mk' ? 'Изводите си ги менуваат местата, жиците остануваат: елементот е поврзан обратно.' : 'The terminals swap places and the wires stay: the element is connected the other way round.'}>
              ⇄ {locale === 'mk' ? 'Обрни поларитет' : 'Reverse polarity'}
            </button>
          ) : null}
          <button className="danger" onClick={() => (S().editDoc((d) => E.deleteSel(d, sel)), S().setSel(E.emptySel()))}>
            {t('delete')}
          </button>
        </div>
        <h4>
          {locale === 'mk' ? 'Изводи и вредности' : 'Pins and values'} {stale && res ? <span className="badge warn">{t('stale')}</span> : null}
        </h4>
        <Values rows={rows} />
        {def ? (
          <p className="muted small">
            {locale === 'mk' ? 'Модел' : 'Model'}: {def.fidelity(part.params)} · {def.courses.join(', ')}
          </p>
        ) : null}
      </section>
    );
  }
  if (sel.wires.length === 1) {
    const net = nl.wireNet[sel.wires[0]];
    const N = net ? nl.netByName.get(net) : undefined;
    const v = nodeV(res, net, tAt);
    return (
      <section className="panel-sec">
        <h3>{t('wire')}</h3>
        <Values
          rows={[
            [locale === 'mk' ? 'Јазол' : 'Net', net === '0' ? (locale === 'mk' ? '0 (маса)' : '0 (ground)') : (net ?? '—')],
            ...(v !== null ? ([[locale === 'mk' ? 'Напон во однос на маса' : 'Voltage to ground', formatEng(v, 'V', 4)]] as Array<[string, string]>) : []),
            [locale === 'mk' ? 'Поврзани изводи' : 'Connected pins', N ? N.pins.map((p) => `${p.ref}.${p.pinName}`).join(', ') || '—' : '—'],
          ]}
        />
        <button className="danger" onClick={() => (S().editDoc((d) => E.deleteSel(d, sel)), S().setSel(E.emptySel()))}>
          {t('delete')}
        </button>
      </section>
    );
  }
  if (sel.labels.length === 1) {
    const l = doc.labels.find((x) => x.id === sel.labels[0]);
    if (!l) return null;
    return (
      <section className="panel-sec">
        <h3>{t('label')}</h3>
        <div className="field">
          <label htmlFor="lab-name">{locale === 'mk' ? 'Име (исти имиња = ист јазол; GND = маса)' : 'Name (same names = same net; GND = ground)'}</label>
          <input id="lab-name" defaultValue={l.name} key={l.id} onBlur={(e) => S().editDoc((d) => E.setLabelName(d, l.id, e.target.value))} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
        </div>
        <button className="danger" onClick={() => (S().editDoc((d) => E.deleteSel(d, sel)), S().setSel(E.emptySel()))}>
          {t('delete')}
        </button>
      </section>
    );
  }
  if (sel.probes.length === 1) {
    const p = doc.probes.find((x) => x.id === sel.probes[0]);
    if (!p) return null;
    const net = nl.netAt(p.at);
    const refNet = p.ref ? nl.netAt(p.ref) : '0';
    return (
      <section className="panel-sec">
        <h3>
          {t('probe')} {p.name}
        </h3>
        <div className="field">
          <label htmlFor="pr-name">{locale === 'mk' ? 'Име' : 'Name'}</label>
          <input id="pr-name" defaultValue={p.name} key={p.id} onBlur={(e) => S().editDoc((d) => E.setProbe(d, p.id, { name: e.target.value.trim().slice(0, 20) || p.name }))} />
        </div>
        <div className="field">
          <label htmlFor="pr-col">{locale === 'mk' ? 'Боја' : 'Colour'}</label>
          <input id="pr-col" type="color" value={p.color} onChange={(e) => S().editDoc((d) => E.setProbe(d, p.id, { color: e.target.value }))} />
        </div>
        <Values
          rows={[
            [locale === 'mk' ? 'Јазол' : 'Net', net ?? (locale === 'mk' ? 'не е на јазол' : 'not on a net')],
            [t('reference'), refNet === '0' || !refNet ? (locale === 'mk' ? 'маса (0)' : 'ground (0)') : refNet],
          ]}
        />
        {p.ref ? <button onClick={() => S().editDoc((d) => E.setProbe(d, p.id, { ref: undefined }))}>{locale === 'mk' ? 'Референца: маса' : 'Reference: ground'}</button> : null}
        <p className="muted small">{locale === 'mk' ? 'Сондата мери напон во однос на масата (или во однос на избрана референтна точка за диференцијално мерење).' : 'The probe measures voltage to ground (or to a chosen reference point for a differential measurement).'}</p>
        <button className="danger" onClick={() => (S().editDoc((d) => E.deleteSel(d, sel)), S().setSel(E.emptySel()))}>
          {t('delete')}
        </button>
      </section>
    );
  }
  return null;
}

function InspectorBench() {
  const project = useStore((s) => s.project)!;
  const bsel = useStore((s) => s.benchSel);
  const run = useStore((s) => s.run);
  const locale = useStore((s) => s.locale);
  const S = useStore.getState;
  const bench = project.bench!;
  const conv = useMemo(() => benchToCircuit(bench), [bench]);
  const board = BOARDS[bench.board];
  const res = run.target === 'bench' && run.result?.ok ? run.result : null;
  const groupOf = (h: string) => {
    const hd = board.holes.find((x) => x.id === h);
    return hd ? board.groups[hd.group] : undefined;
  };
  const holeRow = (h: string): string => {
    const g = groupOf(h);
    const net = conv.netOf(h);
    const v = nodeV(res, net);
    return `${g ? g.label : h}${net ? ` · ${net === '0' ? (locale === 'mk' ? 'маса' : 'ground') : net}` : ''}${v !== null ? ` · ${formatEng(v, 'V', 3)}` : ''}`;
  };
  if (bsel.part) {
    const part = bench.parts.find((p) => p.id === bsel.part);
    if (!part) return null;
    const def = COMPONENT_BY_TYPE[part.type];
    return (
      <section className="panel-sec">
        <h3>
          {part.ref} <span>{def ? tr(def.title, locale) : part.type}</span>
        </h3>
        {def?.params.map((pd) => (
          <ParamEditor key={`${part.id} ${pd.key}`} def={pd} value={part.params[pd.key]} params={part.params} onChange={(v) => S().editBench((b) => B.setBenchParam(b, part.id, pd.key, v))} />
        ))}
        <h4>{locale === 'mk' ? 'Изводи → отвори' : 'Leads → holes'}</h4>
        <Values
          rows={B.pinOrder(part.type, part.params).map((pd) => {
            const h = part.pins[pd.id];
            const i = pinI(res, part.id, pd.id);
            return [`${pd.name}${pd.num ? ` (${pd.num})` : ''}`, `${h ?? '—'}${h ? ` · ${holeRow(h)}` : ''}${i !== null && Math.abs(i) > 1e-9 ? ` · I=${formatEng(i, 'A', 3)}` : ''}`];
          })}
        />
        <button className="danger" onClick={() => (S().editBench((b) => B.removePart(b, part.id)), S().setBenchSel({}))}>
          {t('delete')} (Del)
        </button>
      </section>
    );
  }
  if (bsel.wire) {
    const w = bench.wires.find((x) => x.id === bsel.wire);
    if (!w) return null;
    return (
      <section className="panel-sec">
        <h3>{t('wire')}</h3>
        <Values
          rows={[
            [locale === 'mk' ? 'Почеток' : 'Start', `${w.a} · ${holeRow(w.a)}`],
            [locale === 'mk' ? 'Крај' : 'End', `${w.b} · ${holeRow(w.b)}`],
          ]}
        />
        <div className="palette">
          {B.WIRE_PALETTE.map((c) => (
            <button key={c} className={`swatch${w.color === c ? ' on' : ''}`} style={{ background: c }} aria-label={c} onClick={() => S().editBench((b) => B.setWireColor(b, w.id, c))} />
          ))}
        </div>
        <div className="btnrow">
          <button onClick={() => S().setBenchTool({ kind: 'move-end', wire: w.id, end: 'a' })}>{locale === 'mk' ? 'Премести почеток' : 'Move start'}</button>
          <button onClick={() => S().setBenchTool({ kind: 'move-end', wire: w.id, end: 'b' })}>{locale === 'mk' ? 'Премести крај' : 'Move end'}</button>
          <button className="danger" onClick={() => (S().editBench((b) => B.removeWire(b, w.id)), S().setBenchSel({}))}>
            {t('delete')}
          </button>
        </div>
      </section>
    );
  }
  if (bsel.hole) {
    const g = groupOf(bsel.hole);
    const net = conv.netOf(bsel.hole);
    const holes = net ? conv.holesOf(net) : [];
    return (
      <section className="panel-sec">
        <h3>
          {locale === 'mk' ? 'Отвор' : 'Hole'} {bsel.hole}
        </h3>
        <Values
          rows={[
            [locale === 'mk' ? 'Група' : 'Group', g ? `${g.label} (${g.kind})` : '—'],
            [locale === 'mk' ? 'Сигнал' : 'Signal', g?.signal ?? '—'],
            [locale === 'mk' ? 'Јазол' : 'Net', net ?? '—'],
            [locale === 'mk' ? 'Поврзани отвори' : 'Connected holes', String(holes.length)],
          ]}
        />
      </section>
    );
  }
  return (
    <section className="panel-sec">
      <h3>{tr(board.title, locale)}</h3>
      <p className="muted small">{tr(board.notes, locale)}</p>
      <p className="muted small">
        {t('sources')}: {board.evidence.join('; ')}
      </p>
      {bench.modules.map((m) => (
        <ModuleIO key={m.id} id={m.id} />
      ))}
      <p className="muted">{t('nothingSelected')}</p>
    </section>
  );
}

function ModuleIO({ id }: { id: string }) {
  const bench = useStore((s) => s.project?.bench);
  const locale = useStore((s) => s.locale);
  const S = useStore.getState;
  const m = bench?.modules.find((x) => x.id === id);
  if (!bench || !m) return null;
  const def = MODULES[m.module];
  const gpio = def.pins.filter((p) => /^(D\d+|A\d|GP\d+)/.test(p.fn));
  return (
    <div className="module-io">
      <h4>{tr(def.title, locale)}</h4>
      <p className="muted small">{tr(def.notes, locale)}</p>
      <table className="kv">
        <tbody>
          {gpio.slice(0, 40).map((p) => {
            const fn = p.fn.split('/')[0];
            const st = m.io[fn] ?? { mode: 'off' };
            const pwm = m.module === 'pico' || ['D3', 'D5', 'D6', 'D9', 'D10', 'D11'].includes(fn);
            return (
              <tr key={p.id}>
                <th>{p.label}</th>
                <td>
                  <select aria-label={`${p.label} mode`} value={st.mode} onChange={(e) => S().editBench((b) => B.setGpio(b, id, fn, { mode: e.target.value as 'off', value: st.value ?? 0, duty: st.duty ?? 50 }))}>
                    <option value="off">{locale === 'mk' ? 'исклучен' : 'off'}</option>
                    <option value="out">{locale === 'mk' ? 'излез' : 'output'}</option>
                    {pwm ? <option value="pwm">PWM</option> : null}
                  </select>
                  {st.mode === 'out' ? (
                    <button className="mini" onClick={() => S().editBench((b) => B.setGpio(b, id, fn, { ...st, value: st.value === 1 ? 0 : 1 }))}>
                      {st.value === 1 ? 'HIGH' : 'LOW'}
                    </button>
                  ) : null}
                  {st.mode === 'pwm' ? (
                    <input className="mini" type="number" min={0} max={100} value={st.duty ?? 50} aria-label="duty %" onChange={(e) => S().editBench((b) => B.setGpio(b, id, fn, { ...st, duty: Math.max(0, Math.min(100, Number(e.target.value))) }))} />
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <button className="danger" onClick={() => S().editBench((b) => B.removeModule(b, id))}>
        {t('delete')}
      </button>
    </div>
  );
}

export function Inspector() {
  const project = useStore((s) => s.project);
  const view = useStore((s) => s.view);
  if (!project) return null;
  return <div className="inspector">{view === '2d' ? <Inspector2D /> : <InspectorBench />}</div>;
}
