// One page of a handout PDF drawn into a canvas, with the source rectangle of a field or step highlighted.
// The document is opened from the locally stored copy; nothing is fetched.
import { useEffect, useRef, useState } from 'react';
import type { OpenPdf } from '../../handout/browser';
import type { PageRect } from '../../handout/types';

interface Held {
  open: Promise<OpenPdf>;
  users: number;
}
const held = new Map<Blob, Held>();

/** the opened document, shared by the pages shown from it; every user calls release() once */
function hold(blob: Blob): Promise<OpenPdf> {
  let h = held.get(blob);
  if (!h) {
    h = { users: 0, open: blob.arrayBuffer().then(async (b) => (await import('../../handout/browser')).openForPreview(new Uint8Array(b))) };
    h.open.catch(() => held.delete(blob));
    held.set(blob, h);
  }
  h.users++;
  return h.open;
}

/** the last user closes the document: each one keeps a worker thread and the whole file in memory */
function release(blob: Blob): void {
  const h = held.get(blob);
  if (!h || --h.users > 0) return;
  held.delete(blob);
  void h.open.then((o) => o.close()).catch(() => undefined);
}

export function PdfPage({ pdf, page, rect, label, onPages }: { pdf: Blob; page: number; rect?: PageRect | null; label: string; onPages?: (n: number) => void }) {
  const host = useRef<HTMLDivElement | null>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.round(el.clientWidth)));
    ro.observe(el);
    setWidth(Math.round(el.clientWidth));
    return () => ro.disconnect();
  }, []);

  const file = useRef<Promise<OpenPdf> | null>(null);
  useEffect(() => {
    file.current = hold(pdf);
    return () => {
      file.current = null;
      release(pdf);
    };
  }, [pdf]);

  useEffect(() => {
    if (!width || !canvas.current || !file.current) return;
    const opened = file.current;
    const c = new AbortController();
    setReady(false);
    void (async () => {
      try {
        const doc = (await opened).doc;
        if (c.signal.aborted) return;
        onPages?.(doc.numPages);
        const pg = await doc.getPage(Math.max(1, Math.min(doc.numPages, page)));
        const base = pg.getViewport({ scale: 1 });
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const scale = (width / base.width) * dpr;
        const { renderPage } = await import('../../handout/browser');
        if (c.signal.aborted || !canvas.current) return;
        await renderPage(pg, scale, canvas.current, c.signal);
        if (c.signal.aborted) return;
        canvas.current.style.width = `${width}px`;
        canvas.current.style.height = `${Math.round((base.height / base.width) * width)}px`;
        setReady(true);
        setErr(null);
      } catch (e) {
        if (!c.signal.aborted) setErr(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => c.abort();
  }, [pdf, page, width]);

  useEffect(() => {
    if (ready && rect) host.current?.querySelector('.src-hl')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [ready, rect]);

  return (
    <div className="pdf-page" ref={host} data-testid="pdf-page" data-page={page} data-ready={ready ? '1' : '0'}>
      <canvas ref={canvas} role="img" aria-label={label} />
      {ready && rect ? (
        <div
          className="src-hl"
          data-testid="src-highlight"
          style={{ left: `${rect[0] * 100}%`, top: `${rect[1] * 100}%`, width: `${Math.max(rect[2], 0.02) * 100}%`, height: `${Math.max(rect[3], 0.012) * 100}%` }}
        />
      ) : null}
      {!ready && !err ? <div className="pdf-loading muted small">…</div> : null}
      {err ? <p className="err small">{err}</p> : null}
    </div>
  );
}
