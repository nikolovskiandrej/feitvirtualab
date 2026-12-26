// Logic Design tools: expression → truth table, Karnaugh map with clickable cells and minimal SOP/POS covers
// (Quine–McCluskey with don't-cares), De Morgan steps, NAND-only / NOR-only forms and an equivalence check.
// Every result comes from src/logic/boolexpr.ts (the same code the lesson checker uses).
import { useMemo, useState } from 'react';
import { useStore } from '../store';
import * as L from '../../logic/boolexpr';
import { Tex as SharedTex } from '../Rich';

type Locale = 'mk' | 'en';
type Cell = 0 | 1 | 2; // 2 = don't care

const GROUP_COLORS = ['#e53935', '#1e88e5', '#43a047', '#fb8c00', '#8e24aa', '#00897b', '#6d4c41', '#3949ab'];

/** longer NAND-only / NOR-only forms (in symbols) are not written out */
const MAX_WRITTEN = 1000;
const tooMany = (l: Locale) => (l === 'mk' ? `Табелата на вистинитост прима најмногу ${L.MAX_TT_VARS} променливи.` : `The truth table takes at most ${L.MAX_TT_VARS} variables.`);

/** a Boolean expression typeset with the app's shared KaTeX renderer */
function Tex({ src }: { src: string }) {
  return (
    <span className="tex-inline">
      <SharedTex tex={src} />
    </span>
  );
}

function tryParse(src: string): { e: L.Expr | null; err: string | null } {
  if (!src.trim()) return { e: null, err: null };
  try {
    return { e: L.parse(src), err: null };
  } catch (x) {
    return { e: null, err: x instanceof Error ? x.message : String(x) };
  }
}

