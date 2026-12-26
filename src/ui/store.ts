// Application state (zustand). The persisted project (circuit document, bench document, lesson progress) is the
// source of truth; selection, tools, panel sizes and simulation results are view state and never persisted in it.
import { create } from 'zustand';
import type { CircuitDoc, ParamValue, Rot } from '../circuit/doc';
import { newId } from '../circuit/doc';
import type { BenchDoc } from '../bench/benchdoc';
import { benchToCircuit } from '../bench/benchdoc';
import type { BoardId, ModuleId } from '../bench/boards';
import { newProject, Project, revOf } from '../storage/project';
import { SaveConflict, saveProject, setSetting, getSetting, listExercises } from '../storage/db';
import { clearJournal, journalIsNewer, readJournal, writeJournal } from '../storage/journal';
import type { AnalysisResult, RunKind } from '../sim/run';
import { suggestKind } from '../sim/run';
import { SimClient } from '../worker/client';
import { LessonClient } from '../worker/lessonClient';
import type { Exercise } from '../lessons/schema';
import { newProgress, startWork, completeStep, withSolvedAnswers, LessonMode, LessonProgress, StepResult } from '../lessons/session';
import type { Work } from '../lessons/actions';
import type { CheckOutcome } from '../lessons/checks';
import { emptySel, Selection, Clip } from './schematic/edit';
import { emptyBench } from '../bench/benchdoc';
import { getLocale, Locale, setLocale as setLoc, t } from '../i18n/i18n';
import { validateExercise } from '../lessons/schema';

export type View = '2d' | 'board' | '3d';
export type Screen = 'home' | 'work' | 'authoring' | 'logic' | 'uncertainty' | 'intro' | 'library' | 'review';

export type Tool2D =
  | { kind: 'select' }
  | { kind: 'wire' }
  | { kind: 'place'; type: string; rot: Rot; flip: boolean; params?: Record<string, ParamValue> }
  | { kind: 'label' }
  | { kind: 'probe' }
  | { kind: 'junction' };

export type BenchTool =
  | { kind: 'select' }
  | { kind: 'wire'; color: string; from?: string }
  | { kind: 'place'; type: string; params?: Record<string, ParamValue>; holes: string[] }
  | { kind: 'module'; module: ModuleId }
  | { kind: 'move-end'; wire: string; end: 'a' | 'b' };

export interface BenchSel {
  part?: string;
  wire?: string;
  hole?: string;
}

export type RunStatus = 'idle' | 'running' | 'done' | 'error' | 'timeout' | 'cancelled';

export interface RunState {
  status: RunStatus;
  result: AnalysisResult | null;
  /** previous successful result (for comparisons) */
  previous: AnalysisResult | null;
  target: '2d' | 'bench';
  kind: RunKind;
  /** revision of the document that was simulated */
  revision: number;
  error?: string;
  /** browser message of a crashed worker (kept for the diagnosis; never shown as the status) */
  crash?: string;
  startedAt?: number;
  /** id + revision of the last finished run (for “ran” lesson checks) */
  last?: { kind: RunKind; docId: string; revision: number } | null;
}

export interface LessonUI {
  ex: Exercise;
  progress: LessonProgress;
  /** step shown in the panel (may differ from progress.step in review) */
  view: number;
  last: StepResult | null;
  busy: null | 'evaluate' | 'demo' | 'record' | 'reference';
  /** work before the last demonstration (undo of “Покажи ми”) */
  demoUndo: Work | null;
  note: CheckOutcome | null;
  error: string | null;
  reference: Work[] | null;
  showRef: boolean;
}

interface Snap {
  doc: CircuitDoc;
  bench: BenchDoc | null;
  lesson?: LessonProgress;
}

