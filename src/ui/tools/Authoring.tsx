// Lab authoring: turn a lab sheet into a checked, runnable exercise without AI. The author fills structured fields,
// attaches the sheet locally for reference (PDF / image / pasted text, previewed in the browser), takes the starting
// circuit from a saved project, declares parts and roles, writes steps with checks, self-tests every step
// (“Покажи ми” then its check, in the lesson worker), opens the lab in a fresh learner session and exports it.
// Attached documents are never interpreted as circuits: optional extraction only splits numbered text into steps.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore, lessonWorker } from '../store';
import { dateText, tr, SUBJECT_TITLES } from '../../i18n/i18n';
import { EXERCISE_FORMAT, EXERCISE_VERSION, Exercise, Step, Question, Check, Endpoint, StepKind, validateExercise, RoleSpec, InventoryItem } from '../../lessons/schema';
import { COMPONENTS } from '../../catalog/components';
import { FORMULAS } from '../../learn/formulas';
import { BOARDS, BoardId } from '../../bench/boards';
import { deleteAttachment, deleteExercise, listAttachments, listProjects, loadProject, ProjectMeta, putAttachment, putExercise, AttachmentRec } from '../../storage/db';
import { exportExercise, importExercise, ATTACHMENT_TYPES, MAX_ATTACHMENT_BYTES } from '../../storage/exerciseFile';
import { LESSON_BY_ID } from '../../lessons/library';
import { downloadText, readTextFile, safeName } from '../files';
import { APP_VERSION } from '../../version';
import { newId } from '../../circuit/doc';
import type { SelfTestStep } from '../../worker/lessonTypes';
import { Rich, Tex, segmentsOf } from '../Rich';

type Locale = 'mk' | 'en';
type Tr = { mk: string; en: string };
const SUBJ = ['OET', 'OEK', 'E1', 'MEP', 'LD', 'DIE', 'E2'] as const;
const KINDS: StepKind[] = ['info', 'place', 'connect', 'set', 'power', 'measure', 'answer', 'compare', 'observe', 'run'];
const QS = ['V', 'I', 'Vpp', 'Vmax', 'Vmin', 'Vavg', 'Vrms', 'freq', 'rise', 'duty', 'gain', 'phase', 'logic', 'led', 'meter', 'P'] as const;
const RUNS = ['op', 'tran', 'ac', 'phasor', 'dcsweep', 'digital', 'bench'] as const;
const SIGNALS = ['+5V', 'GROUND', 'SUPPLY+', 'SUPPLY-', '+15V', '-15V', 'FGEN', 'SYNC', 'AI0+', 'AI0-', 'AI1+', 'AI1-', 'BNC1+', 'BNC2+', ...Array.from({ length: 8 }, (_, k) => `DIO${k}`), ...Array.from({ length: 8 }, (_, k) => `LED${k}`), 'PS+', 'PSCOM', 'PS-', 'FG+', 'FGG', 'CH1', 'CH2', 'DMM_V', 'DMM_COM', 'DMM_A'];

function blankExercise(): Exercise {
  return {
    format: EXERCISE_FORMAT,
    version: EXERCISE_VERSION,
    id: newId('lab').replace(/[^a-z0-9-]/gi, '-').toLowerCase(),
    lang: 'mk',
    subject: 'E1',
    number: '',
    title: { mk: 'Нова вежба', en: 'New lab' },
    summary: { mk: '', en: '' },
    objectives: [],
    prerequisites: [],
    topics: [],
    sources: [],
    sourceBacked: false,
    workspace: '2d',
    instruments: [],
    inventory: [],
    roles: [],
    setup: {},
    steps: [{ id: 's1', kind: 'info', text: { mk: 'Прочитајте ја целта на вежбата.', en: 'Read the goal of the lab.' } }],
  };
}

// ───────────── symbols: typed naturally, typeset in LaTeX ─────────────

/** symbols the bar inserts; the app typesets them (and R1, fc, 10 kΩ …) automatically */
const SYMBOLS: Array<[string, string, string, string]> = [
  ['Ω', '\\Omega', 'ом', 'ohm'],
  ['µ', '\\mu', 'микро', 'micro'],
  ['π', '\\pi', 'пи', 'pi'],
  ['τ', '\\tau', 'тау', 'tau'],
  ['ω', '\\omega', 'омега', 'omega'],
  ['φ', '\\varphi', 'фи', 'phi'],
  ['Δ', '\\Delta', 'делта', 'delta'],
  ['β', '\\beta', 'бета', 'beta'],
  ['·', '\\cdot', 'пати', 'times'],
  ['×', '\\times', 'пати', 'times'],
  ['±', '\\pm', 'плус-минус', 'plus-minus'],
  ['≈', '\\approx', 'приближно', 'approximately'],
  ['≤', '\\le', 'помало или еднакво', 'less or equal'],
  ['≥', '\\ge', 'поголемо или еднакво', 'greater or equal'],
  ['√', '\\sqrt{\\;}', 'корен', 'square root'],
  ['²', 'x^2', 'на квадрат', 'squared'],
  ['∥', '\\parallel', 'паралелно', 'in parallel'],
  ['°', '\\degree', 'степен', 'degree'],
  ['′', "x'", 'прим (комплемент)', 'prime (complement)'],
  ['⇒', '\\Rightarrow', 'следува', 'implies'],
];

/** put text at the caret of the focused field; React sees it as typing */
function insertAtCaret(el: HTMLInputElement | HTMLTextAreaElement, text: string, wrap?: [string, string]) {
  const a = el.selectionStart ?? el.value.length;
  const b = el.selectionEnd ?? a;
  const sel = el.value.slice(a, b);
  const ins = wrap ? `${wrap[0]}${sel || text}${wrap[1]}` : text;
  const next = el.value.slice(0, a) + ins + el.value.slice(b);
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')?.set;
  setter?.call(el, next);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.focus();
  // a wrapped placeholder ($x$, `2k`) is selected so that typing replaces it; otherwise the caret follows the insert
  if (wrap && !sel) el.setSelectionRange(a + wrap[0].length, a + wrap[0].length + text.length);
  else el.setSelectionRange(a + ins.length, a + ins.length);
}

/** a bar of symbol buttons for the text field that has the focus (the buttons never take the focus) */
const isTextField = (el: unknown): el is HTMLInputElement | HTMLTextAreaElement =>
  el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && (el.type === 'text' || el.type === ''));

function SymbolBar({ locale }: { locale: 'mk' | 'en' }) {
  // the field that had the focus last: a keyboard user tabs from the field to a symbol button and back
  const last = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  useEffect(() => {
    const on = (e: FocusEvent) => {
      if (isTextField(e.target)) last.current = e.target;
    };
    document.addEventListener('focusin', on);
    return () => document.removeEventListener('focusin', on);
  }, []);
  const field = () => {
    const el = document.activeElement;
    if (isTextField(el)) return el;
    return last.current?.isConnected ? last.current : null;
  };
  const keep = (e: React.MouseEvent) => e.preventDefault();
  return (
    <div className="symbar" role="toolbar" aria-label={locale === 'mk' ? 'Симболи' : 'Symbols'} data-testid="auth-symbols">
      {SYMBOLS.map(([ch, tex, mk, en]) => {
        const name = locale === 'mk' ? mk : en;
        return (
        <button
          key={ch}
          type="button"
          className="mini"
          onMouseDown={keep}
          onClick={() => {
            const el = field();
            if (el) insertAtCaret(el, ch);
          }}
          title={`${name} — ${ch}`}
          aria-label={`${name} ${ch}`}
        >
          <Tex tex={tex} plain={ch} />
        </button>
        );
      })}
      <button
        type="button"
        className="mini"
        onMouseDown={keep}
        onClick={() => {
          const el = field();
          if (el) insertAtCaret(el, 'x', ['$', '$']);
        }}
        title={locale === 'mk' ? 'Посебен LaTeX израз: $\\frac{1}{2\\pi RC}$' : 'An explicit LaTeX expression: $\\frac{1}{2\\pi RC}$'}
      >
        $…$
      </button>
      <button
        type="button"
        className="mini"
        onMouseDown={keep}
        onClick={() => {
          const el = field();
          if (el) insertAtCaret(el, '2k', ['`', '`']);
        }}
        title={locale === 'mk' ? 'Буквален текст, точно како што се внесува: `2k`' : 'Literal text, exactly as it is typed: `2k`'}
      >
        `…`
      </button>
      <span className="muted small">
        {locale === 'mk'
          ? 'Пишувајте природно — R1 = 1 kΩ, fc = 1/(2πRC), Vth²/(4·Rth) — симболите се печатат во LaTeX автоматски. За друг израз: $…$. За текст што се внесува точно така: `2k`.'
          : 'Write naturally — R1 = 1 kΩ, fc = 1/(2πRC), Vth²/(4·Rth) — symbols are typeset in LaTeX automatically. For any other expression: $…$. For text to be typed exactly as shown: `2k`.'}
      </span>
    </div>
  );
}

