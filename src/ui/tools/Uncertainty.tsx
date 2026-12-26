// Measurement uncertainty (MEP): repeated readings → type A; instrument specification / resolution / given limits
// → type B; combined standard uncertainty, Welch–Satterthwaite degrees of freedom, coverage factor and the
// expanded result. All numbers come from src/measure/uncertainty.ts.
import { useState } from 'react';
import { useStore } from '../store';
import * as U from '../../measure/uncertainty';
import { FORMULA_BY_ID } from '../../learn/formulas';
import { Formula } from '../lessons/LessonPanel';
import { parseEng } from '../../core/units';
import { Rich, Tex, Unit } from '../Rich';

type Locale = 'mk' | 'en';

interface BRow {
  id: number;
  kind: 'spec' | 'resolution' | 'limit';
  pct: string;
  counts: string;
  res: string;
  limit: string;
  dist: U.Distribution;
  note: string;
}

const num = (s: string): number => {
  const r = parseEng(s.trim());
  return r.ok ? r.value : NaN;
};

const fmt = (x: number, locale: Locale, d = 4): string => (Number.isFinite(x) ? (locale === 'mk' ? Number(x.toPrecision(d)).toString().replace('.', ',') : Number(x.toPrecision(d)).toString()) : '—');

export default function Uncertainty() {
  const locale = useStore((s) => s.locale) as Locale;
  const [text, setText] = useState('');
  const [unit, setUnit] = useState('V');
  const [rows, setRows] = useState<BRow[]>([]);
  const readings = text
    .split(/[\s;]+/)
    .map((x) => x.replace(/,$/, ''))
    .filter(Boolean)
    .map(num);
  const bad = readings.filter((x) => !Number.isFinite(x)).length;
  const good = readings.filter((x) => Number.isFinite(x));
  const A = U.typeA(good);
  const comps = rows.map((r) => {
    let a = NaN;
    if (r.kind === 'spec') a = U.specHalfWidth(A.mean, num(r.pct), num(r.counts), num(r.res));
    else if (r.kind === 'resolution') a = U.resolutionHalfWidth(num(r.res));
    else a = num(r.limit);
    return { row: r, a, u: Number.isFinite(a) ? U.typeB(a, r.dist) : NaN };
  });
  const parts = [...(Number.isFinite(A.uA) ? [{ u: A.uA, dof: A.dof }] : []), ...comps.filter((c) => Number.isFinite(c.u)).map((c) => ({ u: c.u, dof: Infinity }))];
  const uc = parts.length ? U.combine(...parts.map((p) => p.u)) : NaN;
  const nu = parts.length ? U.effectiveDof(parts) : NaN;
  const k = U.tFactor95(nu);
  const Uexp = k * uc;
  const out = Number.isFinite(A.mean) && Uexp > 0 ? U.formatWithUncertainty(A.mean, Uexp) : null;
  const add = (kind: BRow['kind']) => setRows((rs) => [...rs, { id: Date.now() + rs.length, kind, pct: '0.5', counts: '2', res: '0.01', limit: '0.05', dist: kind === 'limit' ? 'rectangular' : 'rectangular', note: '' }]);
  const upd = (id: number, patch: Partial<BRow>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const example = () => {
    setText('5.012 5.008 5.015 5.010 5.011 5.009 5.013 5.012 5.010 5.014');
    setUnit('V');
    setRows([{ id: 1, kind: 'spec', pct: '0.5', counts: '2', res: '0.001', limit: '', dist: 'rectangular', note: locale === 'mk' ? 'DMM: ±(0,5 % од читањето + 2 цифри)' : 'DMM: ±(0.5 % of reading + 2 counts)' }]);
  };
  const card = FORMULA_BY_ID['uncertainty'];
  return (
    <div className="tools-page" data-testid="uncertainty">
      <section className="tool-card">
        <h3>{locale === 'mk' ? 'Повторени мерења (тип А)' : 'Repeated readings (type A)'}</h3>
        <textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="5,012 5,008 5,015 …" aria-label={locale === 'mk' ? 'Мерења' : 'Readings'} data-testid="unc-readings" />
        <div className="row wrap">
          <label>
            {locale === 'mk' ? 'Единица' : 'Unit'} <input value={unit} onChange={(e) => setUnit(e.target.value.slice(0, 8))} size={4} />
          </label>
          <button onClick={example}>{locale === 'mk' ? 'Пример' : 'Example'}</button>
        </div>
        {bad ? <p className="err">{locale === 'mk' ? `${bad} вредности не се броеви и се изоставени.` : `${bad} values are not numbers and were skipped.`}</p> : null}
        <dl className="kv" data-testid="unc-typeA">
          <dt data-key="n">
            <Tex tex="n" />
          </dt>
          <dd>{A.n}</dd>
          <dt data-key="x̄">
            <Tex tex="\bar{x}" plain="x̄" />
          </dt>
          <dd>
            <Rich text={`${fmt(A.mean, locale, 7)} ${unit}`} />
          </dd>
          <dt data-key="s">
            <Tex tex="s" />
          </dt>
          <dd>
            <Rich text={`${fmt(A.s, locale)} ${unit}`} />
          </dd>
          <dt data-key="uA = s/√n">
            <Rich text="uA = s/√n" />
          </dt>
          <dd>
            <Rich text={`${fmt(A.uA, locale)} ${unit} (ν = ${A.dof})`} />
          </dd>
        </dl>
        {A.n === 1 ? <p className="muted small">{locale === 'mk' ? 'За тип А се потребни барем две мерења.' : 'Type A needs at least two readings.'}</p> : null}
      </section>
      <section className="tool-card">
        <h3>{locale === 'mk' ? 'Компоненти од тип Б' : 'Type B components'}</h3>
        {comps.map(({ row: r, a, u }) => (
          <fieldset key={r.id} className="brow">
            <legend>{r.kind === 'spec' ? (locale === 'mk' ? 'Спецификација на инструментот' : 'Instrument specification') : r.kind === 'resolution' ? (locale === 'mk' ? 'Резолуција на приказот' : 'Display resolution') : locale === 'mk' ? 'Дадена граница ±a' : 'Given limit ±a'}</legend>
            {r.kind === 'spec' ? (
              <>
                <label>
                  <Tex tex="\pm\%" plain="±%" /> {locale === 'mk' ? 'од читањето' : 'of reading'} <input value={r.pct} onChange={(e) => upd(r.id, { pct: e.target.value })} size={5} />
                </label>
                <label>
                  + {locale === 'mk' ? 'цифри' : 'counts'} <input value={r.counts} onChange={(e) => upd(r.id, { counts: e.target.value })} size={3} />
                </label>
                <label>
                  <Tex tex="\times" plain="×" /> {locale === 'mk' ? 'резолуција' : 'resolution'} <input value={r.res} onChange={(e) => upd(r.id, { res: e.target.value })} size={6} /> <Unit u={unit} />
                </label>
              </>
            ) : r.kind === 'resolution' ? (
              <label>
                {locale === 'mk' ? 'резолуција' : 'resolution'} <input value={r.res} onChange={(e) => upd(r.id, { res: e.target.value })} size={6} /> {unit}
              </label>
            ) : (
              <label>
                a = <input value={r.limit} onChange={(e) => upd(r.id, { limit: e.target.value })} size={6} /> {unit}
              </label>
            )}
            <label>
              {locale === 'mk' ? 'распределба' : 'distribution'}{' '}
              <select value={r.dist} onChange={(e) => upd(r.id, { dist: e.target.value as U.Distribution })}>
                <option value="rectangular">{locale === 'mk' ? 'правоаголна (a/√3)' : 'rectangular (a/√3)'}</option>
                <option value="triangular">{locale === 'mk' ? 'триаголна (a/√6)' : 'triangular (a/√6)'}</option>
                <option value="u-shaped">{locale === 'mk' ? 'U-облик (a/√2)' : 'U-shaped (a/√2)'}</option>
                <option value="normal">{locale === 'mk' ? 'нормална, k = 2 (a/2)' : 'normal, k = 2 (a/2)'}</option>
              </select>
            </label>
            <span className="small">
              <Rich text={`a = ${fmt(a, locale)} ${unit}`} /> → <Rich text={`uB = ${fmt(u, locale)} ${unit}`} />
            </span>
            <button className="mini" onClick={() => setRows((rs) => rs.filter((x) => x.id !== r.id))} aria-label={locale === 'mk' ? 'Отстрани' : 'Remove'}>
              ×
            </button>
            {r.note ? (
              <p className="muted small">
                <Rich text={r.note} />
              </p>
            ) : null}
          </fieldset>
        ))}
        <div className="row wrap">
          <button onClick={() => add('spec')}>+ {locale === 'mk' ? 'спецификација' : 'specification'}</button>
          <button onClick={() => add('resolution')}>+ {locale === 'mk' ? 'резолуција' : 'resolution'}</button>
          <button onClick={() => add('limit')}>
            + <Rich text={locale === 'mk' ? 'граница ±a' : 'limit ±a'} />
          </button>
        </div>
        {rows.some((r) => r.kind === 'spec') && !Number.isFinite(A.mean) ? <p className="muted small">{locale === 'mk' ? 'Спецификацијата зависи од читањето: внесете ги мерењата.' : 'The specification depends on the reading: enter the readings.'}</p> : null}
      </section>
      <section className="tool-card result" data-testid="unc-result">
        <h3>{locale === 'mk' ? 'Резултат' : 'Result'}</h3>
        <dl className="kv">
          <dt data-key="uc">
            <Tex tex="u_{\mathrm{c}}" plain="uc" />
          </dt>
          <dd>
            <Rich text={`${fmt(uc, locale)} ${unit}`} />
          </dd>
          <dt data-key="νeff">
            <Tex tex="\nu_{\mathrm{eff}}" plain="νeff" />
          </dt>
          <dd>{Number.isFinite(nu) ? fmt(nu, locale, 3) : <Tex tex="\infty" plain="∞" />}</dd>
          <dt data-key="k">
            <Tex tex="k" />
          </dt>
          <dd>
            {fmt(k, locale, 3)} <Rich text="(≈ 95 %)" />
          </dd>
          <dt data-key="U = k·uc">
            <Tex tex="U = k\cdot u_{\mathrm{c}}" plain="U = k·uc" />
          </dt>
          <dd>
            <Rich text={`${fmt(Uexp, locale)} ${unit}`} />
          </dd>
        </dl>
        {comps.some((c) => !Number.isFinite(c.u)) ? (
          <p className="err" role="status" data-testid="unc-skipped">
            {locale === 'mk' ? 'Компонента од тип Б без пресметана вредност (—) не е вклучена во резултатот. Проверете го внесот.' : 'A type B component without a computed value (—) is not included in the result. Check its input.'}
          </p>
        ) : null}
        {out ? (
          <p className="big" data-testid="unc-final">
            <Rich text={`x = (${locale === 'mk' ? out.value.replace('.', ',') : out.value} ± ${locale === 'mk' ? out.U.replace('.', ',') : out.U}) ${unit}, k = ${fmt(k, locale, 3)}`} />
          </p>
        ) : (
          <p className="muted">{locale === 'mk' ? 'Внесете мерења и/или компоненти од тип Б.' : 'Enter readings and/or type B components.'}</p>
        )}
        <p className="muted small">{locale === 'mk' ? 'Неодреденоста се заокружува нагоре на две значајни цифри, а резултатот на истото децимално место. Систематските грешки (на пр. оптоварување од волтметарот) не се дел од U: исправете ги посебно.' : 'The uncertainty is rounded up to two significant digits and the result to the same decimal place. Systematic errors (e.g. voltmeter loading) are not part of U: correct them separately.'}</p>
      </section>
      {card ? <Formula card={card} /> : null}
    </div>
  );
}
