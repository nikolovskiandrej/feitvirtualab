// „Внеси PDF вежба“: the primary action of the dashboard. A keyboard-operable file picker and a drop zone; while a
// handout is read it shows the file, the stage (opening, text, OCR, analysis) with progress and Cancel; errors are
// explained in Macedonian with Retry; the result is a draft saved in this browser with its review status and the
// next action. Documents with several labs offer a choice of the lab (page range).
import { useRef, useState } from 'react';
import { useStore } from '../store';
import { HANDOUT_ERRORS, HandoutError, HandoutErrorCode, MAX_PDF_BYTES, MAX_PAGES, Progress } from '../../handout/pdf';
import type { DraftRec } from '../../storage/db';
import { analyse } from '../../handout/analyze';

type Locale = 'mk' | 'en';
type Phase = { kind: 'idle' } | { kind: 'busy'; file: File; p: Progress | null } | { kind: 'error'; file: File | null; code: HandoutErrorCode; detail?: string } | { kind: 'done'; file: File; draft: DraftRec };

export const kib = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MiB` : `${Math.max(1, Math.round(n / 1024))} KiB`);

function stageText(p: Progress | null, l: Locale): string {
  if (!p || p.stage === 'open') return l === 'mk' ? 'Отворање на документот…' : 'Opening the document…';
  if (p.stage === 'text') return l === 'mk' ? `Читање на текстот: страница ${p.page} од ${p.pages}` : `Reading the text: page ${p.page} of ${p.pages}`;
  if (p.stage === 'ocr') return l === 'mk' ? `Препознавање на скенирана страница (OCR): ${p.page} од ${p.pages}` : `Recognising a scanned page (OCR): ${p.page} of ${p.pages}`;
  return l === 'mk' ? 'Анализа на упатството…' : 'Analysing the handout…';
}

export function PdfImport({ onDone }: { onDone?: () => void }) {
  const locale = useStore((s) => s.locale) as Locale;
  const S = useStore.getState;
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [over, setOver] = useState(false);
  const [range, setRange] = useState<{ from: string; to: string }>({ from: '', to: '' });
  const ctl = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement | null>(null);
  const mk = locale === 'mk';

  const run = async (file: File, r?: [number, number]) => {
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
      setPhase({ kind: 'error', file, code: 'not-pdf' });
      return;
    }
    ctl.current?.abort();
    const c = new AbortController();
    ctl.current = c;
    setPhase({ kind: 'busy', file, p: null });
    const from = Number(range.from);
    const to = Number(range.to);
    const rr = r ?? (from >= 1 && to >= from ? ([from, to] as [number, number]) : undefined);
    try {
      const { importHandout } = await import('../../handout/importer');
      const draft = await importHandout(file, { signal: c.signal, range: rr, onProgress: (p) => !c.signal.aborted && setPhase({ kind: 'busy', file, p }) });
      if (c.signal.aborted) return;
      setPhase({ kind: 'done', file, draft });
      S().say(mk ? `„${file.name}“ е прочитан; нацртот е зачуван.` : `“${file.name}” was read; the draft is saved.`);
      onDone?.();
    } catch (e) {
      if (ctl.current !== c) return;
      const code: HandoutErrorCode = e instanceof HandoutError ? e.code : 'unreadable';
      setPhase(code === 'cancelled' ? { kind: 'idle' } : { kind: 'error', file, code, detail: e instanceof HandoutError ? undefined : e instanceof Error ? e.message : String(e) });
      if (code === 'cancelled') S().say(mk ? 'Читањето е откажано.' : 'Reading cancelled.');
    } finally {
      if (ctl.current === c) ctl.current = null;
    }
  };

  const pick = (f: File | undefined | null) => {
    if (f) void run(f);
  };

  const busy = phase.kind === 'busy';
  const p = busy ? phase.p : null;
  const pct = !p ? 2 : p.stage === 'analyse' ? 96 : p.pages ? Math.round(5 + (90 * (p.page - (p.stage === 'ocr' ? 0.5 : 0.8))) / p.pages) : 5;
  const draft = phase.kind === 'done' ? phase.draft : null;
  const review = draft ? draft.spec.fields.filter((f) => f.status === 'review').length : 0;
  const missing = draft ? draft.spec.fields.filter((f) => f.status === 'missing').length : 0;
  const labs = draft ? analyse(draft.extracted).labs : [];
  const ocrPages = draft ? draft.extracted.pages.filter((x) => x.ocr) : [];

  return (
    <section
      className={`pdf-import card${over ? ' over' : ''}${busy ? ' busy' : ''}`}
      aria-labelledby="h-pdf"
      data-testid="pdf-import"
      data-phase={phase.kind}
      onDragOver={(e) => {
        if (busy) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (!busy) pick(e.dataTransfer.files?.[0]);
      }}
    >
      <div className="pdf-head">
        <span className="pdf-ico" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="28" height="28">
            <path d="M6 2h8l5 5v15H6z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
            <path d="M14 2v5h5M9 13h7M9 16.5h7M9 9.5h3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        </span>
        <div>
          <h2 id="h-pdf">{mk ? 'Внеси PDF вежба' : 'Import a PDF lab'}</h2>
          <p className="muted">{mk ? 'Од упатството за вежба до водена вежба на клупата: делови, поврзување, мерења и проверки.' : 'From a lab handout to a guided bench lab: parts, wiring, measurements and checks.'}</p>
        </div>
      </div>

      {phase.kind === 'idle' || phase.kind === 'error' ? (
        <div className="drop" data-testid="pdf-drop">
          <p className="drop-hint" aria-hidden="true">
            {mk ? 'Повлечете ја PDF-датотеката тука' : 'Drop the PDF file here'}
          </p>
          <label className="btn primary big filepick">
            <input
              ref={input}
              type="file"
              accept=".pdf,application/pdf"
              className="sr-only"
              data-testid="pdf-input"
              onChange={(e) => {
                pick(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            {mk ? 'Избери PDF…' : 'Choose a PDF…'}
          </label>
          <details className="range small" open={phase.kind === 'error' && phase.code === 'too-many-pages' ? true : undefined}>
            <summary>{mk ? 'Опсег на страници (за збирки со повеќе вежби)' : 'Page range (for collections of labs)'}</summary>
            <div className="row">
              <label>
                {mk ? 'од' : 'from'} <input type="number" min={1} inputMode="numeric" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} aria-label={mk ? 'прва страница' : 'first page'} />
              </label>
              <label>
                {mk ? 'до' : 'to'} <input type="number" min={1} inputMode="numeric" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} aria-label={mk ? 'последна страница' : 'last page'} />
              </label>
            </div>
          </details>
          <p className="muted small local-note">
            <span aria-hidden="true">🔒 </span>
            {mk
              ? `Упатството само се чита и се обработува во овој прелистувач — не се менува и не се испраќа никаде. До ${MAX_PDF_BYTES / 1024 / 1024} MiB и ${MAX_PAGES} страници.`
              : `The handout is only read and processed in this browser — it is not changed or sent anywhere. Up to ${MAX_PDF_BYTES / 1024 / 1024} MiB and ${MAX_PAGES} pages.`}
          </p>
        </div>
      ) : null}

      {phase.kind === 'error' ? (
        <div className="banner bad" role="alert" data-testid="pdf-error" data-code={phase.code}>
          <b>
            <span aria-hidden="true">✕ </span>
            {phase.file ? `„${phase.file.name}“: ` : ''}
            {mk ? 'не може да се внесе' : 'cannot be imported'}
          </b>
          <p>{HANDOUT_ERRORS[phase.code][locale]}</p>
          {phase.detail ? <p className="muted small">{phase.detail}</p> : null}
          <div className="row">
            {phase.file && (phase.code === 'unreadable' || phase.code === 'no-text' || phase.code === 'too-many-pages') ? (
              <button className="primary" onClick={() => void run(phase.file!)} data-testid="pdf-retry">
                {mk ? 'Обиди се повторно' : 'Try again'}
              </button>
            ) : null}
            <button onClick={() => input.current?.click()}>{mk ? 'Избери друга датотека' : 'Choose another file'}</button>
          </div>
        </div>
      ) : null}

      {phase.kind === 'busy' ? (
        <div className="pdf-progress" data-testid="pdf-progress">
          <p>
            <b className="fname">{phase.file.name}</b> <span className="muted small">{kib(phase.file.size)}</span>
          </p>
          <div className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={stageText(p, locale)}>
            <i style={{ width: `${pct}%` }} />
          </div>
          <p className="stage" aria-live="polite" data-testid="pdf-stage" data-stage={p?.stage ?? 'open'}>
            {stageText(p, locale)}
          </p>
          <button onClick={() => ctl.current?.abort()} data-testid="pdf-cancel">
            {mk ? 'Откажи' : 'Cancel'}
          </button>
        </div>
      ) : null}

      {phase.kind === 'done' && draft ? (
        <div className="pdf-done" data-testid="pdf-done">
          <p>
            <span className="ok-mark" aria-hidden="true">
              ✓
            </span>{' '}
            <b>{String(draft.spec.fields.find((f) => f.key === 'meta.title')?.value ?? draft.name)}</b>
          </p>
          <p className="muted small">
            {draft.name} · {kib(draft.size)} · {draft.extracted.pages.length} {mk ? 'стр.' : 'pp.'}
            {ocrPages.length ? ` · OCR: ${ocrPages.map((x) => x.n).join(', ')}` : ''}
          </p>
          <p className="status-line" data-testid="pdf-status">
            {missing ? (
              <span className="badge bad">
                ✕ {missing} {mk ? 'недостасуваат' : 'missing'}
              </span>
            ) : null}{' '}
            {review ? (
              <span className="badge warn">
                ⚠ {review} {mk ? 'за проверка' : 'to check'}
              </span>
            ) : null}{' '}
            {!missing && !review ? <span className="badge ok">✓ {mk ? 'подготвено за проверка' : 'ready to review'}</span> : null}
          </p>
          {labs.length > 1 && !draft.range ? (
            <div className="labs-choice">
              <p className="small">{mk ? `Документот содржи ${labs.length} вежби. Внесете само една:` : `The document contains ${labs.length} labs. Import just one:`}</p>
              <ul>
                {labs.map((l) => (
                  <li key={`${l.no}-${l.from}`}>
                    <button className="mini" onClick={() => void run(phase.file, [l.from, l.to])}>
                      {mk ? 'Вежба' : 'Lab'} {l.no}: {l.title} ({mk ? 'стр.' : 'pp.'} {l.from}–{l.to})
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className="row">
            <button className="primary" onClick={() => S().openDraft(draft.id)} data-testid="pdf-review">
              {mk ? 'Прегледај и потврди →' : 'Review and confirm →'}
            </button>
            <button onClick={() => setPhase({ kind: 'idle' })}>{mk ? 'Внеси друга' : 'Import another'}</button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
