# FEIT Virtual Lab — progress record (resume here)

Master prompt: `../FEIT_Virtual_Lab_Master_Prompt.md` (project root). App root: `feit-virtual-lab/`.
Materials (READ-ONLY, never write inside): `../materijali/`. Baseline checksums: `docs/materials-sha256-baseline.txt`.
Scratch renders/OCR live outside the project in the session scratchpad (regenerable with
`pdftotext -layout` / `pdftoppm -r 110 -png`).

## Phase 0 audit (2026-12-06) — done

12 PDFs, 41 pages. Two course groups:

| ID | File | Course | Bench evidence |
|---|---|---|---|
| E1-LV1 | Лабораториски вежби-20261206/Упатства.../LV1-E1(+LKDA)-Lab instrumentacija.pdf (3p, 2013) | Електроника 1 + ЛКДА | classic bench: DMM, RC gen, function gen, AC voltmeter, scope, built-in DC supply, protoboard (photo p3) |
| E1-LV2 | LV2-E1-Primena na OZ.pdf (5p, 2014) | Електроника 1 | 741 op-amp ±12 V; inverting Av≈-10 (10k/100k), inverting summer (pot 10k, 1k,1k,2.2k), extra: non-inverting (gain 11), two-AC summer. Multisim prep |
| E1-LV3 | LV3-E1-Staticki k-ki na diodi.pdf (4p) | Електроника 1 | diode I–V by scope X–Y: FG triangle → R1=1k → D → R2=1–3.3 Ω → GND; CH1=anode, CH2=cathode(∝I). 1N4001, Zener 2.2 V (02BZ2.2), red LED; sim 100 Hz 10 Vp / 17 Vp |
| E1-LV4 | LV4-E1-Ogranicuvaci.pdf (3p) | Електроника 1 | limiters: upper/lower with 1N4001+10k, two-sided with 2×Zener 3.3 V + 10k; triangle max amplitude; time + X–Y. Student draws schematic |
| E1-LV5 | LV5-E1-Nasocuvaci.pdf (2p) | Електроника 1 | half-wave (1N4001, 10k, 100 µF), bridge full-wave; FG sine 50 Hz max amplitude |
| E1-LV6 | LV6-E1-Staticki k-ki na tranzistor.pdf (2p) | Електроника 1 | BJT divider bias R1=33k R2=3k3 RC=1k RE=100 Ω VCC=12 V BC109C; Multisim ref VC=8.435 VB=1.029 VE=0.358 IC=3.566 mA |
| E1-LV7 | LV7-E1-Zasiluvac so tranzistor.pdf (2p) | Електроника 1 | same bias + CS1=100 µF in, CS2=10 µF out (RE unbypassed); Vi=100 mV 1 kHz; gain ≈ -9…-10 |
| LD-1 | Лабораториски вежби-практикум-20261206/LD2026_LabVezba_br1.pdf (4p) | Логички дизајн 2026/27 | NI ELVIS (VPS, AI0–AI7): 7400 NAND truth table with 220 Ω+LED; F=((A')(B'))' with 7400 only; FG square 1 kHz 0–5 V through 2 NANDs (CH1/CH2); triangle input; CMOS (A+B)·C with CD4071+CD4069 |
| LD-2 | LD2025_LabVezba_br2.pdf (7p, 2025/26) | Логички дизајн | DIP switch ×8 with pull-downs; CD4063 4-bit comparator → NI ELVIS user LEDs; 74HC283 adder self-wired |
| LD-3 | LD2026_LabVezba_br3.pdf (11p) | Логички дизајн | 74HCT153 → 74LS139 routing; LEDs 0–3 on 2I3..2I0, LEDs 4–7 on 2Y0..2Y3; FG 2 Hz; full adder with MUX; f=Σm(1,3,4,5,7) as MUX8/1 (A→1E̅, A̅→2E̅, B→S1, C→S0, OR via CD4001) |
| LD-4 | LD2026_LabVezba_br4.pdf (5p) | Логички дизајн | SC56-11EWA (CC: a7 b6 c4 d2 e1 f9 g10 dp5 com 3,8), CD4511 (LT̅3 BI̅4 LE5 A0 7 A1 1 A2 2 A3 6; a13 b12 c11 d10 e9 f15 g14), 74LS193 up/down, count 0–9 and 9–0; FG 3–5 Hz |
| LD-5 | LD2026_LabVezba_br5.pdf (5p) | Логички дизајн | CD4013 (Q1 1, Q̅1 2, CK1 3, R1 4, D1 5, S1 6, VSS 7, S2 8, D2 9, R2 10, CK2 11, Q̅2 12, Q2 13, VDD 14) + CD4069; toggle/divider; CD4027 JK (Q2 1 Q̅2 2 CK2 3 R2 4 K2 5 J2 6 S2 7 VSS 8 S1 9 J1 10 K1 11 R1 12 CK1 13 Q̅1 14 Q1 15 VDD 16) |

Root screenshot `Screenshot From 2026-12-06 12-42-39.png`: reseller photo of **NI ELVIS II+** (label “NI ELVIS II+ 100 MS/s Oscilloscope”, board silkscreen “NI ELVIS II SERIES PROTOTYPING BOARD”).

### Conflicts / typos found (detail in docs/sources/conflicts.md once written)
1. LD-1 header lists “CD4071(NOR2)”; body + pinout say CD4071 = quad OR2 (correct per CD4071B). Resolution: OR2.
2. LD-1 Fig 1b “220W” = 220 Ω (Symbol-font glyph).
3. LD-2 Fig 3 caption “Word A (B3B2B1B0)” should be Word B.
4. E1-LV6 worksheet “VBE = VC − VE” should be VB − VE.
5. LD-4 parts list says 220/330 Ω, Fig 2 shows 470 Ω — any of these is acceptable for CD4511 segments; app accepts 220–1k.
6. LD-5 page 3 figure caption repeats “Слика 2” for the divider figure (text calls it Слика 3).
7. E1 labs (2013–14) target a classic bench + Multisim; they do NOT reference NI ELVIS. LD labs target NI ELVIS II(+).
8. Bridge rectifier (E1-LV5) with grounded FG and grounded scope: common ground shorts a bridge diode — must be a modeled diagnostic (LV1 notes state all instrument grounds are chassis-tied).
9. Master prompt mentions a “generator + Zener + ordinary diode + three resistors” limiter from the founder's notes: NOT present in supplied files → build as an original lesson, labeled as not source-backed.

## Next runnable action
See the last section of this file (“Session 2026-12-26”, NEXT). Earlier NEXT lists are history.

## Status log
- 2026-12-06: audit complete; app not yet scaffolded.
- 2026-12-06 (cont.): scaffold (Vite 8 + React 19 + TS 7 strict, Vitest 5, Playwright 1.65) and the
  simulation core are in place and tested:
  - `src/sim/engine.ts` MNA engine (DC OP with gmin/source stepping, opSettled for event devices,
    transient trap/BE + LTE + breakpoints + event location, AC sweep); regularising shunt only on
    nodes WITHOUT a DC path (exact linear results); ideal inductors get L·1e-6 Ω in DC only.
  - devices: basic (R, C, L, K, ideal XFMR, V, I, E, G, F, H, ammeter, switch), semis (Shockley/PWL
    diode, LED, Zener, BJT, MOSFET), op-amp/comparators, LogicChip (mixed-signal ICs), 555, 78xx.
  - `src/catalog/components.ts` component catalog (symbols, params, builders, fidelity, courses).
  - `src/circuit/netlist.ts` geometry → nets (endpoints, T-junctions, crossings need a junction,
    labels, ground domains, rails) + connection diagnostics; `src/sim/build.ts` builder + static
    checks (source/ammeter loops, shorted source, no ground, no DC path, current source into open).
  - `src/sim/phasor.ts` single-frequency phasor solve (sine reference, peak phasors) with generic AC
    pin currents; `src/measure/waveform.ts` (Vpp, mean, RMS, crossings, frequency/duty, fundamental,
    min/max decimation); `src/measure/uncertainty.ts` (type A/B, combination, coverage, rounding).
  - Tests: 86 passing in tests/unit (dc, transient, ac, devices, chips, sequential, netlist).
  - Engine fixes found by tests: global shunt removed for anchored nodes; UIC Norton 1e6 S; TTL-style
    one-way outputs get an internal 50 kΩ bleed (unloaded VOH defined); chips suppress clock edges
    during their own power-up settling; rebuilds carry chip input/output levels (live edits clock).
- NEXT: Boolean algebra module (parser, truth table, QM/K-map, De Morgan) + pure 4-state event
  engine for the logic workbench; then UI shell (editor, instruments, worker), storage, lessons,
  3D bench, e2e. Run `npm test` to re-verify the core before continuing.
- 2026-12-06 (cont. 2): core expanded and tested — 140 unit tests in 14 files, all passing (`npm test`):
  - `src/logic/boolexpr.ts` (parser, truth tables, equivalence, Quine–McCluskey + Petrick with
    don't-cares and alternative covers, POS, K-map Gray layout/wrap rectangles, De Morgan/NAND-only/
    NOR-only/bubble push) — tests/unit/boolean.test.ts.
  - `src/logic/digisim.ts` pure 4-state event engine (strong/weak resolution, contention, TTL vs CMOS
    floating inputs, power pins, inertial delays, delta-cycle bound, stepped clock, schematic truth
    table) — tests/unit/digital.test.ts.
  - `src/sim/run.ts` typed AnalysisRequest/Result (op, dcsweep, tran, ac, phasor, digital, bench) tied
    to doc id + revision; `src/instruments/readings.ts` DMM (DCV/ACV/DCA/ACA, Ω auto-range on the
    de-energised circuit, diode test, powered-circuit refusal, NI input limits), V/A/W meters;
    `src/worker/{sim.worker,client}.ts` (supersede/cancel/timeout, stale messages dropped).
  - `src/bench/boards.ts` NI ELVIS II+ board (Table 2-2 signal rows, 4-hole rows, user LEDs 220 Ω),
    generic 830 breadboard (+ split-rail variant), classic E1 bench terminals (chassis-tied grounds),
    Arduino Uno R3 headers, Raspberry Pi Pico footprint; `src/bench/benchdoc.ts` bench doc +
    converter to the canonical circuit (board power, VPS, FGEN/SYNC, DIO writer, scope BNC cables,
    DMM leads, module GPIO) — tests/unit/bench.test.ts (incl. 2D/3D numerical agreement).
  - `src/circuit/compare.ts` target-vs-attempt equivalence (reversed 2-pin parts, any gate of a
    package, input order) with missing/merged reports — tests/unit/compare.test.ts.
  - `src/storage/{project,db}.ts` project format, validation, migration, SHA-256 export/import,
    IndexedDB stores (projects, exercises, attachments, settings) — tests/unit/storage.test.ts.
  - `src/diag/diagnose.ts` fault library (no reference, IC supply pins, floating inputs TTL/CMOS,
    contention, source loops, LED dark/reversed, op-amp saturation, meters, board power, lone lead,
    unsupported board signals, solver failure) — tests/unit/diagnose.test.ts.
  - parseEng now also accepts SPICE "Meg".
