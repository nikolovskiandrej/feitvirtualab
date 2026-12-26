// Application shell: home and tool screens, and the workbench (toolbar, library, canvas, inspector/guide,
// results, status bar). Panels are resizable and collapsible; narrow screens show one region at a time.
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useStore, isStale, openDiagnosis, labLink } from './store';
import { t } from '../i18n/i18n';
import { Home } from './Home';
import { Library } from './Library';
import { Inspector } from './Inspector';
import { Results } from './Results';
import { Schematic } from './schematic/Schematic';
import { BoardView } from './bench/BoardView';
import { LessonPanel } from './lessons/LessonPanel';
import { BOARDS } from '../bench/boards';
import { exportProject } from '../storage/project';
import { downloadText, safeName } from './files';
import { APP_VERSION } from '../version';
import * as E from './schematic/edit';
import * as B from './bench/benchEdit';
import type { RunKind } from '../sim/run';
import { startRouting } from './route';
import { useBenchPlayback } from './bench/playback';
import { startAuth } from './auth';
import { ErrorBoundary } from './ErrorBoundary';

const Bench3D = lazy(() => import('./bench/Bench3D'));
const Authoring = lazy(() => import('./tools/Authoring'));
const LogicTools = lazy(() => import('./tools/LogicTools'));
const Uncertainty = lazy(() => import('./tools/Uncertainty'));
const Intro = lazy(() => import('./tools/Intro'));
const Labs = lazy(() => import('./Labs'));
const Review = lazy(() => import('./import/Review'));

type Locale = 'mk' | 'en';

function Splitter({ dir, onDrag, label }: { dir: 'x' | 'y'; onDrag: (d: number) => void; label: string }) {
  const start = useRef<number | null>(null);
  return (
    <div
      className={`splitter ${dir}`}
      role="separator"
      aria-orientation={dir === 'x' ? 'vertical' : 'horizontal'}
      aria-label={label}
      tabIndex={0}
      onPointerDown={(e) => {
        (e.currentTarget as Element).setPointerCapture(e.pointerId);
        start.current = dir === 'x' ? e.clientX : e.clientY;
      }}
      onPointerMove={(e) => {
        if (start.current === null) return;
        const p = dir === 'x' ? e.clientX : e.clientY;
        onDrag(p - start.current);
        start.current = p;
      }}
      onPointerUp={() => (start.current = null)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 40 : 10;
        if (e.key === (dir === 'x' ? 'ArrowLeft' : 'ArrowUp')) onDrag(-step);
        else if (e.key === (dir === 'x' ? 'ArrowRight' : 'ArrowDown')) onDrag(step);
        else return;
        e.preventDefault();
      }}
    />
  );
}

function ToolButton({ on, onClick, label, keyHint, testId, children }: { on?: boolean; onClick: () => void; label: string; keyHint?: string; testId?: string; children: React.ReactNode }) {
  return (
    <button className={`tb${on ? ' on' : ''}`} aria-pressed={on} onClick={onClick} title={keyHint ? `${label} (${keyHint})` : label} aria-label={label} data-testid={testId}>
      {children}
    </button>
  );
}

