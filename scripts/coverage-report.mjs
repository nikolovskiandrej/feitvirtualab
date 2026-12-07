#!/usr/bin/env node
// Coverage report. Reads the curated registry (docs/coverage/registry.json: subjects, source labs, states, evidence,
// gaps) and the exercise library itself (src/lessons/library, bundled on the fly with the project's own Vite), checks
// them against each other, against the materials manifest, the conflicts log and the test files, and writes the
// human view docs/coverage/COVERAGE.md. The materials folder is never opened: source documents are checked against
// the SHA-256 manifest (docs/materials-sha256-baseline.txt).
//
//   node scripts/coverage-report.mjs              validate, write COVERAGE.md, print the summary
//   node scripts/coverage-report.mjs --check      validate; fail if COVERAGE.md is out of date (writes nothing)
//   node scripts/coverage-report.mjs --json       print the merged registry (library facts included) as JSON
//   --vitest FILE      Vitest JSON report  (npx vitest run --reporter=json --outputFile=FILE)
//   --playwright FILE  Playwright JSON report (PLAYWRIGHT_JSON_OUTPUT_NAME=FILE npx playwright test --reporter=json)
//                      with results, every evidence item of a verified exercise or topic must have run and passed
//
// Exit status: 0 consistent · 1 inconsistent, out of date or evidence not passed · 2 usage or build error
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REGISTRY = join(ROOT, 'docs/coverage/registry.json');
const OUT_MD = join(ROOT, 'docs/coverage/COVERAGE.md');
const MANIFEST = join(ROOT, 'docs/materials-sha256-baseline.txt');
const CONFLICTS = join(ROOT, 'docs/sources/conflicts.md');
const UNIT = { V: 'V', I: 'A', Vpp: 'V', Vmax: 'V', Vmin: 'V', Vavg: 'V', Vrms: 'V', freq: 'Hz', rise: 's', duty: '%', phase: '°', P: 'W' };
const STATES = ['discovered', 'specified', 'implemented', 'verified', 'blocked'];
const SUBJECT_ORDER = ['OET', 'OEK', 'LD', 'MEP', 'E1', 'DIE', 'E2'];

function usage(msg) {
  if (msg) console.error(`error: ${msg}`);
  console.error('usage: node scripts/coverage-report.mjs [--check | --json] [--vitest FILE] [--playwright FILE]');
  process.exit(2);
}

function parseArgs(argv) {
  const o = { check: false, json: false, vitest: null, playwright: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--check') o.check = true;
    else if (a === '--json') o.json = true;
    else if (a === '--vitest' || a === '--playwright') {
      if (!argv[i + 1]) usage(`${a} needs a file`);
      o[a.slice(2)] = resolve(argv[++i]);
    } else if (a === '--help' || a === '-h') usage();
    else usage(`unknown option “${a}”`);
  }
  if (o.check && o.json) usage('--check and --json do not go together');
  return o;
}

