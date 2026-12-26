// Review of a lab drafted from a handout PDF. Every field shows its value, where it came from (page, highlighted
// on the page preview) and a status in text and icon: from the source, to check, missing, confirmed, edited.
// Items that need a look are listed first. The draft is saved as it is edited; the lab can be opened or exported
// once the required fields are filled — the expected readings come from the simulator and every step's
// demonstration is checked before the lab is offered.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../store';
import { lessonWorker } from '../store';
import { tr } from '../../i18n/i18n';
import type { Tr } from '../../catalog/types';
import { deleteAttachment, getDraft, listAttachments, putAttachment, putDraft, putExercise } from '../../storage/db';
import type { DraftRec } from '../../storage/db';
import type { DraftSpec, Field, FieldValue } from '../../handout/spec';
import { confirmField, GUIDED_NOTES, included, setField, TEMPLATE_TITLES } from '../../handout/spec';
import { buildBlueprint, missingFields, Missing } from '../../handout/build';
import { parse as parseBool } from '../../logic/boolexpr';
import { parseEng } from '../../core/units';
import { engStr } from '../../handout/build/e1';
import type { Exercise } from '../../lessons/schema';
import { exportExercise, MAX_ATTACHMENT_BYTES } from '../../storage/exerciseFile';
import { downloadText, safeName } from '../files';
import { APP_VERSION } from '../../version';
import { newId } from '../../circuit/doc';
import { AppHeader } from '../AppHeader';
import { PdfPage } from './PdfPage';
import { kib } from './PdfImport';

type Locale = 'mk' | 'en';

const GROUPS: Array<[Field['group'], Tr]> = [
  ['meta', { mk: 'Вежба', en: 'Lab' }],
  ['env', { mk: 'Работна околина', en: 'Environment' }],
  ['parts', { mk: 'Делови и вредности', en: 'Parts and values' }],
  ['tasks', { mk: 'Задачи', en: 'Tasks' }],
  ['settings', { mk: 'Поставки на инструментите', en: 'Instrument settings' }],
  ['expected', { mk: 'Мерења и пресметки', en: 'Measurements and calculations' }],
];

const STATUS: Record<Field['status'], { icon: string; mk: string; en: string; cls: string }> = {
  ok: { icon: '✓', mk: 'од изворот', en: 'from the source', cls: 'ok' },
  review: { icon: '⚠', mk: 'провери', en: 'check', cls: 'warn' },
  missing: { icon: '✕', mk: 'недостасува', en: 'missing', cls: 'bad' },
  confirmed: { icon: '✔', mk: 'потврдено', en: 'confirmed', cls: 'ok strong' },
  edited: { icon: '✎', mk: 'изменето', en: 'edited', cls: 'info' },
};

function showValue(f: Field): string {
  if (f.value === null || f.value === undefined) return '';
  if (f.type === 'number' && typeof f.value === 'number') return f.unit && f.unit !== 'V' && f.unit !== 'Hz' ? engStr(f.value) : String(Math.round(f.value * 1e6) / 1e6);
  return String(f.value);
}