export interface State {
  locale: Locale;
  screen: Screen;
  /** draft shown on the review screen (PDF → exercise) */
  draftId: string | null;
  /** course filter of the lab library (set when an imported lab is shown) */
  libSubject: string;
  /** a direct link to a project or lab is being opened (nothing else is shown meanwhile) */
  routing: boolean;
  project: Project | null;
  saveState: 'idle' | 'dirty' | 'saving' | 'saved' | 'error';
  saveError?: string;
  /** the open project was also changed in another tab: this tab goes on in a copy (shown next to the save state) */
  saveNote?: string;
  /** projects whose last changes were recovered from the crash journal at start-up (shown on the home screen) */
  recovered: Array<{ id: string; title: string }>;
  /** journal entries that could not be applied at start-up (storage unavailable); they are retried at the next start */
  recoveryKept: number;
  past: Snap[];
  future: Snap[];
  view: View;
  tool: Tool2D;
  benchTool: BenchTool;
  sel: Selection;
  benchSel: BenchSel;
  hoverNet: string | null;
  run: RunState;
  autoRun: boolean;
  lesson: LessonUI | null;
  custom: Exercise[];
  overlays: boolean;
  reducedMotion: boolean;
  connOverlay: boolean;
  cursorT: number | null;
  /** time in the current bench result shown by the views while a slow circuit (clock ≤ 20 Hz) is replayed in real
   *  time; null when the views show the window average */
  playT: number | null;
  /** the signed-in account (from /api/auth/session); null where the site runs without accounts (development, tests) */
  auth: { user: string; role: string } | null;
  panels: { left: boolean; right: boolean; bottom: boolean; rightW: number; bottomH: number; leftW: number };
  rightTab: 'props' | 'guide' | 'instr';
  bottomTab: 'plots' | 'meas' | 'diag' | 'truth' | 'instr';
  mobileTab: 'canvas' | 'right' | 'bottom' | 'left';
  announce: string;
  clipboard: Clip | null;
  webglFailed: boolean;
  // actions
  setLocale(l: Locale): void;
  go(s: Screen): void;
  openDraft(id: string): void;
  newProject(kind: '2d' | 'bench', board?: BoardId): void;
  openProject(p: Project): void;
  closeProject(): void;
  rename(title: string): void;
  /** write the project to local storage now (autosave also runs 0.7 s after every edit) */
  saveNow(): Promise<void>;
  editDoc(fn: (d: CircuitDoc) => CircuitDoc): void;
  editBench(fn: (b: BenchDoc) => BenchDoc | null): void;
  undo(): void;
  redo(): void;
  setView(v: View): void;
  setTool(t: Tool2D): void;
  setBenchTool(t: BenchTool): void;
  setSel(s: Selection): void;
  setBenchSel(s: BenchSel): void;
  setHoverNet(n: string | null): void;
  runNow(kind?: RunKind): void;
  cancelRun(): void;
  /** write the open project to the crash journal now (synchronous; also done on every marked edit) */
  journalNow(): void;
  setAutoRun(b: boolean): void;
  setCursorT(t: number | null): void;
  set<K extends keyof State>(k: K, v: State[K]): void;
  say(msg: string): void;
  // lessons
  loadCustom(): Promise<void>;
  startLesson(ex: Exercise, mode: LessonMode, resume?: Project): void;
  setLessonMode(m: LessonMode): void;
  gotoStep(i: number): void;
  restartLesson(): void;
  /** “Следен чекор”: a step not done yet is performed (Покажи ми) and checked, then the next one opens; never blocked */
  nextStep(): Promise<void>;
  checkStep(silent?: boolean): Promise<void>;
  demo(): Promise<void>;
  undoDemo(): void;
  recordTable(table: string): Promise<void>;
  setAnswer(qid: string, value: string): void;
  revealHint(): void;
  loadReference(): Promise<void>;
}

/** an address part as text; a malformed one (`%` alone) is taken as it is instead of stopping the program */
const decoded = (x: string): string => {
  try {
    return decodeURIComponent(x);
  } catch {
    return x;
  }
};
/** the screen named by the address at start-up (see route.ts): shown from the first frame */
const BOOT: { screen: Screen; draftId: string | null; routing: boolean } = (() => {
  const h = typeof location !== 'undefined' ? location.hash : '';
  const m = /^#\/(library|draft|tools|project|lab)(?:\/([^/]+))?/.exec(h);
  if (!m) return { screen: 'home', draftId: null, routing: false };
  if (m[1] === 'library') return { screen: 'library', draftId: null, routing: false };
  if (m[1] === 'draft' && m[2]) return { screen: 'review', draftId: decoded(m[2]), routing: false };
  if (m[1] === 'tools' && ['authoring', 'logic', 'uncertainty', 'intro'].includes(m[2] ?? '')) return { screen: m[2] as Screen, draftId: null, routing: false };
  if ((m[1] === 'project' || m[1] === 'lab') && m[2]) return { screen: 'home', draftId: null, routing: true };
  return { screen: 'home', draftId: null, routing: false };
})();

export const sim = new SimClient();
export const lessonWorker = new LessonClient();

const MAX_UNDO = 200;
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

const STRUCTURAL = new Set(['place', 'connect', 'power', 'set']);

let autoTimer: ReturnType<typeof setTimeout> | null = null;
/**
 * Identifies the run whose outcome may still change the displayed state. Every start, cancel and project switch
 * takes a new token, so the late outcome of a cancelled, replaced or closed run is dropped (the worker client also
 * terminates a cancelled worker and ignores its stale messages).
 */