function Toolbar() {
  const project = useStore((s) => s.project)!;
  const view = useStore((s) => s.view);
  const tool = useStore((s) => s.tool);
  const benchTool = useStore((s) => s.benchTool);
  const run = useStore((s) => s.run);
  const autoRun = useStore((s) => s.autoRun);
  const past = useStore((s) => s.past.length);
  const future = useStore((s) => s.future.length);
  const locale = useStore((s) => s.locale) as Locale;
  const sel = useStore((s) => s.sel);
  const webglFailed = useStore((s) => s.webglFailed);
  const connOverlay = useStore((s) => s.connOverlay);
  const overlays = useStore((s) => s.overlays);
  const S = useStore.getState;
  const [title, setTitle] = useState(project.title);
  useEffect(() => setTitle(project.title), [project.title]);
  const bench = !!project.bench;
  const kind: RunKind = project.doc.analysis.kind;
  const running = run.status === 'running';
  const exportNow = async () => downloadText(`${safeName(project.title)}.feitlab.json`, await exportProject({ ...project, lesson: S().lesson?.progress ?? project.lesson }, APP_VERSION));
  // “Копирај”: the link that opens this lab in anyone's browser (a built-in lab; their progress stays in their browser)
  const lessonId = useStore((s) => s.lesson?.ex.id);
  const link = lessonId ? labLink(lessonId) : null;
  const [copied, setCopied] = useState(false);
  const copyLink = async () => {
    if (!link) return;
    const ok = await copyText(link);
    S().say(ok ? (locale === 'mk' ? `Линкот е копиран: ${link}` : `Link copied: ${link}`) : locale === 'mk' ? `Копирањето не успеа. Линк: ${link}` : `Copy failed. Link: ${link}`);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };
  return (
    <header className="toolbar" role="toolbar" aria-label={locale === 'mk' ? 'Алатки' : 'Tools'}>
      <button className="tb home" onClick={() => S().closeProject()} title={t('home')} aria-label={t('home')} data-testid="btn-home">
        ⌂
      </button>
      <input className="ptitle" value={title} onChange={(e) => setTitle(e.target.value)} onBlur={() => S().rename(title)} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} aria-label={locale === 'mk' ? 'Име на проектот' : 'Project name'} data-testid="project-title" />
      <span className="sep" />
      <ToolButton onClick={() => S().undo()} label={t('undo')} keyHint="Ctrl+Z" testId="btn-undo">
        ↶
      </ToolButton>
      <ToolButton onClick={() => S().redo()} label={t('redo')} keyHint="Ctrl+Y" testId="btn-redo">
        ↷
      </ToolButton>
      <span className="sr-only">
        {past}/{future}
      </span>
      <span className="sep" />
      {!bench ? (
        <>
          <ToolButton on={tool.kind === 'select'} onClick={() => S().setTool({ kind: 'select' })} label={t('select')} keyHint="V" testId="tool-select">
            ⬚
          </ToolButton>
          <ToolButton on={tool.kind === 'wire'} onClick={() => S().setTool({ kind: 'wire' })} label={t('wire')} keyHint="W" testId="tool-wire">
            ⌐
          </ToolButton>
          <ToolButton on={tool.kind === 'label'} onClick={() => S().setTool({ kind: 'label' })} label={t('label')} keyHint="L" testId="tool-label">
            A
          </ToolButton>
          <ToolButton on={tool.kind === 'probe'} onClick={() => S().setTool({ kind: 'probe' })} label={t('probe')} keyHint="P" testId="tool-probe">
            ⊸
          </ToolButton>
          <ToolButton on={tool.kind === 'junction'} onClick={() => S().setTool({ kind: 'junction' })} label={t('junction')} keyHint="J" testId="tool-junction">
            •
          </ToolButton>
          <ToolButton onClick={() => sel.parts.length && S().editDoc((d) => E.transformParts(d, sel.parts, 'rotate'))} label={t('rotate')} keyHint="R">
            ⟳
          </ToolButton>
          <ToolButton onClick={() => sel.parts.length && S().editDoc((d) => E.transformParts(d, sel.parts, 'flip'))} label={t('flip')} keyHint="M">
            ⇋
          </ToolButton>
          <ToolButton
            onClick={() => {
              if (!E.selCount(sel)) return;
              S().editDoc((d) => E.deleteSel(d, sel));
              S().setSel(E.emptySel());
            }}
            label={t('delete')}
            keyHint="Del"
          >
            ✕
          </ToolButton>
          <ToolButton on={overlays} onClick={() => S().set('overlays', !overlays)} label={t('overlays')}>
            V⃗
          </ToolButton>
        </>
      ) : (
        <>
          <ToolButton on={benchTool.kind === 'select'} onClick={() => S().setBenchTool({ kind: 'select' })} label={t('select')} keyHint="V" testId="btool-select">
            ⬚
          </ToolButton>
          <ToolButton on={benchTool.kind === 'wire'} onClick={() => S().setBenchTool({ kind: 'wire', color: benchTool.kind === 'wire' ? benchTool.color : B.WIRE_PALETTE[0] })} label={t('wire')} keyHint="W" testId="btool-wire">
            ⌒
          </ToolButton>
          <ToolButton on={connOverlay} onClick={() => S().set('connOverlay', !connOverlay)} label={t('connOverlay')}>
            ⋮⋮
          </ToolButton>
          <div className="seg" role="group" aria-label={locale === 'mk' ? 'Приказ' : 'View'}>
            <button className={view === 'board' ? 'on' : ''} aria-pressed={view === 'board'} onClick={() => S().setView('board')} data-testid="view-board">
              {t('viewBoard')}
            </button>
            <button className={view === '3d' ? 'on' : ''} aria-pressed={view === '3d'} onClick={() => S().setView('3d')} disabled={webglFailed} title={webglFailed ? t('webglMissing') : undefined} data-testid="view-3d">
              {t('view3d')}
            </button>
          </div>
        </>
      )}
      <ToolButton onClick={() => window.dispatchEvent(new Event('feit:fit'))} label={t('fit')} keyHint="F" testId="btn-fit">
        ⤢
      </ToolButton>
      <span className="sep" />
      {!bench ? (
        <>
          <select
            value={kind}
            onChange={(e) => S().editDoc((d) => E.touch({ ...d, analysis: { ...d.analysis, kind: e.target.value as RunKind } }))}
            aria-label={t('analysis')}
            data-testid="tb-analysis"
          >
            {(['op', 'tran', 'ac', 'phasor', 'dcsweep', 'digital'] as const).map((k) => (
              <option key={k} value={k}>
                {t(`an.${k}` as 'an.op')}
              </option>
            ))}
          </select>
          {running ? (
            <button className="tb run stop" onClick={() => S().cancelRun()} data-testid="btn-stop">
              ■ {t('stop')}
            </button>
          ) : (
            <button className="tb run" onClick={() => S().runNow()} title={`${t('run')} (F5)`} data-testid="btn-run">
              ▶ {t('run')}
            </button>
          )}
          <label className="small auto" title={locale === 'mk' ? 'DC и логичка анализа се пресметуваат по секоја промена' : 'DC and logic analyses recompute after every edit'}>
            <input type="checkbox" checked={autoRun} onChange={(e) => S().setAutoRun(e.target.checked)} /> {t('autoRun')}
          </label>
        </>
      ) : (
        <span className="small muted">{locale === 'mk' ? 'Мерењата на клупата се живи' : 'Bench measurements are live'}</span>
      )}
      <span className="spacer" />
      <button className="tb" onClick={() => void exportNow()} title={t('exportFile')} data-testid="btn-export">
        ⇩ {t('exportFile')}
      </button>
      {link ? (
        <button className="tb" onClick={() => void copyLink()} title={locale === 'mk' ? `Копирај линк до вежбата: ${link}` : `Copy the lab's link: ${link}`} data-testid="btn-copy-link" data-link={link}>
          {copied ? `✓ ${locale === 'mk' ? 'Копирано' : 'Copied'}` : `⧉ ${locale === 'mk' ? 'Копирај' : 'Copy'}`}
        </button>
      ) : null}
      <div className="seg small" role="group" aria-label={t('language')}>
        <button className={locale === 'mk' ? 'on' : ''} aria-pressed={locale === 'mk'} onClick={() => S().setLocale('mk')}>
          МК
        </button>
        <button className={locale === 'en' ? 'on' : ''} aria-pressed={locale === 'en'} onClick={() => S().setLocale('en')}>
          EN
        </button>
      </div>
    </header>
  );
}