- NEXT (in order): docs/sources/conflicts.md (+ C-12 NI breadboard row count/bus continuity
  unverified); lessons schema + step checks + the 12 supplied labs + original lessons A–G;
  React UI shell (toolbar, library, SVG schematic editor, inspector, plots, instrument panels,
  What/Why/Next panel, logic tools) wired to SimClient + storage; Three.js bench view; authoring
  import/export; coverage registry + scripts (coverage-report.mjs, verify-materials.mjs); Playwright
  journeys 14.3; README; Macedonian release report; final materials checksum verification.
- 2026-12-06 (cont. 3): conflicts register written (docs/sources/conflicts.md, C-01…C-15, A-01…A-10).
  Lesson engine in place and tested (tests/unit/lessons.test.ts):
  - `src/lessons/schema.ts` data-only exercise format + validator (typed checks/actions, limits, role and
    table references; nothing in an exercise is executed). `attempt.ts` (2D and bench attempts behind one
    interface), `checks.ts` (role binding by search incl. gate slots; connected/series/setting/measure/
    logic-table/sequence/record/answer/equivalent checks with localized evidence), `actions.ts` (demo
    actions incl. `clear`), `session.ts` (evaluate step + structural regressions of the section, record
    table rows from the physical input levels, "Покажи ми" demo, completion).
  - Library `src/lessons/library/`: kit.ts (authoring helpers), ld.ts (LD-1 + shared NI fragments),
    ld2.ts … ld5.ts. Every LD lab's demo runs through every step against the real simulator (CD4063,
    74HC283, 74HCT153/74LS139, CD4511 + 74LS193 0–9 / 9–0, CD4013/CD4027 sequences, scope frequencies).
- 2026-12-06 (cont. 4): the 12 supplied labs and the original lessons are in the library, every demo verified
  step by step against the simulator (tests/unit/lessons.test.ts, 25 tests; full suite 167 passing):
  - LD-1…LD-5 (NI ELVIS II+): `ld.ts`, `ld2.ts`…`ld5.ts` (LD-5: CD4013/CD4027 toggle, divider, JK sequences).
  - E1 LV1–LV7 (classic E1 bench, breadboard-830): `e1.ts` (LV1 instruments/dividers, LV2 741 inverting +
    summer, LV3 diode/Zener/LED X-Y, LV4 limiters), `e1b.ts` (LV5 half-wave/bridge + filter with differential
    measurement, LV6 BJT bias with DMM, LV7 CE amplifier Av ≈ −9.3).
  - Original 2D lessons (`originals.ts`, sourceBacked false): e1-limiter-zd3r, oet-divider, oek-rc, mep-loading,
    die-555, e2-opamp-bw.
  - Engine additions: measure quantities `rise`, `duty`; phasor gain/phase; `settle` (bench pre-roll / 2D window
    start); classic bench scope settings (`scope.mode` X-Y etc.); formula cards `src/learn/formulas.ts` (17 ids,
    KaTeX-checked by tests/unit/formulas.test.ts); conflicts C-16…C-25 recorded.
- NEXT (in order): React UI shell (store, i18n, course browser, modes Покажи ми / Пробај сам / Преглед /
  Слободно составување, What/Why/Next panel with formula cards, SVG schematic editor, bench board view,
  NI ELVISmx-style and classic instrument panels, worker-side checks, autosave + progress persistence);
  Three.js bench view; authoring import/export; coverage registry + scripts; Playwright §14.3; README;
  Macedonian release report; final materials checksum verification.

---

## Resume session 2026-12-07 (supersedes the cont. 4 NEXT entry above)

The previous session ran out of usage after the UI shell, 3D bench, authoring and J1–J10 browser journeys were
written (the status log above stops at cont. 4). This session's goal: finish the local release (interrupted-autosave
fix, J10, full verification, coverage registry + scripts, README, Macedonian release report).

### Starting point verified 2026-12-07 10:15 (+01:00)
- App root `feit-virtual-lab/` (Vite 8.4.1, React 19.3.1, TS 7.0.2, Vitest 5.1.2, Playwright 1.65.2, three 0.187.0,
  zustand 5.1.0, katex 0.19.1, all pinned). Node v24.23.0, npm 11.21.3. No Git repo (kept uninitialised).
- No CLAUDE.md/AGENTS.md. Master prompt: `../FEIT_Virtual_Lab_Master_Prompt.md` (§14.3, §15, §16 = acceptance).
- Materials: `../materijali/` — 12 PDFs in 2 folders, read-only.
  - Original digest baseline `docs/materials-sha256-baseline.txt` (created 2026-12-06 12:51:24, 12 min after the
    materials folder was filled at 12:39:30 and before the app was scaffolded at 13:04): **all 12 OK, no added/missing
    files** (`sha256sum -c`, 2026-12-07 10:15).
  - Separate resume baseline captured `docs/materials-sha256-resume-2026-12-07.txt` (10:15:45; identical content).
- Ports: nothing listening on 5173 / 4173 (listening: 53, 631, 8080, 43367 — unrelated, left alone). No stale FEIT
  Vite processes.
- `npm run typecheck` ✔ (0 errors). `npx vitest run` ✔ **176 passed / 18 files** (3.0 s).
- Catalog (bundled probe of `src/lessons/library`): **18 exercises, all `validateExercise` ok** — 12 source-backed
  (ld-1…ld-5 NI ELVIS II+; e1-lv1…e1-lv7 breadboard-830 classic E1 bench) + 6 original (`sourceBacked:false`:
  e1-limiter-zd3r, oet-divider, oek-rc, mep-loading, die-555, e2-opamp-bw). Per subject: LD 5, E1 8 (7 src + 1 orig),
  OET 1, OEK 1, MEP 1, DIE 1, E2 1. DIE and E2 have no supplied FEIT lab instructions (source gap).
- Last Playwright record (`test-results/e2e-results.json`, 2026-12-07 00:16): J10 6/7 passed; **J10b failed**
  (`getByTestId('analysis-kind')` not found while setting the transient analysis). J10a/c/f/g mostly log instead of
  asserting. J1–J9 not re-run yet in this session.
- Missing release items: `scripts/coverage-report.mjs`, `scripts/verify-materials.mjs` (package.json entries exist,
  `scripts/` is empty), README, coverage registry, Macedonian release report.
- Interrupted autosave, first read of the code: `src/storage/journal.ts` has `writeJournal/clearJournal/recoverJournal`,
  `App.tsx` writes the journal on `pagehide`/`visibilitychange`, but **`recoverJournal()` is never called** at start-up
  and `State.recovered` is never set → an edit made < 0.7 s before a reload is lost (to be reproduced next).

### Interrupted autosave — pre-fix reproduction (2026-12-07 10:25, production build, Chromium headless shell)
Scratch spec (outside the project, `$SCRATCH/repro/repro-autosave.spec.ts`, run with the app's Playwright config
against `vite preview` on 4173): new 2D project → R1 → “✓ Зачувано” → a second IndexedDB connection holds the
`projects` store with an endless read/write transaction (no autosave can commit) → place L1 (L = 33m) → save-state
“Се зачувува…” → `page.reload()`. Outcome: **stored before the edit R1; on screen R1, L1; after reload the same
project id opens with R1 only — L1 lost, no message.** localStorage still held the legacy single key
`feit-vlab:journal` with R1, L1: the pagehide journal was written but never read back (`recoverJournal()` is not
called anywhere). Ordering by `updatedAt` (ms strings) and one shared key are further weaknesses (same-ms race,
two tabs/projects overwrite each other).

### Milestone 1 — interrupted autosave fixed and proven (2026-12-07 10:27)
Root cause: the pagehide journal was written to one legacy key but `recoverJournal()` was never called at start-up;
ordering by `updatedAt` strings and a single shared key were also unsafe.
Changed files:
- `src/storage/project.ts` — `Project.rev` (persisted save revision, optional → old projects load unchanged),
  `revOf()`, migrate keeps a valid rev, import resets it to 0.
- `src/storage/db.ts` — `saveProject` commits with `durability: 'strict'` before resolving.
- `src/storage/journal.ts` — rewritten: per-project entries `feit-vlab:journal:<id>` = {format, version, id, rev,
  writtenAt, project}; `clearJournal(id, savedRev)` keeps an entry holding a newer rev; `recoverJournal()` validates
  (malformed → removed, newer format/version → kept, stale → removed, storage failure → kept for retry, `canApply`
  deferral), restores to the same id, removes the entry only after the save committed; reads the legacy single key.
- `src/ui/store.ts` — `markDirty` bumps `rev` and writes the journal synchronously on every marked edit; `persist`
  clears the journal only up to the committed rev and computes saved/dirty/error from revs; `openProject` continues
  from a newer journal copy (same-session failed save); `recovered` is now a list + `recoveryKept`; new projects show
  no “saved” until the first edit.
- `src/main.tsx` — `recoverJournal()` runs before the first render (5 s bound; a late recovery writes nothing).
- `src/ui/Home.tsx`, `src/i18n/i18n.ts`, `src/ui/styles.css` — localized notice (`data-testid="recovered"`, “Вратени
  се незачуваните промени … „<title>“”, Open / OK), and a notice when entries were kept; `App.tsx` status bar
  `data-testid="project-id"`.