let runToken = 0;
const stopRuns = () => {
  runToken++;
  sim.cancel();
};
let checkTimer: ReturnType<typeof setTimeout> | null = null;
/** number of the newest step check: a background re-check whose result arrives after a newer check is dropped */
let checkSeq = 0;
const stopCheckTimer = () => {
  if (checkTimer) clearTimeout(checkTimer);
  checkTimer = null;
};
/** the edits a step check looked at (schematic and bench revisions) */
const editRev = (p: Project | null) => (p ? `${p.doc.revision}/${p.bench?.revision ?? '-'}` : '');
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function snapOf(p: Project, lesson?: LessonProgress): Snap {
  return { doc: p.doc, bench: p.bench, lesson };
}

/** the live bench shows at most this many periods of the fastest source (the scope screen is 400 px wide) */
const LIVE_PERIODS = 50;

/** the document to simulate for the current view */
export function requestFor(p: Project, view: View, kind?: RunKind): { target: '2d' | 'bench'; kind: RunKind; doc: CircuitDoc; revision: number; window?: number; maxPeriods?: number } {
  if (p.bench && view !== '2d') {
    const conv = benchToCircuit(p.bench);
    const tdiv = p.bench.instruments.scope.tdiv;
    // a slow clock (≤ 20 Hz, e.g. a counter at 3–5 Hz) is simulated over 18 of its periods (at most 12 s), so the
    // views can replay it in real time: LEDs and displays change as on the real bench
    const fg = p.bench.instruments.fgen;
    const slow = fg.on && fg.freq > 0 && fg.freq <= 20 ? Math.min(12, 18 / fg.freq) : 0;
    return { target: 'bench', kind: 'bench', doc: conv.doc, revision: p.bench.revision, window: Math.min(12, Math.max(1e-6, 10 * tdiv, slow)), maxPeriods: LIVE_PERIODS };
  }
  const k = kind ?? (p.doc.analysis.kind === 'bench' ? suggestKind(p.doc) : p.doc.analysis.kind);
  return { target: '2d', kind: k, doc: p.doc, revision: p.doc.revision };
}

/** highest save revision known to be in IndexedDB, per project id: committed by this tab or read when it was opened */
const committed = new Map<string, number>();
/** this tab's session, stamped on its revisions (`Project.by`) */
const TAB_ID = newId('tab');

