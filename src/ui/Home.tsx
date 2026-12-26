// Dashboard: the Virtual Lab mark, „Внеси PDF вежба“ (handout → reviewed draft → guided lab) as the primary action,
// a new workspace, the unfinished attempt to resume, recent projects and drafts, file import and the tools.
// Built-in labs and their worked solutions live in the lab library (navigation), not here.
import { useEffect, useState } from 'react';
import { useStore, findExercise } from './store';
import { dateText, t, tr } from '../i18n/i18n';
import { LESSON_BY_ID } from '../lessons/library';
import { LD6_SOLVED_ID } from '../lessons/library/ld6solved';
import { LD7_SOLVED_ID } from '../lessons/library/ld7solved';
import { isOwner } from './owner';
import type { Exercise } from '../lessons/schema';
import { deleteDraft, DraftMeta, listDrafts, listProjects, loadProject, ProjectMeta, putExercise, putAttachment } from '../storage/db';
import { exportProject, importProject, Project } from '../storage/project';
import { removeProject } from '../storage/journal';
import { describeExercise, importExercise, ImportedAttachment } from '../storage/exerciseFile';
import { downloadText, readTextFile, safeName } from './files';
import { APP_VERSION } from '../version';
import { BOARDS } from '../bench/boards';
import { newId } from '../circuit/doc';
import { AppHeader } from './AppHeader';
import { Brand } from './Brand';
import { PdfImport } from './import/PdfImport';

type Locale = 'mk' | 'en';

type Pending =
  | { kind: 'project'; project: Project; warnings: string[]; name: string }
  | { kind: 'exercise'; exercise: Exercise; attachments: ImportedAttachment[]; warnings: string[]; name: string; replaces: boolean }
  | { kind: 'error'; errors: string[]; name: string };