/** does a text hold a formula or a literal — something that looks different in the lab */
const marked = (t: string) => segmentsOf(t).some((x) => 'tex' in x || !!x.lit);

/** how a text will look in the lab, shown under its field when it holds math or a literal */
function TexPreview({ v }: { v: Tr }) {
  if (!marked(v.mk) && !marked(v.en)) return null;
  return (
    <div className="tex-preview" data-testid="auth-texpreview">
      {v.mk ? (
        <p>
          <span className="muted small">МК </span>
          <Rich text={v.mk} />
        </p>
      ) : null}
      {v.en ? (
        <p>
          <span className="muted small">EN </span>
          <Rich text={v.en} />
        </p>
      ) : null}
    </div>
  );
}

function TrInput({ label, value, onChange, area }: { label: string; value: Tr | undefined; onChange: (v: Tr) => void; area?: boolean }) {
  const v = value ?? { mk: '', en: '' };
  const El = area ? 'textarea' : 'input';
  return (
    <div className="trinput">
      <span className="lbl">{label}</span>
      <label>
        МК <El value={v.mk} onChange={(e: React.ChangeEvent<HTMLInputElement & HTMLTextAreaElement>) => onChange({ ...v, mk: e.target.value })} {...(area ? { rows: 3 } : {})} />
      </label>
      <label>
        EN <El value={v.en} onChange={(e: React.ChangeEvent<HTMLInputElement & HTMLTextAreaElement>) => onChange({ ...v, en: e.target.value })} {...(area ? { rows: 3 } : {})} />
      </label>
      <TexPreview v={v} />
    </div>
  );
}

/** list of bilingual lines (objectives, hints) edited as two textareas */
function TrLines({ label, value, onChange }: { label: string; value: Tr[]; onChange: (v: Tr[]) => void }) {
  const mk = useRef<HTMLTextAreaElement | null>(null);
  const en = useRef<HTMLTextAreaElement | null>(null);
  const set = () => {
    const a = (mk.current?.value ?? '').split('\n');
    const b = (en.current?.value ?? '').split('\n');
    const n = Math.max(a.length, b.length);
    const out: Tr[] = [];
    for (let i = 0; i < n; i++) if ((a[i] ?? '').trim() || (b[i] ?? '').trim()) out.push({ mk: a[i] ?? '', en: b[i] ?? '' });
    onChange(out);
  };
  return (
    <div className="trinput">
      <span className="lbl">{label}</span>
      <label>
        МК <textarea ref={mk} rows={3} defaultValue={value.map((x) => x.mk).join('\n')} onBlur={set} />
      </label>
      <label>
        EN <textarea ref={en} rows={3} defaultValue={value.map((x) => x.en).join('\n')} onBlur={set} />
      </label>
    </div>
  );
}