/** the library, components and formula cards, bundled from TypeScript with the project's Vite into a temporary file */
async function loadLibrary() {
  const { build } = await import('vite');
  const tmp = mkdtempSync(join(tmpdir(), 'feit-coverage-'));
  try {
    const entry = join(tmp, 'entry.js');
    const src = (p) => JSON.stringify(join(ROOT, p));
    writeFileSync(entry, `export { LIBRARY } from ${src('src/lessons/library/index.ts')};\nexport { COMPONENT_BY_TYPE } from ${src('src/catalog/components.ts')};\nexport { FORMULAS } from ${src('src/learn/formulas.ts')};\n`);
    await build({
      configFile: false,
      root: ROOT,
      logLevel: 'silent',
      ssr: { noExternal: true },
      build: { ssr: entry, outDir: join(tmp, 'out'), emptyOutDir: true, minify: false, rollupOptions: { output: { entryFileNames: 'facts.mjs', format: 'es' } } },
    });
    return await import(pathToFileURL(join(tmp, 'out', 'facts.mjs')).href);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

// ───────────── facts derived from an exercise ─────────────

function walkChecks(c, visit) {
  if (!c) return;
  if (Array.isArray(c)) return c.forEach((x) => walkChecks(x, visit));
  visit(c);
  if (Array.isArray(c.checks)) walkChecks(c.checks, visit);
  if (c.check) walkChecks(c.check, visit);
}

function factsOf(ex, COMPONENT_BY_TYPE) {
  const analyses = new Set();
  if (ex.workspace === 'bench') analyses.add('bench');
  const checkKinds = {};
  let measured = 0;
  const tolerances = new Set();
  let explained = 0;
  let hinted = 0;
  for (const s of ex.steps) {
    if (s.explain) explained++;
    if (s.hints?.length) hinted++;
    for (const a of s.demo ?? []) if (a.op === 'analysis') analyses.add(a.kind);
    walkChecks(s.check, (c) => {
      checkKinds[c.kind] = (checkKinds[c.kind] ?? 0) + 1;
      if (c.kind === 'ran' && c.analysis) analyses.add(c.analysis);
      const e = c.expect;
      if (c.kind === 'measure' && e) {
        measured++;
        if (c.analysis) analyses.add(c.analysis);
        const u = UNIT[c.q] ?? '';
        // written as LaTeX math ($…$), which GitHub and most Markdown viewers typeset
        const q = `\\mathrm{${c.q}}`;
        const ut = u === '%' ? '\\,\\%' : u === '°' ? '^\\circ' : u ? `\\,\\mathrm{${u}}` : '';
        if (e.tolRel !== undefined) tolerances.add(`$${q} \\pm ${+(e.tolRel * 100).toPrecision(3)}\\,\\%$`);
        if (e.tolAbs !== undefined) tolerances.add(`$${q} \\pm ${e.tolAbs}${ut}$`);
        if (e.min !== undefined || e.max !== undefined) tolerances.add(`$${q} \\in [${e.min ?? '-\\infty'}, ${e.max ?? '\\infty'}]${ut}$`);
      }
    });
  }
  const setupKind = ex.setup?.doc?.analysis?.kind;
  if (setupKind) analyses.add(setupKind);
  // parts: the inventory, plus what the demonstration places and the reference circuit holds (2D lessons)
  const items = [...ex.inventory];
  const seen = new Set(items.map((it) => `${it.type}|${it.params?.model ?? ''}`));
  const add = (type, params) => {
    const k = `${type}|${params?.model ?? ''}`;
    if (!type || seen.has(k) || COMPONENT_BY_TYPE[type]?.instrument || type === 'ground') return;
    seen.add(k);
    items.push({ type, params, qty: 1 });
  };
  for (const s of ex.steps) for (const a of s.demo ?? []) if (a.op === 'place' || a.op === 'place2d') add(a.type, a.params);
  for (const p of ex.reference?.parts ?? []) add(p.type, p.params);
  const generic = [];
  const exact = [];
  for (const it of items) {
    const def = COMPONENT_BY_TYPE[it.type];
    const model = it.params?.model;
    const name = `${it.type}${model ? ` ${model}` : ''}${it.qty > 1 ? ` $\\times ${it.qty}$` : ''}`;
    (it.type.startsWith('ic.') || model || def?.pkg?.kind === 'dip' ? exact : generic).push(name);
  }
  return {
    id: ex.id,
    subject: ex.subject,
    number: ex.number ?? '',
    title: ex.title,
    sourceBacked: ex.sourceBacked,
    sources: ex.sources.map((s) => ({ kind: s.kind, doc: s.doc, loc: s.loc })),
    workspace: ex.workspace,
    board: ex.board ?? null,
    instruments: ex.instruments,
    analyses: [...analyses],
    components: { generic, exact },
    steps: ex.steps.length,
    stepKinds: [...new Set(ex.steps.map((s) => s.kind))],
    checkKinds,
    measuredChecks: measured,
    tolerances: [...tolerances],
    tables: ex.tables?.length ?? 0,
    tableRows: (ex.tables ?? []).reduce((n, t) => n + (t.rows?.length ?? 0), 0),
    questions: ex.questions?.length ?? 0,
    explainedSteps: explained,
    hintedSteps: hinted,
    objectives: ex.objectives.length,
    topics: ex.topics,
    minutes: ex.minutes ?? null,
  };
}

// ───────────── test results ─────────────

/** flat list {file, title, ok} from a Vitest (Jest-style) or Playwright JSON report */
function loadResults(file, kind) {
  if (!existsSync(file)) usage(`${kind} results not found: ${file}`);
  const j = JSON.parse(readFileSync(file, 'utf8'));
  const out = [];
  if (kind === 'vitest') {
    for (const f of j.testResults ?? []) for (const a of f.assertionResults ?? []) out.push({ file: basename(f.name), title: [...(a.ancestorTitles ?? []), a.title].join(' ') + ` ${a.fullName ?? ''}`, ok: a.status === 'passed' });
  } else {
    const walk = (suite, file) => {
      const f = suite.file ? basename(suite.file) : file;
      for (const sp of suite.specs ?? []) out.push({ file: f, title: sp.title, ok: sp.ok === true && (sp.tests ?? []).every((t) => t.status === 'expected' || t.status === 'flaky') });
      for (const s of suite.suites ?? []) walk(s, f);
    };
    for (const s of j.suites ?? []) walk(s, null);
  }
  return out;
}

// ───────────── validation ─────────────

function validate(reg, lib, facts, results) {
  const err = [];
  const warn = [];
  if (reg.format !== 'feit-vlab.coverage' || reg.version !== 1) err.push('registry: format/version');
  const subjects = new Map(reg.subjects.map((s) => [s.id, s]));
  const ids = new Set();
  for (const x of [...reg.subjects, ...reg.sourceLabs, ...reg.exercises, ...reg.topics, ...reg.gaps]) {
    if (ids.has(x.id)) err.push(`duplicate id ${x.id}`);
    ids.add(x.id);
  }
  const libById = new Map(lib.map((e) => [e.id, e]));
  const regEx = new Map(reg.exercises.map((e) => [e.id, e]));
  for (const e of lib) if (!regEx.has(e.id)) err.push(`library exercise ${e.id} is not in the registry`);
  for (const e of reg.exercises) if (!libById.has(e.id)) err.push(`registry exercise ${e.id} is not in the library`);
  for (const x of [...reg.exercises, ...reg.topics]) if (!STATES.includes(x.state)) err.push(`${x.id}: unknown state ${x.state}`);

  // source documents: in the materials manifest (never read from the materials folder)
  const manifest = existsSync(MANIFEST) ? new Set(readFileSync(MANIFEST, 'utf8').split('\n').filter(Boolean).map((l) => l.replace(/^\\?[0-9a-f]{64} [ *]/, ''))) : null;
  if (!manifest) err.push(`materials manifest missing: ${MANIFEST}`);
  const conflictsText = existsSync(CONFLICTS) ? readFileSync(CONFLICTS, 'utf8') : '';
  const conflictOk = (c) => conflictsText.includes(`| ${c} |`);
  for (const s of reg.sourceLabs) {
    if (!subjects.has(s.subject)) err.push(`${s.id}: unknown subject ${s.subject}`);
    if (manifest && !manifest.has(s.doc)) err.push(`${s.id}: ${s.doc} is not in the materials manifest`);
    const ex = regEx.get(s.exercise);
    if (!ex || ex.source !== s.id) err.push(`${s.id}: exercise ${s.exercise} does not name this source`);
    const le = libById.get(s.exercise);
    if (le && !le.sources.some((x) => x.kind === 'lab-sheet' && x.doc === s.doc)) err.push(`${s.id}: library exercise ${s.exercise} does not cite ${s.doc}`);
    for (const c of s.conflicts ?? []) if (!conflictOk(c)) err.push(`${s.id}: conflict ${c} not in conflicts.md`);
  }
  if (manifest) for (const m of manifest) if (/\.pdf$/i.test(m) && !reg.sourceLabs.some((s) => s.doc === m)) err.push(`material ${m} is not registered as a source lab`);
  for (const g of reg.gaps) for (const c of g.conflicts ?? []) if (!conflictOk(c)) err.push(`${g.id}: conflict ${c} not in conflicts.md`);

  for (const e of reg.exercises) {
    const le = libById.get(e.id);
    if (!le) continue;
    if (e.source && !le.sourceBacked) err.push(`${e.id}: has a source lab but the library marks it as not source-backed`);
    if (!e.source && le.sourceBacked) err.push(`${e.id}: source-backed in the library but no source lab in the registry`);
    if (!e.source && !e.why) err.push(`${e.id}: an original lesson needs “why”`);
  }

  // evidence: the cited test exists in the cited file; with results, it ran and passed
  const fileText = new Map();
  const text = (f) => {
    if (!fileText.has(f)) fileText.set(f, existsSync(join(ROOT, f)) ? readFileSync(join(ROOT, f), 'utf8') : null);
    return fileText.get(f);
  };
  const checkRef = (where, r) => {
    const t = text(r.test);
    if (t === null) return void err.push(`${where}: evidence file ${r.test} not found`);
    if (r.title !== undefined && !t.includes(r.title.replace('{id}', '${ex.id}'))) err.push(`${where}: “${r.title}” not found in ${r.test}`);
    if (r.contains !== undefined && !t.includes(r.contains)) err.push(`${where}: ${r.test} does not contain “${r.contains}”`);
  };
  for (const r of reg.evidenceForAllExercises) checkRef('evidenceForAllExercises', r);
  for (const x of [...reg.exercises, ...reg.topics]) for (const r of x.evidence ?? []) checkRef(x.id, r);

  const outcome = (r, id) => {
    if (!results) return null;
    const rows = results.filter((x) => x.file === basename(r.test) && (r.title === undefined || x.title.includes(r.title.replace('{id}', id))));
    if (!rows.length) return 'not run';
    return rows.every((x) => x.ok) ? 'passed' : 'FAILED';
  };
  const status = new Map();
  for (const e of reg.exercises) {
    const refs = [...reg.evidenceForAllExercises, ...(e.evidence ?? [])];
    const outs = refs.map((r) => ({ ref: r, out: outcome(r, e.id) }));
    status.set(e.id, outs);
    if (e.state === 'verified' && results) for (const o of outs) if (o.out !== 'passed') err.push(`${e.id}: evidence ${basename(o.ref.test)} › ${o.ref.title ?? o.ref.contains}: ${o.out}`);
  }
  const exState = new Map(reg.exercises.map((e) => [e.id, e.state]));
  for (const t of reg.topics) {
    if (!subjects.has(t.subject)) err.push(`${t.id}: unknown subject ${t.subject}`);
    for (const g of t.guided) if (!libById.has(g)) err.push(`${t.id}: guided lesson ${g} not in the library`);
    if (t.state === 'verified') {
      if (!t.evidence.length && !t.guided.some((g) => exState.get(g) === 'verified')) err.push(`${t.id}: verified without evidence or a verified guided lesson`);
      if (results) for (const r of t.evidence) {
        const o = outcome(r, '');
        if (o !== 'passed') err.push(`${t.id}: evidence ${basename(r.test)} › ${r.title ?? r.contains}: ${o}`);
      }
    }
    if (['specified', 'blocked', 'implemented'].includes(t.state) && !t.reason) err.push(`${t.id}: state ${t.state} needs a reason`);
    if (t.state === 'specified' && t.guided.length) warn.push(`${t.id}: specified but lists guided lessons`);
  }
  for (const f of facts) if (!subjects.has(f.subject)) err.push(`${f.id}: unknown subject ${f.subject}`);
  return { err, warn, status };
}

// ───────────── summary and human view ─────────────

function summarize(reg, facts) {
  const rows = [];
  for (const sid of SUBJECT_ORDER) {
    const s = reg.subjects.find((x) => x.id === sid);
    if (!s) continue;
    const labs = reg.sourceLabs.filter((x) => x.subject === sid);
    const ex = reg.exercises.filter((e) => facts.find((f) => f.id === e.id)?.subject === sid);
    const conv = ex.filter((e) => e.source && ['implemented', 'verified'].includes(e.state));
    const ver = ex.filter((e) => e.source && e.state === 'verified');
    const orig = ex.filter((e) => !e.source);
    const topics = reg.topics.filter((t) => t.subject === sid);
    const n = (st) => topics.filter((t) => t.state === st).length;
    rows.push({ id: sid, name: s.name.mk, labs: labs.length, converted: conv.length, verified: ver.length, originals: orig.length, originalsVerified: orig.filter((e) => e.state === 'verified').length, topics: topics.length, tVerified: n('verified'), tImplemented: n('implemented'), tPending: n('specified') + n('discovered'), tBlocked: n('blocked') });
  }
  return rows;
}

const esc = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
const STATE_MK = { discovered: 'пронајдено', specified: 'во тек (опишано)', implemented: 'имплементирано', verified: 'проверено', blocked: 'блокирано' };

function renderMarkdown(reg, facts, summary) {
  const L = [];
  const F = new Map(facts.map((f) => [f.id, f]));
  const refText = (r, id = '…') => `\`${r.test.replace(/^tests\//, '')}\`${r.title ? ` › ${r.title.replace('{id}', id).replace(/ \($/, '')}` : ` (${r.contains})`}`;
  L.push('# Покриеност на курсевите — FEIT Virtual Lab', '');
  L.push(`> Генерирано со \`node scripts/coverage-report.mjs\` од \`docs/coverage/registry.json\` (одлуки, состојби, докази) и од библиотеката \`src/lessons/library\` (инструменти, анализи, делови, чекори, проверки). Не уредувајте рачно. Ажурирано: ${reg.updated}.`, '');
  L.push('Состојби: ' + STATES.map((s) => `**${STATE_MK[s]}** (${s}) — ${reg.states[s].mk}`).join(' · '), '');
  L.push('Секоја вежба се смета за проверена само ако (1) „Покажи ми“ ги поминува сите чекори во моторот на лекции (`tests/unit/lessons.test.ts`) и (2) целата вежба е завршена преку интерфејсот во прелистувач (`tests/e2e/j11-library.spec.ts`), плус наведените посебни патеки.', '');
  L.push('## Збир по предмет', '');
  L.push('| Предмет | Лаб. вежби во материјалите | Претворени | Проверени | Оригинални лекции (проверени) | Теми: проверени / имплементирани / во тек / блокирани |');
  L.push('|---|---:|---:|---:|---:|---|');
  for (const r of summary) L.push(`| ${r.id} — ${esc(r.name)} | ${r.labs} | ${r.converted} | ${r.verified} | ${r.originals} (${r.originalsVerified}) | ${r.tVerified} / ${r.tImplemented} / ${r.tPending} / ${r.tBlocked} од ${r.topics} |`);
  const tot = summary.reduce((a, r) => ({ labs: a.labs + r.labs, converted: a.converted + r.converted, verified: a.verified + r.verified, originals: a.originals + r.originals, ov: a.ov + r.originalsVerified, t: a.t + r.topics, tv: a.tv + r.tVerified, ti: a.ti + r.tImplemented, tp: a.tp + r.tPending, tb: a.tb + r.tBlocked }), { labs: 0, converted: 0, verified: 0, originals: 0, ov: 0, t: 0, tv: 0, ti: 0, tp: 0, tb: 0 });
  L.push(`| **Вкупно** | **${tot.labs}** | **${tot.converted}** | **${tot.verified}** | **${tot.originals} (${tot.ov})** | **${tot.tv} / ${tot.ti} / ${tot.tp} / ${tot.tb} од ${tot.t}** |`, '');
  L.push('## Предмети', '');
  L.push('| ID | Предмет | Шифра, програма, семестар | Програма (јавна) | Материјали |', '|---|---|---|---|---|');
  for (const sid of SUBJECT_ORDER) {
    const s = reg.subjects.find((x) => x.id === sid);
    if (s) L.push(`| ${s.id} | ${esc(s.name.mk)} | ${esc(s.code)}, ${esc(s.programme)}, сем. ${s.semester} | ${s.syllabus} | ${esc(s.materials.mk)} |`);
  }
  L.push('', '## Лабораториски вежби од доставените материјали', '');
  L.push('Патеките се релативни во однос на родителот на `materijali/`; содржината е заштитена со `docs/materials-sha256-baseline.txt` (`npm run materials:verify`).', '');
  L.push('| ID | Документ (страници) | Вежба во апликацијата | Состојба | Конфликти / одлуки |', '|---|---|---|---|---|');
  for (const s of reg.sourceLabs) {
    const e = reg.exercises.find((x) => x.id === s.exercise);
    L.push(`| ${s.id} | \`${esc(s.doc)}\` (стр. ${esc(s.pages)}) — ${esc(s.title.mk)} | \`${s.exercise}\` | ${STATE_MK[e?.state] ?? '—'} | ${(s.conflicts ?? []).join(', ')} |`);
  }
  L.push('', '## Вежби', '');
  for (const sid of SUBJECT_ORDER) {
    const list = reg.exercises.filter((e) => F.get(e.id)?.subject === sid);
    if (!list.length) continue;
    L.push(`### ${sid}`, '');
    for (const e of list) {
      const f = F.get(e.id);
      L.push(`#### \`${f.id}\` ${esc(f.number)} — ${esc(f.title.mk)}`, '');
      L.push(`- **Состојба:** ${STATE_MK[e.state]}${e.source ? ` · извор \`${e.source}\`` : ` · оригинална лекција — ${esc(e.why?.mk)}`}`);
      L.push(`- **Извори:** ${f.sources.map((s) => `${s.kind}: ${esc(s.doc)}${s.loc ? ` (${esc(s.loc)})` : ''}`).join('; ')}`);
      L.push(`- **Работен простор / плоча:** ${f.workspace === 'bench' ? `клупа, ${f.board}` : '2D уредник'} · **инструменти:** ${f.instruments.join(', ') || '—'} · **анализи:** ${f.analyses.join(', ') || '—'}`);
      L.push(`- **Делови — генерички:** ${esc(f.components.generic.join(', ')) || '—'} · **точни профили:** ${esc(f.components.exact.join(', ')) || '—'}`);
      L.push(`- **Постапка:** ${f.steps} чекори (${f.stepKinds.join(', ')}), ${f.objectives} цели, ${f.questions} прашања, ${f.tables} табели (${f.tableRows} редови)${f.minutes ? `, ~${f.minutes} мин` : ''}`);
      L.push(`- **Проверки:** ${Object.entries(f.checkKinds).map(([k, n]) => `${k}: ${n}`).join(', ')}`);
      if (f.measuredChecks) L.push(`- **Очекувани излези и толеранции** (${f.measuredChecks} мерни проверки): ${esc(f.tolerances.join('; '))}`);
      L.push(`- **Објаснувања / насоки:** ${f.explainedSteps}/${f.steps} чекори со објаснување, ${f.hintedSteps} со насоки; секоја проверка дава Што / Зошто / Следно`);
      L.push(`- **Докази:** ${[...reg.evidenceForAllExercises, ...(e.evidence ?? [])].map((r) => refText(r, e.id)).join('; ')}`, '');
    }
  }
  L.push('## Теми по предмет (водена, слободна работа, објаснување)', '');
  for (const sid of SUBJECT_ORDER) {
    const list = reg.topics.filter((t) => t.subject === sid);
    if (!list.length) continue;
    L.push(`### ${sid}`, '', '| ID | Тема | Состојба | Водени лекции | Слободна работа | Објаснување | Доказ | Забелешка |', '|---|---|---|---|---|---|---|---|');
    for (const t of list) L.push(`| ${t.id} | ${esc(t.title.mk)} | ${STATE_MK[t.state]} | ${t.guided.map((g) => `\`${g}\``).join(', ') || '—'} | ${esc(t.freeform?.mk) || '—'} | ${esc(t.explanation?.mk) || '—'} | ${t.evidence.map((r) => refText(r)).join('; ') || (t.guided.length ? 'преку водените лекции' : '—')} | ${esc(t.reason?.mk) || ''} |`);
    L.push('');
  }
  L.push('## Празнини во материјалите', '', '| ID | Предмети | Што недостасува | Каде | Решение |', '|---|---|---|---|---|');
  for (const g of reg.gaps) L.push(`| ${g.id} | ${g.subjects.join(', ')} | ${esc(g.missing.mk)} | ${esc(g.where.mk)} | ${esc(g.resolution.mk)}${g.conflicts ? ` (${g.conflicts.join(', ')})` : ''} |`);
  L.push('', 'Деталите за секој конфликт и претпоставка: `docs/sources/conflicts.md`; верификувани јавни извори: `docs/sources/SOURCES.md`.', '');
  return L.join('\n');
}

// ───────────── main ─────────────

const o = parseArgs(process.argv.slice(2));
let reg;
try {
  reg = JSON.parse(readFileSync(REGISTRY, 'utf8'));
} catch (e) {
  console.error(`error: cannot read ${REGISTRY}: ${e.message}`);
  process.exit(2);
}
let mod;
try {
  mod = await loadLibrary();
} catch (e) {
  console.error(`error: cannot bundle the lesson library: ${e.message}`);
  process.exit(2);
}
const lib = mod.LIBRARY;
const facts = lib.map((e) => factsOf(e, mod.COMPONENT_BY_TYPE));
const results = o.vitest || o.playwright ? [...(o.vitest ? loadResults(o.vitest, 'vitest') : []), ...(o.playwright ? loadResults(o.playwright, 'playwright') : [])] : null;
const { err, warn, status } = validate(reg, lib, facts, results);
const summary = summarize(reg, facts);

if (o.json) {
  const merged = { ...reg, exercises: reg.exercises.map((e) => ({ ...e, facts: facts.find((f) => f.id === e.id), results: results ? status.get(e.id).map((x) => ({ test: x.ref.test, title: x.ref.title?.replace('{id}', e.id), outcome: x.out })) : undefined })), summary };
  console.log(JSON.stringify(merged, null, 2));
} else {
  const md = renderMarkdown(reg, facts, summary);
  if (o.check) {
    const cur = existsSync(OUT_MD) ? readFileSync(OUT_MD, 'utf8') : '';
    if (cur !== md) err.push(`${OUT_MD} is out of date: run node scripts/coverage-report.mjs`);
  } else writeFileSync(OUT_MD, md);
  const pad = (s, n) => String(s).padEnd(n);
  console.log(`${pad('subject', 8)}${pad('labs', 6)}${pad('conv', 6)}${pad('verif', 7)}${pad('orig', 6)}topics verified/implemented/pending/blocked`);
  for (const r of summary) console.log(`${pad(r.id, 8)}${pad(r.labs, 6)}${pad(r.converted, 6)}${pad(r.verified, 7)}${pad(`${r.originals}(${r.originalsVerified})`, 6)}${r.tVerified}/${r.tImplemented}/${r.tPending}/${r.tBlocked} of ${r.topics}`);
  console.log(`library: ${lib.length} exercises · registry: ${reg.sourceLabs.length} source labs, ${reg.topics.length} topics, ${reg.gaps.length} gaps`);
  if (results) {
    const ev = [...status.values()].flat();
    console.log(`test results: ${results.length} tests read; exercise evidence ${ev.filter((x) => x.out === 'passed').length}/${ev.length} passed`);
  } else console.log('test results: not supplied (--vitest / --playwright): evidence checked for existence only');
  if (!o.check) console.log(`written: ${OUT_MD}`);
}
for (const w of warn) console.error(`warning: ${w}`);
for (const e of err) console.error(`error: ${e}`);
if (err.length) console.error(`${err.length} problem(s)`);
process.exitCode = err.length ? 1 : 0;
