// Guided-lab panel (right side). Modes: Покажи ми (demo), Пробај сам (practice), Преглед (review) and Слободно
// составување (free build with the lab's parts). Every check runs in the lesson worker against the learner's own
// document; the result is shown as Што / Зошто / Што следно with the evidence the checker produced.
import { useMemo, useState } from 'react';
import katex from 'katex';
import { useStore } from '../store';
import { t, tr, SUBJECT_TITLES } from '../../i18n/i18n';
import { FORMULA_BY_ID, FormulaCard } from '../../learn/formulas';
import type { Check, Exercise, MeasureTable, Question, Step } from '../../lessons/schema';
import { isFinished, LessonMode, StepResult } from '../../lessons/session';
import { checkAnswer, CheckOutcome } from '../../lessons/checks';
import { formatEng } from '../../core/units';
import { COMPONENT_BY_TYPE } from '../../catalog/components';
import { FindingCard, useFindings } from '../Results';
import type { Finding } from '../../diag/diagnose';
import { MeasList, Rich, Unit } from '../Rich';
import { AnalysisPanel } from '../Inspector';
import { SourceRefs } from './SourceRefs';
import type { RunKind } from '../../sim/run';

type Locale = 'mk' | 'en';

// ───────────── formula card ─────────────

function tex(src: string, display: boolean): string {
  return katex.renderToString(src, { displayMode: display, throwOnError: false, strict: 'ignore', trust: false, output: 'htmlAndMathml' });
}

