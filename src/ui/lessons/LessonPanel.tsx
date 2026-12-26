// Guided-lab panel (right side, also the guide under the bench on a phone). From the top: the step buttons
// (Следен чекор, Покажи ми, …), the numbered steps, then the open step with its explanation and the solutions of its
// questions: nothing is asked, and “Следен чекор” is never blocked (a step not done yet is performed and checked on
// the way). Modes: Покажи ми (demo), Пробај сам (practice), Преглед (review) and Слободно составување (free build with
// the lab's parts). Every check runs in the lesson worker against the learner's own document; the result is shown as
// Што / Зошто / Што следно with the evidence the checker produced.
import { useEffect, useMemo, useRef, useState } from 'react';
import katex from 'katex';
import { useStore } from '../store';
import { dateText, t, tr, SUBJECT_TITLES } from '../../i18n/i18n';
import { FORMULA_BY_ID, FormulaCard } from '../../learn/formulas';
import type { Check, Exercise, MeasureTable, Question, Step } from '../../lessons/schema';
import { isFinished, LessonMode, solvedAnswer, StepResult } from '../../lessons/session';
import { formatEng } from '../../core/units';
import { COMPONENT_BY_TYPE } from '../../catalog/components';
import { FindingCard, useFindings } from '../Results';
import type { Finding } from '../../diag/diagnose';
import { MeasList, Rich, Unit } from '../Rich';
import { AnalysisPanel } from '../Inspector';
import { SourceRefs } from './SourceRefs';
import { TimingDiagram } from './TimingDiagram';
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
  answer: { mk: 'Прашања', en: 'Questions' },
  compare: { mk: 'Спореди', en: 'Compare' },
  observe: { mk: 'Набљудувај', en: 'Observe' },
  run: { mk: 'Симулирај', en: 'Run' },
};

/** the first words of a step for its row in the list: up to the end of the first clause that says something */
export function stepLead(text: string): string {
  let depth = 0;
  let math = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '$') math = !math;
    else if (c === '(') depth++;
    else if (c === ')') depth--;
    // never inside brackets or a formula marked with $…$ (“(стр. 2)” is one piece)
    if (i < 12 || math || depth > 0) continue;
    if (/[:;.,]/.test(c) && /^(\s|$)/.test(text[i + 1] ?? '')) return text.slice(0, i);
    if (c === '—' && text[i - 1] === ' ') return text.slice(0, i - 1);
  }
  return text;
}

function stepStatus(ex: Exercise, done: Record<string, string>, i: number, cur: number): 'done' | 'current' | 'open' | 'locked' {
  const s = ex.steps[i];
  if (done[s.id]) return 'done';
  if (i === cur) return 'current';
  return i < cur ? 'open' : 'locked';
}

// ───────────── solutions (the questions, answered) ─────────────

/** the answer of a question as the guide shows it */
export function solutionText(q: Question, locale: Locale): string {
  if (q.type === 'choice') {
    const right = (q.choices ?? []).filter((c) => q.correct?.includes(c.id)).map((c) => tr(c.text, locale));
    if (right.length) return right.join('; ');
  }
  const v = solvedAnswer(q);
  if (v === undefined || (q.type === 'text' && q.demo === undefined)) return '';
  if (q.type === 'number') return `${locale === 'mk' ? v.replace('.', ',') : v.replace(',', '.')}${q.unit ? ` ${q.unit}` : ''}`;
  return v;
}