- Tests: `tests/unit/journal.test.ts` (10: restore+persist+second start no-op, never-stored project, stale, cross-project
  isolation, older-save race, malformed/unsupported, failed persist kept then retried, deferred, legacy key, rev-less
  stored project). `tests/e2e/j10-robustness.spec.ts` J10d split in two: storage failure/retry/ordinary reload, and
  reload while unsaved (second IDB connection holds `projects`; asserts stored=R1 before the edit, “Се зачувува…”
  before reload, notice, same project id, R1+L1 with L=33m, journal empty, second reload: no notice, still R1+L1).
Commands/outcomes: `npm run typecheck` ✔; `npx vitest run` ✔ 186/186 (19 files); `npx vite build` then
`npx vite preview --port 4173 --strictPort` (started by hand, PIDs 60236/60253) and
`npx playwright test tests/e2e/j10-robustness.spec.ts -g J10d` ✔ 2/2; `--repeat-each=8` of the reload case ✔ 8/8.
Scratch repro re-run on the fixed build: same id, R1, L1, notice shown, journal empty.

### Milestone 2 — J10a/J10b/J10c: empty state, invalid input, failed and long simulations (2026-12-07 10:52)
Defects found and fixed (each reproduced on a fresh build first):
- **−5k accepted for a resistor** (J10b, the reported case): no parameter had bounds, so R = −5k reached the solver
  (and an inductor L ≤ 0 divided by zero; analysis `tstop = −1` was silently clamped to 1 ns). Now `ParamDef.gt/min/max`
  (catalog: R, C, L, ratios, frequencies, Ron, op-amp gain … `> 0`; delays/widths `≥ 0`; duty `0 … 100 %`; signed
  values — source V/I, offsets, phases, gains — stay signed), enforced in three places with one rule
  (`inParamRange`): the Inspector refuses the value with a localized message and keeps the part's value; the
  builder (`paramOutOfRange` → `PARAM_RANGE` issue with param/range/value) refuses an imported or old file; the
  diagnosis explains it (“R1: Отпорност = -5k е надвор од дозволениот опсег (> 0 Ω). Колото не е пресметано.” +
  why + next). Analysis settings refuse out-of-range values with the range (“Дозволено: > 0 s и ≤ 100 s (внесено:
  -1). Поставката не е променета.”), never clamp, and show values in the shortest exact form (2.5 ms → “2.5m”).
- **Why J10b originally failed** (timeout on `analysis-kind`): the analysis settings render only when nothing is
  selected; the helper pressed Escape once, but focus was in the Inspector field `#p_R`, the schematic ignores keys
  from fields, and Escape in a field did nothing — a keyboard user could not leave a field with Escape. App fix:
  Escape in an Inspector/analysis field reverts the unfinished entry and leaves the field (the next Escape clears
  the selection); helper fix: `setAnalysis` presses Escape until the settings are visible and asserts it.
- **Raw codes and stale success** (J10a/J10c): the run status, the plots tab, finding footers and lesson feedback
  printed internal codes (`VSOURCE_LOOP`, `PARAM_RANGE`) or English solver text. Now: status “Симулацијата не
  успеа: причината е во „Дијагноза“” (a button that opens Diagnosis), plots tab the same with a button, codes only
  in `data-code`; known solver messages are told in words (`solverReason`: time budget, too-small step, initial
  operating point, internal), unknown ones quoted. A result older than the document says “Резултатот е од претходна
  ревизија — симулирај повторно (F5)”, never “Резултат: …”; an emptied circuit drops its result.
- **Late results** (J10c): a run replaced within 400 ms delivered its result as current (status “done” while the
  newer run was still computing); a replaced or stopped run's “cancelled” outcome flashed over the newer run; a run of
  a closed project could land in the next one. Now every start/stop/close takes a new run token and outdated outcomes
  are dropped; Stop terminates the worker at once; a crashed worker is reported in words.