export function Home() {
  const locale = useStore((s) => s.locale) as Locale;
  const custom = useStore((s) => s.custom);
  const recovered = useStore((s) => s.recovered);
  const recoveryKept = useStore((s) => s.recoveryKept);
  const S = useStore.getState;
  const [metas, setMetas] = useState<ProjectMeta[] | null>(null);
  const [drafts, setDrafts] = useState<DraftMeta[]>([]);
  const [listErr, setListErr] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const mk = locale === 'mk';

  const refresh = () =>
    Promise.all([listProjects(), listDrafts().catch(() => [] as DraftMeta[])])
      .then(([m, d]) => {
        setMetas(m);
        setDrafts(d);
        setListErr(null);
      })
      .catch((e) => {
        setMetas([]);
        setListErr(e instanceof Error ? e.message : String(e));
      });
  useEffect(() => {
    void refresh();
  }, []);

  const lessonOf = (id: string | undefined) => (id ? (LESSON_BY_ID[id] ?? findExercise(id, custom)) : null);
  const unfinished = (metas ?? []).find((m) => {
    const ex = lessonOf(m.lesson);
    return !!ex && (m.done ?? 0) < ex.steps.length;
  });
  const unfinishedEx = unfinished ? lessonOf(unfinished.lesson) : null;
  // the solved LD-6 and LD-7 walkthroughs are pinned first in the project list, only for the owner (a signed-in owner
  // account, or a browser unlocked with the private link: owner.ts); a saved attempt is resumed from there. Elsewhere an
  // attempt opened from a shared link is an ordinary project.
  const sessionOwner = useStore((s) => s.auth?.role === 'owner');
  const owner = sessionOwner || isOwner();
  const pins = [LD6_SOLVED_ID, LD7_SOLVED_ID].map((id) => ({ id, ex: LESSON_BY_ID[id], meta: (metas ?? []).find((m) => m.lesson === id) })).filter((x) => !!x.ex);
  const projects = (metas ?? []).filter((m) => !owner || !pins.some((x) => x.id === m.lesson));
  const openSolved = async (pin: (typeof pins)[number]) => {
    try {
      const p = pin.meta ? await loadProject(pin.meta.id) : null;
      if (p) S().openProject(p);
      else S().startLesson(pin.ex, 'demo');
    } catch (e) {
      setListErr(e instanceof Error ? e.message : String(e));
    }
  };

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    try {
      const text = await readTextFile(f);
      let fmt = '';
      try {
        fmt = String((JSON.parse(text) as { format?: unknown }).format ?? '');
      } catch {
        fmt = '';
      }
      if (fmt.startsWith('feit-vlab.exercise')) {
        const r = await importExercise(text, new Set(Object.keys(LESSON_BY_ID)));
        if (!r.ok) setPending({ kind: 'error', errors: r.errors, name: f.name });
        else setPending({ kind: 'exercise', exercise: r.exercise, attachments: r.attachments, warnings: r.warnings, name: f.name, replaces: custom.some((c) => c.id === r.exercise.id) });
      } else {
        const r = await importProject(text);
        if (!r.ok) setPending({ kind: 'error', errors: r.errors, name: f.name });
        else setPending({ kind: 'project', project: r.project, warnings: r.warnings, name: f.name });
      }
    } catch (e) {
      setPending({ kind: 'error', errors: [e instanceof Error ? e.message : String(e)], name: f.name });
    }
  };

  const confirmImport = async () => {
    if (!pending) return;
    if (pending.kind === 'project') {
      S().openProject(pending.project);
      setPending(null);
    } else if (pending.kind === 'exercise') {
      const { exercise, attachments, name } = pending;
      try {
        await putExercise(exercise);
        for (const a of attachments) await putAttachment({ id: newId('att'), exerciseId: exercise.id, name: a.name, type: a.type, size: a.size, data: a.data, addedAt: new Date().toISOString() });
        await S().loadCustom();
      } catch (e) {
        return setPending({ kind: 'error', errors: [e instanceof Error ? e.message : String(e)], name });
      }
      S().say(locale === 'mk' ? `Вежбата „${tr(exercise.title, locale)}“ е увезена.` : `Lab “${tr(exercise.title, locale)}” imported.`);
      setPending(null);
      // the imported lab is shown where labs live: the library, filtered to its course
      useStore.setState({ libSubject: exercise.subject });
      S().go('library');
    }
  };

  const exportMeta = async (id: string) => {
    const p = await loadProject(id);
    if (!p) return;
    downloadText(`${safeName(p.title)}.feitlab.json`, await exportProject(p, APP_VERSION));
  };

  return (
    <div className="home dash" data-testid="home">
      <AppHeader active="home" />
      <main id="main" className="page dash-main">
        <div className="dash-hero">
          <Brand />
        </div>

      {recovered.length || recoveryKept ? (
        <section className={`banner ${recovered.length ? 'ok' : 'warn'} recovered`} role="status" data-testid="recovered">
          {recovered.length ? (
            <>
              <b>{t('recoveredTitle')}</b>
              <p>{t('recoveredBody')}</p>
              <ul>
                {recovered.map((r) => (
                  <li key={r.id} className="row">
                    <span>„{r.title}“</span>
                    <button className="mini primary" onClick={() => void loadProject(r.id).then((p) => p && S().openProject(p)).catch((e) => setListErr(String(e)))} data-testid={`recovered-open-${r.id}`}>
                      {t('openProject')}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {recoveryKept ? <p>{t('recoveredKept')}</p> : null}
          <button className="mini" onClick={() => useStore.setState({ recovered: [], recoveryKept: 0 })} data-testid="recovered-dismiss">
            {t('ok')}
          </button>
        </section>
      ) : null}

        <div className="dash-grid">
          <div className="dash-main-col">
            <PdfImport onDone={() => void refresh()} />

            {/* on a phone the list comes first when there is something in it */}
            <div className={`dash-recent${owner || projects.length || drafts.length ? ' lead' : ''}`}>
              {pending ? (
              <section className={`import-preview ${pending.kind === 'error' ? 'bad' : ''}`} role="dialog" aria-label={t('importFile')} data-testid="import-preview">
                <h3>{pending.name}</h3>
                {pending.kind === 'error' ? (
                  <>
                    <p>{t('importErrors')}</p>
                    <ul>
                      {pending.errors.map((e, i) => (
                        <li key={i} className="err">
                          {e}
                        </li>
                      ))}
                    </ul>
                    <p className="muted small">{locale === 'mk' ? 'Ниеден зачуван проект не е променет.' : 'No saved project was changed.'}</p>
                  </>
                ) : (
                  <>
                    <p>{t('fileContains')}</p>
                    {pending.kind === 'project' ? (
                      <dl className="kv">
                        <dt>{locale === 'mk' ? 'Наслов' : 'Title'}</dt>
                        <dd>{pending.project.title}</dd>
                        <dt>{locale === 'mk' ? 'Шема' : 'Schematic'}</dt>
                        <dd>
                          {pending.project.doc.parts.length} {locale === 'mk' ? 'делови' : 'parts'}, {pending.project.doc.wires.length} {locale === 'mk' ? 'жици' : 'wires'}
                        </dd>
                        <dt>{locale === 'mk' ? 'Клупа' : 'Bench'}</dt>
                        <dd>{pending.project.bench ? `${tr(BOARDS[pending.project.bench.board].title, locale)}: ${pending.project.bench.parts.length} / ${pending.project.bench.wires.length}` : '—'}</dd>
                        <dt>{locale === 'mk' ? 'Вежба' : 'Lab'}</dt>
                        <dd>{pending.project.lesson ? `${pending.project.lesson.exerciseId} (${Object.keys(pending.project.lesson.done).length})` : '—'}</dd>
                      </dl>
                    ) : (
                      <>
                        <p>
                          <b>{tr(pending.exercise.title, locale)}</b> {pending.replaces ? <span className="badge warn">{locale === 'mk' ? 'ја заменува постоечката увезена вежба' : 'replaces the existing imported lab'}</span> : null}
                        </p>
                        <dl className="kv">
                          {describeExercise(pending.exercise).map(([k, v]) => (
                            <div key={k}>
                              <dt>{k}</dt>
                              <dd>{v}</dd>
                            </div>
                          ))}
                          <div>
                            <dt>attachments</dt>
                            <dd>{pending.attachments.map((a) => `${a.name} (${Math.round(a.size / 1024)} KiB)`).join(', ') || '—'}</dd>
                          </div>
                        </dl>
                      </>
                    )}
                    {pending.warnings.length ? (
                      <>
                        <p>{t('importWarnings')}</p>
                        <ul>
                          {pending.warnings.map((w, i) => (
                            <li key={i} className="warn">
                              {w}
                            </li>
                          ))}
                        </ul>
                      </>
                    ) : null}
                  </>
                )}
                <div className="row">
                  {pending.kind !== 'error' ? (
                    <button className="primary" onClick={() => void confirmImport()} data-testid="confirm-import">
                      {t('confirmImport')}
                    </button>
                  ) : null}
                  <button onClick={() => setPending(null)}>{pending.kind === 'error' ? t('close') : t('cancel')}</button>
                </div>
              </section>
            ) : null}
              <section className="card recent" aria-labelledby="h-recent">
                <div className="card-head">
                  <h2 id="h-recent">{mk ? 'Неодамнешна работа' : 'Recent work'}</h2>
                  <label className="btn mini filepick" data-testid="import">
                    <input
                      type="file"
                      accept=".json,application/json"
                      className="sr-only"
                      onChange={(e) => {
                        void onFile(e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                    {mk ? 'Увези проект или вежба (.json)' : 'Import project or lab (.json)'}
                  </label>
                </div>
                {listErr ? <p className="err">{listErr}</p> : null}
                {metas && !owner && !projects.length && !drafts.length ? (
                  <p className="muted empty" data-testid="empty-recent">
                    {mk ? 'Сè уште нема зачувана работа. Внесете PDF вежба или започнете нова работна површина.' : 'No saved work yet. Import a PDF lab or start a new workspace.'}
                  </p>
                ) : null}
                {drafts.length ? (
                  <>
                    <h3 className="sub">{mk ? 'Вежби од PDF (нацрти)' : 'Labs from PDF (drafts)'}</h3>
                    <ul className="recent-list drafts">
                      {drafts.slice(0, 12).map((d) => (
                        <li key={d.id} data-testid="draft-item">
                          <button className="linkish" onClick={() => S().openDraft(d.id)}>
                            <b>{d.title}</b>
                          </button>
                          <span className="muted small">
                            {d.name} · {dateText(d.updatedAt, locale)}
                          </span>
                          <span className={`badge ${d.exerciseId ? 'ok' : d.open ? 'warn' : ''}`}>{d.exerciseId ? (mk ? '✓ вежба создадена' : '✓ lab created') : d.open ? `⚠ ${d.open} ${mk ? 'за проверка' : 'to check'}` : mk ? 'подготвен' : 'ready'}</span>
                          <span className="spacer" />
                          {confirmDel === d.id ? (
                            <>
                              <button className="mini danger" onClick={() => void deleteDraft(d.id).then(() => (setConfirmDel(null), refresh()))}>
                                {mk ? 'Да, избриши' : 'Yes, delete'}
                              </button>
                              <button className="mini" onClick={() => setConfirmDel(null)}>
                                {t('cancel')}
                              </button>
                            </>
                          ) : (
                            <button className="mini" onClick={() => setConfirmDel(d.id)} aria-label={`${t('delete')}: ${d.title}`}>
                              {t('delete')}
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  </>
                ) : null}
                {drafts.length ? <h3 className="sub">{mk ? 'Проекти' : 'Projects'}</h3> : null}
                <ul className="recent-list">
                  {owner
                    ? pins.map(({ id, ex: solved, meta: solvedMeta }) => (
                        <li key={id} className="pinned" data-testid={id === LD6_SOLVED_ID ? 'solved-ld6' : 'solved-ld7'}>
                          <button className="linkish" onClick={() => void openSolved({ id, ex: solved, meta: solvedMeta })}>
                            <b>{tr(solved.title, locale)}</b>
                          </button>
                          <span className="muted small">
                            {tr(BOARDS['ni-elvis-2plus'].title, locale)} · {solvedMeta ? `${mk ? 'чекор' : 'step'} ${Math.min((solvedMeta.done ?? 0) + 1, solved.steps.length)}/${solved.steps.length}` : `${solved.steps.length} ${mk ? 'чекори со „Покажи ми“' : 'steps with “Show me”'}`}
                          </span>
                          <span className="spacer" />
                          <span className="badge ok">{mk ? 'решена вежба' : 'solved lab'}</span>
                          {solvedMeta ? (
                            <button className="mini" onClick={() => void removeProject(solvedMeta.id).then(() => refresh())} data-testid="solved-restart">
                              {mk ? 'Почни одново' : 'Start over'}
                            </button>
                          ) : null}
                        </li>
                      ))
                    : null}
                {projects.slice(0, 30).map((m) => (
                  <li key={m.id} data-testid="recent-item">
                    <button className="linkish" onClick={() => void loadProject(m.id).then((p) => p && S().openProject(p)).catch((e) => setListErr(String(e)))}>
                      <b>{m.title}</b>
                    </button>
                    <span className="muted small">
                      {dateText(m.updatedAt, locale)} · {m.board ? tr(BOARDS[m.board as keyof typeof BOARDS]?.title, locale) : '2D'}
                      {m.lesson ? ` · ${lessonOf(m.lesson)?.number ?? m.lesson} (${m.done ?? 0}/${lessonOf(m.lesson)?.steps.length ?? '?'})` : ''}
                    </span>
                    <span className="spacer" />
                    <button className="mini" onClick={() => void exportMeta(m.id).catch((e) => setListErr(e instanceof Error ? e.message : String(e)))}>
                      {t('exportFile')}
                    </button>
                    {confirmDel === m.id ? (
                      <>
                        <button
                          className="mini danger"
                          onClick={() =>
                            void removeProject(m.id).then(() => {
                              setConfirmDel(null);
                              void refresh();
                            })
                          }
                        >
                          {locale === 'mk' ? 'Да, избриши трајно' : 'Yes, delete permanently'}
                        </button>
                        <button className="mini" onClick={() => setConfirmDel(null)}>
                          {t('cancel')}
                        </button>
                      </>
                    ) : (
                      <button className="mini" onClick={() => setConfirmDel(m.id)}>
                        {t('delete')}
                      </button>
                    )}
                  </li>
                ))}
                </ul>
              </section>
            </div>
          </div>

          <div className="dash-side">
            {unfinished && unfinishedEx ? (
              <section className="card resume" aria-labelledby="h-resume" data-testid="resume-card">
                <h2 id="h-resume">{mk ? 'Продолжи каде што застана' : 'Continue where you left off'}</h2>
                <p>
                  <b>{tr(unfinishedEx.title, locale)}</b>
                </p>
                <p className="muted small">
                  {unfinishedEx.number ?? unfinishedEx.subject} · {mk ? 'чекор' : 'step'} {Math.min((unfinished.done ?? 0) + 1, unfinishedEx.steps.length)} {mk ? 'од' : 'of'} {unfinishedEx.steps.length} · {dateText(unfinished.updatedAt, locale)}
                </p>
                <button className="primary" data-testid="resume-last" onClick={() => void loadProject(unfinished.id).then((p) => p && S().openProject(p)).catch((e) => setListErr(String(e)))}>
                  {t('resume')}
                </button>
              </section>
            ) : null}

            <section className="card start" aria-labelledby="h-start">
              <h2 id="h-start">{mk ? 'Нова работна површина' : 'New workspace'}</h2>
              <div className="start-list">
                <button className="startrow" onClick={() => S().newProject('2d')} data-testid="new-2d">
                  <b>{t('newSchematic')}</b>
                  <span className="muted small">{mk ? 'Шема и анализа: DC, AC, временска, логичка' : 'Schematic and analysis: DC, AC, transient, logic'}</span>
                </button>
                <button className="startrow" onClick={() => S().newProject('bench', 'ni-elvis-2plus')} data-testid="new-ni">
                  <b>NI ELVIS II+</b>
                  <span className="muted small">{mk ? 'VPS, FGEN, DMM, осцилоскоп, DIO, LED0–7' : 'VPS, FGEN, DMM, scope, DIO, LED0–7'}</span>
                </button>
                <button className="startrow" onClick={() => S().newProject('bench', 'breadboard-830')} data-testid="new-classic">
                  <b>{mk ? 'Протоборд со инструменти' : 'Breadboard with instruments'}</b>
                  <span className="muted small">{mk ? 'Напојување, генератор, осцилоскоп, DMM; Arduino/Pico' : 'Supply, generator, scope, DMM; Arduino/Pico'}</span>
                </button>
                <button className="startrow" onClick={() => S().newProject('bench', 'breadboard-830-split')} data-testid="new-split">
                  <b>{tr(BOARDS['breadboard-830-split'].title, locale)}</b>
                  <span className="muted small">{tr(BOARDS['breadboard-830-split'].notes, locale)}</span>
                </button>
              </div>
            </section>

            <section className="card tools" aria-labelledby="h-tools">
              <h2 id="h-tools">{mk ? 'Алатки' : 'Tools'}</h2>
              <div className="tool-links">
                <button className="startrow" onClick={() => S().go('intro')} data-testid="go-intro">
                  <b>{t('intro')}</b>
                  <span className="muted small">{mk ? 'Прототипна плоча, VCC/GND, мерење' : 'Breadboard, VCC/GND, measuring'}</span>
                </button>
                <button className="startrow" onClick={() => S().go('logic')} data-testid="go-logic">
                  <b>{t('logicTools')}</b>
                  <span className="muted small">{mk ? 'Табела, Карноова мапа, само NAND' : 'Truth table, K-map, NAND-only'}</span>
                </button>
                <button className="startrow" onClick={() => S().go('uncertainty')} data-testid="go-uncertainty">
                  <b>{t('uncertainty')}</b>
                  <span className="muted small">{mk ? 'Тип А и Б, проширена неодреденост' : 'Type A and B, expanded uncertainty'}</span>
                </button>
                <button className="startrow" onClick={() => S().go('authoring')} data-testid="go-authoring">
                  <b>{t('authoring')}</b>
                  <span className="muted small">{mk ? 'Вежба рачно: чекори, проверки, прилози' : 'A lab by hand: steps, checks, attachments'}</span>
                </button>
              </div>
            </section>
          </div>
        </div>
      </main>

      <footer className="home-foot muted small">
        {mk
          ? `Верзија ${APP_VERSION}. Шеми, симулација, клупа NI ELVIS II+ и водени вежби. Работи локално во прелистувачот; проектите, нацртите и PDF-упатствата се зачувуваат само во овој прелистувач (IndexedDB). Панелите на инструментите се оригинални и го следат текот на работа на NI ELVISmx; не е потребен софтвер од National Instruments. NI ELVIS е заштитен знак на National Instruments.`
          : `Version ${APP_VERSION}. Schematics, simulation, an NI ELVIS II+ bench and guided labs. Runs locally in the browser; projects, drafts and PDF handouts are stored only in this browser (IndexedDB). The instrument panels are original and follow the NI ELVISmx workflow; no National Instruments software is required. NI ELVIS is a trademark of National Instruments.`}
      </footer>
    </div>
  );
}