function SolutionView({ q }: { q: Question }) {
  const locale = useStore((s) => s.locale) as Locale;
  const ans = solutionText(q, locale);
  return (
    <div className="solution" data-testid={`sol-${q.id}`}>
      <p>
        <Rich text={tr(q.prompt, locale)} />
        {ans ? (
          <>
            {' → '}
            <b>
              <Rich text={ans} />
            </b>
          </>
        ) : null}
      </p>
      {q.explain ? (
        <p className="muted small">
          <Rich text={tr(q.explain, locale)} />
        </p>
      ) : null}
    </div>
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
  const [overview, setOverview] = useState(false);
  const list = useRef<HTMLOListElement>(null);
  const S = useStore.getState;
  // the open step stays visible in the list; only the list scrolls, never the guide around it
  const view = L?.view;
  const exId = L?.ex.id;
  useEffect(() => {
    const ol = list.current;
    const li = ol?.querySelector<HTMLElement>('li.viewing');
    if (!ol || !li) return;
    if (li.offsetTop < ol.scrollTop || li.offsetTop + li.offsetHeight > ol.scrollTop + ol.clientHeight) ol.scrollTop = li.offsetTop - ol.clientHeight / 3;
  }, [view, exId]);
  if (!L || !project) return <FreeGuide />;
  const ex = L.ex;
  const mode = L.progress.mode;
  const step = ex.steps[L.view];
  const done = L.progress.done;
  const nChecks = ex.steps.filter((s) => s.check).length;
  const nDone = ex.steps.filter((s) => s.check && done[s.id]).length;
  const finished = isFinished(ex, L.progress);
  const status = step ? stepStatus(ex, done, L.view, L.progress.step) : 'locked';
  const card = step?.formula ? FORMULA_BY_ID[step.formula] : undefined;
  const hints = step?.hints ?? [];
  const shownHints = step ? (L.progress.hints[step.id] ?? 0) : 0;
  const last = L.last && step && L.last.step.id === step.id ? L.last : null;
  const rk = ranKind(step?.check);
  const table = step?.table ? ex.tables?.find((x) => x.id === step.table) : undefined;
  const sections: string[] = [];
  for (const s of ex.steps) if (s.section && !sections.includes(s.section)) sections.push(s.section);

  const setMode = (m: LessonMode) => S().setLessonMode(m);
  const modeBtn = (m: LessonMode, label: string) => (
    <button key={m} className={mode === m ? 'on' : ''} aria-pressed={mode === m} onClick={() => setMode(m)} data-testid={`mode-${m}`}>
      {label}
    </button>
  );

  const head = (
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
        <span className="track">
          <i style={{ width: `${nChecks ? (100 * nDone) / nChecks : 0}%` }} />
        </span>
        <span className="small">
          {nDone}/{nChecks}
        </span>
      </div>
    </header>
  );

  if (mode === 'free')
    return (
      <div className="lesson" data-testid="lesson-panel">
        {head}
        <div className="pad">
          <p>{locale === 'mk' ? 'Слободно составување: користете ги деловите од вежбата и составете го колото по свое. Проверките на чекорите не се прикажуваат; дијагнозата подолу се однесува на вашето коло.' : 'Free build: use the lab’s parts and build the circuit your own way. Step checks are hidden; the diagnosis below refers to your circuit.'}</p>
          <FreeGuide embedded />
        </div>
        <Overview ex={ex} open={overview} onToggle={() => setOverview(!overview)} />
      </div>
    );

  const qs = (step?.questions ?? []).map((qid) => ex.questions?.find((x) => x.id === qid)).filter((q): q is Question => !!q);
  return (
    <div className="lesson" data-testid="lesson-panel">
      {step ? (
        <div className="step-actions lesson-actions" role="group" aria-label={locale === 'mk' ? 'Чекор' : 'Step'}>
          <button onClick={() => S().gotoStep(L.view - 1)} disabled={L.view === 0} aria-label={t('prev')} title={t('prev')}>
            ←
          </button>
          {L.view < ex.steps.length - 1 ? (
            <button className="primary" onClick={() => void S().nextStep()} disabled={!!L.busy} data-testid="btn-next">
              {t('next')} →
            </button>
          ) : null}
          {mode !== 'review' && step.demo?.length ? (
            <button onClick={() => void S().demo()} disabled={!!L.busy} data-testid="btn-demo">
              {t('modeDemo')}
            </button>
          ) : null}
          {L.demoUndo ? (
            <button onClick={() => S().undoDemo()} data-testid="btn-undo-demo">
              {t('undoDemo')}
            </button>
          ) : null}
          {step.check ? (
            <button onClick={() => void S().checkStep()} disabled={!!L.busy} data-testid="btn-check">
              {L.busy === 'evaluate' ? t('running') : t('check')}
            </button>
          ) : null}
          {hints.length > shownHints && mode !== 'review' ? (
            <button onClick={() => S().revealHint()} data-testid="btn-hint">
              {shownHints ? t('moreHint') : t('hint')} ({shownHints}/{hints.length})
            </button>
          ) : null}
          {L.busy && L.busy !== 'evaluate' ? <span className="muted small">{t('running')}</span> : null}
          <RestartButton />
        </div>
      ) : null}

      <ol className="steps" ref={list} aria-label={locale === 'mk' ? 'Чекори' : 'Steps'}>
        {ex.steps.map((s, i) => {
          const st = stepStatus(ex, done, i, L.progress.step);
          const reach = mode === 'review' || i <= L.progress.step;
          const sec = s.section && (i === 0 || ex.steps[i - 1].section !== s.section) ? sections.indexOf(s.section) + 1 : 0;
          return (
            <li key={s.id} className={`${st}${i === L.view ? ' viewing' : ''}`}>
              {sec ? (
                <div className="section">
                  {locale === 'mk' ? 'Дел' : 'Part'} {sec}
                </div>
              ) : null}
              <button disabled={!reach} onClick={() => S().gotoStep(i)} aria-current={i === L.view ? 'step' : undefined}>
                <span className="st" aria-hidden>
                  {st === 'done' ? '✓' : st === 'current' ? '●' : '○'}
                </span>
                <span className="n">{i + 1}.</span> <span className="k">
                  <Rich text={stepLead(tr(s.text, locale))} />
                </span>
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
          {step.explain ? (
            <p className="explain">
              <Rich text={tr(step.explain, locale)} />
            </p>
          ) : null}
          {qs.length ? (
            <section className="solutions" aria-label={locale === 'mk' ? 'Решение' : 'Solution'}>
              <h6>{locale === 'mk' ? 'Решение' : 'Solution'}</h6>
              {qs.map((q) => (
                <SolutionView key={q.id} q={q} />
              ))}
            </section>
          ) : null}
          <SourceRefs ex={ex} step={step} locale={locale} />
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

          {table ? <TableView table={table} showExpect /> : null}
          {step.timing ? <TimingDiagram key={step.id} spec={step.timing} trace={last?.outcomes.find((o) => o.trace)?.trace} locale={locale} /> : null}

          {mode === 'review' ? <ReviewInfo step={step} /> : null}

          {hints.slice(0, shownHints).map((h, i) => (
            <p key={i} className="hint" role="note">
              <b>{t('hint')}: </b>
              <Rich text={tr(h, locale)} />
            </p>
          ))}

          {L.error ? (
            <p className="err" role="alert">
              {L.error}
            </p>
          ) : null}
          {last ? <CheckResult r={last} ex={ex} /> : null}
        </article>
      ) : null}

      {finished ? (
        <div className="banner ok" role="status" data-testid="lab-done">
          ✓ {t('labDone')}. {locale === 'mk' ? 'Можете да ги прегледате чекорите и мерењата во „Преглед“ или да ја почнете вежбата од почеток.' : 'You can revisit the steps and measurements in “Review”, or start the lab over.'}{' '}
          <RestartButton />
        </div>
      ) : null}

      {head}
      <Overview ex={ex} open={overview} onToggle={() => setOverview(!overview)} />
    </div>
  );
}

/** „Од почеток“: puts the lab back to its first step with the board as handed out. A lab with work in it asks once more
 *  (the button turns into “Sure?” for a few seconds); a lab not touched yet restarts at once */
function RestartButton() {
  const L = useStore((s) => s.lesson)!;
  const [armed, setArmed] = useState(false);
  const touched = L.progress.step > 0 || Object.keys(L.progress.done).length > 0;
  useEffect(() => {
    if (!armed) return;
    const id = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(id);
  }, [armed]);
  return (
    <button
      className={`btn-restart${armed ? ' danger' : ''}`}
      disabled={!!L.busy}
      data-testid="btn-restart"
      onClick={() => {
        if (touched && !armed) return setArmed(true);
        setArmed(false);
        useStore.getState().restartLesson();
      }}
    >
      {armed ? t('labRestartSure') : t('labRestart')}
    </button>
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
        {when ? `✓ ${locale === 'mk' ? 'завршен' : 'completed'} ${dateText(when, locale)}` : locale === 'mk' ? 'Уште не е завршен.' : 'Not completed yet.'}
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
