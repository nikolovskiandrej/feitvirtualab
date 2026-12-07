// Text with its symbols typeset in LaTeX. Course texts, checks, diagnoses, results and tool labels are rendered
// through <Rich>: the formulas texify() finds — and anything an author marks with $…$ — are drawn by KaTeX, the
// prose stays text, and text in `…` (a typed value, an example of input) is shown exactly as written. Screen readers hear the original wording (aria-label), and tests read it from data-plain.
import katex from 'katex';
import { Fragment, memo, type ReactNode } from 'react';
import { texify, unitLatex, type Seg } from '../learn/texify';
import { formatEng } from '../core/units';

const html = new Map<string, string>();
const segs = new Map<string, Seg[]>();
const LIMIT = 5000;

/** KaTeX HTML of a LaTeX source (cached); never throws: an invalid formula is shown as its source in red */
export function texHtml(src: string, display = false): string {
  const key = (display ? 'D' : 'I') + src;
  let h = html.get(key);
  if (h === undefined) {
    h = katex.renderToString(src, { displayMode: display, throwOnError: false, strict: 'ignore', trust: false, output: 'html', maxExpand: 300, maxSize: 30 });
    if (html.size > LIMIT) html.clear();
    html.set(key, h);
  }
  return h;
}

/** prose and formulas of a text (cached) */
export function segmentsOf(text: string): Seg[] {
  let s = segs.get(text);
  if (!s) {
    s = texify(text);
    if (segs.size > LIMIT) segs.clear();
    segs.set(text, s);
  }
  return s;
}

/** one formula: KaTeX HTML for the eye, the original wording for screen readers and tests */
export function Tex({ tex, plain, display }: { tex: string; plain?: string; display?: boolean }) {
  const p = plain ?? tex;
  return (
    <span className={display ? 'tx tx-display' : 'tx'} role="math" aria-label={p} data-plain={p}>
      <span aria-hidden="true" dangerouslySetInnerHTML={{ __html: texHtml(tex, display) }} />
    </span>
  );
}

/** a unit on its own (next to an input field, in a table head) */
export function Unit({ u }: { u: string }) {
  return u ? <Tex tex={unitLatex(u)} plain={u} /> : null;
}

/** measured values “V(MID) = 4.998 V · I(R1) = 5.002 mA”, each one typeset */
export function MeasList({ items }: { items: ReadonlyArray<{ label: string; value: number; unit: string }> }) {
  return (
    <>
      {items.map((m, i) => (
        <Fragment key={i}>
          {i ? ' · ' : ''}
          <Rich text={`${m.label} = ${formatEng(m.value, m.unit, 4)}`} />
        </Fragment>
      ))}
    </>
  );
}

/** a text with its symbols typeset */
export const Rich = memo(function Rich({ text }: { text: string | null | undefined }): ReactNode {
  if (!text) return null;
  const s = segmentsOf(text);
  if (s.length === 1 && 'text' in s[0] && !s[0].lit) return s[0].text;
  return s.map((x, i) =>
    'tex' in x ? (
      <Tex key={i} tex={x.tex} plain={x.plain} />
    ) : x.lit ? (
      <code key={i} className="lit">
        {x.text}
      </code>
    ) : (
      x.text
    ),
  );
});