function FieldEditor({ f, locale, onSet }: { f: Field; locale: Locale; onSet: (v: FieldValue) => void }) {
  const [text, setText] = useState(showValue(f));
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    setText(showValue(f));
    setErr(null);
  }, [f.value]);
  const id = `fld-${f.key}`;
  const mk = locale === 'mk';
  if (f.type === 'bool')
    return (
      <label className="boolfield">
        <input id={id} type="checkbox" checked={f.value === true} onChange={(e) => onSet(e.target.checked)} data-testid={`field-${f.key}`} />
        <span>{f.value === true ? (mk ? 'Да' : 'Yes') : mk ? 'Не' : 'No'}</span>
      </label>
    );
  if (f.type === 'choice')
    return (
      <select id={id} value={f.value === null ? '' : String(f.value)} onChange={(e) => onSet(e.target.value || null)} data-testid={`field-${f.key}`}>
        <option value="">{mk ? '— изберете —' : '— choose —'}</option>
        {(f.options ?? []).map((o) => (
          <option key={String(o.value)} value={String(o.value)}>
            {tr(o.label, locale)}
          </option>
        ))}
      </select>
    );
  const commit = () => {
    const s = text.trim();
    if (s === showValue(f)) return;
    if (!s) {
      setErr(null);
      onSet(null);
      return;
    }
    if (f.type === 'number') {
      const r = parseEng(s, f.unit);
      if (!r.ok) return setErr(mk ? `Внесете број${f.unit ? ` (пр. 4.7k${f.unit})` : ''}.` : `Enter a number${f.unit ? ` (e.g. 4.7k${f.unit})` : ''}.`);
      if ((f.min !== undefined && r.value < f.min) || (f.max !== undefined && r.value > f.max)) return setErr(mk ? `Вредноста е надвор од опсегот ${f.min ?? '…'} – ${f.max ?? '…'}.` : `Out of range ${f.min ?? '…'} – ${f.max ?? '…'}.`);
      setErr(null);
      onSet(r.value);
      return;
    }
    if (f.type === 'expr') {
      try {
        parseBool(s);
      } catch (e) {
        return setErr(`${mk ? 'Изразот не може да се прочита' : 'The expression cannot be read'}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    setErr(null);
    onSet(s);
  };
  return (
    <span className="fedit">
      <input
        id={id}
        type="text"
        value={text}
        inputMode={f.type === 'number' ? 'decimal' : undefined}
        spellCheck={false}
        aria-invalid={!!err}
        aria-describedby={err ? `${id}-err` : undefined}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
        }}
        data-testid={`field-${f.key}`}
      />
      {f.unit && f.type === 'number' ? <span className="unit">{f.unit}</span> : null}
      {err ? (
        <span className="err small" id={`${id}-err`} role="alert">
          {err}
        </span>
      ) : null}
    </span>
  );
}

function FieldRow({ f, locale, active, onSet, onConfirm, onSource }: { f: Field; locale: Locale; active: boolean; onSet: (v: FieldValue) => void; onConfirm: () => void; onSource: (k: number) => void }) {
  const st = STATUS[f.status];
  const mk = locale === 'mk';
  return (
    <li className={`frow st-${f.status}${active ? ' active' : ''}`} data-testid={`row-${f.key}`} data-status={f.status} id={`row-${f.key}`}>
      <label className="flabel" htmlFor={`fld-${f.key}`}>
        {tr(f.label, locale)}
        {f.required ? <span className="req" title={mk ? 'задолжително' : 'required'}> *</span> : null}
      </label>
      <div className="fval">
        <FieldEditor f={f} locale={locale} onSet={onSet} />
      </div>
      <div className="fmeta">
        <span className={`badge ${st.cls}`} data-testid={`status-${f.key}`}>
          <span aria-hidden="true">{st.icon}</span> {st[locale]}
        </span>
        {f.src.slice(0, 2).map((s, k) => (
          <button key={k} className="mini src" onClick={() => onSource(k)} aria-label={`${mk ? 'Прикажи го изворот' : 'Show the source'}: ${mk ? 'стр.' : 'p.'} ${s.page}`} data-testid={`src-${f.key}`}>
            {mk ? 'стр.' : 'p.'} {s.page}
          </button>
        ))}
        {f.status === 'review' ? (
          <button className="mini" onClick={onConfirm} data-testid={`confirm-${f.key}`}>
            {mk ? 'Потврди' : 'Confirm'}
          </button>
        ) : null}
      </div>
      {f.why || f.hint ? <p className="fwhy small">{f.why ? tr(f.why, locale) : tr(f.hint!, locale)}</p> : null}
      {f.src[0]?.text ? <p className="fquote small muted">„{f.src[0].text.slice(0, 160)}“</p> : null}
    </li>
  );
}

type Busy = null | 'open' | 'export';
interface Outcome {
  missing: Missing[];
  errors: string[];
}

export default function Review() {
  const locale = useStore((s) => s.locale) as Locale;
  const draftId = useStore((s) => s.draftId);
  const S = useStore.getState;
  const mk = locale === 'mk';
  const [draft, setDraft] = useState<DraftRec | null | undefined>(undefined);
  const [save, setSave] = useState<'saved' | 'dirty' | 'saving' | 'error'>('saved');
  const [src, setSrc] = useState<{ page: number; rect?: [number, number, number, number] | null; key?: string }>({ page: 1 });
  const [pages, setPages] = useState(0);
  const [busy, setBusy] = useState<Busy>(null);
  const [out, setOut] = useState<Outcome | null>(null);
  const latest = useRef<DraftRec | null>(null);

  useEffect(() => {
    let live = true;
    setDraft(undefined);
    if (!draftId) return setDraft(null);
    void getDraft(draftId)
      .then((d) => {
        if (!live) return;
        setDraft(d ?? null);
        latest.current = d ?? null;
        if (d) setSrc({ page: d.extracted.pages[0]?.n ?? 1 });
      })
      .catch(() => live && setDraft(null));
    return () => {
      live = false;
    };
  }, [draftId]);

  // every change is a discrete commit (blur, Enter, a click): it is written at once, in order
  const chain = useRef<Promise<void>>(Promise.resolve());
  const flush = (): Promise<void> => {
    const d = latest.current;
    if (!d) return chain.current;
    setSave('saving');
    chain.current = chain.current
      .then(() => putDraft(d))
      .then(
        () => {
          if (latest.current === d) setSave('saved');
        },
        () => setSave('error'),
      );
    return chain.current;
  };

  const update = (spec: DraftSpec) => {
    if (!draft) return;
    const d = { ...draft, spec, updatedAt: new Date().toISOString() };
    setDraft(d);
    latest.current = d;
    setOut(null);
    void flush();
  };

  const spec = draft?.spec;
  const attention = useMemo(() => (spec ? spec.fields.filter((f) => (f.status === 'review' || f.status === 'missing') && !(f.task && !included(spec, f.task) && !f.key.endsWith('.include'))) : []), [spec]);
  const missingNow = useMemo(() => (spec ? missingFields(spec) : []), [spec]);

  if (draft === undefined) return <div className="loading">…</div>;
  if (!draft || !spec)
    return (
      <div className="home review-screen" data-testid="review">
        <AppHeader active="review" />
        <main id="main" className="page">
          <p className="banner warn">{mk ? 'Нацртот не постои во овој прелистувач (можеби е избришан).' : 'The draft does not exist in this browser (it may have been deleted).'}</p>
          <button onClick={() => S().go('home')}>{mk ? 'Назад на почетна' : 'Back to the dashboard'}</button>
        </main>
      </div>
    );

  const showSource = (f: Field, k = 0) => {
    const s = f.src[k];
    if (s) setSrc({ page: s.page, rect: s.rect ?? null, key: f.key });
  };
  const pageInfo = draft.extracted.pages.find((p) => p.n === src.page);

  /** build → simulated expectations → self-test; the finished exercise or what stands in the way */
  const finish = async (): Promise<Exercise | null> => {
    await flush();
    const b = buildBlueprint(spec, draft.name, draft.id);
    if (!b.blueprint) {
      setOut({ missing: b.missing, errors: b.errors });
      return null;
    }
    const r = await lessonWorker.call({ op: 'calibrate', blueprint: b.blueprint }, 180000);
    if (!r.ok || r.op !== 'calibrate') {
      setOut({ missing: [], errors: [r.ok ? 'unexpected reply' : r.error] });
      return null;
    }
    const bad = r.steps.filter((s) => !s.ok);
    if (r.problems.length || bad.length) {
      setOut({ missing: [], errors: [...r.problems, ...bad.map((s) => `${mk ? 'Чекор' : 'Step'} ${s.id}: ${tr(s.detail, locale)}`)] });
      return null;
    }
    setOut(null);
    return r.exercise;
  };

  const storeLab = async (ex: Exercise) => {
    await putExercise(ex);
    for (const a of await listAttachments(ex.id).catch(() => [])) await deleteAttachment(a.id);
    await putAttachment({ id: newId('att'), exerciseId: ex.id, name: draft.name, type: 'application/pdf', size: draft.size, data: draft.pdf, addedAt: new Date().toISOString() });
    // what was edited while the lab was being built stays in the draft
    const d = { ...(latest.current ?? draft), exerciseId: ex.id, updatedAt: new Date().toISOString() };
    latest.current = d;
    setDraft(d);
    await putDraft(d);
    await S().loadCustom();
  };

  const open = async () => {
    setBusy('open');
    try {
      const ex = await finish();
      if (!ex) return;
      await storeLab(ex);
      S().say(mk ? `Вежбата „${tr(ex.title, 'mk')}“ е создадена.` : `Lab “${tr(ex.title, 'en')}” created.`);
      S().startLesson(ex, 'practice');
    } catch (e) {
      setOut({ missing: [], errors: [e instanceof Error ? e.message : String(e)] });
    } finally {
      setBusy(null);
    }
  };

  const exportJson = async () => {
    setBusy('export');
    try {
      const ex = await finish();
      if (!ex) return;
      await storeLab(ex);
      const withPdf = draft.size <= MAX_ATTACHMENT_BYTES;
      const text = await exportExercise(ex, APP_VERSION, withPdf ? [{ name: draft.name, type: 'application/pdf', data: draft.pdf }] : []);
      downloadText(`${safeName(tr(ex.title, 'mk'))}.feitex.json`, text);
      S().say(withPdf ? (mk ? 'JSON-датотеката е преземена (со PDF-упатството како прилог).' : 'The JSON file was downloaded (with the PDF handout attached).') : mk ? 'JSON-датотеката е преземена; PDF-от е преголем за прилог.' : 'The JSON file was downloaded; the PDF is too large to attach.');
    } catch (e) {
      setOut({ missing: [], errors: [e instanceof Error ? e.message : String(e)] });
    } finally {
      setBusy(null);
    }
  };

  const fieldsOf = (g: Field['group'], task?: string) => spec.fields.filter((f) => f.group === g && (task === undefined ? !f.task : f.task === task));
  const row = (f: Field) => (
    <FieldRow
      key={f.key}
      f={f}
      locale={locale}
      active={src.key === f.key}
      onSet={(v) => update(setField(spec, f.key, v))}
      onConfirm={() => update(confirmField(spec, f.key))}
      onSource={(k) => showSource(f, k)}
    />
  );
  const goto = (key: string) => {
    const f = spec.fields.find((x) => x.key === key);
    const el = document.getElementById(`fld-${key}`) as HTMLElement | null;
    el?.scrollIntoView({ block: 'center' });
    el?.focus();
    if (f) showSource(f);
  };
  const title = String(spec.fields.find((f) => f.key === 'meta.title')?.value ?? draft.name);
  const guided = spec.template === 'ld-guided' && spec.fields.find((f) => f.key === 'guided.lesson')?.value !== GUIDED_NOTES;
  const nReview = spec.fields.filter((f) => f.status === 'review').length;

  return (
    <div className="home review-screen" data-testid="review">
      <AppHeader active="review" />
      <main id="main" className="page review-main">
        <header className="review-head">
          <div>
            <p className="eyebrow muted small">{mk ? 'Вежба од PDF — преглед' : 'Lab from PDF — review'}</p>
            <h1 data-testid="review-title">{title}</h1>
            <p className="muted small">
              {draft.name} · {kib(draft.size)} · {draft.extracted.pages.length} {mk ? 'стр.' : 'pp.'} · {tr(TEMPLATE_TITLES[spec.template], locale)}
            </p>
          </div>
          <div className="review-actions">
            <span className={`save-state small ${save}`} data-testid="draft-save" aria-live="polite">
              {save === 'saved' ? (mk ? '✓ Нацртот е зачуван' : '✓ Draft saved') : save === 'saving' ? (mk ? 'Се зачувува…' : 'Saving…') : save === 'dirty' ? (mk ? '● Незачувано' : '● Unsaved') : mk ? '✕ Не е зачувано' : '✕ Not saved'}
            </span>
            <button onClick={() => void flush()} data-testid="draft-save-now">
              {mk ? 'Зачувај нацрт' : 'Save draft'}
            </button>
            <button onClick={() => void exportJson()} disabled={!!busy || missingNow.length > 0} data-testid="draft-export">
              {busy === 'export' ? (mk ? 'Се подготвува…' : 'Preparing…') : mk ? 'Преземи JSON' : 'Download JSON'}
            </button>
            <button className="primary" onClick={() => void open()} disabled={!!busy || missingNow.length > 0} data-testid="draft-open">
              {busy === 'open' ? (mk ? 'Се проверува вежбата…' : 'Checking the lab…') : mk ? 'Отвори вежба' : 'Open lab'}
            </button>
          </div>
        </header>

        {missingNow.length ? (
          <section className="banner bad" data-testid="draft-missing" aria-labelledby="h-miss">
            <b id="h-miss">
              <span aria-hidden="true">✕ </span>
              {mk ? `Вежбата уште не може да се отвори — недостасува (${missingNow.length}):` : `The lab cannot be opened yet — missing (${missingNow.length}):`}
            </b>
            <ul>
              {missingNow.map((m) => (
                <li key={m.key}>
                  <button className="linkish" onClick={() => goto(m.key)}>
                    {tr(m.label, locale)}
                  </button>{' '}
                  — {tr(m.why, locale)}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {out && (out.errors.length || out.missing.length) ? (
          <section className="banner bad" role="alert" data-testid="draft-errors">
            <b>{mk ? 'Вежбата не помина проверка:' : 'The lab did not pass its check:'}</b>
            <ul>
              {[...out.missing.map((m) => `${tr(m.label, locale)}: ${tr(m.why, locale)}`), ...out.errors].map((e, i) => (
                <li key={i}>{e}</li>
              ))}
            </ul>
          </section>
        ) : null}
        {draft.exerciseId ? (
          <p className="banner ok small" data-testid="draft-created">
            {mk ? '✓ Вежбата е создадена од овој нацрт и е во библиотеката. Измените тука ја ажурираат при следното отворање.' : '✓ The lab was created from this draft and is in the library. Changes here update it when opened again.'}
          </p>
        ) : null}

        <div className="review-grid">
          <div className="review-fields">
            {attention.length ? (
              <section className="card attention" aria-labelledby="h-att" data-testid="attention">
                <h2 id="h-att">
                  <span aria-hidden="true">⚠ </span>
                  {mk ? `За проверка (${attention.length})` : `To check (${attention.length})`}
                </h2>
                <ol>
                  {attention.map((f) => (
                    <li key={f.key}>
                      <button className="linkish" onClick={() => goto(f.key)}>
                        {tr(f.label, locale)}
                      </button>{' '}
                      <span className={`badge ${STATUS[f.status].cls}`}>
                        {STATUS[f.status].icon} {STATUS[f.status][locale]}
                      </span>
                      {f.src[0] ? (
                        <span className="muted small">
                          {' '}
                          · {mk ? 'стр.' : 'p.'} {f.src[0].page}
                        </span>
                      ) : null}
                      {f.why ? <p className="small">{tr(f.why, locale)}</p> : null}
                    </li>
                  ))}
                </ol>
              </section>
            ) : (
              <p className="banner ok small">{mk ? `✓ Нема ставки за проверка${nReview ? '' : ''}. Прегледајте ги вредностите и отворете ја вежбата.` : '✓ Nothing left to check. Look over the values and open the lab.'}</p>
            )}

            {GROUPS.filter(([g]) => g !== 'tasks').map(([g, label]) => {
              const fs = fieldsOf(g);
              if (!fs.length) return null;
              return (
                <section key={g} className="card fgroup" aria-label={tr(label, locale)}>
                  <h2>{tr(label, locale)}</h2>
                  <ul className="flist">{fs.map(row)}</ul>
                </section>
              );
            })}

            <section className="card fgroup" aria-labelledby="h-tasks">
              <h2 id="h-tasks">{mk ? 'Задачи од упатството' : 'Tasks of the handout'}</h2>
              {spec.tasks.map((tk) => {
                const inc = included(spec, tk.id);
                const fs = spec.fields.filter((f) => f.task === tk.id);
                return (
                  <article key={tk.id} className={`task${inc ? '' : ' off'}`} data-testid={`task-${tk.id}`}>
                    <header>
                      <h3>
                        {tk.prep ? (mk ? 'Подготовка' : 'Preparation') : `${mk ? 'Задача' : 'Task'} ${tk.id}`} — {tr(tk.title, locale)}
                      </h3>
                      {tk.src[0] ? (
                        <button className="mini src" onClick={() => setSrc({ page: tk.src[0].page, rect: tk.src[0].rect ?? null, key: `task.${tk.id}` })}>
                          {mk ? 'стр.' : 'p.'} {tk.src[0].page}
                        </button>
                      ) : null}
                    </header>
                    <p className="small muted task-text">{tk.text.slice(0, 360)}</p>
                    {fs.length ? (
                      <ul className="flist">{fs.filter((f) => inc || f.key.endsWith('.include')).map(row)}</ul>
                    ) : guided ? (
                      <p className="small muted">{mk ? 'Водени чекори од вградената вежба: „Покажи ми“ и автоматски проверки.' : 'Guided steps from the built-in lab: “Show me” and automatic checks.'}</p>
                    ) : (
                      <p className="small muted">{mk ? 'Само текст (без проверка).' : 'Text only (no check).'}</p>
                    )}
                  </article>
                );
              })}
            </section>
          </div>

          <aside className="review-source card" aria-label={mk ? 'Изворот (PDF-упатството)' : 'The source (PDF handout)'}>
            <div className="src-bar">
              <b>
                {mk ? 'Извор' : 'Source'}: {mk ? 'стр.' : 'p.'} {src.page}
                {pages ? ` / ${pages}` : ''}
              </b>
              <span className="spacer" />
              <button className="mini" disabled={src.page <= 1} onClick={() => setSrc({ page: src.page - 1 })} aria-label={mk ? 'претходна страница' : 'previous page'}>
                ◀
              </button>
              <button className="mini" disabled={!!pages && src.page >= pages} onClick={() => setSrc({ page: src.page + 1 })} aria-label={mk ? 'следна страница' : 'next page'}>
                ▶
              </button>
            </div>
            {pageInfo?.ocr ? (
              <p className="small banner warn">
                {mk ? `Скенирана страница: текстот е препознаен со OCR (доверба ${Math.round(pageInfo.ocr.confidence)}%). Проверете ги вредностите.` : `Scanned page: text recognised by OCR (confidence ${Math.round(pageInfo.ocr.confidence)}%). Check the values.`}
              </p>
            ) : null}
            <PdfPage pdf={draft.pdf} page={src.page} rect={src.rect} label={`${mk ? 'Страница' : 'Page'} ${src.page} — ${draft.name}`} onPages={setPages} />
          </aside>
        </div>
      </main>
    </div>
  );
}
