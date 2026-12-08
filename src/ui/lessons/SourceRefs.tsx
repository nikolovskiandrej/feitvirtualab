// Page references of a guide step: „стр. N“ opens the handout page (the PDF stored with the lab) with the passage
// the step comes from highlighted. Without the stored PDF the quoted text is shown instead.
import { useEffect, useRef, useState } from 'react';
import type { Exercise, PageRef, Step } from '../../lessons/schema';
import { listAttachments } from '../../storage/db';
import { PdfPage } from '../import/PdfPage';

type Locale = 'mk' | 'en';

function SourceDialog({ ex, r, locale, onClose }: { ex: Exercise; r: PageRef; locale: Locale; onClose: () => void }) {
  const dlg = useRef<HTMLDialogElement | null>(null);
  const [pdf, setPdf] = useState<Blob | null | undefined>(undefined);
  const mk = locale === 'mk';
  const src = ex.sources.find((s) => s.id === r.src);
  useEffect(() => {
    const d = dlg.current;
    if (d && !d.open) d.showModal();
    let live = true;
    void listAttachments(ex.id)
      .then((as) => {
        const a = as.find((x) => x.name === (src?.attachment ?? src?.doc)) ?? as.find((x) => x.type === 'application/pdf');
        if (live) setPdf(a ? a.data : null);
      })
      .catch(() => live && setPdf(null));
    return () => {
      live = false;
    };
  }, [ex.id, r]);
  return (
    <dialog ref={dlg} className="src-dialog" aria-label={`${src?.doc ?? ''} — ${mk ? 'стр.' : 'p.'} ${r.page}`} onClose={onClose} onCancel={onClose} data-testid="src-dialog">
      <div className="src-bar">
        <b>
          {src?.doc ?? (mk ? 'Упатство' : 'Handout')} — {mk ? 'стр.' : 'p.'} {r.page}
        </b>
        <span className="spacer" />
        <button onClick={() => dlg.current?.close()} autoFocus data-testid="src-close">
          {mk ? 'Затвори' : 'Close'}
        </button>
      </div>
      {r.quote ? <p className="small fquote">„{r.quote}“</p> : null}
      {pdf ? <PdfPage pdf={pdf} page={r.page} rect={r.rect ?? null} label={`${mk ? 'Страница' : 'Page'} ${r.page}`} /> : pdf === null ? <p className="muted small">{mk ? 'PDF-упатството не е зачувано во овој прелистувач; прикажан е цитатот од изворот.' : 'The PDF handout is not stored in this browser; the quoted source text is shown.'}</p> : <p className="muted small">…</p>}
    </dialog>
  );
}

export function SourceRefs({ ex, step, locale }: { ex: Exercise; step: Step; locale: Locale }) {
  const [open, setOpen] = useState<PageRef | null>(null);
  if (!step.refs?.length) return null;
  const mk = locale === 'mk';
  const pages = [...new Map(step.refs.map((r) => [r.page, r])).values()];
  return (
    <div className="step-refs" data-testid="step-refs">
      <span className="muted small">{mk ? 'Во упатството:' : 'In the handout:'}</span>
      {pages.map((r) => (
        <button key={r.page} className="mini src" onClick={() => setOpen(r)} data-testid="step-ref" aria-label={`${mk ? 'Прикажи ја страницата' : 'Show page'} ${r.page}`}>
          {mk ? 'стр.' : 'p.'} {r.page}
        </button>
      ))}
      {open ? <SourceDialog ex={ex} r={open} locale={locale} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}