function StatusBar() {
  const project = useStore((s) => s.project)!;
  const run = useStore((s) => s.run);
  const saveState = useStore((s) => s.saveState);
  const saveError = useStore((s) => s.saveError);
  const saveNote = useStore((s) => s.saveNote);
  const view = useStore((s) => s.view);
  const locale = useStore((s) => s.locale) as Locale;
  const stale = isStale({ run, project });
  const docRev = run.target === 'bench' || (project.bench && view !== '2d') ? (project.bench?.revision ?? 0) : project.doc.revision;
  const empty = !project.bench && project.doc.parts.length === 0;
  // what the student reads about the run: never an internal code, never an old result presented as current
  const crashed = run.status === 'error' && run.error === 'WORKER_CRASHED';
  const runText =
    run.status === 'running'
      ? t('running')
      : run.status === 'error'
        ? crashed
          ? t('simCrashed')
          : `${t('simFailed')}: ${t('failedSeeDiag')}`
        : run.status === 'timeout'
          ? t('timeout')
          : run.status === 'cancelled'
            ? run.result
              ? t('cancelledKept')
              : t('cancelled')
            : empty
              ? t('nothingToRun')
              : run.result
                ? stale
                  ? t('resultStale')
                  : `${t('resultOk')}: ${t(('an.' + run.kind) as 'an.op')}`
                : t('noResult');
  return (
    <footer className="statusbar" data-testid="statusbar">
      <span className="sb-id" title={project.id} data-testid="project-id" data-id={project.id}>
        {project.id.slice(0, 12)} · {project.bench ? tr0(BOARDS[project.bench.board].title, locale) : '2D'}
      </span>
      <span className="sb-revs" data-testid="revisions" data-doc={docRev} data-result={run.revision} data-stale={stale ? 'true' : 'false'} data-status={run.status}>
        {locale === 'mk' ? 'документ' : 'document'} {t('revision')} {docRev} · {locale === 'mk' ? 'резултат' : 'result'} {run.revision >= 0 ? `${t('revision')} ${run.revision}` : '—'}
        {stale ? <b className="stale"> · {t('stale')}</b> : null}
      </span>
      {run.status === 'error' && !crashed ? (
        <button className={`linkish run-${run.status}`} data-testid="run-status" role="status" data-code={run.error} title={t('openDiag')} onClick={() => openDiagnosis()}>
          {runText}
        </button>
      ) : (
        <span className={`run-${run.status}${stale && run.status !== 'running' ? ' run-stale' : ''}`} data-testid="run-status" role="status" data-code={crashed ? run.error : undefined}>
          {runText}
        </span>
      )}
      <span className="spacer" />
      {saveNote ? (
        <span className="save-note" data-testid="save-note" role="status">
          {saveNote}
        </span>
      ) : null}
      <span className={`save-${saveState}`} data-testid="save-state">
        {saveState === 'saving' ? t('saving') : saveState === 'saved' ? `✓ ${t('saved')}` : saveState === 'error' ? `⚠ ${t('saveFailed')}: ${saveError ?? ''}` : saveState === 'dirty' ? '•' : ''}
      </span>
      {saveState === 'error' ? (
        <button className="mini" onClick={() => void useStore.getState().saveNow()}>
          {locale === 'mk' ? 'Обиди се повторно' : 'Retry'}
        </button>
      ) : null}
    </footer>
  );
}