Changed files: `src/catalog/types.ts`, `src/catalog/components.ts`, `src/sim/build.ts`, `src/diag/diagnose.ts`,
`src/lessons/checks.ts`, `src/ui/Inspector.tsx`, `src/ui/App.tsx`, `src/ui/Results.tsx`, `src/ui/store.ts`
(`runToken`, `stopRuns`, `openDiagnosis`), `src/i18n/i18n.ts`, `tests/e2e/helpers.ts`, `tests/e2e/j10-robustness.spec.ts`
(J10a, J10b, two J10c tests rewritten with assertions), new `tests/unit/runs.test.ts` (5, scripted worker drives the
real store), new `tests/unit/bounds.test.ts` (5: bounds, builder PARAM_RANGE + diagnosis text, signed source,
SI precision, time budget → SIM_BUDGET).
Commands/outcomes (fresh `npx vite build`, preview restarted on 4173):
- `npx vitest run tests/unit/runs.test.ts` ✔ 5/5; with the run-token guard removed 3/5 fail (late result shown as
  “done”, “cancelled” over the newer run, closed project's run reaches the next) → the tests prove the fix.
- `npx vitest run tests/unit/bounds.test.ts` ✔ 5/5.
- `npx playwright test tests/e2e/j10-robustness.spec.ts -g "J10a|J10b|J10c"` ✔ 4/4. Evidence from the long run
  (300-section RC ladder, 601 parts, 2 ms transient): frame interval during the run max 16.8 ms, R1 edited during the
  run after 1.3 s, Stop → “Прекинато” in 111 ms, nothing arrives later, rerun “Резултат: Временски одзив”; a run
  replaced by F5 after an edit shows only [“Се пресметува…”, “Резултат: Временски одзив”].

### Milestone 3 — J10e/J10f/J10g: narrow and wide screens, keyboard, production build (2026-12-07 11:06)
Defects found by a layout probe at 360 × 640 and 1280 × 800 (scratch, outside the project) and fixed:
- **Status bar cut off on phones**: `overflow: hidden` + `nowrap` at 360 px put the run status (x 381) and the save
  state (x 583, with its Retry button) outside the screen. ≤ 900 px it now wraps and drops the project id and revision
  numbers (the run status already says when a result is from an earlier revision).
- **Run button 870 px into a 1243 px toolbar**: Run/Stop is `position: sticky` at the right edge ≤ 900 px (a first
  try made the whole run group sticky — 430 px, wider than the screen — and covered the toolbar; reverted).
- **Bode axis label cut** (“1.0 MH”): x labels are clamped inside the canvas; decade labels are placed first and
  intermediate ones dropped where they would overlap; the drawn labels are recorded in `data-xlabels`.
- **Board view**: the BNC cable panel was rendered inside the (absolutely positioned) hint, so it covered the hint's
  text on narrow screens; it is now a sibling placed in the canvas corner.
- **“Краток вовед” quiz**: 13 px radios with 20 px labels → full-width 44 px choices (touch) with 18 px radios.
- **Undo/redo cleared the selection**: after Ctrl+Z a keyboard user could not continue (arrows/R/Delete) without a
  pointer; undo/redo now keep whatever still exists selected (`keepSel`).
Tests rewritten with assertions: J10e (360 × 640: no overflow, no cut-off control, keyboard reaches the import card's
file input with a visible ring, quiz by touch and arrow keys, Run on screen, run/save state on screen, Bode labels
inside both canvases, region tabs, 30 focus stops each on screen with a ring, board hint/cable panel apart) + a
1280 × 800 variant; J10f (keyboard only: Enter pick/place, arrows ±1 grid, R, Ctrl+Z/Ctrl+Y, Delete + undo, Ctrl+A;
inside `#p_R` End/ArrowLeft caret at 1, typed 5/Delete/k/r/Backspace/ArrowUp edit only text, part unchanged; Enter
commits 15k; Escape, Ctrl+S “✓ Зачувано”, reload, reopen by keyboard: same id, position, rotation, value); J10g
(dist newer than every source and served byte-identical; CSP read from the served page: no CSP header from
`vite preview`, the `<meta>` policy has exactly the 11 directives, inline script and a cross-origin fetch refused
with `securitypolicyviolation` (`script-src-elem`, `connect-src`); every non-local request aborted by a route and
none attempted; analog divider V(MID) = 5 V, gate-level 2:1 MUX run + 8-row truth table Y = S ? B : A, the complete
`oet-divider` lab with its checks; 13 requests, all to the local server (document, index js/css, sim and lesson
workers, 2 KaTeX fonts, favicon), no failed request, no HTTP error, no console error). The app uses no WebAssembly
(`grep -r WebAssembly src` → none); `eval` cannot be probed through Playwright (DevTools-protocol code is exempt),
the directive list has no `'unsafe-eval'`.
Changed files: `src/ui/App.tsx`, `src/ui/styles.css`, `src/ui/plots/Plot.tsx`, `src/ui/bench/BoardView.tsx`,
`src/ui/store.ts`, `tests/e2e/j10-robustness.spec.ts`, `tests/e2e/node-shim.d.ts` (statSync/readdirSync/path/process).
Commands/outcomes: `npm run typecheck` ✔; `npx vitest run` ✔ 196/196 (21 files); `npx vite build` + preview restart;
`npx playwright test tests/e2e/j10-robustness.spec.ts -g "J10e|J10f|J10g"` ✔ 4/4.

### Milestone 4 — J11 library sweep, bench-note defect, release scripts (2026-12-07 11:40)
- **Full J1–J10 run** on the 11:05:49 build (`npx playwright test`, all 20 tests): **20 passed (4.9 min)**.
- **New J11** (`tests/e2e/j11-library.spec.ts`): each of the 18 library exercises is started from the home screen and
  completed through the UI with its own demonstration data (place/wire/set/record/answer; “Провери” must accept every
  checked step; `lab-done` at the end). First run: **10 passed, 8 failed** (8.6 min):
  - ld-3: test defect — the new learner-style `clear` replay (added to `tests/e2e/helpers.ts`, used by ld-3 and
    e1-lv5) addressed wires by position, which shifted after each deletion → now by `data-wire` id.
  - **e1-lv1…e1-lv7 (all classic-bench labs): app defect.** After the first click of a wire, the progress note
    „Почеток: T:PS+. Кликнете на крајниот отвор.“ is drawn at the top centre of the board and took the clicks: it
    covered the „Напојување +“ terminal and the top rail holes, so `T:DMM_V → T:PS+` and `T:PS+ → P1:1:1` could not
    be finished (screenshot `test-results/artifacts/j11-library-J11-—-e1-lv2-…/test-failed-1.png`). Fix: the note no
    longer takes clicks (`pointer-events: none`, its × button still works) and progress notes (wire started/finished,
    lead placed) clear themselves after 2.5 s; problems (occupied hole, wrong column) stay until closed
    (`benchClick` now returns `{ text, transient }`; BoardView and Bench3D). Regression check added to J10e desktop.
  - After the fixes: ld-3, e1-lv1, e1-lv2 ✔ (3/3, 1.4 min); J10e desktop ✔.
- **Materials integrity script** `scripts/verify-materials.mjs` (`verify` default / explicit `create`, SHA-256,
  sha256sum-compatible, Unicode/space names byte-exact, NFC/NFD renames reported, symlinks not followed, missing/
  added/modified listed, exit 0/1/2, manifest never inside the materials) + self-test
  `scripts/verify-materials.test.mjs` on fixtures in the OS temp dir (7/7 ✔). Real check: **12/12 identical** with
  `docs/materials-sha256-baseline.txt` and with `docs/materials-sha256-resume-2026-12-07.txt`; `sha256sum -c` agrees.
- **Coverage registry** `docs/coverage/registry.json` (7 subjects, 12 source labs, 18 exercises, 45 topics, 6 gaps;
  states discovered/specified/implemented/verified/blocked) + `scripts/coverage-report.mjs` (bundles the library with
  the project's Vite, cross-checks library ↔ registry ↔ materials manifest ↔ conflicts.md ↔ test files; optional
  Vitest/Playwright JSON results must show every verified claim passing) → human view `docs/coverage/COVERAGE.md`.
  The checker caught 3 unsupported evidence claims of my own (fixed before publishing).
- `README.md` (Macedonian; commands, browser, import/export, models, library), `package.json` scripts
  `materials:selftest`, `coverage:check`.
- Changed: `src/ui/bench/benchActions.ts`, `src/ui/bench/BoardView.tsx`, `src/ui/bench/Bench3D.tsx`,
  `src/ui/styles.css`, `tests/e2e/helpers.ts`, `tests/e2e/j10-robustness.spec.ts`, `tests/e2e/j11-library.spec.ts`,
  `scripts/*`, `docs/coverage/*`, `README.md`, `package.json`.

### NEXT at that time
Final run in progress (log `$SCRATCH/final/summary.log`): `npm run build`, `npx vitest run --reporter=default
--reporter=json --outputFile.json=test-results/unit-results.json`, `npm run e2e` (J1–J11 → test-results/e2e-results.json).
Then `node scripts/coverage-report.mjs --vitest test-results/unit-results.json --playwright test-results/e2e-results.json`,
`npm run materials:verify`, check `npm run dev`, write `docs/RELEASE-REPORT.mk.md`, stop servers (4173/5173).

### Milestone 5 — every symbol typeset in LaTeX, easy to write (2026-12-07 13:00–15:00)
User request (this session): "use latex for every symbol, and make it easy to use. Before you commit push and
deploy, do one last check on everything to check for bugs, after that you can commit push and deploy."
- `src/learn/texify.ts` (new): finds formulas in ordinary mk/en text (quantities with units, symbols with
  subscripts, Greek, operators, functions, roots, node voltages `V(MID)`, part currents `I(R1)`, Boolean products,
  active-low names) and leaves prose, part numbers (74HC00, 1N4148, μA741), board holes (A:e10) and node labels
  after "јазол/node" alone. Explicit LaTeX: `$…$` (`\$` = dollar). Literal text: `` `…` `` (shown exactly as typed).
- `src/ui/Rich.tsx` (new): `<Rich>`, `<Tex>`, `<Unit>`, `<MeasList>`; KaTeX HTML (cached, `trust: false`,
  `maxExpand 300`), `role="math"` + `aria-label` = original wording, `data-plain` for tests.
- Applied in LessonPanel, Results (tables keyed by `th[data-key]`), Plot (title/legend/readout as HTML over the
  canvas), Uncertainty, LogicTools, Inspector, Home, Authoring. Authoring: symbol bar (20 symbols + `$…$` + `` `…` ``,
  inserts at the caret without stealing focus; a wrapped placeholder is selected) and a live preview per field.
- Not typeset on purpose: `<option>` text (browsers draw it as plain text), schematic value labels and net tags
  (what was typed, e.g. `2k`), simulated instrument displays, 3D HUD, canvas tick labels, Boolean-input syntax help,
  palette names, status bar.
- Tests: `tests/unit/texify.test.ts` (47: exact cases, prose left alone, round trip, `tex="…"` literals in the UI,
  literals, 2000 fuzzed strings, all 1 741 course texts → 1 581 formulas parse in KaTeX strict mode);
  e2e helpers `plainText`/`plainTexts`; J3, J6, J7, J9, J10 read `data-plain`.
- Final bug check so far:
  - fuzzing (30 000 strings) found a double subscript (`R110₂`), unknown words under √ and combining marks inside
    `\mathrm{}` → fixed; now 0 failures, 0 lost characters;
  - the Inspector quoted the learner's typed value as math (`−5 k` for `-5k`) → typed values and input examples are
    now literals;
  - the LaTeX preview reused the test id `auth-preview` of the attachment viewer → `auth-texpreview`;
  - J10b/J10e still read KaTeX text with `toContainText` → `plainText`.
- Results so far:
  - `tsc` 0;
  - Vitest texify 47/47;
  - e2e run on the pre-fix LaTeX build: J1–J9, J10a, J10c, J10d, J10f ✓; J10b and J10e ×2 failed on the test reads
    above; J10g on its freshness check because sources were edited during the run (expected);
  - J11 in progress.
- Release files: `.gitignore`, `vercel.json` (npm ci, npm run build, dist, security headers),
  `docs/RELEASE-REPORT.mk.md` (placeholders @@UNIT@@/@@E2E@@ until the final run), README LaTeX section.
  `scripts/coverage-report.mjs` writes tolerances as LaTeX.
- Materials: `npm run materials:verify` IDENTICAL 12/12 (both baselines); selftest 7/7.
- `npm run dev`: HTTP 200 on 5173, then stopped (process group checked first); 5173 free.

### Milestone 6 — final bug check before commit/push/deploy (2026-12-07 15:00–16:25)
- Earlier e2e run (pre-fix LaTeX build): 34 passed, 4 failed. The failures were J10b, J10e ×2 (test reads) and J10g
  (freshness: sources edited during the run). 22.0 min.
- Performance bug found by timing hostile input:
  - cause: bracket balancing in `runs()` re-scanned the window after every dropped item (cubic): `(R` × 10 000
    did not finish in 120 s; `√(` used `findIndex` from index 0 (quadratic);
  - fix: linear balancing with prefix/suffix depth minima, identical to the old loop on 200 000 random windows;
    bounded root scan; a formula is at most 400 items;
  - now ≤ 0.25 s for 20 000-character hostile inputs, 0.37 s for 64 000 characters of mixed text;
  - regression test added;
  - corpus output (1 741 texts) byte-identical before and after.
- `` `…` `` literal segments (`Seg.lit`) rendered as `<code class="lit">`. Used for:
  - the Inspector's typed values and input examples (`(внесено: `-5k`)`, `Пример: `1k``);
  - DMM jack names.
- Authoring:
  - `` `…` `` button;
  - placeholders inside `$x$` and `` `2k` `` are selected;
  - the symbol bar remembers the last focused field (keyboard users tab to a button and press Enter);
  - the preview shows literals too.
- More typesetting:
  - intro cards (titles, texts, questions, answers);
  - instrument help paragraphs (DMM, board power, FGEN, DIO);
  - the inventory quantity `×2` in the parts palette;
  - knob and mode labels stay as on the device's front panel.
- New browser test J8b: the symbol bar by mouse and by keyboard, `$…$` and `` `…` `` placeholders, preview with
  KaTeX, literal and automatic formulas, no console errors, no external requests.
- Targeted run on a fresh build: J1, J8, J8b, J10a–g → 13 passed (2.4 min).
- Timing note: the laptop runs on battery (CPU at 0.87 of 4.6 GHz). Every test is about 1.7× slower than the
  earlier AC run, including J10a/J10f, which render no formulas: machine state, not KaTeX.
- Final consolidated run started 15:12:17: `$SCRATCH/final-run.sh` → `$SCRATCH/final3/{summary,build,unit,e2e}.log`.
  Build 0, Vitest 244/244 (22 files), e2e 38 passed, 1 failed (J11 `ld-1`, step 16 → 17).
- Bug found by that failure (app, not test), the lost “Следен чекор” click:
  - evidence from the trace: Playwright saw the button enabled, but just after the click both lesson buttons were
    disabled and the view stayed on step 16. With the step done, `next()` would have advanced synchronously, so the
    click never reached `onClick`;
  - cause: every edit schedules a background re-check 650 ms ahead (`afterEdit` → `checkStep(true)`). Nothing
    cancelled it: it still ran after “Провери” had accepted the step, set `busy` and disabled “Провери”,
    “Покажи ми” and “Следен чекор” while it ran. The last wire was at about 610 442 ms, the click at 611 080 ms, and
    the timer was due at about 611 092 ms;
  - fix (`src/ui/store.ts`):
    - “Провери” and `gotoStep` cancel the timer;
    - at fire time the background check re-validates: practice mode, the frontier step, a wiring step with a check,
      not done, and no other check or action running;
    - it no longer sets `busy`, so it never disables a button;
    - its result is dropped when a newer check started (`checkSeq`), the learner moved, an action started, or the
      schematic or bench revision changed (`editRev`);
  - regression test J11b (`tests/e2e/j11-library.spec.ts`): after “Провери” accepts the first wiring step of
    `oet-divider`, a MutationObserver records for 1.5 s whether a lesson button is disabled, then “Следен чекор” must
    advance;
  - proof: J11b fails on the old `store.ts` (from the Git index: `btn-next` and `btn-check` were disabled), and
    passes with the fix. Targeted run: J11 `ld-1` and J11b → 2 passed (1.9 min).
- Final consolidated run 4 (after the fix) started 15:45 and was stopped after build 0, Vitest 0 and 3 e2e
  journeys, because review of the same function found a second bug (below).
- Second bug, a stuck frontier (pre-existing, `checkStep` in `src/ui/store.ts`):
  - the result `r` is the evaluation of the checked step (`L.view`), but the frontier was moved with the view
    shown when the result arrived: `Math.max(progress.step, cur.view + 1)`;
  - a learner who pressed “Провери” on frontier step N, then clicked an earlier step M in the step list while it
    ran (those buttons stay enabled), got N marked done but the frontier stayed on N. “Следен чекор” on N was then
    clamped to N, no later check could move the frontier (the done-step branch was skipped), and this state was saved;
  - fix: the frontier moves with `L.view + 1`. Every accepted result moves the frontier past the checked step, also
    when it was already done, which frees an already-stuck lesson on the next “Провери”. The result card is shown only
    when the learner is still on the checked step;
  - `demoStep` never marks a step done, so “Покажи ми” has no such trap.
- New unit tests `tests/unit/lesson-checks.test.ts` (8; real store, scripted lesson worker, fake timers for the
  650 ms re-check):
  - a result counts for the checked step after the learner looked back;
  - a stuck frontier recovers;
  - a failed check keeps the frontier;
  - the background re-check is not busy, completes the step, and skips done/earlier/busy steps;
  - a stale background result is dropped (after “Провери”, an edit, a step change);
  - “Провери” and a step change cancel the scheduled re-check.
  Proof: on the original `store.ts` 6 of 8 fail, with only the first fix the 2 frontier tests fail, with both 8/8
  pass.
- Final consolidated run 5 (both fixes), 15:52–16:14, one source state: `$SCRATCH/final-run5.sh` →
  `$SCRATCH/final5/{summary,build,unit,e2e}.log`:
  - `npm run build` exit 0;
  - Vitest 252/252 in 23 files (`test-results/unit-results.json`);
  - `npm run e2e` 40/40 in 22.1 min (`test-results/e2e-results.json`), J10g freshness passed;
  - afterwards no file in `src/`, `index.html` or `vite.config.ts` is newer than the tested `dist/index.html`.
- Release evidence (16:25):
  - `node scripts/coverage-report.mjs --vitest … --playwright …`: 292 test results read, exercise evidence 45/45
    passed;
  - `npm run coverage:check` exit 0;
  - `npm run materials:verify`: IDENTICAL (12/12).
- Docs:
  - `registry.json` prose symbols typeset (`$f(-3\,\mathrm{dB})$`, `$\to$`, `$10\,\mathrm{M\Omega}$`) and
    `COVERAGE.md` regenerated;
  - remaining bare characters in `COVERAGE.md` are verbatim: the part number μA741, test titles, one quoted
    datasheet line, and `·` list separators;
  - release report counts filled from the logs.

### Milestone 7 — commit, deploy, push (2026-12-07 16:24–16:35)
- Commit `4c80051` on `main` (142 files, the owner's Git identity, attribution trailers). Checked before committing:
  no `.env*`, secrets, `.vercel/`, `node_modules/`, `dist/`, `test-results/`, materials or master prompt.
- Deploy: `npx --yes vercel@65.9.0 deploy --prod --yes` created the Vercel project `feit-virtual-lab` (scope
  andrej3), `readyState` READY in 32 s. Production URL https://feit-virtual-lab.vercel.app:
  - public, HTTP 200. The per-deployment URL redirects to a Vercel login (Standard Protection), as expected;
  - the served `index.html` is byte-identical to the locally tested `dist/index.html` (same asset hashes);
  - headers: CSP meta tag, `nosniff`, `no-referrer`, Permissions-Policy, HSTS; `/assets/*` immutable;
  - smoke test `$SCRATCH/deploy-smoke` (Playwright, `DEPLOY_URL`): opens, KaTeX on intro card 2, `oet-divider`
    completed through the interface, no console errors, no requests to other hosts → 1 passed (23.4 s).
- The Vercel CLI appended `.vercel` to `.gitignore` next to the existing `.vercel/`; kept as the single rule `.vercel`.
- README section „Објавена верзија“ and report section „Објавено“ with the URL and the repository.

- Push: `git push -u origin main` → `origin/main` = `1ba81e1` (2 commits).
- Vercel had connected the new project to the GitHub remote (added before the CLI deploy), so the push started a
  Git production deployment. GitHub status: “Vercel: success”. `vercel ls feit-virtual-lab`: one project, two
  production deployments (CLI 10 s, Git 23 s). Project Node.js version 26.x, Vercel's default; locally 24.23.0.
  The live `index.html` is still byte-identical to the tested build, and the smoke test passed again (22.6 s).
- README and report: pushes to `main` publish automatically; the Node version is recorded.

### 0.3.0 — LD handouts become guided labs; LD-6 (2026-12-09)
- Reported: importing LD ЛВ5 / ЛВ6 failed. ЛВ5 was read as a gate lab (a generator task with no amplitude →
  „недостасува“, the lab could not be opened); ЛВ6 opened as text only (0/0, „завршена“ at once); ЛВ3 had no task
  („Ниедна задача“); ЛВ4 failed to build (duplicate step ids `1-info`, `2-info`).
- Fix: `src/handout/spec.ts` `guidedLesson()` — an LD handout whose number has a built-in lab and that shares an IC
  with it (gate-only handouts stay with the gate builder: ЛВ1 unchanged) gets template `ld-guided`; the field
  „Водена вежба“ (or „Само текстот на упатството“). `src/handout/build.ts` `buildGuided()` copies the lab's steps,
  demonstrations, checks and questions, the uploaded PDF becomes the lab sheet (same source id, attachment), and each
  step links to its task's page (task headings `ЗАДАЧА N` / `N. (во лабораторија)` → `Analysis.heads`). Text-only
  builds get unique step ids; repeated task numbers become „1 (2)“.
- New built-in lab `src/lessons/library/ld6.ts` (74HC164 + DIO0 button + CLR′ on DIO1, ring register with CD4071,
  CD4017 Q0 → A): 14 steps, sequences checked from the simulator (fill 1, 3, 7 … 255; CD4017 1, 2, 4 … 128, 0, 0).
  Registry: SRC-LD-6, ld-6; manifest line for LD2026_LabVezba_br6.pdf (13/13 identical).
- Dashboard: „направено од Андреј Николовски“ at the top right of the header (home only), `<meta name="author">`.
- Tests: `npm test` 274 ✓ (2 skipped) with new handout-build cases (ЛВ2–ЛВ6 guided, pages, unique ids); e2e J18 (new:
  ЛВ5/ЛВ6 PDF → guided lab, imported ЛВ6 completed through the UI) ✓, J11 ld-5/ld-6 ✓, J10, J12, J13, J16 ✓.

### 0.3.1 — solved LD-6 pinned on the dashboard (2026-12-09)
- `src/lessons/library/ld6solved.ts`: `ld-6-resena`, the LD-6 lab with the answers written into the steps
  („Решение: …“), no questions, answer checks removed (simulator checks kept). In `LESSON_BY_ID` (via `SOLVED`), not in
  the library list. Dashboard: pinned first in the project list, opens in „Покажи ми“, resumes the saved attempt,
  „Почни одново“; its attempt is not listed twice. Recent-list links ≥ 24 px (J16).
- Tests: `npm test` 275 ✓; e2e J19 (new: pinned → every step by „Покажи ми“ → lab done → resumed) ✓, J10, J12, J16 ✓.

### 0.3.2 — phones, and the author's work only for the author (2026-12-09)
- Phones (≤ 900 px): a lab opens on its guide with the bench above it (`m-split`; side by side when the phone is held
  sideways); the bench is framed again when its view is resized and was not moved by hand; over the preview only the
  power state (the „Коло“ tab has the view buttons and the BNC panel). Dashboard: the project list comes before the
  PDF import when it has something in it.
- `src/ui/owner.ts`: the solved LD-6 is listed (and opens by id) only in a browser unlocked once with the author's
  private link `…/?kluc=<key>` (only the key's SHA-256 is in the code; `?kluc=off` locks again). Everyone else sees
  only the projects saved in their own browser. Hiding, not encryption: the site has no accounts.
- Tests: `npm test` 277 ✓ (new owner.test.ts); e2e J20 (new: phone, locked/unlocked list, split guide) ✓, J19 (now
  unlocks first), J16 ✓.

### 0.3.3 — the guide shows, it does not ask; „Копирај“ shares a lab (2026-12-10)
- Guide (`LessonPanel.tsx`), desktop and phone: on top the step buttons (←, „Следен чекор“, „Покажи ми“, „Провери“,
  hints; sticky while the guide scrolls), then the numbered steps, then the open step: text, explanation (always) and
  „Решение“ for its questions (prompt → answer, why). No inputs; the lab title, modes and progress follow below.
- `session.ts`: `solvedAnswer` / `withSolvedAnswers`: a check fills the step's questions with their solutions (a
  right answer is kept); demos use them too. Store `nextStep()`: a step not done is performed (its demo, else a
  check), then the next step opens, also when the check did not pass — „Следен чекор“ is never blocked.
- „Копирај“ next to „Извези“ (built-in labs): copies `…/#/lab/<id>`; a lab opened from a link starts in „Покажи ми“.
  `findExercise` no longer hides the solved LD-6: a shared link opens it in any browser (the dashboard pin stays
  the author's only; elsewhere its attempt is an ordinary project).
- Tests: unit (every built-in question's solution passes its own check; wrong answers replaced), owner test updated;
  e2e helpers no longer type answers; J06 reads the solutions; J20 opens the shared solved link on a phone (buttons
  above steps above the step, „Следен чекор“ three times).

### 0.3.4 — „Од почеток“ (2026-12-10)
- Button „↺ Од почеток“ at the end of the step buttons (and in the „Вежбата е завршена“ banner): store
  `restartLesson()` keeps the same attempt but hands the board out again (`startWork`), clears progress (`newProgress`,
  same mode), undo history and run state (through `openProject`), and saves. An attempt with work in it asks once
  (the button turns into „Сигурно? Брише сè“ for 4 s); an untouched one restarts at once.
- Tests: J19 finishes the solved LD-6, restarts it from the banner and expects step 1, progress 0 and the pinned
  entry no longer „14/14“.

### 0.4.0 — LD-7, private access, warm charcoal design (2026-12-16/17)
Brief: LD ЛВ7 (`materijali/…/LD2026_LabVezba_br7.pdf`, 3 p.) as a guided lab like LD-6; a single-user sign-in in front
of the whole site; a new visual design. Materials stay read-only.
- **LD-7 done** (`src/lessons/library/ld7.ts`, 16 steps t0–t4; solved walkthrough `ld7solved.ts` via the generic
  `solved.ts`): 3×3 LED matrix, two CD4017B mod-3 counters (RST←Q3), U1 clocked by FGEN 3 Hz drives the rows, U1.Q0
  clocks U2, U2 drives the columns through BC109C inverters. Theory answers, timing diagram (`TimingSpec` +
  `TimingDiagram.tsx`, expected vs observed lanes), simulated sequence D11-D21-…-D33, scope 300/100 Hz, faults.
  Simulator fix: a CD4017 whose RESET is fed from its own Q3 no longer locks in X at power-up.
  Handout import of LD-7 carries page refs forward (`buildGuided`). Tests: `tests/unit/ld7.test.ts` 13/13.
- Slow circuits replay in real time: a bench run with FGEN ≤ 20 Hz simulates 18 clock periods (≤ 12 s) and
  `playT` (store) walks through it (`src/ui/bench/playback.tsx`); board, 3D LEDs (per-LED setters, no scene rebuild)
  and NI user LEDs follow it; a „во живо t / T s“ chip shows the replay.
- Solved LD-6 and LD-7 pinned for the owner (signed-in owner account or `?kluc=` browser).
- **Private access done** (`middleware.js`, `server/auth/*.js`, `api/auth/{login,logout,session}.js`,
  `public/login.html` + `public/auth/*`): Vercel Routing Middleware checks an HMAC-SHA-256 signed session cookie
  (`__Host-vl_session`, HttpOnly, Secure, SameSite=Lax; 12 h idle, 7 days max, refreshed hourly) before every file and
  function; pages without a session → `/login?next=…`, other requests → 401; no configuration → 503 (fails closed).
  Accounts only in env `AUTH_USERS` (scrypt N=2^15 r=8 p=1 hashes, `scripts/auth-user.mjs`), secret in env
  `AUTH_SECRET`. Failed sign-ins limited 5/15 min per address+user, 20 per address (Upstash/KV REST if configured,
  else per instance) plus a fixed delay. Local harness `npm run serve:private` (dist + same gateway).
  Tests: `tests/unit/auth.test.ts` 22/22, `npm run e2e:auth` 6/6.
- Node types: `@types/node` added (server typecheck `tsconfig.server.json`); the old `tests/e2e/node-shim.d.ts` removed.
- Sign-in marker: next to the HttpOnly session cookie a readable `vl_signed_in=1` (no secret) tells the app and the
  sign-in page whether to ask `/api/auth/session` at all (no failing request, no console error, on sites without
  accounts — dev, `vite preview`, the e2e suite).
- **Redesign done** (`src/ui/styles.css`): `:root` tokens rewritten — warm charcoal ladder bg #242422 → panel #2d2c29 →
  panel2 #363530 → panel3 #3f3d38, lines #44423e/#5d5a54, text #f2f0eb/#b0ada5, accent #d97757 (fills, dark ink
  #1c1b18 = 5.5:1) and `--accent-fg` #e8916f for orange text (≥ 5.3:1 on every surface), status fg/soft/line/fill
  tokens; `color-scheme: dark`. **Work surfaces keep their light drawing palette**: `.canvas-wrap` (schematic, board,
  3D HUDs), `.plot` re-declare the old light tokens; NI ELVIS instrument panels, 3D scene, board/3D models unchanged.
  Design-system section at the end: neutral raised buttons, one orange primary, fields with orange focus ring,
  underline tabs, cards, header account chip, entrance motion (screens, cards, step, tab bodies; 120–280 ms; all off
  with „Намалено движење“ / prefers-reduced-motion), `:where()` keeps generic rules below component rules.
  Logo/favicon fill → accent (`MARK_FILL`). J16 (contrast ≥ 4.5, overflow, targets, focus on 7 screens × 3 sizes):
  3/3 ✓. Screens checked at 360×640, 390×844, 768×1024, 1366×768, 1920×1080 (sign-in, dashboard, library, LD-7
  bench + guide): no sideways overflow.
- LD-7 bookkeeping: coverage registry (SRC-LD-7, ld-7, guided lists), materials manifest +1 line (LD ЛВ7, read only:
  `materials:verify` 14/14 identical), `COVERAGE.md` regenerated. J21 (solved LD-7 desktop + phone) 2/2 ✓;
  `tests/unit/playback.test.ts` 2/2 ✓ (one LED at a time during the replay; the window average is dark — why the
  replay exists).
- Vercel env set 2026-12-17 as Secrets for Production + Preview: `AUTH_SECRET`, `AUTH_USERS` (hash verified against
  the password before storing; nothing printed or written). How to change: `docs/AUTH.md`.
- Checks (2026-12-17): `npm run typecheck` ✓ (app + server); `npx vitest run` 317 passed, 2 skipped (33 files);
  `npm run build` ✓; `coverage:check` ✓; `materials:verify` 14/14 identical; `materials:selftest` 7/7;
  `npm run e2e:auth` 6/6. Full `npm run e2e` (29.1 min): 57 passed, 3 failed — J10g (dist older than sources: I
  edited files during the run), J12a (the new entrance slide moved the dashboard 0.7 px while the mark draws → the
  entrance is now opacity only), J8 (pre-existing since 0.3.3: it still typed into an answer field the guide no longer
  has → it now reads the shown „Решение“). Rerun of J8, J10, J12, J16 files: 19/19 ✓ → J1–J21 60/60.
- Version 0.4.0, commit `957de52` on `release/0.4.0`, `main` fast-forwarded and pushed; live 30 s later. Live checks
  (scratchpad script, credentials from the environment, nothing printed): 21/21 — `/login` with the kept address,
  401 for assets/vendor/api without a session, wrong password refused without a cookie, sign-in opens the lab,
  cookie HttpOnly+Secure+Lax 12 h, reload, account chip, both solved labs pinned, 0.4.0 served, sign-out, closed
  again, assets 401 after sign-out. Release report: `docs/RELEASE-REPORT.mk.md` „Издание 0.4.0“.

### NEXT at that time
1. Optional: Vercel Marketplace → Upstash Redis for a shared limit on failed sign-ins (`KV_REST_API_URL`,
   `KV_REST_API_TOKEN` are picked up by `server/auth/ratelimit.js` without code changes); redeploy.
2. Password change: `docs/AUTH.md` („Промена на лозинка“).
3. Everything else as listed before (8 topics without sheets, G-04 pinouts, Firefox project).

### NEXT at that time
Release done. What remains is listed in `docs/RELEASE-REPORT.mk.md` („Што останува“):
1. 8 topics „во тек“ (no sheets supplied, G-01): a new lesson in `src/lessons/library/originals.ts`, then `npm test`
   and `npx playwright test tests/e2e/j11-library.spec.ts`.
2. G-04 pinouts: compare with the manufacturers' PDFs, update `src/catalog/chips.ts`, then
   `npx vitest run tests/unit/chips.test.ts`.
3. Other browsers: add a Firefox project to `playwright.config.ts`, then `npm run e2e`.

---

## Session 2026-12-08 — dashboard, visual system, 3D realism, phasors, PDF → exercise → guide

Task: `FEIT Virtual Lab — Dashboard, visual redesign, 3D realism, phasors, and PDF-guided labs` (pasted brief).
Scratch (outside the project): `/tmp/claude-1000/s/899027932547/scratchpad/` (baseline shots, OCR probes, fixtures).

### Phase 0 — baseline (2026-12-08 13:40–13:55)
- Git: `main` = `origin/main` = `a115556`, clean tree. **Pushing `main` deploys to Vercel** → nothing is pushed in
  this session unless the owner asks.
- Materials: 13 PDFs now (new: `Лабораториски вежби-практикум-20261206/LD2026_LabVezba_br6.pdf`, 3 p., shift registers
  74LS164 + CD4017, added 2026-12-07 17:14, not in the library and not in the 12-file SHA-256 baseline).
  All PDFs have a text layer (Word 2016 / PrimoPDF); none is scanned.
- `npm run typecheck` ✔ 0 errors; `npx vitest run` ✔ 252/252 (23 files, 2.9 s).
- Dev server `npx vite --port 5173`: HTTP 200. Baseline screenshots `$SCRATCH/shots/baseline/*.png`
  (`node $SCRATCH/shots/baseline.mjs http://localhost:5173/ <out>`): home 1440×900 and 360×640, oek-rc phasor,
  NI ELVIS / 830 board and 3D, empty 2D. No console errors.
- Located: favicon `public/favicon.svg` (32×32 rounded blue square `#0b5cad` + white waveform stroke path → suitable for
  SVG stroke animation); home `src/ui/Home.tsx` (course grid with „Покажи ми“ on the first screen); no URL routing
  (screen state in `src/ui/store.ts`); styles `src/ui/styles.css` (2533 lines, CSS variables); authoring
  `src/ui/tools/Authoring.tsx` (attachments shown in an iframe, no PDF parsing; numbered-line splitter for pasted text);
  schema `src/lessons/schema.ts` (`feit-vlab.exercise` v1); import/export `src/storage/exerciseFile.ts`;
  storage `src/storage/db.ts` (IndexedDB v1: projects, exercises, attachments, settings); guide `src/ui/lessons/
  LessonPanel.tsx` + `src/lessons/{session,checks,actions}.ts` + lesson worker; 3D `src/ui/bench/Bench3D.tsx`;
  boards/pin maps `src/bench/boards.ts`, `src/bench/benchdoc.ts`; phasor solver `src/sim/phasor.ts`, renderer
  `PhasorDiagram` in `src/ui/Results.tsx`, schematic value tags in `src/ui/schematic/Schematic.tsx`.
- Existing failures affecting this work (observed, not yet fixed):
  1. Phasor: the schematic value tags print **peak** magnitudes (`1.00 V∠0.0°`, `707 mV∠-45.0°`) while the phasor
     table in its default RMS mode prints `707.1 mV`, `500.0 mV` for the same nodes — no peak/RMS label on the tags.
  2. Phasor diagram arrowheads borrow the schematic's current marker `#arrowI` (magenta, defined in another SVG) instead
     of the vector colour; the `IN` label collides with the `Re` axis label; differential probes (`probe.ref`) are
     ignored by the diagram and table (node-to-ground phasor shown).
- Dependencies added (exact pins): `pdfjs-dist@6.5.438` (text layer + page rendering), `tesseract.js@7.0.0`,
  `tesseract.js-core@7.0.0`, `@tesseract.js-data/mkd@1.0.0`, `@tesseract.js-data/eng@1.0.0` (local OCR).
  OCR probe (Node, `$SCRATCH/ocr/ocr.cjs`, LV6 p.1 at 200 dpi, mkd+eng best_int): 1.7 s, confidence 79; Cyrillic text
  good, subscripted values garbled (`R,=3Kk3`, `КЕ Т000`, `100pF`) → such fields must be flagged for review.

### Phase 1 — PDF → exercise core (2026-12-08 14:00–14:40) — done, unit-tested on the real handouts
- New `src/handout/`: `pdf.ts` (pdf.js text layer, limits 40 MiB / 60 pages, Macedonian error codes for empty /
  not-PDF / encrypted / damaged / unreadable / too many pages / cancelled / no text; abort = cancel), `text.ts` (line
  assembly by baseline, subscripts glued, Symbol-font repairs `220W`→`220Ω` recorded as notes, PUA bullets),
  `analyze.ts` (course/lab/title, environment with evidence, ICs → catalog, values, generator settings, truth tables,
  Boolean expressions with allowed ICs, measured/computed quantities with formulas, tasks with page/rect sources),
  `spec.ts` (reviewable fields: value + status ok/review/missing/confirmed/edited + reason + source page),
  `formula.ts` (safe evaluator), `build/{synth,ld,e1,common}.ts` (NI ELVIS logic lab: placement, supply, DIO,
  logic-table checks, record tables, generator/scope; E1 BJT bias + CE amplifier on the 830 board),
  `build.ts` (missing-field explanations, stable id `pdf-<subj>-<n>-<hash>`, `origin`, validation),
  `calibrate.ts` (expected DMM/scope readings and computed answers taken from the simulator running each “Покажи ми”).
- Schema: `PageRef`/`Step.refs` (page + normalized rect + quote), `Exercise.origin`, `SourceRef.attachment`.
- `src/lessons/selftest.ts` shared by the lesson worker (`selftest`, new `calibrate` op) and the unit tests.
- IndexedDB v2: `drafts` store (PDF blob + extracted text + reviewed spec); `onversionchange` closes old tabs' handle.
- Results (`npx vitest run tests/unit/handout-build.test.ts`): LD-1 → 24-step NI ELVIS lesson, every demo passes its
  check (gate table with/without LED load, NAND-only `(A'·B')'`, `(A+B)·C` from CD4071+CD4069 with DIO logic table,
  square/triangle through a NAND on AI0/AI1); LV6 → DMM VCC/VC/VE/VB = 12 / 8.055 / 0.395 / 1.068 V, computed
  VCE…β answered from the handout formulas (VBE typo flagged and corrected); LV7 → Av = −9.34 (19.4 dB).
  Full unit suite: 254 passed, 2 skipped (dump/peek helpers).

### Phase 2 — dashboard, local PDF pipeline in the browser, review, guide sources (2026-12-08 14:40–15:10)
- Local assets: a Vite plugin (`vite.config.ts`, `VENDOR`) serves/emits pdf.js standard fonts, CMaps and wasm under
  `vendor/pdfjs/`, the tesseract worker + LSTM cores (SIMD and plain) under `vendor/ocr/core/` and `mkd`/`eng`
  `best_int` traineddata under `vendor/ocr/lang/`; the production CSP (`script-src 'self'`, `connect-src 'self'`) is
  unchanged. `src/handout/browser.ts` (lazy pdf.js), `ocr.ts` (lazy tesseract, cancel = terminate), `importer.ts`
  (size/page limits, page range, OCR only for pages without text, OCR fields flagged “провери” with confidence).
- Dashboard `src/ui/Home.tsx`: `Brand` (favicon mark drawn once per browser session, `sessionStorage vl.brand-intro`,
  reduced motion → complete), PDF import first (`PdfImport.tsx`: picker + drop zone, stages, progress, cancel, retry
  only for retryable errors, lab choice for multi-lab files), resume last attempt, new workspace (2D / NI ELVIS /
  classic / split), recent projects and drafts, JSON import, tools. Built-in labs moved to `#/library` (`Labs.tsx`).
  Hash routes (`src/ui/route.ts`): `#/library`, `#/draft/<id>`, `#/tools/<tool>`, direct `#/project/<id>`,
  `#/lab/<id>` (open without the dashboard; unknown id → message + dashboard).
- Review `src/ui/import/Review.tsx`: every field with status chip, source page preview with highlighted rectangle,
  confirm/edit, saved on every change (in order), JSON export with the PDF, “Отвори вежба” calibrates in the lesson
  worker and runs the self-test before storing; missing fields listed with jump links.
- Guide: `SourceRefs.tsx` chips „стр. N“ open the handout page in a dialog; „Зошто?“ in failed-check feedback now
  uses only diagnosis findings about the failing part/net (no “board off” before the power step).
- LD builder: the VPS step rejects SUPPLY+ and GROUND on the same rail (`notConn`), found by J13.
- Fixtures `tests/fixtures/handouts/` (made by `tests/fixtures/make-handouts.mjs`): LD variant, E1 variant, scanned
  E1 (image only), not-a-PDF, empty, damaged, encrypted.
- E2E (fresh production build): J12 dashboard 4/4 ✓, J14 E1 PDF labs 3/3 ✓ (LV6 DMM 12 / 8.055 / 0.395 / 1.069 V;
  variant 15 / 10.56 / 0.668 / 1.324 V; scanned → OCR, cancel, retry, R1 = 47k flagged for review), J13 LD-1 PDF →
  lab: fixed two test errors and one real defect (draft autosave debounce lost the last edit on reload → each commit
  saved immediately); rerun pending at the time of writing (see Phase 3 entry).

### Phase 3 — phasors (2026-12-08 15:10–16:30) — done
- `src/ui/phasorGeom.ts` (pure geometry, unit-tested) + `PhasorDiagram` in `src/ui/Results.tsx` rewritten:
  sine reference (0° = sin ωt), angles wrapped to (−180°, 180°], −0 → 0; screen y = −Im; one scale for all voltages
  and one for all currents (1/2/2.5/5/10 steps, legend `data-testid="phasor-scale"` with the circle values), equal
  axes (square viewBox, `preserveAspectRatio` default); each diagram owns its arrowheads (`useId`); probes first
  (differential probe `V(at) − V(ref)`), then labelled nets; currents dashed; zero vector → dot + “= 0”; labels placed
  longest arrow first, clear of the axis captions, other labels and arrow shafts; the drawing grows to contain them.
- Peak/RMS stated everywhere: schematic tags `707 mV RMS∠0.0°` / `1.00 V врв.∠0.0°`; table and legend say which.
- Tests: `tests/unit/phasor-geom.test.ts` 11/11 (wrapping, quadrants, reversed polarity +180°, zero vector, label
  placement, resistive divider in phase and RC at fc = 0.707∠−45° from the real solver);
  `tests/e2e/j15-phasor-diagram.spec.ts` ✓ (on-screen direction and length vs table and scale, equal axes, no label
  overlap or cut-off, RMS/peak tags, Bode f(−3 dB) = 1 kHz, 360 × 640).
- J13 rerun ✓ after the LD builder fix (SUPPLY+/GND short rejected, reversed chip supply rejected, correction).

### Phase 4 — visual system (2026-12-08 16:30–18:00) — done
- Navy/graphite workbench shell (toolbar), shared tokens; `--ok` darkened to `#17703a` (4.44 → AA); checkboxes and
  swatches ≥ 24 px (44 px on coarse pointers); narrow grids `minmax(0, 1fr)` (the phone review page no longer shifts).
- `tests/e2e/j16-visual-system.spec.ts` (new) measures, at 1440×900, 1024×768 and 360×640 (reduced motion): WCAG AA
  contrast of every text against its composited background, page overflow, sideways scroll containers, target size
  ≥ 24 px, focus ring ≥ 3:1, no running animation — on dashboard, library, PDF review, lesson, 2D, NI 3D, NI board.
  Last two findings fixed in Phase 5: the 3D mouse hint was cut off (now wraps; above the panel buttons when the view
  is narrow, container query on `.canvas-wrap`) and the scope card was wider than the tablet panel (canvas scales with
  its 5:4 proportions, drawn at 400 × 320). Result: 0 issues on all 21 screen/size pairs.

### Phase 5 — 3D bench (2026-12-08 18:00–19:50) — done
- `src/ui/bench/models3d.ts` (new): wood table, contact shadows (no shadow maps), PMREM room environment, NI ELVIS II+
  enclosure + deck + bay, breadboard as an 8.5 mm block with a texture drawn from the board definition (recessed
  sockets, bus stripes, labels), Arduino Uno R3 (PCB with silkscreen pin names, female headers whose tops are the pin
  endpoints, USB-B, DC jack, DIP ATmega), Raspberry Pi Pico standing in its holes (castellated pads, RP2040, USB,
  BOOTSEL), BNCs, lathe resistor bodies, tinned wire ends, a graphite terminal strip under the classic bench's jacks.
  Every socket is placed from the same board/module coordinates as the flat view.
- Picking is height-aware: the endpoint nearest the pointer ray at its own height (board socket, deck terminal, Uno
  header top). Drawing, overlay rings and picking share one `endpointY`.
- Defects found and fixed while verifying: (1) the 830 board's own holes are `M:<col><row>` and were taken for module
  pins (`M:<module>:<pin>`) → drawn and picked 3.1 mm too high; J17 caught it (picks `M:a21` for `M:a20` with the bug
  put back, negative control run); `holeExists` had the same prefix test. (2) React duplicate-key warning in the
  placement ghost when the pointer stays on the hole just picked (J9) → the hole is shown once, as rejected.
- Tests: J9 ✓ (NI: hover/click at camera-projected targets, wire apex, reopen, DMM); `tests/e2e/j17-modules-3d.spec.ts`
  (new) ✓: on the 830 board and on NI ELVIS, Uno sockets (both headers), holes beside the Pico, rails and terminals
  hovered in the oblique and top views at targets computed from the reported camera; wires drawn in 3D keep their
  endpoints (flat view, after reopening); Uno 5V → row 20 reads 5.000 V, Pico 3V3(OUT)/VBUS in h34/h30 → 3.300 V /
  5.000 V.
- Before/after with the same camera (old build from `git archive HEAD` on port 5174 framed each scene; the new build
  was given exactly that camera via `window` event `feit:camera`; position, target, fov, surface and canvas size
  identical): `docs/evidence/3d/{ni-empty,ni-divider-uno,bb830-empty,bb830-uno-pico}.jpg`.

### Phase 6 — release checks, commit, push (2026-12-08 19:45–)
- `npm run typecheck` ✔; `npm test` ✔ 270 passed, 2 skipped (27 files); `npm run build` ✔; `npm run coverage:check`
  ✔; `npm run materials:selftest` 7/7; `npm run materials:verify`: 12/12 identical + 1 added by the owner (LD ЛВ6,
  2026-12-07 16:55), nothing written to `materijali/`.
- Full `npm run e2e` (53 tests, fresh production build on port 4173) started 19:50: J1–J5, J7–J11 (ld-1, ld-2 so far)
  ✓; J6 ✘ at a one-shot read of the meter symbol right after the check passed (4.762 V shown, 5.000 V a moment
  later: the check simulates on its own, the automatic recalculation arrives after it; the same test at HEAD).
  Fixed in the test: both meter reads poll until the drawn value settles.
- Version 0.2.0. Committed on `release/0.2.0` (`443a38d`), fast-forwarded `main`, pushed (Vercel deploys `main`)
  while the full run continued, at the owner's request.
- Full run finished: **52 passed, 1 failed (J6, the test race above), 18.6 min**. J6 with the fix on a fresh
  production build: `npx playwright test tests/e2e/j06-mep-uncertainty.spec.ts --repeat-each=3` → 3/3 ✓.
  So 53/53 J1–J17 pass (J12 4, J13 1, J14 3, J15 1, J16 3, J17 1 new).
- Live: https://feit-virtual-lab.vercel.app served the new build ~30 s after the push; its `index.html` is
  byte-identical to the tested `dist/index.html`. Smoke test of the live site (`$SCRATCH/deploy/smoke.spec.ts`,
  `DEPLOY_URL`): dashboard „Virtual Lab“ with CSP, synthetic LD handout read in the browser to the review page,
  built-in lab, NI ELVIS 3D; 0 console errors, 0 requests off the origin, 0 POST/PUT → ✓.

### NEXT at that time
Released 0.3.0. Possible next work, in order of value:
1. Done in 0.3.0 (LD ЛВ6 lab and guided PDF import).
2. Rerun everything: `npm run typecheck && npm test && npm run build && npm run e2e` (no server on 4173).

## Session 2026-12-26 — full audit and stabilisation (0.4.1, published)

The owner asked for an audit without publishing: a push to `main` deploys, so the work stays on the local branch.
Baseline before any change (HEAD `ed88d4d`): typecheck 0 errors, 317 unit tests, build ok, 0 npm vulnerabilities, materials 14/14.

### A. Simulation core — done
Found by checking Kirchhoff's current law on the *reported* currents for every catalog part, then by hand calculation:
- 78xx regulator drew its load current from ground instead of from its input; it had no AC model.
- Supply-pin currents of 74xx/CD4xxx and of the NE555 were incomplete (bleed, overlap, divider, CTRL pin); the 555 also mixed
  the old solution with the new output state for one sample.
- AC and phasor analysis took the bias point at t = 0, so the phase of a sine source moved it. Now: the DC offset (also for DC).
- Newton iteration stopped at 0.1 % of the node voltage (5 mV), which is > 1 % in a junction current: now `nrReltol` 1e-6.
- An isolated ground domain or a floating source loop never converged; a domain called “REF” was merged with the main ground.
- Initial voltage/current of C and L had no effect; “30%” duty and “500m” rails were misread by the digital engine.
- 74LS192 down-count from 10…15; CD4017B clock gating with INH; comparator without supply in AC.
- Diagnosis: shorted VPS, LED overcurrent, IC supply too low/too high were computed but never shown.
Tests: `tests/unit/kcl.test.ts` (all parts), `tests/unit/sim-regressions.test.ts` — 54 of them fail on the old code.

### B. Data integrity and sign-in — done (`10af758`)
- Two tabs on one project: the later save overwrote the newer one. Saves now compare revision and write in one transaction
  (`SaveConflict`); the user can keep both. Late lesson results of a project that is no longer open are dropped.
- Settings of project files are validated field by field; IndexedDB is reopened after a failed open or a forced close.
- Sign-in: attempts are counted before the password is checked (a burst passed the limit); the public list is exact; malformed
  addresses and control characters in `next` are refused. Tests: `persistence-races.test.ts` (7 of 9 fail on the old code), `auth.test.ts`.

### C. Interface robustness — done (`6eb8aa1`, `d38d6f6`, `f4b3e2c`, `4547fdc`)
- Error screen instead of a blank page, sign-out confirmed by the server, WebGL contexts released, true reason of a failed save.
- Live bench: at most 50 periods per run (LD-7 at 100 ms/div 20 s and a failure → 3.2 s), scope trigger and AC coupling, digital
  reader follows the replay. LEDs of a matrix multiplexed at 900 Hz are drawn lit.
- Files cannot use built-in object names as part types or ids.

### D. Instruments and properties — done (`1bd9b0e`, `443d352`)
- Meters, scope and table average over whole periods (`waveStats`, `wholePeriods`); −3 dB relative to the pass band (`cutoffs`).
- A value typed for one part and left by clicking another part was written into the other part (J22).

### E. KillSlop polish (`8f44e19`)
Sign-in, dashboard, library, guide, settings dialog. NI ELVIS, boards, 3D models, instruments and the schematic are unchanged.

### F. PDF import, tools, authoring, bench views — done (`2fde15a`, `ca5eec1`, `d2961fc`)
- OCR could not be cancelled in the middle of a page; opened PDFs kept a worker each; edits made during a build were lost (J14d).
- Logic tools: 11 variables crashed the page, a long XOR froze it; Karnaugh cells work by keyboard. Uncertainty: a component that
  cannot be computed is reported (J23).
- Authoring: unsaved work kept, commas in lists, rows after a deletion, malformed checks, id already in use, failed writes (J24).
- The 3D 7-segment display follows the replay (LD-4), cancelled touches, potentiometer at 0 % (J25).

### G. Cleanup (`2d21346`)
Unused symbols, styles and `jsdom` removed; a DC sweep computes up to 2001 points, as its form accepts. Secret scan of the whole git
history: placeholders, test fixtures and the dummy hash only.

### H. Final comparison and walkthrough — done (`f1d1510`, `ea7709e`, `877fa29`, `1f53fbc`)
- All 14 sheets compared by text with the lessons (figures not compared one by one): LD-1 task 2 and LD-5 task 3 worded clearly.
- The style cleanup of G had removed the light palette of `.canvas-wrap, .plot` with the dead `.light-surface`; J16 caught it, restored.
- False alarms: the check before the solve asked each device whether it conducts *now*; `possibleDcEdges`/`canBeReferenced` ask whether
  it *can*. A current source into a diode was refused, LD-7 had 32 findings. `SIGNALS_JOINED` counts only signals that drive;
  `LEAD_ALONE` skips unused outputs and `optional` pins. `false-alarms.test.ts`: 20 of 30 fail on the old code.
- The 15 steps of the brief walked through in the private mode with a throw-away account: no console error, no outside request.

### Known, left as is
- FGEN of the NI ELVIS accepts up to 20 Vpp: no supplied source states the limit. Initial conditions (`ic`) of parts are not used on
  the bench. 
- A reopened 2D project waits for „Симулирај“ (automatic runs follow edits only); a reload opens the dashboard. Same as before the audit.

### I. Published without the sign-in — done (`9450e51`)
- At the author's request the sign-in is removed (middleware, `/api/auth`, login page, account in the header, their tests and
  `docs/AUTH.md`); revert that commit to bring it back. `/login` redirects to `/`; source maps are not built. Merged into `main`, live
  check passed. `AUTH_SECRET` and `AUTH_USERS` are still set in the Vercel project and are no longer read.

### J. 0.4.2 — solved labs on the dashboard, one language switch — done
- The solved LD-6 and LD-7 are pinned on the dashboard for every visitor (at the author's request; without the sign-in nothing marked
  the author's browser). `src/ui/owner.ts` and the `?kluc=` link are removed; `fvl.owner` in a browser is ignored.
- The MK/EN switch is removed from the bar above an open lab or circuit; the language is chosen in the settings on the dashboard.
- „Се вчитува…“ over the light bench area had a contrast of 2.17 : 1 while the 3D view loads (found by J16 on a phone); fixed.

### NEXT
1. Everything else as before (8 topics without sheets, G-04 pinouts, Firefox project).