export const useStore = create<State>((set, get) => {
  /** the open project as it is stored: the lesson progress folded in, stamped now */
  const forSave = (): Project | null => {
    const p = get().project;
    if (!p) return null;
    const lesson = get().lesson;
    return { ...p, lesson: lesson ? lesson.progress : p.lesson, updatedAt: new Date().toISOString() };
  };

  const markDirty = () => {
    const p = get().project;
    if (!p) return;
    // every change marked for saving gets the next save revision and is journaled synchronously: a reload, a closed
    // tab or a crash before the autosave below commits loses nothing (main.tsx folds the journal back at start-up)
    set({ project: { ...p, rev: revOf(p) + 1, by: TAB_ID }, saveState: 'dirty' });
    const snap = forSave();
    if (snap) writeJournal(snap);
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => void persist(), 700);
  };

  const persist = async () => {
    saveTimer = null;
    const toSave = forSave();
    if (!toSave) return;
    const rev = revOf(toSave);
    set({ saveState: 'saving' });
    try {
      await saveProject(toSave, committed.get(toSave.id));
      committed.set(toSave.id, Math.max(committed.get(toSave.id) ?? -1, rev));
      // only this revision (or older) is now durable: an entry for an edit made during the save stays
      clearJournal(toSave.id, rev);
      const cur = get().project;
      if (cur?.id === toSave.id) set({ saveState: revOf(cur) <= rev ? 'saved' : get().saveState === 'saving' ? 'saving' : 'dirty', saveError: undefined });
    } catch (e) {
      if (e instanceof SaveConflict) return void (await saveAsCopy(toSave));
      const cur = get().project;
      // the failure of an older save after a newer one committed changes nothing
      if (cur?.id === toSave.id && (committed.get(toSave.id) ?? -1) < revOf(cur)) set({ saveState: 'error', saveError: e instanceof Error ? e.message : String(e) });
    }
  };

  /** another tab saved newer work under the same project: keep both, and continue here in a copy */
  const saveAsCopy = async (mine: Project) => {
    const id = newId('prj');
    const copy = (p: Project): Project => ({ ...p, id, title: `${p.title} (${get().locale === 'mk' ? 'копија' : 'copy'})`.slice(0, 120) });
    clearJournal(mine.id, revOf(mine));
    const cur = get().project;
    if (cur?.id === mine.id) {
      set({ project: copy(cur), saveNote: t('savedAsCopy') });
      get().say(t('savedAsCopy'));
      markDirty();
      await get().saveNow();
    } else
      await saveProject(copy(mine)).catch(() => {
        writeJournal(copy(mine)); // stored at the next start
      });
  };

  const afterEdit = () => {
    markDirty();
    const s = get();
    // live simulation: the bench is always live; 2D re-runs cheap analyses when auto is on
    const p = s.project;
    if (p) {
      const live = (p.bench && s.view !== '2d') || (s.autoRun && ['op', 'digital'].includes(requestFor(p, s.view).kind));
      if (live) {
        if (autoTimer) clearTimeout(autoTimer);
        autoTimer = setTimeout(() => get().runNow(), 250);
      }
    }
    // practice mode: wiring steps are re-checked automatically
    const L = s.lesson;
    if (L && L.progress.mode === 'practice' && L.view === L.progress.step) {
      const st = L.ex.steps[L.view];
      if (st?.check && STRUCTURAL.has(st.kind)) {
        stopCheckTimer();
        checkTimer = setTimeout(() => {
          checkTimer = null;
          void get().checkStep(true);
        }, 650);
      }
    }
  };

  const pushUndo = () => {
    const s = get();
    if (!s.project) return;
    const past = [...s.past, snapOf(s.project, s.lesson?.progress)];
    if (past.length > MAX_UNDO) past.shift();
    set({ past, future: [] });
  };

  const workOf = (): Work | null => {
    const p = get().project;
    return p ? { doc: p.doc, bench: p.bench } : null;
  };

  return {
    locale: getLocale(),
    screen: BOOT.screen,
    draftId: BOOT.draftId,
    libSubject: '',
    routing: BOOT.routing,
    project: null,
    saveState: 'idle',
    recovered: [],
    recoveryKept: 0,
    past: [],
    future: [],
    view: '2d',
    tool: { kind: 'select' },
    benchTool: { kind: 'select' },
    sel: emptySel(),
    benchSel: {},
    hoverNet: null,
    run: { status: 'idle', result: null, previous: null, target: '2d', kind: 'op', revision: -1, last: null },
    autoRun: true,
    lesson: null,
    custom: [],
    overlays: true,
    reducedMotion: typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches,
    connOverlay: true,
    cursorT: null,
    panels: { left: true, right: true, bottom: true, rightW: 380, bottomH: 260, leftW: 240 },
    rightTab: 'props',
    bottomTab: 'plots',
    mobileTab: 'canvas',
    playT: null,
    auth: null,
    announce: '',
    clipboard: null,
    webglFailed: false,

    setLocale(l) {
      setLoc(l);
      set({ locale: l });
      void setSetting('locale', l).catch(() => undefined);
    },
    go(s) {
      if (get().screen === 'work' && s !== 'work' && get().project) {
        get().closeProject();
      }
      set({ screen: s });
    },
    openDraft(id) {
      if (get().screen === 'work' && get().project) get().closeProject();
      set({ screen: 'review', draftId: id });
    },
    set(k, v) {
      set({ [k]: v } as Partial<State>);
      if (k === 'reducedMotion' || k === 'overlays') void setSetting(String(k), v).catch(() => undefined);
    },
    say(msg) {
      set({ announce: msg });
    },

    newProject(kind, board = 'ni-elvis-2plus') {
      const p = newProject(kind === '2d' ? t('newSchematic') : t('newBench'), kind === '2d' ? '2d' : '3d');
      if (kind === 'bench') p.bench = emptyBench(board);
      get().openProject(p);
      set({ saveState: 'idle' }); // nothing stored until the first edit
    },
    openProject(opened) {
      // an earlier save of this project failed in this session and its journal copy is newer: continue from it
      const j = readJournal(opened.id);
      const fromJournal = !!j && journalIsNewer(j, opened);
      const p = fromJournal ? j! : opened;
      // a direct link can replace an open project: its last edits are saved first (read before the state changes)
      if (saveTimer) {
        clearTimeout(saveTimer);
        void persist();
      }
      stopRuns();
      stopCheckTimer();
      committed.set(opened.id, Math.max(committed.get(opened.id) ?? 0, revOf(opened)));
      set({
        project: p,
        screen: 'work',
        past: [],
        future: [],
        sel: emptySel(),
        benchSel: {},
        tool: { kind: 'select' },
        benchTool: { kind: 'select' },
        view: p.bench ? (get().webglFailed ? 'board' : p.view === '3d' ? '3d' : 'board') : '2d',
        run: { status: 'idle', result: null, previous: null, target: p.bench ? 'bench' : '2d', kind: 'op', revision: -1, last: null },
        lesson: null,
        cursorT: null,
        rightTab: 'props',
        bottomTab: p.bench ? 'instr' : 'plots',
        saveState: 'saved',
        saveError: undefined,
        saveNote: undefined,
      });
      if (p.lesson) {
        const ex = findExercise(p.lesson.exerciseId, get().custom);
        if (ex) get().startLesson(ex, p.lesson.mode, p);
      }
      if (fromJournal) {
        markDirty();
        get().say(t('recoveredOpen'));
      }
      if (p.bench) setTimeout(() => get().runNow(), 50);
    },
    closeProject() {
      if (saveTimer) {
        clearTimeout(saveTimer);
        void persist(); // reads the project synchronously, before it is cleared below
      }
      stopCheckTimer();
      stopRuns();
      set({ screen: 'home', project: null, lesson: null });
    },
    async saveNow() {
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = null;
      await persist();
    },
    journalNow() {
      const snap = forSave();
      if (snap) writeJournal(snap);
    },
    rename(title) {
      const p = get().project;
      if (!p) return;
      set({ project: { ...p, title: title.slice(0, 120) || p.title } });
      markDirty();
    },

    editDoc(fn) {
      const p = get().project;
      if (!p) return;
      const nd = fn(p.doc);
      if (nd === p.doc) return;
      pushUndo();
      set({ project: { ...p, doc: nd } });
      afterEdit();
    },
    editBench(fn) {
      const p = get().project;
      if (!p || !p.bench) return;
      const nb = fn(p.bench);
      if (!nb || nb === p.bench) return;
      pushUndo();
      set({ project: { ...p, bench: nb } });
      afterEdit();
    },
    undo() {
      const s = get();
      if (!s.project || !s.past.length) return;
      const prev = s.past[s.past.length - 1];
      const cur = snapOf(s.project, s.lesson?.progress);
      set({
        past: s.past.slice(0, -1),
        future: [...s.future, cur],
        project: { ...s.project, doc: { ...prev.doc, revision: s.project.doc.revision + 1 }, bench: prev.bench ? { ...prev.bench, revision: (s.project.bench?.revision ?? 0) + 1 } : null },
        sel: keepSel(s.sel, prev.doc),
        benchSel: {},
        lesson: s.lesson && prev.lesson ? { ...s.lesson, progress: prev.lesson } : s.lesson,
      });
      afterEdit();
      get().say(t('undo'));
    },
    redo() {
      const s = get();
      if (!s.project || !s.future.length) return;
      const nxt = s.future[s.future.length - 1];
      const cur = snapOf(s.project, s.lesson?.progress);
      set({
        future: s.future.slice(0, -1),
        past: [...s.past, cur],
        project: { ...s.project, doc: { ...nxt.doc, revision: s.project.doc.revision + 1 }, bench: nxt.bench ? { ...nxt.bench, revision: (s.project.bench?.revision ?? 0) + 1 } : null },
        sel: keepSel(s.sel, nxt.doc),
        benchSel: {},
        lesson: s.lesson && nxt.lesson ? { ...s.lesson, progress: nxt.lesson } : s.lesson,
      });
      afterEdit();
      get().say(t('redo'));
    },

    setView(v) {
      const p = get().project;
      if (!p) return;
      if (v !== '2d' && !p.bench) return;
      if (v === '2d' && p.bench) return;
      // a bench project stores '3d' or '2d' (= the flat board view): reopening restores the view the learner left
      const stored = v === '3d' ? '3d' : '2d';
      set({ view: v, project: { ...p, view: stored } });
      if (stored !== p.view) markDirty();
    },
    setTool(tool) {
      set({ tool });
    },
    setBenchTool(benchTool) {
      set({ benchTool });
    },
    setSel(sel) {
      set({ sel });
    },
    setBenchSel(benchSel) {
      set({ benchSel });
    },
    setHoverNet(hoverNet) {
      if (get().hoverNet !== hoverNet) set({ hoverNet });
    },

    runNow(kind) {
      const s = get();
      const p = s.project;
      if (!p) return;
      if (!p.bench && p.doc.parts.length === 0) {
        // nothing to simulate: no result is claimed for an empty circuit
        stopRuns();
        set({ run: { status: 'idle', result: null, previous: s.run.previous, target: '2d', kind: s.run.kind, revision: -1, last: s.run.last } });
        get().say(t('nothingToRun'));
        return;
      }
      const r = requestFor(p, s.view, kind);
      const startedAt = performance.now();
      const token = ++runToken;
      set({ run: { ...s.run, status: 'running', target: r.target, kind: r.kind, startedAt } });
      // a long in-flight live run is replaced by the newer edit
      if (sim.busy && s.run.startedAt && startedAt - s.run.startedAt > 400) sim.cancel();
      void sim.run({ kind: r.kind, doc: r.doc, window: r.window, maxPeriods: r.maxPeriods }, 30000).then((o) => {
        if (token !== runToken) return; // cancelled, replaced or closed meanwhile: not the current run
        const cur = get();
        if (o.status === 'superseded') return;
        if (o.status === 'done') {
          const res = o.result;
          const ok = res.ok;
          set({
            run: {
              status: ok ? 'done' : 'error',
              result: res,
              previous: cur.run.result && cur.run.result.ok ? cur.run.result : cur.run.previous,
              target: r.target,
              kind: r.kind,
              revision: r.revision,
              error: ok ? undefined : res.error,
              last: ok ? { kind: r.kind, docId: r.doc.id, revision: r.doc.revision } : cur.run.last,
            },
          });
          // announced without internal codes: the explanation is in “Дијагноза”
          get().say(ok ? `${t('resultOk')}: ${t(('an.' + r.kind) as 'an.op')}` : `${t('simFailed')}: ${t('failedSeeDiag')}`);
        } else if (o.status === 'timeout') {
          set({ run: { ...cur.run, status: 'timeout', error: t('timeout') } });
          get().say(t('timeout'));
        } else if (o.status === 'cancelled') set({ run: { ...cur.run, status: 'cancelled' } });
        else {
          // the worker crashed: no result of this revision exists
          set({ run: { ...cur.run, status: 'error', error: 'WORKER_CRASHED', crash: o.error } });
          get().say(t('simCrashed'));
        }
      });
    },
    cancelRun() {
      stopRuns();
      set({ run: { ...get().run, status: 'cancelled' } });
      get().say(t('cancelled'));
    },
    setAutoRun(b) {
      set({ autoRun: b });
    },
    setCursorT(cursorT) {
      set({ cursorT });
    },

    // ───────────── lessons ─────────────
    async loadCustom() {
      try {
        const list = await listExercises<Exercise>();
        set({ custom: list.filter((x) => validateExercise(x).ok) });
      } catch {
        set({ custom: [] });
      }
    },
    startLesson(ex, mode, resume) {
      let p = resume;
      if (!p) {
        const w = startWork(ex);
        p = newProject(ex.title.mk, ex.workspace === 'bench' ? '3d' : '2d');
        p.title = `${ex.number ? ex.number + ' — ' : ''}${ex.title.mk}`;
        p.doc = w.doc;
        p.bench = w.bench;
        p.lesson = newProgress(ex, mode);
        set({ project: p });
        get().openProject(p);
        return;
      }
      const progress = { ...newProgress(ex, mode), ...(p.lesson ?? {}), mode } as LessonProgress;
      progress.step = Math.max(0, Math.floor(progress.step)); // a value from a file
      set({
        lesson: { ex, progress, view: Math.min(progress.step, ex.steps.length - 1), last: null, busy: null, demoUndo: null, note: null, error: null, reference: null, showRef: false },
        rightTab: 'guide',
        mobileTab: 'right', // a phone opens a lab on its guide (with the bench above it)
      });
      markDirty();
    },
    setLessonMode(m) {
      const L = get().lesson;
      if (!L) return;
      set({ lesson: { ...L, progress: { ...L.progress, mode: m }, view: m === 'review' ? L.view : Math.min(L.progress.step, L.ex.steps.length - 1) } });
      markDirty();
      if (m === 'review' && !L.reference) void get().loadReference();
    },
    gotoStep(i) {
      // a re-check scheduled for the step being left is not wanted any more
      stopCheckTimer();
      const L = get().lesson;
      if (!L) return;
      const max = L.progress.mode === 'review' ? L.ex.steps.length - 1 : Math.min(L.progress.step, L.ex.steps.length - 1);
      const v = Math.max(0, Math.min(i, max));
      set({ lesson: { ...L, view: v, last: null, note: null, error: null } });
    },
    restartLesson() {
      // the same attempt, from the beginning: the board as the lab hands it out, no step done, no answers or records
      const L = get().lesson;
      const p = get().project;
      if (!L || !p || L.busy) return;
      stopCheckTimer();
      const w = startWork(L.ex);
      const fresh = {
        ...p,
        doc: { ...w.doc, revision: p.doc.revision + 1 },
        bench: w.bench ? { ...w.bench, revision: (p.bench?.revision ?? 0) + 1 } : null,
        lesson: newProgress(L.ex, L.progress.mode === 'free' ? 'demo' : L.progress.mode),
        rev: revOf(p) + 1,
      };
      get().openProject(fresh);
      markDirty();
      get().say(t('labRestarted'));
    },
    async nextStep() {
      const L = get().lesson;
      if (!L || L.busy) return;
      const i = L.view;
      const st = L.ex.steps[i];
      if (!st) return;
      // a step not done yet is performed (its demo, which checks it) or checked; a step that only reads passes its check
      if (L.progress.mode !== 'review' && !L.progress.done[st.id]) {
        if (st.demo?.length) await get().demo();
        else await get().checkStep();
      }
      const cur = get().lesson;
      if (!cur || cur.ex.id !== L.ex.id || i >= cur.ex.steps.length - 1) return;
      if (cur.progress.mode === 'review') return get().gotoStep(i + 1);
      stopCheckTimer();
      set({ lesson: { ...cur, view: i + 1, last: null, note: null, error: null, progress: { ...cur.progress, step: Math.max(cur.progress.step, i + 1) } } });
      markDirty();
    },
    async checkStep(silent = false) {
      // “Провери” replaces the background re-check scheduled by the last edit
      if (!silent) stopCheckTimer();
      // nothing is asked: the step's questions carry their solutions (see withSolvedAnswers)
      if (!silent) {
        const L0 = get().lesson;
        if (L0) {
          const p = withSolvedAnswers(L0.ex, L0.progress, L0.view);
          if (p !== L0.progress) set({ lesson: { ...L0, progress: p } });
        }
      }
      const L = get().lesson;
      const w = workOf();
      if (!L || !w) return;
      const step = L.ex.steps[L.view];
      if (!step) return;
      // The background re-check (silent) only looks at the wiring step being completed, never beside another check or
      // action. It does not mark the panel busy, so no button is disabled under the learner's pointer.
      if (silent && (L.busy || L.progress.mode !== 'practice' || L.view !== L.progress.step || !step.check || !STRUCTURAL.has(step.kind) || L.progress.done[step.id])) return;
      const seq = ++checkSeq;
      const pid = get().project?.id;
      const rev = editRev(get().project);
      if (!silent) set({ lesson: { ...L, busy: 'evaluate', error: null } });
      const res = await lessonWorker.call({ op: 'evaluate', ex: L.ex, progress: L.progress, work: w, idx: L.view, lastRun: get().run.last ?? null });
      const cur = get().lesson;
      if (!cur || cur.ex.id !== L.ex.id || get().project?.id !== pid) return;
      // a background result is stale once a newer check started or the learner moved on, edited or started an action
      if (silent && (seq !== checkSeq || cur.view !== L.view || cur.busy || editRev(get().project) !== rev)) return;
      if (!res.ok || res.op !== 'evaluate') {
        if (!silent) set({ lesson: { ...cur, busy: null, error: res.ok ? 'unexpected' : res.error } });
        return;
      }
      const r = res.result;
      let progress = cur.progress;
      if (r.ok) {
        // The result belongs to the step that was checked (L.view), also when the learner opened another step
        // meanwhile. An accepted step always moves the frontier past it, which also frees a lesson whose frontier
        // stayed on a step that was already done.
        if (!progress.done[step.id]) progress = completeStep(cur.ex, { ...progress, step: L.view }, r);
        progress = { ...progress, step: Math.max(cur.progress.step, L.view + 1) };
      } else if (!silent) progress = completeStep(cur.ex, { ...progress, step: progress.step }, r);
      // quiet re-check of an untouched step: keep the panel calm
      if (silent && !r.ok && !cur.last) return;
      // the result card is shown only on the step it belongs to
      set({ lesson: { ...cur, busy: null, last: cur.view === L.view ? r : cur.last, progress: { ...progress, roles: { ...progress.roles, ...r.binding } } } });
      markDirty();
      get().say(r.ok ? t('stepDone') : t('stepFailed'));
    },
    async demo() {
      const L = get().lesson;
      const w = workOf();
      const p = get().project;
      if (!L || !w || !p) return;
      set({ lesson: { ...L, busy: 'demo', error: null } });
      const res = await lessonWorker.call({ op: 'demo', ex: L.ex, progress: { ...L.progress, step: L.view }, work: w, idx: L.view });
      const cur = get().lesson;
      const pr = get().project;
      if (!cur || !pr || pr.id !== p.id) return; // closed or replaced meanwhile: the result belongs to the other project
      if (!res.ok || res.op !== 'demo') {
        set({ lesson: { ...cur, busy: null, error: res.ok ? 'unexpected' : res.error } });
        return;
      }
      if (editRev(pr) !== editRev(p)) return get().demo(); // edited meanwhile: performed again on the current work
      pushUndo();
      const keepStep = cur.progress.step;
      set({
        project: { ...pr, doc: res.work.doc, bench: res.work.bench },
        lesson: { ...cur, busy: null, demoUndo: w, progress: { ...res.progress, step: keepStep, mode: cur.progress.mode } },
      });
      afterEdit();
      await get().checkStep();
    },
    undoDemo() {
      const L = get().lesson;
      const p = get().project;
      if (!L || !p || !L.demoUndo) return;
      pushUndo();
      set({
        project: { ...p, doc: { ...L.demoUndo.doc, revision: p.doc.revision + 1 }, bench: L.demoUndo.bench ? { ...L.demoUndo.bench, revision: (p.bench?.revision ?? 0) + 1 } : null },
        lesson: { ...L, demoUndo: null, last: null },
      });
      afterEdit();
    },
    async recordTable(table) {
      const L = get().lesson;
      const w = workOf();
      const pid = get().project?.id;
      if (!L || !w) return;
      set({ lesson: { ...L, busy: 'record', error: null, note: null } });
      const res = await lessonWorker.call({ op: 'record', ex: L.ex, progress: L.progress, work: w, table });
      const cur = get().lesson;
      if (!cur || get().project?.id !== pid) return;
      if (!res.ok || res.op !== 'record') {
        set({ lesson: { ...cur, busy: null, error: res.ok ? 'unexpected' : res.error } });
        return;
      }
      set({ lesson: { ...cur, busy: null, progress: { ...res.progress, step: cur.progress.step, mode: cur.progress.mode }, note: res.outcome } });
      markDirty();
      get().say(res.outcome.detail[get().locale]);
    },
    setAnswer(qid, value) {
      const L = get().lesson;
      if (!L) return;
      set({ lesson: { ...L, progress: { ...L.progress, answers: { ...L.progress.answers, [qid]: value.slice(0, 400) } } } });
      markDirty();
    },
    revealHint() {
      const L = get().lesson;
      if (!L) return;
      const st = L.ex.steps[L.view];
      const n = (L.progress.hints[st.id] ?? 0) + 1;
      set({ lesson: { ...L, progress: { ...L.progress, hints: { ...L.progress.hints, [st.id]: Math.min(n, st.hints?.length ?? 0) } } } });
      markDirty();
    },
    async loadReference() {
      const L = get().lesson;
      if (!L || L.reference) return;
      set({ lesson: { ...L, busy: 'reference' } });
      const res = await lessonWorker.call({ op: 'reference', ex: L.ex });
      const cur = get().lesson;
      if (!cur || cur.ex.id !== L.ex.id) return;
      set({ lesson: { ...cur, busy: null, reference: res.ok && res.op === 'reference' ? res.works : null, error: res.ok ? cur.error : res.error } });
    },
  };
});