function tr0(x: { mk: string; en: string }, l: Locale) {
  return l === 'mk' ? x.mk : x.en;
}

function RefBanner() {
  const L = useStore((s) => s.lesson);
  const locale = useStore((s) => s.locale) as Locale;
  if (!L?.showRef) return null;
  return (
    <div className="ref-banner" role="status">
      {locale === 'mk' ? `Референтно решение по чекор ${L.view + 1} (само за читање)` : `Reference solution after step ${L.view + 1} (read-only)`}
      <button className="mini" onClick={() => useStore.getState().set('lesson', { ...L, showRef: false })}>
        {locale === 'mk' ? 'Назад кон моето коло' : 'Back to my circuit'}
      </button>
    </div>
  );
}

function Canvas() {
  const view = useStore((s) => s.view);
  const L = useStore((s) => s.lesson);
  const webglFailed = useStore((s) => s.webglFailed);
  const ref = L?.showRef && L.reference ? L.reference[Math.min(L.view, L.reference.length - 1)] : null;
  if (view === '2d') return ref ? <Schematic readOnlyDoc={ref.doc} /> : <Schematic />;
  if (ref?.bench) return <BoardView readOnlyBench={ref.bench} />;
  if (view === '3d' && !webglFailed)
    return (
      <ErrorBoundary flat={() => useStore.getState().setView('board')}>
        <Suspense fallback={<div className="loading">{t('loading')}</div>}>
          <Bench3D />
        </Suspense>
      </ErrorBoundary>
    );
  return <BoardView />;
}