function TruthTable({ e, locale }: { e: L.Expr; locale: Locale }) {
  const vars = L.variables(e);
  if (vars.length > L.MAX_TT_VARS) return <p className="err">{tooMany(locale)}</p>;
  const tt = L.truthTable(e, vars);
  return (
    <div className="scroll-y" style={{ maxHeight: 320 }}>
      <table className="truth" data-testid="lt-truth">
        <thead>
          <tr>
            <th>#</th>
            {vars.map((v) => (
              <th key={v}>
                <SharedTex tex={v} />
              </th>
            ))}
            <th className="out">
              <SharedTex tex="F" />
            </th>
          </tr>
        </thead>
        <tbody>
          {tt.out.map((o, m) => (
            <tr key={m} className={o ? 'one' : ''}>
              <td className="muted">{m}</td>
              {vars.map((v, k) => (
                <td key={v}>{(m >> (vars.length - 1 - k)) & 1}</td>
              ))}
              <td className="out">{o}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function KMap({ locale }: { locale: Locale }) {
  const [n, setN] = useState(4);
  const vars = ['A', 'B', 'C', 'D'].slice(0, n);
  const [cells, setCells] = useState<Cell[]>(Array(16).fill(0));
  const [kind, setKind] = useState<'sop' | 'pos'>('sop');
  const [from, setFrom] = useState('');
  const layout = L.kmapLayout(vars);
  const N = 1 << n;
  const ones = [...Array(N).keys()].filter((m) => cells[m] === 1);
  const dcs = [...Array(N).keys()].filter((m) => cells[m] === 2);
  const r = useMemo(() => L.minimize(vars, ones, dcs, kind), [n, cells, kind]); // eslint-disable-line react-hooks/exhaustive-deps
  const sol = r.solutions[0] ?? [];
  const [fillErr, setFillErr] = useState<string | null>(null);
  const fill = () => {
    const p = tryParse(from);
    setFillErr(p.err);
    if (!p.e) return;
    const other = L.variables(p.e).filter((v) => !vars.includes(v));
    if (other.length) return setFillErr(locale === 'mk' ? `Мапата има променливи ${vars.join(', ')}; изразот користи и ${other.join(', ')}.` : `The map has the variables ${vars.join(', ')}; the expression also uses ${other.join(', ')}.`);
    const ms = new Set(L.minterms(p.e, vars));
    setCells(Array.from({ length: 16 }, (_, m) => (m < N && ms.has(m) ? 1 : 0)));
  };
  const cycle = (m: number) => setCells((cs) => cs.map((x, i) => (i === m ? (((x + 1) % 3) as Cell) : x)));
  const cw = 54;
  const ch = 40;
  const ox = 70;
  const oy = 46;
  const lab = (code: number, bits: number) => code.toString(2).padStart(bits, '0');
  return (
    <section className="tool-card" aria-label={locale === 'mk' ? 'Карноова мапа' : 'Karnaugh map'}>
      <h3>{locale === 'mk' ? 'Карноова мапа' : 'Karnaugh map'}</h3>
      <div className="row wrap">
        <label>
          {locale === 'mk' ? 'Променливи' : 'Variables'}{' '}
          <select value={n} onChange={(e) => setN(Number(e.target.value))}>
            {[2, 3, 4].map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </label>
        <div className="seg" role="group">
          <button className={kind === 'sop' ? 'on' : ''} aria-pressed={kind === 'sop'} onClick={() => setKind('sop')}>
            {locale === 'mk' ? 'СП (збир на производи)' : 'SOP'}
          </button>
          <button className={kind === 'pos' ? 'on' : ''} aria-pressed={kind === 'pos'} onClick={() => setKind('pos')}>
            {locale === 'mk' ? 'ПЗ (производ на збирови)' : 'POS'}
          </button>
        </div>
        <button onClick={() => setCells(Array(16).fill(0))}>{locale === 'mk' ? 'Исчисти' : 'Clear'}</button>
        <input value={from} onChange={(e) => setFrom(e.target.value)} placeholder="A'B + CD" className="mono" aria-label={locale === 'mk' ? 'Израз за пополнување' : 'Expression to fill'} />
        <button onClick={fill}>{locale === 'mk' ? 'Пополни од изразот' : 'Fill from expression'}</button>
      </div>
      {fillErr ? (
        <p className="err" role="alert">
          {fillErr}
        </p>
      ) : null}
      <p className="muted small">{locale === 'mk' ? 'Кликнете ќелија: 0 → 1 → X (небитно) → 0.' : 'Click a cell: 0 → 1 → X (don’t care) → 0.'}</p>
      <svg width={ox + layout.cols * cw + 10} height={oy + layout.rows * ch + 10} className="kmap" data-testid="kmap">
        <text x={ox - 8} y={oy - 26} textAnchor="end" className="kv">
          {layout.rowVars.join('')}\{layout.colVars.join('')}
        </text>
        {layout.colCodes.map((code, c) => (
          <text key={`c${c}`} x={ox + c * cw + cw / 2} y={oy - 8} textAnchor="middle" className="kv">
            {lab(code, layout.colVars.length)}
          </text>
        ))}
        {layout.rowCodes.map((code, rr) => (
          <text key={`r${rr}`} x={ox - 8} y={oy + rr * ch + ch / 2 + 5} textAnchor="end" className="kv">
            {lab(code, layout.rowVars.length)}
          </text>
        ))}
        {Array.from({ length: layout.rows }, (_, rr) =>
          Array.from({ length: layout.cols }, (_, c) => {
            const m = layout.cell(rr, c);
            const v = cells[m];
            return (
              <g
                key={`${rr}-${c}`}
                onClick={() => cycle(m)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' && e.key !== ' ') return;
                  e.preventDefault();
                  cycle(m);
                }}
                className="kcell"
                role="button"
                tabIndex={0}
                aria-label={`m${m} = ${v === 2 ? 'X' : v}`}
              >
                <rect x={ox + c * cw} y={oy + rr * ch} width={cw} height={ch} />
                <text x={ox + c * cw + cw / 2} y={oy + rr * ch + ch / 2 + 6} textAnchor="middle" className={`kval v${v}`}>
                  {v === 2 ? 'X' : v}
                </text>
                <text x={ox + c * cw + cw - 4} y={oy + rr * ch + 11} textAnchor="end" className="kidx">
                  {m}
                </text>
              </g>
            );
          }),
        )}
        {sol.map((imp, k) =>
          L.implicantRects(imp, layout).map(([r0, c0, h, w], j) => (
            <rect key={`${k}-${j}`} x={ox + c0 * cw + 3 + k * 1.5} y={oy + r0 * ch + 3 + k * 1.5} width={w * cw - 6 - k * 3} height={h * ch - 6 - k * 3} rx={10} className="kgroup" stroke={GROUP_COLORS[k % GROUP_COLORS.length]} />
          )),
        )}
      </svg>
      <p data-testid="kmap-result">
        <b>F = </b>
        <Tex src={L.toLatex(r.expr)} /> <span className="muted small">({r.text})</span>
      </p>
      <p className="small">
        {locale === 'mk' ? 'Прости импликанти' : 'Prime implicants'}: {r.primes.map((p) => L.implicantText(p, vars, kind)).join(', ') || '—'}
        <br />
        {locale === 'mk' ? 'Суштински' : 'Essential'}: {r.essential.map((p) => L.implicantText(p, vars, kind)).join(', ') || '—'}
        {r.solutions.length > 1 ? (
          <>
            <br />
            {locale === 'mk' ? `Има ${r.solutions.length} минимални решенија (прикажано првото).` : `${r.solutions.length} minimal solutions exist (the first is shown).`}
          </>
        ) : null}
      </p>
    </section>
  );
}

export default function LogicTools() {
  const locale = useStore((s) => s.locale) as Locale;
  const [src, setSrc] = useState("(A·B)' + C");
  const [src2, setSrc2] = useState("A' + B' + C");
  const p = tryParse(src);
  const p2 = tryParse(src2);
  const steps: L.RewriteStep[] = [];
  const nnf = p.e ? L.pushNegations(p.e, steps) : null;
  const nand = p.e ? L.toNandOnly(p.e) : null;
  const nor = p.e ? L.toNorOnly(p.e) : null;
  // comparisons go through every row of the truth table, and a NAND-only form of a long XOR has millions of gates:
  // beyond these limits the page says so instead of computing
  const rows = (...es: L.Expr[]) => new Set(es.flatMap((e) => L.variables(e))).size <= L.MAX_TT_VARS;
  const eq = p.e && p2.e && rows(p.e, p2.e) ? L.equivalent(p.e, p2.e) : null;
  const only = (name: string, e: L.Expr, f: L.Expr) =>
    L.writtenSize(f) > MAX_WRITTEN ? (
      <p>
        {name}: <span className="muted">{locale === 'mk' ? 'записот е предолг за приказ' : 'too long to write out'}</span>
      </p>
    ) : (
      <p>
        {name}: <Tex src={L.toLatex(f)} /> <span className="muted small">({count(f)})</span> {rows(e) ? (L.equivalent(e, f).equal ? '✓' : '✗') : ''}
      </p>
    );
  const count = (e: L.Expr) =>
    Object.entries(L.gateCount(e))
      .map(([k, v]) => `${v}× ${k.toUpperCase()}`)
      .join(', ');
  return (
    <div className="tools-page" data-testid="logic-tools">
      <section className="tool-card">
        <h3>{locale === 'mk' ? 'Логички израз' : 'Logic expression'}</h3>
        <input className="mono wide" value={src} onChange={(e) => setSrc(e.target.value)} aria-label={locale === 'mk' ? 'Израз' : 'Expression'} data-testid="lt-expr" spellCheck={false} />
        <p className="muted small">{locale === 'mk' ? "НЕ: A' или !A · И: AB или A·B · ИЛИ: A+B · XOR: A^B · NAND: A↑B · NOR: A↓B" : "NOT: A' or !A · AND: AB or A·B · OR: A+B · XOR: A^B · NAND: A↑B · NOR: A↓B"}</p>
        {p.err ? (
          <p className="err" role="alert">
            {p.err}
          </p>
        ) : null}
        {p.e ? (
          <>
            <p>
              F = <Tex src={L.toLatex(p.e)} />
            </p>
            <TruthTable e={p.e} locale={locale} />
          </>
        ) : null}
      </section>
      {p.e && nnf ? (
        <section className="tool-card">
          <h3>{locale === 'mk' ? 'Де Морган: туркање на негацијата' : 'De Morgan: pushing the negation'}</h3>
          {steps.length ? (
            <ol className="rewrite">
              {steps.map((s, i) => (
                <li key={i}>
                  <span className="muted small">{s.rule[locale]}</span>
                  <br />
                  <Tex src={L.toLatex(s.before)} /> → <Tex src={L.toLatex(s.after)} />
                </li>
              ))}
            </ol>
          ) : (
            <p className="muted">{locale === 'mk' ? 'Нема негации над сложени изрази.' : 'No negations over compound terms.'}</p>
          )}
          <p>
            {locale === 'mk' ? 'Резултат' : 'Result'}: <Tex src={L.toLatex(nnf)} />
          </p>
        </section>
      ) : null}
      {p.e && nand && nor ? (
        <section className="tool-card">
          <h3>{locale === 'mk' ? 'Само NAND / само NOR' : 'NAND-only / NOR-only'}</h3>
          {only('NAND', p.e, nand)}
          {only('NOR', p.e, nor)}
          <p className="muted small">{locale === 'mk' ? '✓ = проверено на сите редови од табелата на вистинитост.' : '✓ = verified on every truth-table row.'}</p>
        </section>
      ) : null}
      <section className="tool-card">
        <h3>{locale === 'mk' ? 'Еквивалентност на два израза' : 'Equivalence of two expressions'}</h3>
        <input className="mono wide" value={src2} onChange={(e) => setSrc2(e.target.value)} aria-label={locale === 'mk' ? 'Втор израз' : 'Second expression'} data-testid="lt-expr2" spellCheck={false} />
        {p2.err ? <p className="err">{p2.err}</p> : null}
        {p.e && p2.e && !eq ? <p className="err">{tooMany(locale)}</p> : null}
        {eq ? (
          <p className={eq.equal ? 'ok' : 'err'} data-testid="lt-equiv">
            {eq.equal
              ? locale === 'mk'
                ? '✓ Изразите се еквивалентни (сите комбинации).'
                : '✓ The expressions are equivalent (all combinations).'
              : `${locale === 'mk' ? '✗ Различни за' : '✗ Different at'} ${eq.vars.map((v, k) => `${v}=${((eq.counterexample ?? 0) >> (eq.vars.length - 1 - k)) & 1}`).join(', ')}`}
          </p>
        ) : null}
      </section>
      <KMap locale={locale} />
    </div>
  );
}