import { LESSON_BY_ID, SOLVED } from '../lessons/library';

/** a built-in lab (the solved walkthroughs included: a shared link opens them in any browser; only the dashboard
 *  pin is the author's, see owner.ts) or one imported in this browser */
export function findExercise(id: string, custom: Exercise[]): Exercise | null {
  return LESSON_BY_ID[id] ?? custom.find((e) => e.id === id) ?? null;
}

/** the address that opens a built-in lab in any browser (null for a lab imported only in this browser) */
export function labLink(id: string): string | null {
  if (!LESSON_BY_ID[id] && !SOLVED.some((e) => e.id === id)) return null;
  return `${location.origin}${location.pathname}#/lab/${encodeURIComponent(id)}`;
}

/** restore persisted UI settings */
export async function restoreSettings(): Promise<void> {
  try {
    const l = await getSetting<Locale>('locale');
    if (l === 'mk' || l === 'en') useStore.getState().setLocale(l);
    const rm = await getSetting<boolean>('reducedMotion');
    if (typeof rm === 'boolean') useStore.setState({ reducedMotion: rm });
    const ov = await getSetting<boolean>('overlays');
    if (typeof ov === 'boolean') useStore.setState({ overlays: ov });
  } catch {
    /* settings are optional */
  }
}

/**
 * The selection after undo/redo: what still exists stays selected, so keyboard editing (arrows, R, Delete) can go
 * on with the same part instead of needing a pointer to pick it again.
 */
function keepSel(sel: Selection, doc: CircuitDoc): Selection {
  const keep = (ids: string[], items: Array<{ id: string }>) => {
    const have = new Set(items.map((x) => x.id));
    return ids.filter((i) => have.has(i));
  };
  return { ...sel, parts: keep(sel.parts, doc.parts), wires: keep(sel.wires, doc.wires), labels: keep(sel.labels, doc.labels), probes: keep(sel.probes, doc.probes), junctions: keep(sel.junctions, doc.junctions) };
}

/** show the Diagnosis tab of the results panel (also on narrow screens) */
export function openDiagnosis(): void {
  const st = useStore.getState();
  st.set('bottomTab', 'diag');
  st.set('panels', { ...st.panels, bottom: true });
  st.set('mobileTab', 'bottom');
}

/** is the displayed result stale for the current document? */
export function isStale(s: Pick<State, 'run' | 'project'>): boolean {
  const p = s.project;
  if (!p || !s.run.result) return false;
  const rev = s.run.target === 'bench' ? (p.bench?.revision ?? -1) : p.doc.revision;
  return s.run.revision !== rev;
}

export { clone };