function Workbench() {
  useBenchPlayback();
  const panels = useStore((s) => s.panels);
  const rightTab = useStore((s) => s.rightTab);
  const mobileTab = useStore((s) => s.mobileTab);
  const lesson = useStore((s) => s.lesson);
  const locale = useStore((s) => s.locale) as Locale;
  const S = useStore.getState;
  const setP = (patch: Partial<typeof panels>) => S().set('panels', { ...S().panels, ...patch });
  const right = rightTab === 'guide' || (rightTab !== 'props' && !!lesson) ? 'guide' : 'props';
  return (
    <div className={`workbench m-${mobileTab}${lesson && mobileTab === 'right' ? ' m-split' : ''}`} style={{ ['--lw' as string]: `${panels.left ? panels.leftW : 0}px`, ['--rw' as string]: `${panels.right ? panels.rightW : 0}px`, ['--bh' as string]: `${panels.bottom ? panels.bottomH : 28}px` }}>
      <Toolbar />
      <div className="wb-body">
        {panels.left ? (
          <aside className="left region" aria-label={t('library')}>
            <Library />
          </aside>
        ) : null}
        {panels.left ? <Splitter dir="x" label={t('library')} onDrag={(d) => setP({ leftW: Math.max(170, Math.min(420, S().panels.leftW + d)) })} /> : null}
        <main className="center region" id="main">
          <div className="canvas">
            <RefBanner />
            <Canvas />
            <div className="collapsers">
              <button className="mini" onClick={() => setP({ left: !panels.left })} aria-pressed={panels.left} title={t('library')}>
                {panels.left ? '⟨' : '⟩'} {t('library')}
              </button>
              <button className="mini" onClick={() => setP({ bottom: !panels.bottom })} aria-pressed={panels.bottom} title={t('results')}>
                {panels.bottom ? '▾' : '▴'} {t('results')}
              </button>
              <button className="mini" onClick={() => setP({ right: !panels.right })} aria-pressed={panels.right} title={t('inspector')}>
                {panels.right ? '⟩' : '⟨'} {lesson ? t('guide') : t('inspector')}
              </button>
            </div>
          </div>
          {panels.bottom ? <Splitter dir="y" label={t('results')} onDrag={(d) => setP({ bottomH: Math.max(120, Math.min(window.innerHeight - 220, S().panels.bottomH - d)) })} /> : null}
          {panels.bottom ? (
            <div className="bottom region">
              <Results />
            </div>
          ) : null}
        </main>
        {panels.right ? <Splitter dir="x" label={t('inspector')} onDrag={(d) => setP({ rightW: Math.max(280, Math.min(640, S().panels.rightW - d)) })} /> : null}
        {panels.right ? (
          <aside className="right region" aria-label={lesson ? t('guide') : t('inspector')}>
            <div className="tabs" role="tablist">
              <button role="tab" aria-selected={right === 'guide'} className={right === 'guide' ? 'on' : ''} onClick={() => S().set('rightTab', 'guide')} data-testid="rtab-guide">
                {lesson ? t('guide') : locale === 'mk' ? 'Што се случува?' : 'What is happening?'}
              </button>
              <button role="tab" aria-selected={right === 'props'} className={right === 'props' ? 'on' : ''} onClick={() => S().set('rightTab', 'props')} data-testid="rtab-props">
                {t('inspector')}
              </button>
            </div>
            <div className="tabbody" role="tabpanel">
              {right === 'guide' ? <LessonPanel /> : <Inspector />}
            </div>
          </aside>
        ) : null}
      </div>
      <nav className="mobile-tabs" aria-label={locale === 'mk' ? 'Области' : 'Regions'}>
        {(
          [
            ['canvas', locale === 'mk' ? 'Коло' : 'Circuit'],
            ['right', lesson ? t('guide') : t('inspector')],
            ['bottom', t('results')],
            ['left', t('library')],
          ] as const
        ).map(([k, l]) => (
          <button key={k} className={mobileTab === k ? 'on' : ''} aria-pressed={mobileTab === k} onClick={() => S().set('mobileTab', k)} data-testid={`mtab-${k}`}>
            {l}
          </button>
        ))}
      </nav>
      <StatusBar />
    </div>
  );
}

/** the text field being typed in (its value is applied when it loses the focus) */
function typingField(): HTMLElement | null {
  const el = document.activeElement;
  return (el instanceof HTMLInputElement && !/^(checkbox|radio|button|file)$/.test(el.type)) || el instanceof HTMLTextAreaElement ? el : null;
}