export function Formula({ card }: { card: FormulaCard }) {
  const locale = useStore((s) => s.locale) as Locale;
  const lines = useMemo(() => card.tex.map((x) => tex(x, true)), [card]);
  return (
    <section className="formula" aria-label={tr(card.title, locale)} data-testid={`formula-${card.id}`}>
      <h5>
        <Rich text={tr(card.title, locale)} />
      </h5>
      {lines.map((h, i) => (
        // KaTeX output of the built-in formula cards (never imported text)
        <div key={i} className="tex" dangerouslySetInnerHTML={{ __html: h }} />
      ))}
      <p>
        <Rich text={tr(card.explain, locale)} />
      </p>
      {card.vars?.length ? (
        <dl className="vars">
          {card.vars.map((v) => (
            <div key={v.sym}>
              <dt dangerouslySetInnerHTML={{ __html: tex(v.sym, false) }} />
              <dd>
                <Rich text={locale === 'mk' ? v.mk : v.en} />
                {v.unit ? (
                  <>
                    {' ['}
                    <Unit u={v.unit} />]
                  </>
                ) : null}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {card.limits ? (
        <p className="limits">
          <b>{locale === 'mk' ? 'Важи кога: ' : 'Valid when: '}</b>
          <Rich text={tr(card.limits, locale)} />
        </p>
      ) : null}
    </section>
  );
}

// ───────────── helpers ─────────────

function ranKind(c: Check | undefined): RunKind | null {
  if (!c) return null;
  if (c.kind === 'ran') return c.analysis;
  if (c.kind === 'all' || c.kind === 'any') {
    for (const x of c.checks) {
      const k = ranKind(x);
      if (k) return k;
    }
  }
  if (c.kind === 'not') return ranKind(c.check);
  return null;
}

const KIND_TEXT: Record<Step['kind'], { mk: string; en: string }> = {
  info: { mk: 'Прочитај', en: 'Read' },
  place: { mk: 'Постави', en: 'Place' },
  connect: { mk: 'Поврзи', en: 'Connect' },
  set: { mk: 'Подеси', en: 'Set' },
  power: { mk: 'Напојување', en: 'Power' },
  measure: { mk: 'Измери', en: 'Measure' },
  answer: { mk: 'Одговори', en: 'Answer' },
  compare: { mk: 'Спореди', en: 'Compare' },
  observe: { mk: 'Набљудувај', en: 'Observe' },
  run: { mk: 'Симулирај', en: 'Run' },
};

function stepStatus(ex: Exercise, done: Record<string, string>, i: number, cur: number): 'done' | 'current' | 'open' | 'locked' {
  const s = ex.steps[i];
  if (done[s.id]) return 'done';
  if (i === cur) return 'current';
  return i < cur ? 'open' : 'locked';
}

// ───────────── questions ─────────────

function QuestionView({ q, value, onChange, verdict, disabled, showExplain }: { q: Question; value: string; onChange: (v: string) => void; verdict: CheckOutcome | undefined; disabled: boolean; showExplain: boolean }) {
  const locale = useStore((s) => s.locale) as Locale;
  const id = `q-${q.id}`;
  const multi = (q.correct?.length ?? 0) > 1;
  const sel = new Set(value.split(',').map((x) => x.trim()).filter(Boolean));
  return (
    <fieldset className={`question${verdict ? (verdict.ok ? ' ok' : ' bad') : ''}`} data-testid={id}>
      <legend>
        <Rich text={tr(q.prompt, locale)} />
      </legend>
      {q.type === 'number' ? (
        <div className="row">
          <input id={id} inputMode="decimal" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} aria-label={tr(q.prompt, locale)} placeholder={locale === 'mk' ? 'на пр. 4,7k или 0,25' : 'e.g. 4.7k or 0.25'} />
          {q.unit ? (
            <span className="unit">
              <Unit u={q.unit} />
            </span>
          ) : null}
        </div>
      ) : q.type === 'expr' ? (
        <>
          <input id={id} className="mono" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} aria-label={tr(q.prompt, locale)} placeholder="A'B + AB'" spellCheck={false} />
          <p className="muted small">
            {locale === 'mk' ? 'Променливи: ' : 'Variables: '}
            {q.expr?.vars.join(', ')} · {locale === 'mk' ? 'И: · или AB, ИЛИ: +, НЕ: ’ или !, XOR: ^' : "AND: · or AB, OR: +, NOT: ' or !, XOR: ^"}
          </p>
        </>
      ) : q.type === 'choice' ? (
        <div className="choices" role={multi ? 'group' : 'radiogroup'}>
          {q.choices?.map((c) => (
            <label key={c.id}>
              <input
                type={multi ? 'checkbox' : 'radio'}
                name={id}
                value={c.id}
                disabled={disabled}
                checked={sel.has(c.id)}
                onChange={(e) => {
                  if (!multi) return onChange(c.id);
                  const n = new Set(sel);
                  if (e.target.checked) n.add(c.id);
                  else n.delete(c.id);
                  onChange([...n].sort().join(','));
                }}
              />{' '}
              <Rich text={tr(c.text, locale)} />
            </label>
          ))}
        </div>
      ) : (
        <textarea id={id} rows={3} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} aria-label={tr(q.prompt, locale)} maxLength={400} />
      )}
      {verdict ? (
        <p className={`verdict ${verdict.ok ? 'ok' : 'bad'}`}>
          <Rich text={tr(verdict.detail, locale)} />
        </p>
      ) : null}
      {showExplain && q.explain ? (
        <p className="muted small">
          <Rich text={tr(q.explain, locale)} />
        </p>
      ) : null}
    </fieldset>
  );
}

// ───────────── measurement table ─────────────

function cell(v: number | undefined, q: 'V' | 'logic' | 'led', locale: Locale): string {
  if (v === undefined) return '';
  if (Number.isNaN(v)) return 'X';
  if (q === 'V') return formatEng(v, 'V', 3).replace('.', locale === 'mk' ? ',' : '.');
  if (q === 'led') return v ? '● 1' : '○ 0';
  return String(v);
}

function TableView({ table, showExpect }: { table: MeasureTable; showExpect: boolean }) {
  const L = useStore((s) => s.lesson)!;
  const locale = useStore((s) => s.locale) as Locale;
  const rec = L.progress.tables[table.id];
  const n = Object.keys(rec?.rows ?? {}).length;
  return (
    <section className="mtable" data-testid={`table-${table.id}`}>
      <h5>
        <Rich text={tr(table.title, locale)} />{' '}
        <span className="muted small">
          ({n}/{table.rows.length})
        </span>
      </h5>
      <div className="scroll-x">
        <table className="truth">
          <thead>
            <tr>
              <th>#</th>
              {table.inputs.map((i) => (
                <th key={i.name}>
                  <Rich text={i.name} />
                </th>
              ))}
              {table.outputs.map((o) => (
                <th key={o.name} className="out">
                  <Rich text={o.name} />
                </th>
              ))}
              <th aria-label={locale === 'mk' ? 'состојба' : 'status'} />
            </tr>
          </thead>
          <tbody>
            {table.rows.map((r, k) => {
              const got = rec?.rows[k];
              const exp = r.expect;
              const bad = got && exp ? table.outputs.some((o) => exp[o.name] !== undefined && o.q !== 'V' && got.values[o.name] !== exp[o.name]) : false;
              return (
                <tr key={k} className={got ? (bad ? 'bad' : 'ok') : ''}>
                  <td>{k + 1}</td>
                  {table.inputs.map((i) => (
                    <td key={i.name}>{r.in[i.name]}</td>
                  ))}
                  {table.outputs.map((o) => (
                    <td key={o.name} className="out" title={showExpect && exp?.[o.name] !== undefined ? `${locale === 'mk' ? 'очекувано' : 'expected'}: ${exp[o.name]}` : undefined}>
                      {got ? <Rich text={cell(got.values[o.name], o.q, locale)} /> : showExpect && exp?.[o.name] !== undefined ? <span className="muted">({exp[o.name]})</span> : ''}
                    </td>
                  ))}
                  <td>{got ? (bad ? '✗' : '✓') : ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <button className="primary" onClick={() => void useStore.getState().recordTable(table.id)} disabled={!!L.busy} data-testid="record-row">
        {t('recordRow')}
      </button>
      <p className="muted small">{locale === 'mk' ? 'Поставете ги влезовите во колото (прекинувачи/DIO), па запишете: редот се препознава од самото коло.' : 'Set the inputs in the circuit (switches/DIO), then record: the row is recognised from the circuit itself.'}</p>
      {L.note ? (
        <p className={`verdict ${L.note.ok ? 'ok' : 'bad'}`} role="status">
          <Rich text={tr(L.note.detail, locale)} />
        </p>
      ) : null}
    </section>
  );
}

// ───────────── What / Why / Next ─────────────

function Wwn({ what, why, next, ok, children }: { what: string; why: string; next: string; ok: boolean; children?: React.ReactNode }) {
  return (
    <section className={`wwn ${ok ? 'ok' : 'bad'}`} aria-live="polite" data-testid="wwn">
      <div>
        <h6>{t('what')}</h6>
        <p>
          <Rich text={what} />
        </p>
      </div>
      <div>
        <h6>{t('why')}</h6>
        <p>
          <Rich text={why} />
        </p>
      </div>
      <div>
        <h6>{t('nextAction')}</h6>
        <p>
          <Rich text={next} />
        </p>
      </div>
      {children}
    </section>
  );
}

function CheckResult({ r, ex }: { r: StepResult; ex: Exercise }) {
  const locale = useStore((s) => s.locale) as Locale;
  const L = useStore((s) => s.lesson)!;
  const findings = useFindings();
  const ms = r.outcomes.flatMap((o) => o.measurements).filter((m) => m.label !== 'answer');
  const meas = ms.length ? <MeasList items={ms} /> : null;
  if (r.ok) {
    const nxt = ex.steps[L.view + 1];
    return (
      <Wwn
        ok
        what={`✓ ${t('stepDone')}. ${r.outcomes.length ? tr(r.outcomes[0].detail, locale) : ''}`}
        why={r.step.explain ? tr(r.step.explain, locale) : locale === 'mk' ? 'Сите услови на чекорот се исполнети во вашето коло.' : 'All conditions of the step hold in your circuit.'}
        next={nxt ? `${t('next')}: ${tr(nxt.text, locale).slice(0, 140)}` : t('labDone')}
      >
        {meas ? <p className="small mono">{meas}</p> : null}
      </Wwn>
    );
  }
  if (r.regressions.length) {
    const g = r.regressions[0];
    return (
      <Wwn
        ok={false}
        what={locale === 'mk' ? `Чекор ${g.index + 1} повеќе не важи: ${tr(g.outcome.detail, locale)}` : `Step ${g.index + 1} no longer holds: ${tr(g.outcome.detail, locale)}`}
        why={locale === 'mk' ? 'Врска или поставка што беше потребна во претходен чекор од овој дел е променета или отстранета; колото повеќе не е исто.' : 'A connection or setting required by an earlier step of this section was changed or removed; the circuit is no longer the same.'}
        next={g.outcome.hint ? tr(g.outcome.hint, locale) : locale === 'mk' ? `Вратете ја врската од чекор ${g.index + 1} (Ctrl+Z ја враќа последната промена).` : `Restore the connection of step ${g.index + 1} (Ctrl+Z undoes the last change).`}
      />
    );
  }
  const bad = r.outcomes.find((o) => !o.ok) ?? r.outcomes[0];
  // the circuit's own diagnosis explains the failure only when it concerns what failed: a finding about a part or
  // net of the failing condition; before the step that switches the power on, “the board is off” is expected
  const powerAt = ex.steps.findIndex((s) => s.kind === 'power');
  const beforePower = powerAt >= 0 && L.view < powerAt;
  const bound = new Set((bad?.targets ?? []).flatMap((tg) => ('role' in tg && r.binding[tg.role] ? [r.binding[tg.role]] : [])));
  const badNets = new Set(bad?.nets ?? []);
  const byPriority = (a: Finding, b: Finding) => b.priority - a.priority;
  const serious = findings.filter((f) => (f.severity === 'error' || f.severity === 'warning') && !(beforePower && (f.code === 'BOARD_POWER_OFF' || f.code === 'RESULT_STALE')));
  const related = serious.filter((f) => f.parts.some((id) => bound.has(id)) || f.nets.some((n) => badNets.has(n)));
  const diag = (related.length ? related : serious.filter((f) => f.severity === 'error')).sort(byPriority)[0];
  const hints = r.step.hints ?? [];
  const shown = L.progress.hints[r.step.id] ?? 0;
  const next = bad?.hint ? tr(bad.hint, locale) : shown < hints.length ? (locale === 'mk' ? 'Побарајте совет или користете „Покажи ми“ за да видите едно точно решение.' : 'Ask for a hint, or use “Show me” to see one correct solution.') : locale === 'mk' ? 'Користете „Покажи ми“ за да видите едно точно решение и споредете го со вашето.' : 'Use “Show me” to see one correct solution and compare it with yours.';
  return (
    <Wwn
      ok={false}
      what={bad ? tr(bad.detail, locale) : t('stepFailed')}
      why={diag ? `${tr(diag.what, locale)} — ${tr(diag.why, locale)}` : r.step.explain ? tr(r.step.explain, locale) : locale === 'mk' ? 'Проверката ги споредува врските и вредностите во вашето коло со условите на чекорот.' : 'The check compares the connections and values in your circuit with the step’s conditions.'}
      next={next}
    >
      {meas ? <p className="small mono">{meas}</p> : null}
    </Wwn>
  );
}

// ───────────── overview ─────────────

function Overview({ ex, open, onToggle }: { ex: Exercise; open: boolean; onToggle: () => void }) {
  const locale = useStore((s) => s.locale) as Locale;
  return (
    <details className="overview" open={open} onToggle={(e) => (e.currentTarget.open !== open ? onToggle() : undefined)}>
      <summary>{locale === 'mk' ? 'За вежбата: цели, делови, извори' : 'About this lab: goals, parts, sources'}</summary>
      <p>
        <Rich text={tr(ex.summary, locale)} />
      </p>
      {ex.objectives.length ? (
        <>
          <h6>{t('objectives')}</h6>
          <ul>
            {ex.objectives.map((o, i) => (
              <li key={i}>
                <Rich text={tr(o, locale)} />
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {ex.inventory.length ? (
        <>
          <h6>{t('parts')}</h6>
          <ul className="inv">
            {ex.inventory.map((it, i) => (
              <li key={i}>
                {it.qty}× {tr(COMPONENT_BY_TYPE[it.type]?.title, locale) || it.type}
                {it.params ? <span className="muted"> ({Object.values(it.params).join(', ')})</span> : null}
                {it.note ? (
                  <span className="muted">
                    {' — '}
                    <Rich text={tr(it.note, locale)} />
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {ex.instruments.length ? (
        <p className="small">
          <b>{t('instruments')}: </b>
          {ex.instruments.join(', ')}
        </p>
      ) : null}
      {ex.fidelity ? (
        <p className="small fidelity">
          <Rich text={tr(ex.fidelity, locale)} />
        </p>
      ) : null}
      {ex.notes?.map((n, i) => (
        <p key={i} className="small muted">
          <Rich text={tr(n, locale)} />
        </p>
      ))}
      <h6>{t('sources')}</h6>
      <ul className="sources small">
        {ex.sources.map((s) => (
          <li key={s.id}>
            <code>{s.id}</code> [{s.kind}] {s.doc}
            {s.loc ? `, ${s.loc}` : ''}
            {s.note ? (
              <>
                {' — '}
                <Rich text={tr(s.note, locale)} />
              </>
            ) : null}
          </li>
        ))}
      </ul>
    </details>
  );
}

// ───────────── panel ─────────────

export function LessonPanel() {
  const L = useStore((s) => s.lesson);
  const locale = useStore((s) => s.locale) as Locale;
  const project = useStore((s) => s.project);
  const [overview, setOverview] = useState(true);
  const S = useStore.getState;
  if (!L || !project) return <FreeGuide />;
  const ex = L.ex;
  const mode = L.progress.mode;
  const step = ex.steps[L.view];
  const done = L.progress.done;
  const nChecks = ex.steps.filter((s) => s.check).length;
  const nDone = ex.steps.filter((s) => s.check && done[s.id]).length;
  const finished = isFinished(ex, L.progress);
  const status = step ? stepStatus(ex, done, L.view, L.progress.step) : 'locked';
  const answers = L.progress.answers;
  const card = step?.formula ? FORMULA_BY_ID[step.formula] : undefined;
  const hints = step?.hints ?? [];
  const shownHints = step ? (L.progress.hints[step.id] ?? 0) : 0;
  const last = L.last && step && L.last.step.id === step.id ? L.last : null;
  // answer verdicts appear once the step has been checked (computed locally: answers need no simulation)
  const verdictFor = (q: Question): CheckOutcome | undefined => (last || done[step.id] ? checkAnswer(q, answers[q.id]) : undefined);
  const rk = ranKind(step?.check);
  const table = step?.table ? ex.tables?.find((x) => x.id === step.table) : undefined;
  const sections: string[] = [];
  for (const s of ex.steps) if (s.section && !sections.includes(s.section)) sections.push(s.section);

  const next = async () => {
    const cur = S().lesson;
    if (!cur) return;
    const st = cur.ex.steps[cur.view];
    if (!cur.progress.done[st.id]) await S().checkStep();
    const after = S().lesson;
    if (after && after.progress.done[st.id] && after.view < after.ex.steps.length - 1) S().gotoStep(after.view + 1);
  };
  const setMode = (m: LessonMode) => S().setLessonMode(m);
  const modeBtn = (m: LessonMode, label: string) => (
    <button key={m} className={mode === m ? 'on' : ''} aria-pressed={mode === m} onClick={() => setMode(m)} data-testid={`mode-${m}`}>
      {label}
    </button>
  );

  return (
    <div className="lesson" data-testid="lesson-panel">
      <header className="lesson-head">
        <div className="muted small">
          {ex.subject} — {tr(SUBJECT_TITLES[ex.subject], locale)}
          {ex.number ? ` · ${ex.number}` : ''}
        </div>
        <h3>
          <Rich text={tr(ex.title, locale)} />
        </h3>
        <span className={`badge ${ex.sourceBacked ? 'src' : 'orig'}`} title={ex.sources.map((s) => s.doc).join('\n')}>
          {ex.sourceBacked ? t('sourceBacked') : t('original')}
        </span>
        <div className="modes seg" role="group" aria-label={locale === 'mk' ? 'Режим' : 'Mode'}>
          {modeBtn('demo', t('modeDemo'))}
          {modeBtn('practice', t('modePractice'))}
          {modeBtn('review', t('modeReview'))}
          {modeBtn('free', t('modeFree'))}
        </div>
        <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={nChecks} aria-valuenow={nDone} aria-label={locale === 'mk' ? 'Напредок' : 'Progress'}>
          <i style={{ width: `${nChecks ? (100 * nDone) / nChecks : 0}%` }} />
          <span>
            {nDone}/{nChecks}
          </span>
        </div>
      </header>

      <Overview ex={ex} open={overview} onToggle={() => setOverview(!overview)} />

      {finished ? (
        <div className="banner ok" role="status" data-testid="lab-done">
          ✓ {t('labDone')}. {locale === 'mk' ? 'Можете да ги прегледате чекорите и мерењата во „Преглед“.' : 'You can revisit the steps and measurements in “Review”.'}
        </div>
      ) : null}

      {mode === 'free' ? (
        <div className="pad">
          <p>{locale === 'mk' ? 'Слободно составување: користете ги деловите од вежбата и составете го колото по свое. Проверките на чекорите не се прикажуваат; дијагнозата подолу се однесува на вашето коло.' : 'Free build: use the lab’s parts and build the circuit your own way. Step checks are hidden; the diagnosis below refers to your circuit.'}</p>
          <FreeGuide embedded />
        </div>
      ) : (
        <>
          <ol className="steps" aria-label={locale === 'mk' ? 'Чекори' : 'Steps'}>
            {ex.steps.map((s, i) => {
              const st = stepStatus(ex, done, i, L.progress.step);
              const reach = mode === 'review' || i <= L.progress.step;
              const sec = s.section && (i === 0 || ex.steps[i - 1].section !== s.section) ? sections.indexOf(s.section) + 1 : 0;
              return (
                <li key={s.id} className={`${st}${i === L.view ? ' viewing' : ''}`}>
                  {sec ? (
                    <div className="section" title={s.section}>
                      {locale === 'mk' ? 'Дел' : 'Part'} {sec}
                    </div>
                  ) : null}
                  <button disabled={!reach} onClick={() => S().gotoStep(i)} aria-current={i === L.view ? 'step' : undefined}>
                    <span className="st" aria-hidden>
                      {st === 'done' ? '✓' : st === 'current' ? '●' : '○'}
                    </span>
                    <span className="n">{i + 1}.</span> <span className="k">{KIND_TEXT[s.kind][locale]}</span>
                    <span className="sr-only">{st === 'done' ? (locale === 'mk' ? ' завршен' : ' done') : ''}</span>
                  </button>
                </li>
              );
            })}
          </ol>

          {step ? (
            <article className={`step ${status}`} data-testid="step" data-step={step.id}>
              <h4>
                {locale === 'mk' ? 'Чекор' : 'Step'} {L.view + 1}/{ex.steps.length} · {KIND_TEXT[step.kind][locale]}
                {done[step.id] ? <span className="badge ok">✓</span> : null}
              </h4>
              <p className="instr" data-testid="step-text">
                <Rich text={tr(step.text, locale)} />
              </p>
              <SourceRefs ex={ex} step={step} locale={locale} />
              {step.explain && (mode !== 'practice' || done[step.id] || shownHints > 0) ? (
                <p className="explain">
                  <Rich text={tr(step.explain, locale)} />
                </p>
              ) : null}
              {card ? <Formula card={card} /> : null}

              {(step.kind === 'set' || step.kind === 'run') && !project.bench ? (
                <div className="inline-analysis">
                  <AnalysisPanel />
                </div>
              ) : null}
              {project.bench && (step.kind === 'set' || step.kind === 'measure' || step.kind === 'power' || step.kind === 'observe') ? (
                <button
                  className="mini"
                  onClick={() => {
                    S().set('bottomTab', 'instr');
                    S().set('panels', { ...S().panels, bottom: true });
                    S().set('mobileTab', 'bottom');
                  }}
                >
                  {locale === 'mk' ? 'Отвори ги инструментите' : 'Open the instruments'}
                </button>
              ) : null}
              {rk ? (
                <button className="mini" onClick={() => S().runNow(rk)} data-testid="step-run">
                  {t('run')}: {t(('an.' + rk) as 'an.op')}
                </button>
              ) : null}

              {step.questions?.map((qid) => {
                const q = ex.questions?.find((x) => x.id === qid);
                if (!q) return null;
                return <QuestionView key={qid} q={q} value={answers[qid] ?? ''} onChange={(v) => S().setAnswer(qid, v)} verdict={verdictFor(q)} disabled={mode === 'review'} showExplain={!!done[step.id] || mode === 'review'} />;
              })}

              {table ? <TableView table={table} showExpect={mode === 'review' || !!done[step.id]} /> : null}

              {mode === 'review' ? <ReviewInfo step={step} /> : null}

              {hints.slice(0, shownHints).map((h, i) => (
                <p key={i} className="hint" role="note">
                  💡 <Rich text={tr(h, locale)} />
                </p>
              ))}

              <div className="step-actions">
                {mode !== 'review' && step.demo?.length ? (
                  <button className={mode === 'demo' ? 'primary' : ''} onClick={() => void S().demo()} disabled={!!L.busy} data-testid="btn-demo">
                    {t('modeDemo')}
                  </button>
                ) : null}
                {L.demoUndo ? (
                  <button onClick={() => S().undoDemo()} data-testid="btn-undo-demo">
                    {t('undoDemo')}
                  </button>
                ) : null}
                {step.check ? (
                  <button className={mode === 'practice' && !done[step.id] ? 'primary' : ''} onClick={() => void S().checkStep()} disabled={!!L.busy} data-testid="btn-check">
                    {L.busy === 'evaluate' ? t('running') : t('check')}
                  </button>
                ) : null}
                {hints.length > shownHints && mode !== 'review' ? (
                  <button onClick={() => S().revealHint()} data-testid="btn-hint">
                    {shownHints ? t('moreHint') : t('hint')} ({shownHints}/{hints.length})
                  </button>
                ) : null}
                <span className="spacer" />
                <button onClick={() => S().gotoStep(L.view - 1)} disabled={L.view === 0} aria-label={t('prev')}>
                  ←
                </button>
                {L.view < ex.steps.length - 1 ? (
                  <button
                    className={done[step.id] || !step.check ? 'primary' : ''}
                    onClick={() => (mode === 'review' ? S().gotoStep(L.view + 1) : void next())}
                    disabled={!!L.busy || (mode !== 'review' && !!step.check && !done[step.id])}
                    data-testid="btn-next"
                    title={mode !== 'review' && step.check && !done[step.id] ? (locale === 'mk' ? 'Прво исполнете го чекорот (Провери).' : 'Complete the step first (Check).') : undefined}
                  >
                    {t('next')} →
                  </button>
                ) : null}
              </div>
              {L.busy && L.busy !== 'evaluate' ? <p className="muted small">{t('running')}</p> : null}
              {L.error ? (
                <p className="err" role="alert">
                  {L.error}
                </p>
              ) : null}
              {last ? <CheckResult r={last} ex={ex} /> : null}
            </article>
          ) : null}
        </>
      )}
    </div>
  );
}

function ReviewInfo({ step }: { step: Step }) {
  const L = useStore((s) => s.lesson)!;
  const locale = useStore((s) => s.locale) as Locale;
  const S = useStore.getState;
  const rec = L.progress.records[step.id];
  const when = L.progress.done[step.id];
  return (
    <section className="review">
      <p className="small">
        {when ? `✓ ${locale === 'mk' ? 'завршен' : 'completed'} ${new Date(when).toLocaleString(locale === 'mk' ? 'mk-MK' : 'en-GB')}` : locale === 'mk' ? 'Уште не е завршен.' : 'Not completed yet.'}
        {L.progress.attempts[step.id] ? ` · ${locale === 'mk' ? 'обиди' : 'attempts'}: ${L.progress.attempts[step.id]}` : ''}
      </p>
      {rec ? (
        <p className="small mono">
          {locale === 'mk' ? 'Измерено: ' : 'Measured: '}
          <Rich text={formatEng(rec.value, rec.unit, 4)} />
        </p>
      ) : null}
      <button
        className={L.showRef ? 'on' : ''}
        aria-pressed={L.showRef}
        disabled={!L.reference}
        onClick={() => {
          const cur = S().lesson;
          if (cur) S().set('lesson', { ...cur, showRef: !cur.showRef });
        }}
        data-testid="btn-reference"
      >
        {L.showRef ? (locale === 'mk' ? 'Прикажи го моето коло' : 'Show my circuit') : locale === 'mk' ? 'Прикажи референтно решение' : 'Show the reference solution'}
      </button>
      {!L.reference && L.busy === 'reference' ? <span className="muted small"> {t('running')}</span> : null}
    </section>
  );
}

/** guidance for free building (no lesson): the diagnosis as What / Why / Next */
export function FreeGuide({ embedded }: { embedded?: boolean }) {
  const findings = useFindings();
  const locale = useStore((s) => s.locale) as Locale;
  const run = useStore((s) => s.run);
  const project = useStore((s) => s.project);
  const sorted = [...findings].sort((a, b) => b.priority - a.priority).slice(0, 4);
  return (
    <div className={embedded ? '' : 'pad free-guide'} data-testid="free-guide">
      {!embedded ? <h3>{t('modeFree')}</h3> : null}
      {!embedded ? (
        <p className="muted">
          {project?.bench
            ? locale === 'mk'
              ? 'Составете коло на плочата. Мерењата се живи: секоја промена повторно се пресметува, а дијагнозата објаснува што се случува.'
              : 'Build a circuit on the board. Measurements are live: every change is recomputed and the diagnosis explains what happens.'
            : locale === 'mk'
              ? 'Нацртајте коло, изберете анализа и симулирајте. Дијагнозата подолу ги објаснува резултатите и проблемите.'
              : 'Draw a circuit, choose an analysis and run it. The diagnosis below explains the results and the problems.'}
        </p>
      ) : null}
      {run.status === 'running' ? <p className="muted">{t('running')}</p> : null}
      {sorted.length ? sorted.map((f, i) => <FindingCard key={i} f={f} />) : <p className="muted">{t('noFindings')}</p>}
    </div>
  );
}