/** comma-separated names; the text stays as typed (a comma at the end included) while the list follows it */
function ListInput({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [txt, setTxt] = useState(value.join(', '));
  const parse = (t: string) => t.split(',').map((x) => x.trim()).filter(Boolean);
  return (
    <input
      value={txt}
      onChange={(e) => {
        setTxt(e.target.value);
        onChange(parse(e.target.value));
      }}
    />
  );
}

/** the first of prefix1, prefix2 … that is not taken */
const freeId = (prefix: string, taken: string[]): string => {
  let n = taken.length + 1;
  while (taken.includes(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
};

function JsonField<T>({ label, value, onChange, rows = 6 }: { label: string; value: T | undefined; onChange: (v: T | undefined) => void; rows?: number }) {
  const [txt, setTxt] = useState(value === undefined ? '' : JSON.stringify(value, null, 1));
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    setTxt(value === undefined ? '' : JSON.stringify(value, null, 1));
    setErr(null);
  }, [value]);
  return (
    <label className="jsonfield">
      {label}
      <textarea
        className="mono"
        rows={rows}
        value={txt}
        spellCheck={false}
        onChange={(e) => setTxt(e.target.value)}
        onBlur={() => {
          if (!txt.trim()) {
            setErr(null);
            return onChange(undefined);
          }
          try {
            onChange(JSON.parse(txt) as T);
            setErr(null);
          } catch (x) {
            setErr(x instanceof Error ? x.message : String(x));
          }
        }}
      />
      {err ? <span className="err small">{err}</span> : null}
    </label>
  );
}

function EndpointEditor({ value, onChange, roles, label }: { value: Endpoint | undefined; onChange: (e: Endpoint) => void; roles: string[]; label: string }) {
  const kind = !value ? 'role' : 'role' in value ? 'role' : 'signal' in value ? 'signal' : 'hole' in value ? 'hole' : 'gnd';
  return (
    <fieldset className="endpoint">
      <legend>{label}</legend>
      <select
        value={kind}
        onChange={(e) => {
          const k = e.target.value;
          onChange(k === 'role' ? { role: roles[0] ?? '', pin: '1' } : k === 'signal' ? { signal: '+5V' } : k === 'hole' ? { hole: '' } : { gnd: true });
        }}
      >
        <option value="role">улога · пин / role · pin</option>
        <option value="signal">сигнал / signal</option>
        <option value="hole">точен отвор / exact hole</option>
        <option value="gnd">маса / ground</option>
      </select>
      {value && 'role' in value ? (
        <>
          <select value={value.role} onChange={(e) => onChange({ ...value, role: e.target.value })}>
            {roles.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
          <input value={value.pin} onChange={(e) => onChange({ ...value, pin: e.target.value })} size={5} placeholder="pin" aria-label="pin" />
          <input value={value.slot ?? ''} onChange={(e) => onChange({ ...value, slot: e.target.value || undefined })} size={5} placeholder="slot" aria-label="slot role" />
        </>
      ) : value && 'signal' in value ? (
        <>
          <input list="auth-signals" value={value.signal} onChange={(e) => onChange({ signal: e.target.value })} size={10} />
        </>
      ) : value && 'hole' in value ? (
        <input value={value.hole} onChange={(e) => onChange({ hole: e.target.value })} size={12} placeholder="A:e12" />
      ) : null}
    </fieldset>
  );
}

const CHECK_TEMPLATES: Record<string, (roles: string[]) => Check> = {
  part: (r) => ({ kind: 'part', role: r[0] ?? '' }),
  connected: (r) => ({ kind: 'connected', a: { role: r[0] ?? '', pin: '1' }, b: { signal: '+5V' } }),
  'not-connected': (r) => ({ kind: 'not-connected', a: { role: r[0] ?? '', pin: '1' }, b: { gnd: true } }),
  power: () => ({ kind: 'power', workstation: true, board: true }),
  setting: () => ({ kind: 'setting', path: 'fgen.freq', min: 900, max: 1100 }),
  param: (r) => ({ kind: 'param', role: r[0] ?? '', key: 'R', cond: { eq: 1000 } }),
  measure: (r) => ({ kind: 'measure', q: 'V', at: { role: r[0] ?? '', pin: '1' }, expect: { value: 5, tolRel: 0.05 }, analysis: 'op' }),
  answer: () => ({ kind: 'answer', id: 'q1' }),
  ran: () => ({ kind: 'ran', analysis: 'tran' }),
  equivalent: () => ({ kind: 'equivalent', matchValues: true }),
  record: () => ({ kind: 'record', table: 't1' }),
  all: (r) => ({ kind: 'all', checks: [{ kind: 'part', role: r[0] ?? '' }] }),
};

const isObj = (x: unknown): boolean => typeof x === 'object' && x !== null && !Array.isArray(x);
/** a check typed as JSON can lack the parts its own form edits; it then stays in the JSON field */
function editable(c: Check): boolean {
  switch (c.kind) {
    case 'connected':
    case 'not-connected':
      return isObj(c.a) && isObj(c.b);
    case 'param':
      return isObj(c.cond);
    case 'measure':
      return isObj(c.expect) && (c.at === undefined || isObj(c.at)) && (c.ref === undefined || isObj(c.ref));
    default:
      return SIMPLE_CHECKS.includes(c.kind);
  }
}
const SIMPLE_CHECKS = ['part', 'connected', 'not-connected', 'power', 'setting', 'param', 'measure', 'answer', 'ran', 'equivalent', 'record'];

function CheckEditor({ value, onChange, roles, qids }: { value: Check | undefined; onChange: (c: Check | undefined) => void; roles: string[]; qids: string[] }) {
  const simple = SIMPLE_CHECKS;
  const kind = value === undefined ? 'none' : isObj(value) && editable(value) ? value.kind : 'json';
  return (
    <div className="checkeditor">
      <label>
        Проверка / check{' '}
        <select value={kind} onChange={(e) => onChange(e.target.value === 'none' ? undefined : e.target.value === 'json' ? (value ?? CHECK_TEMPLATES.all(roles)) : CHECK_TEMPLATES[e.target.value](roles))}>
          <option value="none">— (без проверка / none)</option>
          {simple.map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
          <option value="json">сложена (JSON) / compound</option>
        </select>
      </label>
      {value !== undefined && kind === 'json' ? (
        <JsonField<Check> label="JSON" value={value} onChange={(c) => onChange(c)} rows={8} />
      ) : value?.kind === 'part' ? (
        <select value={value.role} onChange={(e) => onChange({ ...value, role: e.target.value })}>
          {roles.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
      ) : value?.kind === 'connected' || value?.kind === 'not-connected' ? (
        <div className="row wrap">
          <EndpointEditor label="A" value={value.a} roles={roles} onChange={(a) => onChange({ ...value, a })} />
          <EndpointEditor label="B" value={value.b} roles={roles} onChange={(b) => onChange({ ...value, b })} />
        </div>
      ) : value?.kind === 'power' ? (
        <div className="row">
          <label>
            <input type="checkbox" checked={!!value.workstation} onChange={(e) => onChange({ ...value, workstation: e.target.checked })} /> workstation
          </label>
          <label>
            <input type="checkbox" checked={!!value.board} onChange={(e) => onChange({ ...value, board: e.target.checked })} /> board
          </label>
        </div>
      ) : value?.kind === 'setting' ? (
        <div className="row wrap">
          <input value={value.path} onChange={(e) => onChange({ ...value, path: e.target.value })} placeholder="fgen.freq / vps.vpos / analysis.kind" size={16} />
          <input value={value.eq === undefined ? '' : String(value.eq)} onChange={(e) => onChange({ ...value, eq: e.target.value === '' ? undefined : isNaN(Number(e.target.value)) ? (e.target.value === 'true' ? true : e.target.value === 'false' ? false : e.target.value) : Number(e.target.value) })} placeholder="= " size={8} />
          <input type="number" value={value.min ?? ''} onChange={(e) => onChange({ ...value, min: e.target.value === '' ? undefined : Number(e.target.value) })} placeholder="min" />
          <input type="number" value={value.max ?? ''} onChange={(e) => onChange({ ...value, max: e.target.value === '' ? undefined : Number(e.target.value) })} placeholder="max" />
        </div>
      ) : value?.kind === 'param' ? (
        <div className="row wrap">
          <select value={value.role} onChange={(e) => onChange({ ...value, role: e.target.value })}>
            {roles.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
          <input value={value.key} onChange={(e) => onChange({ ...value, key: e.target.value })} size={6} placeholder="R" />
          <input value={value.cond.eq === undefined ? '' : String(value.cond.eq)} onChange={(e) => onChange({ ...value, cond: { ...value.cond, eq: e.target.value === '' ? undefined : isNaN(Number(e.target.value)) ? e.target.value : Number(e.target.value) } })} placeholder="=" size={8} />
          <input type="number" value={value.cond.min ?? ''} onChange={(e) => onChange({ ...value, cond: { ...value.cond, min: e.target.value === '' ? undefined : Number(e.target.value) } })} placeholder="min" />
          <input type="number" value={value.cond.max ?? ''} onChange={(e) => onChange({ ...value, cond: { ...value.cond, max: e.target.value === '' ? undefined : Number(e.target.value) } })} placeholder="max" />
        </div>
      ) : value?.kind === 'measure' ? (
        <div className="col">
          <div className="row wrap">
            <select value={value.q} onChange={(e) => onChange({ ...value, q: e.target.value as (typeof QS)[number] })}>
              {QS.map((q) => (
                <option key={q}>{q}</option>
              ))}
            </select>
            <select value={value.analysis ?? ''} onChange={(e) => onChange({ ...value, analysis: (e.target.value || undefined) as (typeof RUNS)[number] | undefined })}>
              <option value="">(auto)</option>
              {RUNS.map((q) => (
                <option key={q}>{q}</option>
              ))}
            </select>
            <label>
              = <input type="number" value={value.expect.value ?? ''} onChange={(e) => onChange({ ...value, expect: { ...value.expect, value: e.target.value === '' ? undefined : Number(e.target.value) } })} step="any" />
            </label>
            <label>
              ±rel <input type="number" value={value.expect.tolRel ?? ''} onChange={(e) => onChange({ ...value, expect: { ...value.expect, tolRel: e.target.value === '' ? undefined : Number(e.target.value) } })} step="any" />
            </label>
            <label>
              ±abs <input type="number" value={value.expect.tolAbs ?? ''} onChange={(e) => onChange({ ...value, expect: { ...value.expect, tolAbs: e.target.value === '' ? undefined : Number(e.target.value) } })} step="any" />
            </label>
            <label>
              min <input type="number" value={value.expect.min ?? ''} onChange={(e) => onChange({ ...value, expect: { ...value.expect, min: e.target.value === '' ? undefined : Number(e.target.value) } })} step="any" />
            </label>
            <label>
              max <input type="number" value={value.expect.max ?? ''} onChange={(e) => onChange({ ...value, expect: { ...value.expect, max: e.target.value === '' ? undefined : Number(e.target.value) } })} step="any" />
            </label>
          </div>
          <div className="row wrap">
            <EndpointEditor label="at" value={value.at} roles={roles} onChange={(at) => onChange({ ...value, at })} />
            <EndpointEditor label="ref" value={value.ref} roles={roles} onChange={(ref) => onChange({ ...value, ref })} />
          </div>
          {value.q === 'I' ? (
            <div className="row">
              <label>
                I: role{' '}
                <select value={value.role ?? ''} onChange={(e) => onChange({ ...value, role: e.target.value || undefined })}>
                  <option value="" />
                  {roles.map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </select>
              </label>
              <label>
                pin <input value={value.pin ?? ''} onChange={(e) => onChange({ ...value, pin: e.target.value || undefined })} size={4} />
              </label>
            </div>
          ) : null}
        </div>
      ) : value?.kind === 'answer' ? (
        <select value={value.id} onChange={(e) => onChange({ ...value, id: e.target.value })}>
          {qids.map((q) => (
            <option key={q}>{q}</option>
          ))}
        </select>
      ) : value?.kind === 'ran' ? (
        <select value={value.analysis} onChange={(e) => onChange({ ...value, analysis: e.target.value as (typeof RUNS)[number] })}>
          {RUNS.map((q) => (
            <option key={q}>{q}</option>
          ))}
        </select>
      ) : value?.kind === 'equivalent' ? (
        <label>
          <input type="checkbox" checked={!!value.matchValues} onChange={(e) => onChange({ ...value, matchValues: e.target.checked })} /> {`вредности / values`}
        </label>
      ) : value?.kind === 'record' ? (
        <input value={value.table} onChange={(e) => onChange({ ...value, table: e.target.value })} size={8} />
      ) : null}
    </div>
  );
}

/** numbered lines of pasted text → candidate steps (text only; the author confirms each) */
function extractSteps(text: string): Array<{ line: number; text: string }> {
  const out: Array<{ line: number; text: string }> = [];
  text.split(/\r?\n/).forEach((l, i) => {
    const m = /^\s*(?:\d{1,2}[.)]|[-–•])\s+(.{3,})$/.exec(l);
    if (m) out.push({ line: i + 1, text: m[1].trim().slice(0, 600) });
  });
  return out.slice(0, 60);
}

function Attachments({ exId, locale, include, setInclude }: { exId: string; locale: Locale; include: Set<string>; setInclude: (s: Set<string>) => void }) {
  const [list, setList] = useState<AttachmentRec[]>([]);
  const [view, setView] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [txt, setTxt] = useState<string>('');
  const [paste, setPaste] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [cands, setCands] = useState<Array<{ line: number; text: string; on: boolean }> | null>(null);
  const refresh = () => listAttachments(exId).then(setList).catch((e) => setErr(String(e)));
  useEffect(() => {
    void refresh();
  }, [exId]); // eslint-disable-line react-hooks/exhaustive-deps
  const cur = list.find((a) => a.id === view);
  useEffect(() => {
    if (!cur) return;
    const u = URL.createObjectURL(cur.data);
    setUrl(u);
    if (cur.type === 'text/plain') void cur.data.text().then(setTxt);
    return () => URL.revokeObjectURL(u);
  }, [cur]);
  /** true when the change reached the browser's storage; otherwise the reason is shown */
  const stored = async (change: Promise<unknown>): Promise<boolean> => {
    try {
      await change;
      void refresh();
      return true;
    } catch (e) {
      setErr(`${locale === 'mk' ? 'Прилогот не е зачуван' : 'The attachment was not saved'}: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  };
  const add = async (f: File | undefined) => {
    if (!f) return;
    setErr(null);
    if (!(ATTACHMENT_TYPES as readonly string[]).includes(f.type)) return setErr(locale === 'mk' ? `Типот ${f.type || '?'} не е дозволен (PDF, слика, текст).` : `Type ${f.type || '?'} is not allowed (PDF, image, text).`);
    if (f.size > MAX_ATTACHMENT_BYTES) return setErr(locale === 'mk' ? 'Датотеката е преголема (најмногу 15 MB).' : 'The file is too large (15 MB max).');
    await stored(putAttachment({ id: newId('att'), exerciseId: exId, name: f.name.slice(0, 120), type: f.type, size: f.size, data: f, addedAt: new Date().toISOString() }));
  };
  const addPaste = async () => {
    if (!paste.trim()) return;
    const blob = new Blob([paste.slice(0, 200000)], { type: 'text/plain' });
    if (await stored(putAttachment({ id: newId('att'), exerciseId: exId, name: `${locale === 'mk' ? 'залепен текст' : 'pasted text'} ${dateText(Date.now(), locale)}.txt`, type: 'text/plain', size: blob.size, data: blob, addedAt: new Date().toISOString() }))) setPaste('');
  };
  return (
    <section className="auth-sec" data-testid="auth-attachments">
      <p className="muted small">{locale === 'mk' ? 'Прилозите се чуваат само во овој прелистувач и служат како референца. Апликацијата не ја „чита“ шемата од PDF или слика: чекорите и проверките ги внесувате вие.' : 'Attachments stay in this browser and serve as a reference. The app does not “read” a circuit from a PDF or image: you enter the steps and checks.'}</p>
      <div className="row wrap">
        <label className="filebtn">
          {locale === 'mk' ? 'Додади PDF / слика / текст…' : 'Add PDF / image / text…'}
          <input type="file" accept={ATTACHMENT_TYPES.join(',')} onChange={(e) => (void add(e.target.files?.[0]), (e.target.value = ''))} data-testid="auth-attach-input" />
        </label>
      </div>
      {err ? <p className="err">{err}</p> : null}
      <ul className="attlist">
        {list.map((a) => (
          <li key={a.id}>
            <button className={`linkish${view === a.id ? ' on' : ''}`} onClick={() => setView(view === a.id ? null : a.id)}>
              {a.name}
            </button>
            <span className="muted small">
              {a.type} · {Math.round(a.size / 1024)} KiB
            </span>
            <label className="small">
              <input
                type="checkbox"
                checked={include.has(a.id)}
                onChange={(e) => {
                  const n = new Set(include);
                  if (e.target.checked) n.add(a.id);
                  else n.delete(a.id);
                  setInclude(n);
                }}
              />{' '}
              {locale === 'mk' ? 'вклучи во извоз' : 'include in export'}
            </label>
            <button className="mini" onClick={() => void stored(deleteAttachment(a.id))}>
              ×
            </button>
          </li>
        ))}
      </ul>
      {cur && url ? (
        <div className="attview" data-testid="auth-preview">
          {cur.type === 'application/pdf' ? <iframe src={url} title={cur.name} /> : cur.type.startsWith('image/') ? <img src={url} alt={cur.name} /> : <pre>{txt}</pre>}
          {cur.type === 'text/plain' ? (
            <button onClick={() => setCands(extractSteps(txt).map((c) => ({ ...c, on: true })))}>{locale === 'mk' ? 'Предложи чекори од нумерираните редови' : 'Suggest steps from numbered lines'}</button>
          ) : null}
        </div>
      ) : null}
      <label>
        {locale === 'mk' ? 'Залепете текст од упатството' : 'Paste text from the sheet'}
        <textarea rows={4} value={paste} onChange={(e) => setPaste(e.target.value)} />
      </label>
      <button onClick={() => void addPaste()} disabled={!paste.trim()}>
        {locale === 'mk' ? 'Зачувај го текстот како прилог' : 'Save the text as an attachment'}
      </button>
      {cands ? (
        <div className="cands">
          <p>{locale === 'mk' ? 'Пронајдени нумерирани редови (изворот е бројот на редот). Изберете ги и потврдете — ќе станат информативни чекори; проверките ги додавате вие.' : 'Numbered lines found (source = line number). Select and confirm — they become info steps; you add the checks.'}</p>
          <ul>
            {cands.map((c, i) => (
              <li key={i}>
                <label>
                  <input type="checkbox" checked={c.on} onChange={(e) => setCands(cands.map((x, k) => (k === i ? { ...x, on: e.target.checked } : x)))} /> <span className="muted small">[{locale === 'mk' ? 'ред' : 'line'} {c.line}]</span> {c.text}
                </label>
              </li>
            ))}
          </ul>
          <button
            className="primary"
            onClick={() => {
              window.dispatchEvent(new CustomEvent('feit:auth-add-steps', { detail: cands.filter((c) => c.on).map((c) => c.text) }));
              setCands(null);
            }}
          >
            {locale === 'mk' ? 'Додади ги како чекори' : 'Add as steps'}
          </button>
          <button onClick={() => setCands(null)}>{locale === 'mk' ? 'Откажи' : 'Cancel'}</button>
        </div>
      ) : null}
    </section>
  );
}

/** the lab in the editor with changes that are not saved: kept while other screens are open and over a reload */
interface Unsaved {
  ex: Exercise;
  /** what is stored (or the untouched new lab), as text */
  base: string;
  /** the id it is stored under; null when it has not been saved yet */
  savedAs: string | null;
  /** the id its attachments are stored under */
  attKey: string;
}
const UNSAVED_KEY = 'vl.authoring';
let unsaved: Unsaved | null = (() => {
  try {
    const u = JSON.parse(sessionStorage.getItem(UNSAVED_KEY) ?? 'null') as Unsaved | null;
    // written again once the editor has shown it: a text it cannot show is not brought back a second time
    sessionStorage.removeItem(UNSAVED_KEY);
    return u?.ex && Array.isArray(u.ex.steps) ? u : null;
  } catch {
    return null;
  }
})();
function keepUnsaved(u: Unsaved | null): void {
  unsaved = u;
  try {
    if (u) sessionStorage.setItem(UNSAVED_KEY, JSON.stringify(u));
    else sessionStorage.removeItem(UNSAVED_KEY);
  } catch {
    /* no room or no storage: it is still kept while this page is open */
  }
}

export default function Authoring() {
  const locale = useStore((s) => s.locale) as Locale;
  const custom = useStore((s) => s.custom);
  const S = useStore.getState;
  const [ex, setEx] = useState<Exercise | null>(unsaved?.ex ?? null);
  const [base, setBase] = useState(unsaved?.base ?? '');
  const [savedAs, setSavedAs] = useState<string | null>(unsaved?.savedAs ?? null);
  const [attKey, setAttKey] = useState(unsaved?.attKey ?? '');
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [tab, setTab] = useState<'meta' | 'att' | 'setup' | 'parts' | 'questions' | 'steps' | 'check'>('meta');
  const [stepIdx, setStepIdx] = useState(0);
  const [metas, setMetas] = useState<ProjectMeta[]>([]);
  const [test, setTest] = useState<SelfTestStep[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [include, setInclude] = useState<Set<string>>(new Set());
  const [confirmDel, setConfirmDel] = useState(false);

  useEffect(() => {
    void listProjects().then(setMetas).catch(() => setMetas([]));
  }, []);
  useEffect(() => {
    const f = (e: Event) => {
      const texts = (e as CustomEvent<string[]>).detail;
      setEx((cur) => {
        if (!cur) return cur;
        const steps = [...cur.steps];
        for (const x of texts) steps.push({ id: freeId('x', steps.map((s) => s.id)), kind: 'info', text: { mk: x, en: x } });
        return { ...cur, steps };
      });
      setTab('steps');
    };
    window.addEventListener('feit:auth-add-steps', f);
    return () => window.removeEventListener('feit:auth-add-steps', f);
  }, []);

  const text = useMemo(() => (ex ? JSON.stringify(ex) : ''), [ex]);
  const v = useMemo(() => (text ? validateExercise(JSON.parse(text)) : null), [text]);
  const dirty = !!ex && text !== base;
  useEffect(() => keepUnsaved(ex && dirty ? { ex, base, savedAs, attKey } : null), [ex, dirty, base, savedAs, attKey]);
  const shown = useRef(ex);
  shown.current = ex;
  const fail = (what: string, e: unknown) => setMsg(`${what}: ${e instanceof Error ? e.message : String(e)}`);

  /** show a lab in the editor; `stored` when this is what the browser already holds */
  const open = (x: Exercise, stored: boolean, untouched = stored) => {
    setEx(x);
    setBase(untouched ? JSON.stringify(x) : '');
    setSavedAs(stored ? x.id : null);
    setAttKey(x.id);
    setTab('meta');
    setStepIdx(0);
    setTest(null);
    setInclude(new Set());
    setConfirmLeave(false);
    setMsg(null);
  };
  const close = () => {
    setEx(null);
    setConfirmLeave(false);
    setConfirmDel(false);
    setMsg(null);
  };
  /** attachments of a lab that was never saved go with it, unless a saved lab has the same id */
  const discard = async () => {
    const id = attKey;
    const orphan = !savedAs && !custom.some((c) => c.id === id);
    close();
    if (orphan) for (const a of await listAttachments(id).catch(() => [])) await deleteAttachment(a.id).catch(() => undefined);
  };
  const roles = ex?.roles.map((r) => r.role) ?? [];
  const qids = ex?.questions?.map((q) => q.id) ?? [];
  const upd = (patch: Partial<Exercise>) => {
    setEx((cur) => (cur ? { ...cur, ...patch } : cur));
    setTest(null);
  };
  const updStep = (i: number, patch: Partial<Step>) => upd({ steps: ex!.steps.map((s, k) => (k === i ? { ...s, ...patch } : s)) });

  const save = async (): Promise<Exercise | null> => {
    if (!ex || !v) return null;
    if (!v.ok) {
      setMsg(locale === 'mk' ? 'Вежбата има грешки: поправете ги пред зачувување.' : 'The lab has errors: fix them before saving.');
      setTab('check');
      return null;
    }
    if (LESSON_BY_ID[ex.id]) {
      setMsg(locale === 'mk' ? 'Ова id припаѓа на вградена вежба.' : 'This id belongs to a built-in lab.');
      return null;
    }
    const other = ex.id === savedAs ? undefined : custom.find((c) => c.id === ex.id);
    if (other) {
      setMsg(locale === 'mk' ? `Id-то „${ex.id}“ веќе го користи вежбата „${tr(other.title, locale)}“. Сменете го id-то или уредете ја таа вежба.` : `The lab “${tr(other.title, locale)}” already uses the id “${ex.id}”. Change the id or edit that lab.`);
      setTab('meta');
      return null;
    }
    try {
      await putExercise(ex);
      if (attKey !== ex.id) {
        // the id was changed: the attachments follow it; a lab saved under its old id keeps its own
        const inc = new Set<string>();
        for (const a of await listAttachments(attKey)) {
          const id = savedAs ? newId('att') : a.id;
          await putAttachment({ ...a, id, exerciseId: ex.id });
          if (include.has(a.id)) inc.add(id);
        }
        setInclude(inc);
        setAttKey(ex.id);
      }
      await S().loadCustom();
    } catch (e) {
      fail(locale === 'mk' ? 'Вежбата не е зачувана' : 'The lab was not saved', e);
      return null;
    }
    setBase(JSON.stringify(ex));
    setSavedAs(ex.id);
    setMsg(locale === 'mk' ? '✓ Зачувано.' : '✓ Saved.');
    return ex;
  };

  const runSelfTest = async () => {
    if (!ex || !v?.ok) return;
    setBusy('selftest');
    const r = await lessonWorker.call({ op: 'selftest', ex: JSON.parse(JSON.stringify(ex)) as Exercise }, 180000);
    setBusy(null);
    if (shown.current !== ex) setMsg(locale === 'mk' ? 'Вежбата е сменета додека траеше самопроверката: пуштете ја повторно.' : 'The lab was changed during the self-test: run it again.');
    else if (r.ok && r.op === 'selftest') setTest(r.steps);
    else setMsg(r.ok ? 'unexpected' : r.error);
  };

  const doExport = async () => {
    if (!ex || !v?.ok) return;
    try {
      const atts = (await listAttachments(attKey)).filter((a) => include.has(a.id));
      downloadText(`${safeName(tr(ex.title, 'en') || ex.id)}.feitex.json`, await exportExercise(ex, APP_VERSION, atts.map((a) => ({ name: a.name, type: a.type, data: a.data }))));
    } catch (e) {
      fail(locale === 'mk' ? 'Извозот не успеа' : 'The export failed', e);
    }
  };

  const useProject = async (id: string, as: 'setup' | 'reference') => {
    const p = await loadProject(id).catch((e) => fail(locale === 'mk' ? 'Проектот не може да се отвори' : 'The project cannot be opened', e));
    if (!p || !ex) return;
    if (as === 'setup') {
      if (p.bench) upd({ workspace: 'bench', board: p.bench.board, setup: { bench: { ...p.bench, revision: 0 } } });
      else upd({ workspace: '2d', setup: { doc: { ...p.doc, revision: 0 } } });
    } else upd({ reference: { ...p.doc } });
    setMsg(locale === 'mk' ? `Преземено од „${p.title}“.` : `Taken from “${p.title}”.`);
  };

  const rolesFromDoc = () => {
    if (!ex) return;
    const parts = ex.setup.bench ? ex.setup.bench.parts.map((p) => ({ ref: p.ref, type: p.type })) : [...(ex.setup.doc?.parts ?? []), ...(ex.reference?.parts ?? [])].map((p) => ({ ref: p.ref, type: p.type }));
    const have = new Set(ex.roles.map((r) => r.role));
    const add: RoleSpec[] = [];
    for (const p of parts) if (p.ref && !have.has(p.ref) && !add.some((a) => a.role === p.ref)) add.push({ role: p.ref, type: p.type });
    upd({ roles: [...ex.roles, ...add] });
  };

  if (!ex) {
    return (
      <div className="tools-page" data-testid="authoring">
        <section className="tool-card">
          <h3>{locale === 'mk' ? 'Мои вежби' : 'My labs'}</h3>
          {!custom.length ? <p className="muted">{locale === 'mk' ? 'Сè уште нема авторски или увезени вежби.' : 'No authored or imported labs yet.'}</p> : null}
          <ul className="recent-list">
            {custom.map((c) => (
              <li key={c.id}>
                <b>{tr(c.title, locale)}</b> <span className="muted small">{c.subject} · {c.steps.length} {locale === 'mk' ? 'чекори' : 'steps'}</span>
                <span className="spacer" />
                <button className="mini" onClick={() => open(JSON.parse(JSON.stringify(c)) as Exercise, true)}>
                  {locale === 'mk' ? 'Уреди' : 'Edit'}
                </button>
                <button className="mini" onClick={() => S().startLesson(c, 'practice')}>
                  {locale === 'mk' ? 'Отвори како студент' : 'Open as student'}
                </button>
              </li>
            ))}
          </ul>
          <div className="row">
            <button className="primary" onClick={() => open(blankExercise(), false, true)} data-testid="auth-new">
              {locale === 'mk' ? 'Нова вежба' : 'New lab'}
            </button>
            <label className="filebtn">
              {locale === 'mk' ? 'Увези вежба за уредување…' : 'Import a lab to edit…'}
              <input
                type="file"
                accept=".json,application/json"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (!f) return;
                  try {
                    const r = await importExercise(await readTextFile(f), new Set(Object.keys(LESSON_BY_ID)));
                    if (!r.ok) return setMsg(r.errors.join('; '));
                    open(r.exercise, false);
                    for (const a of r.attachments) await putAttachment({ id: newId('att'), exerciseId: r.exercise.id, name: a.name, type: a.type, size: a.size, data: a.data, addedAt: new Date().toISOString() });
                    setMsg(r.warnings.join('; ') || null);
                  } catch (x) {
                    fail(locale === 'mk' ? 'Датотеката не може да се внесе' : 'The file cannot be imported', x);
                  }
                }}
              />
            </label>
          </div>
          {msg ? <p className="muted">{msg}</p> : null}
        </section>
      </div>
    );
  }

  const step = ex.steps[Math.min(stepIdx, ex.steps.length - 1)];
  const tabs: Array<[typeof tab, string]> = [
    ['meta', locale === 'mk' ? 'Основно' : 'Basics'],
    ['att', locale === 'mk' ? 'Прилози' : 'Attachments'],
    ['setup', locale === 'mk' ? 'Почетна состојба' : 'Starting state'],
    ['parts', locale === 'mk' ? 'Делови и улоги' : 'Parts and roles'],
    ['questions', locale === 'mk' ? 'Прашања' : 'Questions'],
    ['steps', `${locale === 'mk' ? 'Чекори' : 'Steps'} (${ex.steps.length})`],
    ['check', `${locale === 'mk' ? 'Проверка и извоз' : 'Check and export'}${v && !v.ok ? ` ⚠${v.errors.length}` : ''}`],
  ];
  return (
    <div className="tools-page authoring" data-testid="authoring">
      <datalist id="auth-signals">
        {SIGNALS.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      <div className="row">
        <button onClick={() => (dirty ? setConfirmLeave(true) : close())}>← {locale === 'mk' ? 'Мои вежби' : 'My labs'}</button>
        <b>
          <Rich text={tr(ex.title, locale)} />
        </b>
        <span className="spacer" />
        <button className="primary" onClick={() => void save()} data-testid="auth-save">
          {locale === 'mk' ? 'Зачувај' : 'Save'}
        </button>
      </div>
      {confirmLeave && dirty ? (
        <div className="row wrap" role="alert">
          <span>{locale === 'mk' ? 'Последните промени не се зачувани.' : 'The latest changes are not saved.'}</span>
          <button onClick={() => setConfirmLeave(false)}>{locale === 'mk' ? 'Продолжи со уредување' : 'Keep editing'}</button>
          <button className="danger" onClick={() => void discard()}>
            {locale === 'mk' ? 'Отфрли ги промените' : 'Discard the changes'}
          </button>
        </div>
      ) : null}
      {msg ? (
        <p className="muted" role="status">
          {msg}
        </p>
      ) : null}
      <SymbolBar locale={locale as 'mk' | 'en'} />
      <div className="tabs" role="tablist">
        {tabs.map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)} data-testid={`auth-tab-${k}`}>
            {l}
          </button>
        ))}
      </div>

      {tab === 'meta' ? (
        <section className="auth-sec">
          <div className="row wrap">
            <label>
              id <input value={ex.id} onChange={(e) => upd({ id: e.target.value.replace(/[^a-z0-9-]/gi, '').slice(0, 60) })} size={22} />
            </label>
            <label>
              {locale === 'mk' ? 'Предмет' : 'Subject'}{' '}
              <select value={ex.subject} onChange={(e) => upd({ subject: e.target.value as Exercise['subject'] })}>
                {SUBJ.map((s) => (
                  <option key={s} value={s}>
                    {s} — {tr(SUBJECT_TITLES[s], locale)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {locale === 'mk' ? 'Број' : 'Number'} <input value={ex.number ?? ''} onChange={(e) => upd({ number: e.target.value.slice(0, 20) })} size={8} />
            </label>
            <label>
              {locale === 'mk' ? 'Минути' : 'Minutes'} <input type="number" value={ex.minutes ?? ''} onChange={(e) => upd({ minutes: e.target.value ? Number(e.target.value) : undefined })} min={1} max={600} />
            </label>
          </div>
          <TrInput label={locale === 'mk' ? 'Наслов' : 'Title'} value={ex.title} onChange={(title) => upd({ title })} />
          <TrInput label={locale === 'mk' ? 'Краток опис' : 'Summary'} value={ex.summary} onChange={(summary) => upd({ summary })} area />
          <TrLines label={locale === 'mk' ? 'Цели (по еден ред)' : 'Objectives (one per line)'} value={ex.objectives} onChange={(objectives) => upd({ objectives })} />
          <div className="row wrap">
            <label>
              {locale === 'mk' ? 'Работен простор' : 'Workspace'}{' '}
              <select value={ex.workspace} onChange={(e) => upd({ workspace: e.target.value as '2d' | 'bench', board: e.target.value === 'bench' ? (ex.board ?? 'ni-elvis-2plus') : undefined })}>
                <option value="2d">2D</option>
                <option value="bench">{locale === 'mk' ? 'клупа' : 'bench'}</option>
              </select>
            </label>
            {ex.workspace === 'bench' ? (
              <select value={ex.board ?? 'ni-elvis-2plus'} onChange={(e) => upd({ board: e.target.value as BoardId })}>
                {Object.values(BOARDS).map((b) => (
                  <option key={b.id} value={b.id}>
                    {tr(b.title, locale)}
                  </option>
                ))}
              </select>
            ) : null}
            <label>
              <input type="checkbox" checked={ex.sourceBacked} onChange={(e) => upd({ sourceBacked: e.target.checked })} /> {locale === 'mk' ? 'според лабораториски лист' : 'from a lab sheet'}
            </label>
          </div>
          <h4>{locale === 'mk' ? 'Извори' : 'Sources'}</h4>
          {ex.sources.map((s, i) => (
            <div key={i} className="row wrap">
              <input value={s.doc} onChange={(e) => upd({ sources: ex.sources.map((x, k) => (k === i ? { ...x, doc: e.target.value.slice(0, 300) } : x)) })} placeholder={locale === 'mk' ? 'документ (име или патека)' : 'document (name or path)'} size={30} />
              <input value={s.loc ?? ''} onChange={(e) => upd({ sources: ex.sources.map((x, k) => (k === i ? { ...x, loc: e.target.value.slice(0, 80) } : x)) })} placeholder={locale === 'mk' ? 'стр./слика' : 'page/figure'} size={10} />
              <select value={s.kind} onChange={(e) => upd({ sources: ex.sources.map((x, k) => (k === i ? { ...x, kind: e.target.value as typeof s.kind } : x)) })}>
                {['lab-sheet', 'datasheet', 'manual', 'syllabus', 'textbook', 'original'].map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
              <button className="mini" onClick={() => upd({ sources: ex.sources.filter((_, k) => k !== i) })}>
                ×
              </button>
            </div>
          ))}
          <button onClick={() => upd({ sources: [...ex.sources, { id: freeId('S', ex.sources.map((x) => x.id)), kind: 'lab-sheet', doc: '' }] })}>+ {locale === 'mk' ? 'извор' : 'source'}</button>
        </section>
      ) : tab === 'att' ? (
        <Attachments exId={attKey} locale={locale} include={include} setInclude={setInclude} />
      ) : tab === 'setup' ? (
        <section className="auth-sec">
          <p>
            {locale === 'mk' ? 'Почетна состојба: ' : 'Starting state: '}
            <b>{ex.setup.bench ? `${tr(BOARDS[ex.setup.bench.board].title, locale)} — ${ex.setup.bench.parts.length} / ${ex.setup.bench.wires.length}` : ex.setup.doc ? `2D — ${ex.setup.doc.parts.length} / ${ex.setup.doc.wires.length}` : locale === 'mk' ? 'празна' : 'empty'}</b>
            {' · '}
            {locale === 'mk' ? 'Референтна шема: ' : 'Reference schematic: '}
            <b>{ex.reference ? `${ex.reference.parts.length} / ${ex.reference.wires.length}` : '—'}</b>
          </p>
          <p className="muted small">{locale === 'mk' ? 'Составете го колото во обичен проект (2D или клупа), зачувајте го, па изберете го тука. Податоците се копираат; проектот останува непроменет.' : 'Build the circuit in a normal project (2D or bench), save it, then pick it here. The data is copied; the project is unchanged.'}</p>
          <ul className="recent-list">
            {metas.slice(0, 40).map((m) => (
              <li key={m.id}>
                {m.title} <span className="muted small">{m.board ?? '2D'}</span>
                <span className="spacer" />
                <button className="mini" onClick={() => void useProject(m.id, 'setup')}>
                  {locale === 'mk' ? 'како почетна' : 'as start'}
                </button>
                <button className="mini" onClick={() => void useProject(m.id, 'reference')}>
                  {locale === 'mk' ? 'како референца (2D)' : 'as reference (2D)'}
                </button>
              </li>
            ))}
          </ul>
          <button onClick={() => upd({ setup: {}, reference: undefined })}>{locale === 'mk' ? 'Празна почетна состојба' : 'Empty starting state'}</button>
        </section>
      ) : tab === 'parts' ? (
        <section className="auth-sec">
          <h4>{locale === 'mk' ? 'Делови (инвентар)' : 'Parts (inventory)'}</h4>
          {ex.inventory.map((it, i) => (
            <div key={i} className="row wrap">
              <select value={it.type} onChange={(e) => upd({ inventory: ex.inventory.map((x, k) => (k === i ? { ...x, type: e.target.value } : x)) })}>
                {COMPONENTS.filter((c) => !c.instrument).map((c) => (
                  <option key={c.type} value={c.type}>
                    {tr(c.title, locale)}
                  </option>
                ))}
              </select>
              <input type="number" min={1} max={99} value={it.qty} onChange={(e) => upd({ inventory: ex.inventory.map((x, k) => (k === i ? { ...x, qty: Math.max(1, Number(e.target.value) || 1) } : x)) })} />
              <input
                key={`${it.type} ${JSON.stringify(it.params ?? {})}`}
                defaultValue={Object.entries(it.params ?? {})
                  .map(([k, val]) => `${k}=${val}`)
                  .join(' ')}
                onBlur={(e) => {
                  const params: InventoryItem['params'] = {};
                  for (const kv of e.target.value.split(/\s+/).filter(Boolean)) {
                    const [k, ...rest] = kv.split('=');
                    if (k && rest.length) params[k] = rest.join('=');
                  }
                  upd({ inventory: ex.inventory.map((x, k) => (k === i ? { ...x, params: Object.keys(params).length ? params : undefined } : x)) });
                }}
                placeholder="R=1k"
                size={14}
              />
              <button className="mini" onClick={() => upd({ inventory: ex.inventory.filter((_, k) => k !== i) })}>
                ×
              </button>
            </div>
          ))}
          <button onClick={() => upd({ inventory: [...ex.inventory, { type: 'resistor', qty: 1 }] })}>+ {locale === 'mk' ? 'дел' : 'part'}</button>
          <h4>{locale === 'mk' ? 'Улоги (имиња што ги користат проверките)' : 'Roles (names the checks use)'}</h4>
          <p className="muted small">{locale === 'mk' ? 'Улогата (на пр. R1, U1) се врзува за кој било дел од соодветниот тип кај студентот; ознаката и положбата не се важни.' : 'A role (e.g. R1, U1) binds to any learner part of the matching type; designator and placement do not matter.'}</p>
          {ex.roles.map((r, i) => (
            <div key={i} className="row wrap">
              <input value={r.role} onChange={(e) => upd({ roles: ex.roles.map((x, k) => (k === i ? { ...x, role: e.target.value.slice(0, 20) } : x)) })} size={6} />
              <select value={Array.isArray(r.type) ? r.type[0] : (r.type ?? '')} onChange={(e) => upd({ roles: ex.roles.map((x, k) => (k === i ? { ...x, type: e.target.value } : x)) })}>
                {COMPONENTS.filter((c) => !c.instrument).map((c) => (
                  <option key={c.type} value={c.type}>
                    {tr(c.title, locale)}
                  </option>
                ))}
              </select>
              <input value={r.slotOf ?? ''} onChange={(e) => upd({ roles: ex.roles.map((x, k) => (k === i ? { ...x, slotOf: e.target.value || undefined } : x)) })} placeholder={locale === 'mk' ? 'порта од улога…' : 'gate of role…'} size={8} />
              <button className="mini" onClick={() => upd({ roles: ex.roles.filter((_, k) => k !== i) })}>
                ×
              </button>
            </div>
          ))}
          <div className="row">
            <button onClick={() => upd({ roles: [...ex.roles, { role: freeId('X', roles), type: 'resistor' }] })}>+ {locale === 'mk' ? 'улога' : 'role'}</button>
            <button onClick={rolesFromDoc}>{locale === 'mk' ? 'Предложи улоги од почетната состојба/референцата' : 'Suggest roles from the start/reference'}</button>
          </div>
        </section>
      ) : tab === 'questions' ? (
        <section className="auth-sec">
          {(ex.questions ?? []).map((q, i) => {
            const setQ = (patch: Partial<Question>) => upd({ questions: ex.questions!.map((x, k) => (k === i ? { ...x, ...patch } : x)) });
            return (
              <fieldset key={i} className="qedit">
                <legend>{q.id}</legend>
                <div className="row wrap">
                  <input value={q.id} onChange={(e) => setQ({ id: e.target.value.slice(0, 20) })} size={6} />
                  <select value={q.type} onChange={(e) => setQ({ type: e.target.value as Question['type'] })}>
                    {['number', 'choice', 'expr', 'text'].map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                  {q.type === 'number' ? (
                    <>
                      <input value={q.unit ?? ''} onChange={(e) => setQ({ unit: e.target.value || undefined })} placeholder="unit" size={4} />
                      <input type="number" step="any" value={q.expect?.value ?? ''} onChange={(e) => setQ({ expect: { ...q.expect, value: e.target.value === '' ? undefined : Number(e.target.value) } })} placeholder="=" />
                      <input type="number" step="any" value={q.expect?.tolRel ?? ''} onChange={(e) => setQ({ expect: { ...q.expect, tolRel: e.target.value === '' ? undefined : Number(e.target.value) } })} placeholder="±rel" />
                    </>
                  ) : null}
                  <label>
                    {locale === 'mk' ? 'одговор за „Покажи ми“' : '“Show me” answer'}{' '}
                    <input value={q.demo ?? ''} onChange={(e) => setQ({ demo: e.target.value.slice(0, 200) || undefined })} size={8} title={locale === 'mk' ? 'Го внесува „Покажи ми“ и самопроверката; без него чекорот со ова прашање не може да се демонстрира.' : 'Entered by “Show me” and the self-test; without it a step with this question cannot be demonstrated.'} />
                  </label>
                  <button className="mini" onClick={() => upd({ questions: ex.questions!.filter((_, k) => k !== i) })}>
                    ×
                  </button>
                </div>
                <TrInput label={locale === 'mk' ? 'Прашање' : 'Prompt'} value={q.prompt} onChange={(prompt) => setQ({ prompt })} />
                {q.type === 'choice' ? (
                  <>
                    <label>
                      {locale === 'mk' ? 'Избори (id: текст, по еден ред)' : 'Choices (id: text, one per line)'}
                      <textarea
                        key={q.id}
                        rows={3}
                        defaultValue={(q.choices ?? []).map((c) => `${c.id}: ${c.text.mk}`).join('\n')}
                        onBlur={(e) =>
                          setQ({
                            choices: e.target.value
                              .split('\n')
                              .map((l) => /^\s*([\w-]+)\s*:\s*(.+)$/.exec(l))
                              .filter((m): m is RegExpExecArray => !!m)
                              .map((m) => ({ id: m[1], text: (q.choices ?? []).find((c) => c.id === m[1] && c.text.mk === m[2])?.text ?? { mk: m[2], en: m[2] } })),
                          })
                        }
                      />
                    </label>
                    <label>
                      {locale === 'mk' ? 'Точни (id, одделени со запирка)' : 'Correct (ids, comma-separated)'} <ListInput key={q.id} value={q.correct ?? []} onChange={(correct) => setQ({ correct })} />
                    </label>
                  </>
                ) : q.type === 'expr' ? (
                  <div className="row wrap">
                    <label>
                      vars <ListInput key={q.id} value={q.expr?.vars ?? []} onChange={(vars) => setQ({ expr: { vars, equals: q.expr?.equals ?? '' } })} />
                    </label>
                    <label>
                      = <input className="mono" value={q.expr?.equals ?? ''} onChange={(e) => setQ({ expr: { vars: q.expr?.vars ?? [], equals: e.target.value } })} />
                    </label>
                  </div>
                ) : null}
                <TrInput label={locale === 'mk' ? 'Објаснување по точен одговор' : 'Explanation after a correct answer'} value={q.explain} onChange={(explain) => setQ({ explain })} />
              </fieldset>
            );
          })}
          <button onClick={() => upd({ questions: [...(ex.questions ?? []), { id: freeId('q', qids), type: 'number', prompt: { mk: '', en: '' }, unit: 'V', expect: { value: 0, tolRel: 0.05 } }] })}>+ {locale === 'mk' ? 'прашање' : 'question'}</button>
          <JsonField label={locale === 'mk' ? 'Табели за мерење (напредно, JSON)' : 'Measurement tables (advanced, JSON)'} value={ex.tables} onChange={(tables) => upd({ tables: tables as Exercise['tables'] })} />
        </section>
      ) : tab === 'steps' ? (
        <section className="auth-sec steps-editor">
          <ol className="steplist">
            {ex.steps.map((s, i) => (
              <li key={s.id + i} className={i === stepIdx ? 'on' : ''}>
                <button className="linkish" onClick={() => setStepIdx(i)}>
                  {i + 1}. [{s.kind}] {tr(s.text, locale).slice(0, 60) || '…'}
                </button>
                {test?.[i] ? <span className={test[i].ok ? 'ok' : 'err'}>{test[i].ok ? ' ✓' : ' ✗'}</span> : null}
              </li>
            ))}
          </ol>
          <div className="row">
            <button onClick={() => (upd({ steps: [...ex.steps, { id: `s${Date.now().toString(36)}`, kind: 'info', text: { mk: '', en: '' } }] }), setStepIdx(ex.steps.length))}>+ {locale === 'mk' ? 'чекор' : 'step'}</button>
            <button disabled={stepIdx === 0} onClick={() => (upd({ steps: ex.steps.map((s, k, a) => (k === stepIdx - 1 ? a[stepIdx] : k === stepIdx ? a[stepIdx - 1] : s)) }), setStepIdx(stepIdx - 1))}>
              ↑
            </button>
            <button disabled={stepIdx >= ex.steps.length - 1} onClick={() => (upd({ steps: ex.steps.map((s, k, a) => (k === stepIdx + 1 ? a[stepIdx] : k === stepIdx ? a[stepIdx + 1] : s)) }), setStepIdx(stepIdx + 1))}>
              ↓
            </button>
            <button disabled={ex.steps.length <= 1} onClick={() => (upd({ steps: ex.steps.filter((_, k) => k !== stepIdx) }), setStepIdx(Math.max(0, stepIdx - 1)))}>
              {locale === 'mk' ? 'Избриши чекор' : 'Delete step'}
            </button>
          </div>
          {step ? (
            <fieldset className="stepedit" data-testid="auth-step">
              <legend>
                {locale === 'mk' ? 'Чекор' : 'Step'} {stepIdx + 1}
              </legend>
              <div className="row wrap">
                <label>
                  id <input value={step.id} onChange={(e) => updStep(stepIdx, { id: e.target.value.slice(0, 40) })} size={10} />
                </label>
                <label>
                  {locale === 'mk' ? 'вид' : 'kind'}{' '}
                  <select value={step.kind} onChange={(e) => updStep(stepIdx, { kind: e.target.value as StepKind })}>
                    {KINDS.map((k) => (
                      <option key={k}>{k}</option>
                    ))}
                  </select>
                </label>
                <label>
                  {locale === 'mk' ? 'дел' : 'section'} <input value={step.section ?? ''} onChange={(e) => updStep(stepIdx, { section: e.target.value || undefined })} size={6} />
                </label>
                <label>
                  {locale === 'mk' ? 'формула' : 'formula'}{' '}
                  <select value={step.formula ?? ''} onChange={(e) => updStep(stepIdx, { formula: e.target.value || undefined })}>
                    <option value="">—</option>
                    {FORMULAS.map((f) => (
                      <option key={f.id} value={f.id}>
                        {tr(f.title, locale)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {locale === 'mk' ? 'табела' : 'table'} <input value={step.table ?? ''} onChange={(e) => updStep(stepIdx, { table: e.target.value || undefined })} size={6} />
                </label>
              </div>
              <TrInput label={locale === 'mk' ? 'Упатство' : 'Instruction'} value={step.text} onChange={(text) => updStep(stepIdx, { text })} area />
              <TrInput label={locale === 'mk' ? 'Зошто (објаснување)' : 'Why (explanation)'} value={step.explain} onChange={(explain) => updStep(stepIdx, { explain })} area />
              <TrLines key={`h${stepIdx} ${step.id}`} label={locale === 'mk' ? 'Совети (по еден ред)' : 'Hints (one per line)'} value={step.hints ?? []} onChange={(hints) => updStep(stepIdx, { hints: hints.length ? hints : undefined })} />
              <label>
                {locale === 'mk' ? 'Прашања во чекорот' : 'Questions in the step'}{' '}
                <select multiple value={step.questions ?? []} onChange={(e) => updStep(stepIdx, { questions: [...e.target.selectedOptions].map((o) => o.value) })}>
                  {qids.map((q) => (
                    <option key={q}>{q}</option>
                  ))}
                </select>
              </label>
              <CheckEditor value={step.check} onChange={(check) => updStep(stepIdx, { check })} roles={roles} qids={qids} />
              <JsonField key={`d${stepIdx}`} label={locale === 'mk' ? '„Покажи ми“: дејства (JSON низа, на пр. [{"op":"wire","a":"A:a5","b":"BUS1:0:5"}])' : '“Show me”: actions (JSON array, e.g. [{"op":"wire","a":"A:a5","b":"BUS1:0:5"}])'} value={step.demo} onChange={(demo) => updStep(stepIdx, { demo: demo as Step['demo'] })} />
              <JsonField key={`t${stepIdx}`} label={locale === 'mk' ? 'Цели за истакнување (JSON, на пр. [{"role":"U1","pin":"14"}])' : 'Highlight targets (JSON, e.g. [{"role":"U1","pin":"14"}])'} value={step.targets} onChange={(targets) => updStep(stepIdx, { targets: targets as Step['targets'] })} rows={2} />
              {test?.[stepIdx] && !test[stepIdx].ok ? <p className="err small">{test[stepIdx].detail[locale]}</p> : null}
            </fieldset>
          ) : null}
        </section>
      ) : (
        <section className="auth-sec" data-testid="auth-check">
          {v && !v.ok ? (
            <>
              <p className="err">{locale === 'mk' ? 'Грешки во структурата:' : 'Structural errors:'}</p>
              <ul>
                {v.errors.map((e, i) => (
                  <li key={i} className="err small">
                    {e}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="ok">{locale === 'mk' ? '✓ Структурата е валидна.' : '✓ The structure is valid.'}</p>
          )}
          <div className="row wrap">
            <button onClick={() => void runSelfTest()} disabled={!v?.ok || !!busy} data-testid="auth-selftest">
              {busy === 'selftest' ? '…' : locale === 'mk' ? 'Самопроверка: „Покажи ми“ + проверка за секој чекор' : 'Self-test: “Show me” + check for every step'}
            </button>
            <button
              onClick={async () => {
                const saved = await save();
                if (saved) S().startLesson(saved, 'practice');
              }}
              disabled={!v?.ok}
              data-testid="auth-run"
            >
              {locale === 'mk' ? 'Зачувај и отвори како студент (нова сесија)' : 'Save and open as a student (fresh session)'}
            </button>
            <button onClick={() => void doExport()} disabled={!v?.ok} data-testid="auth-export">
              {locale === 'mk' ? 'Извези (.feitex.json)' : 'Export (.feitex.json)'}
            </button>
          </div>
          <p className="muted small">{locale === 'mk' ? `Прилозите се вклучуваат во извозот само ако се означени (${include.size}). Документи од трети страни не се вклучуваат по основно.` : `Attachments are included in the export only when ticked (${include.size}). Third-party documents are excluded by default.`}</p>
          {test ? (
            <table className="truth selftest" data-testid="auth-selftest-result">
              <thead>
                <tr>
                  <th>#</th>
                  <th>id</th>
                  <th>{locale === 'mk' ? 'демо' : 'demo'}</th>
                  <th>{locale === 'mk' ? 'проверка' : 'check'}</th>
                  <th />
                  <th>{locale === 'mk' ? 'детали' : 'details'}</th>
                </tr>
              </thead>
              <tbody>
                {test.map((s, i) => (
                  <tr key={i} className={s.ok ? 'ok' : 'bad'}>
                    <td>{i + 1}</td>
                    <td>{s.id}</td>
                    <td>{s.hasDemo ? '✓' : '—'}</td>
                    <td>{s.hasCheck ? '✓' : '—'}</td>
                    <td>{s.ok ? '✓' : '✗'}</td>
                    <td className="small">{s.detail[locale]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
          <hr />
          {confirmDel ? (
            <div className="row">
              <span>{locale === 'mk' ? 'Трајно да се избрише вежбата и нејзините прилози?' : 'Permanently delete the lab and its attachments?'}</span>
              <button
                className="danger"
                onClick={async () => {
                  if (!savedAs) return void discard();
                  try {
                    for (const a of await listAttachments(savedAs)) await deleteAttachment(a.id);
                    await deleteExercise(savedAs);
                    await S().loadCustom();
                    close();
                  } catch (e) {
                    fail(locale === 'mk' ? 'Вежбата не е избришана' : 'The lab was not deleted', e);
                  }
                }}
              >
                {locale === 'mk' ? 'Да, избриши' : 'Yes, delete'}
              </button>
              <button onClick={() => setConfirmDel(false)}>{locale === 'mk' ? 'Откажи' : 'Cancel'}</button>
            </div>
          ) : (
            <button onClick={() => setConfirmDel(true)}>{locale === 'mk' ? 'Избриши ја вежбата' : 'Delete the lab'}</button>
          )}
        </section>
      )}
    </div>
  );
}