export function App() {
  const screen = useStore((s) => s.screen);
  const project = useStore((s) => s.project);
  const announce = useStore((s) => s.announce);
  const reducedMotion = useStore((s) => s.reducedMotion);
  const locale = useStore((s) => s.locale);
  const routing = useStore((s) => s.routing);

  // global shortcuts (the canvas views handle their own keys)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useStore.getState();
      if (s.screen !== 'work' || !s.project) return;
      const el = e.target as HTMLElement | null;
      const inField = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && !inField && (e.key === 'z' || e.key === 'Z')) {
        if (e.shiftKey) s.redo();
        else s.undo();
        e.preventDefault();
      } else if (ctrl && !inField && (e.key === 'y' || e.key === 'Y')) {
        s.redo();
        e.preventDefault();
      } else if (ctrl && (e.key === 's' || e.key === 'S')) {
        applyTyped();
        void s.saveNow();
        e.preventDefault();
      } else if (e.key === 'F5' || (ctrl && e.key === 'Enter')) {
        applyTyped();
        s.runNow();
        e.preventDefault();
      }
    };
    // saving and running use the value just typed, and leave the cursor where it was
    const applyTyped = () => {
      const f = typingField();
      f?.blur();
      f?.focus();
    };
    // A press anywhere else in the workbench first applies the typed value. Left to the browser, the field would lose
    // the focus only after the canvas has selected another part, and the value would go to that part.
    const onPress = (e: PointerEvent) => {
      const f = typingField();
      if (f && e.target !== f && f.closest('.workbench')) f.blur();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPress, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPress, true);
    };
  }, []);

  // save before the page goes away
  useEffect(() => {
    const f = (e: Event) => {
      if (e.type === 'visibilitychange' && document.visibilityState !== 'hidden') return;
      const s = useStore.getState();
      if (s.saveState === 'dirty' || s.saveState === 'saving' || s.saveState === 'error') {
        // the IndexedDB write may not finish before the page goes away: keep a synchronous journal as well
        s.journalNow();
        void s.saveNow();
      }
    };
    window.addEventListener('pagehide', f);
    document.addEventListener('visibilitychange', f);
    return () => {
      window.removeEventListener('pagehide', f);
      document.removeEventListener('visibilitychange', f);
    };
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('reduced-motion', reducedMotion);
  }, [reducedMotion]);
  // address bar ↔ screen (library, drafts, tools; direct links to projects and labs)
  useEffect(() => startRouting(), []);
  // the signed-in account (deployed site only)
  useEffect(() => startAuth(), []);
  useEffect(() => {
    document.title = t('app');
  }, [locale]);

  return (
    <div className="app">
      <a className="skip" href="#main">
        {locale === 'mk' ? 'Прескокни до работната површина' : 'Skip to the workspace'}
      </a>
      {routing && screen !== 'work' ? (
        <div className="loading" role="status">
          {locale === 'mk' ? 'Се отвора…' : 'Opening…'}
        </div>
      ) : screen === 'work' && project ? (
        <Workbench />
      ) : screen === 'library' || screen === 'review' ? (
        <Suspense fallback={<div className="loading">{t('loading')}</div>}>{screen === 'library' ? <Labs /> : <Review />}</Suspense>
      ) : screen === 'home' || !['authoring', 'logic', 'uncertainty', 'intro'].includes(screen) ? (
        <Home />
      ) : (
        <Suspense fallback={<div className="loading">{t('loading')}</div>}>
          <div className="toolscreen">
            <header className="toolbar">
              <button className="tb home" onClick={() => useStore.getState().go('home')} aria-label={t('home')} data-testid="btn-home">
                ⌂
              </button>
              <b>{screen === 'authoring' ? t('authoring') : screen === 'logic' ? t('logicTools') : screen === 'uncertainty' ? t('uncertainty') : t('intro')}</b>
            </header>
            <main id="main" className="toolmain">
              {screen === 'authoring' ? <Authoring /> : screen === 'logic' ? <LogicTools /> : screen === 'uncertainty' ? <Uncertainty /> : <Intro />}
            </main>
          </div>
        </Suspense>
      )}
      <div className="sr-only" aria-live="polite" role="status" data-testid="announce">
        {announce}
      </div>
    </div>
  );
}

/** put text on the clipboard (the Clipboard API, otherwise a hidden text field and the copy command) */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}
