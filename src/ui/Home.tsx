// Start screen: new circuit / bench, the course library with local progress, recent projects, import with a
// preview of what the file contains, and the extra tools.
import { useEffect, useMemo, useState } from 'react';
import { useStore } from './store';
import { t, tr, SUBJECT_TITLES } from '../i18n/i18n';
import { LIBRARY, LESSON_BY_ID } from '../lessons/library';
import type { Exercise } from '../lessons/schema';
import { deleteProject, listProjects, loadProject, ProjectMeta, putExercise, putAttachment } from '../storage/db';
import { exportProject, importProject, Project } from '../storage/project';
import { describeExercise, importExercise, ImportedAttachment } from '../storage/exerciseFile';
import { downloadText, readTextFile, safeName } from './files';
import { APP_VERSION } from '../version';
import { BOARDS } from '../bench/boards';
import { newId } from '../circuit/doc';
import { Rich } from './Rich';

type Locale = 'mk' | 'en';

type Pending =
  | { kind: 'project'; project: Project; warnings: string[]; name: string }
  | { kind: 'exercise'; exercise: Exercise; attachments: ImportedAttachment[]; warnings: string[]; name: string; replaces: boolean }
  | { kind: 'error'; errors: string[]; name: string };

const SUBJECTS = ['OET', 'OEK', 'E1', 'MEP', 'LD', 'DIE', 'E2'];

function LessonCard({ ex, metas, custom }: { ex: Exercise; metas: ProjectMeta[]; custom: boolean }) {
  const locale = useStore((s) => s.locale) as Locale;
  const S = useStore.getState;
  const saved = metas.filter((m) => m.lesson === ex.id);
  const best = saved.reduce<ProjectMeta | null>((a, m) => (!a || (m.done ?? 0) > (a.done ?? 0) ? m : a), null);
  const latest = saved[0];
  const total = ex.steps.length;
  const done = best?.done ?? 0;
  const resume = async () => {
    if (!latest) return;
    const p = await loadProject(latest.id).catch(() => null);
    if (p) S().openProject(p);
  };
  return (
    <li className="lcard" data-testid={`lesson-${ex.id}`}>
      <div className="lnum">{ex.number ?? ex.subject}</div>
      <div className="lbody">
        <b>
          <Rich text={tr(ex.title, locale)} />
        </b>
        <p className="muted small">
          <Rich text={tr(ex.summary, locale)} />
        </p>
        <div className="badges">
          <span className={`badge ${ex.sourceBacked ? 'src' : 'orig'}`}>{ex.sourceBacked ? t('sourceBacked') : locale === 'mk' ? 'оригинална вежба' : 'original lab'}</span>
          {custom ? <span className="badge">{locale === 'mk' ? 'увезена' : 'imported'}</span> : null}
          <span className="badge">{ex.workspace === 'bench' ? tr(BOARDS[ex.board ?? 'ni-elvis-2plus'].title, locale) : locale === 'mk' ? '2D шема' : '2D schematic'}</span>
          {ex.minutes ? <span className="badge">~{ex.minutes} min</span> : null}
        </div>
      </div>
      <div className="lprog" aria-label={locale === 'mk' ? 'напредок' : 'progress'}>
        {saved.length ? (
          <>
            <span className="bar">
              <i style={{ width: `${(100 * done) / Math.max(1, total)}%` }} />
            </span>
            <span className="small">
              {done}/{total}
            </span>
          </>
        ) : null}
      </div>
      <div className="lact">
        {latest ? (
          <button className="primary" onClick={() => void resume()} data-testid={`resume-${ex.id}`}>
            {t('resume')}
          </button>
        ) : null}
        <button className={latest ? '' : 'primary'} onClick={() => S().startLesson(ex, 'practice')} data-testid={`practice-${ex.id}`}>
          {t('modePractice')}
        </button>
        <button onClick={() => S().startLesson(ex, 'demo')} data-testid={`demo-${ex.id}`}>
          {t('modeDemo')}
        </button>
        <button onClick={() => S().startLesson(ex, 'free')} title={locale === 'mk' ? 'Со деловите од вежбата, без чекори' : 'With the lab’s parts, without steps'}>
          {t('modeFree')}
        </button>
      </div>
    </li>
  );
}

export function Home() {
  const locale = useStore((s) => s.locale) as Locale;
  const custom = useStore((s) => s.custom);
  const reducedMotion = useStore((s) => s.reducedMotion);
  const recovered = useStore((s) => s.recovered);
  const recoveryKept = useStore((s) => s.recoveryKept);
  const S = useStore.getState;
  const [metas, setMetas] = useState<ProjectMeta[]>([]);
  const [listErr, setListErr] = useState<string | null>(null);
  const [subj, setSubj] = useState<string>('');
  const [q, setQ] = useState('');
  const [pending, setPending] = useState<Pending | null>(null);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);

  const refresh = () =>
    listProjects()
      .then((m) => {
        setMetas(m);
        setListErr(null);
      })
      .catch((e) => setListErr(e instanceof Error ? e.message : String(e)));
  useEffect(() => {
    void refresh();
  }, []);

  const all = useMemo(() => [...LIBRARY.map((ex) => ({ ex, custom: false })), ...custom.map((ex) => ({ ex, custom: true }))], [custom]);
  const shown = all.filter(({ ex }) => (!subj || ex.subject === subj) && (!q || `${tr(ex.title, 'mk')} ${tr(ex.title, 'en')} ${ex.number ?? ''} ${ex.topics.join(' ')}`.toLowerCase().includes(q.toLowerCase())));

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
      await putExercise(pending.exercise);
      for (const a of pending.attachments) await putAttachment({ id: newId('att'), exerciseId: pending.exercise.id, name: a.name, type: a.type, size: a.size, data: a.data, addedAt: new Date().toISOString() });
      await S().loadCustom();
      S().say(locale === 'mk' ? `Вежбата „${tr(pending.exercise.title, locale)}“ е увезена.` : `Lab “${tr(pending.exercise.title, locale)}” imported.`);
      setSubj(pending.exercise.subject);
      setPending(null);
    }
  };

  const exportMeta = async (id: string) => {
    const p = await loadProject(id);
    if (!p) return;
    downloadText(`${safeName(p.title)}.feitlab.json`, await exportProject(p, APP_VERSION));
  };

  return (
    <div className="home" data-testid="home">
      <header className="home-head">
        <div>
          <h1>{t('app')}</h1>
          <p className="muted">{locale === 'mk' ? 'Шеми, симулација, клупа NI ELVIS II+ и водени лабораториски вежби — локално, без интернет и без сметка.' : 'Schematics, simulation, an NI ELVIS II+ bench and guided labs — local, offline, no account.'}</p>
        </div>
        <div className="settings row">
          <div className="seg" role="group" aria-label={t('language')}>
            <button className={locale === 'mk' ? 'on' : ''} aria-pressed={locale === 'mk'} onClick={() => S().setLocale('mk')}>
              МК
            </button>
            <button className={locale === 'en' ? 'on' : ''} aria-pressed={locale === 'en'} onClick={() => S().setLocale('en')}>
              EN
            </button>
          </div>
          <label className="small">
            <input type="checkbox" checked={reducedMotion} onChange={(e) => S().set('reducedMotion', e.target.checked)} /> {t('reducedMotion')}
          </label>
        </div>
      </header>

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

      <section className="start" aria-labelledby="h-start">
        <h2 id="h-start">{t('start')}</h2>
        <div className="start-grid">
          <button className="startcard" onClick={() => S().newProject('2d')} data-testid="new-2d">
            <b>{t('newSchematic')}</b>
            <span className="muted small">{locale === 'mk' ? 'Цртање шема, DC/AC/временска/логичка анализа, графици и дијагноза' : 'Draw a schematic; DC/AC/transient/logic analysis, plots and diagnosis'}</span>
          </button>
          <button className="startcard" onClick={() => S().newProject('bench', 'ni-elvis-2plus')} data-testid="new-ni">
            <b>NI ELVIS II+</b>
            <span className="muted small">{locale === 'mk' ? 'Плоча за прототипови: VPS, FGEN, DMM, осцилоскоп, DIO, LED0–7' : 'Prototyping board: VPS, FGEN, DMM, scope, DIO, LED0–7'}</span>
          </button>
          <button className="startcard" onClick={() => S().newProject('bench', 'breadboard-830')} data-testid="new-classic">
            <b>{locale === 'mk' ? 'Класична клупа (Е1)' : 'Classic bench (E1)'}</b>
            <span className="muted small">{locale === 'mk' ? 'Прототипна плоча 830, двојно напојување, генератор, осцилоскоп, DMM; Arduino/Pico модули' : 'Breadboard 830, dual supply, generator, scope, DMM; Arduino/Pico modules'}</span>
          </button>
          <button className="startcard" onClick={() => S().newProject('bench', 'breadboard-830-split')} data-testid="new-split">
            <b>{tr(BOARDS['breadboard-830-split'].title, locale)}</b>
            <span className="muted small">{tr(BOARDS['breadboard-830-split'].notes, locale)}</span>
          </button>
          <label className="startcard file" data-testid="import">
            <b>{t('importFile')}</b>
            <span className="muted small">{locale === 'mk' ? 'Проект (.feitlab.json) или вежба (.feitex.json); прво се прикажува содржината' : 'Project (.feitlab.json) or lab (.feitex.json); the contents are shown first'}</span>
            <input
              type="file"
              accept=".json,application/json"
              onChange={(e) => {
                void onFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </label>
        </div>
      </section>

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

      <section className="courses" aria-labelledby="h-courses">
        <h2 id="h-courses">{t('courses')}</h2>
        <div className="filters row wrap">
          <div className="seg" role="group" aria-label={t('allCourses')}>
            <button className={!subj ? 'on' : ''} aria-pressed={!subj} onClick={() => setSubj('')}>
              {t('allCourses')}
            </button>
            {SUBJECTS.map((s) => (
              <button key={s} className={subj === s ? 'on' : ''} aria-pressed={subj === s} onClick={() => setSubj(s)} title={tr(SUBJECT_TITLES[s], locale)} data-testid={`subj-${s}`}>
                {s}
              </button>
            ))}
          </div>
          <input type="search" placeholder={t('search')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('search')} />
        </div>
        {SUBJECTS.filter((s) => !subj || s === subj).map((s) => {
          const items = shown.filter(({ ex }) => ex.subject === s);
          if (!items.length) return null;
          return (
            <div key={s} className="subject">
              <h3>
                {s} — {tr(SUBJECT_TITLES[s], locale)} <span className="muted small">({items.length})</span>
              </h3>
              <ul className="lessons">
                {items.map(({ ex, custom: c }) => (
                  <LessonCard key={ex.id} ex={ex} metas={metas} custom={c} />
                ))}
              </ul>
            </div>
          );
        })}
        {!shown.length ? <p className="muted">{locale === 'mk' ? 'Нема вежби за овој филтер.' : 'No labs match this filter.'}</p> : null}
      </section>

      <section className="recent" aria-labelledby="h-recent">
        <h2 id="h-recent">{t('recent')}</h2>
        {listErr ? <p className="err">{listErr}</p> : null}
        {!metas.length ? <p className="muted">{t('noRecent')}</p> : null}
        <ul className="recent-list">
          {metas.slice(0, 30).map((m) => (
            <li key={m.id} data-testid="recent-item">
              <button className="linkish" onClick={() => void loadProject(m.id).then((p) => p && S().openProject(p)).catch((e) => setListErr(String(e)))}>
                <b>{m.title}</b>
              </button>
              <span className="muted small">
                {new Date(m.updatedAt).toLocaleString(locale === 'mk' ? 'mk-MK' : 'en-GB')} · {m.board ? tr(BOARDS[m.board as keyof typeof BOARDS]?.title, locale) : '2D'}
                {m.lesson ? ` · ${LESSON_BY_ID[m.lesson]?.number ?? m.lesson} (${m.done ?? 0}/${LESSON_BY_ID[m.lesson]?.steps.length ?? '?'})` : ''}
              </span>
              <span className="spacer" />
              <button className="mini" onClick={() => void exportMeta(m.id)}>
                {t('exportFile')}
              </button>
              {confirmDel === m.id ? (
                <>
                  <button
                    className="mini danger"
                    onClick={() =>
                      void deleteProject(m.id).then(() => {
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

      <section className="tools" aria-labelledby="h-tools">
        <h2 id="h-tools">{locale === 'mk' ? 'Алатки' : 'Tools'}</h2>
        <div className="start-grid">
          <button className="startcard" onClick={() => S().go('intro')} data-testid="go-intro">
            <b>{t('intro')}</b>
            <span className="muted small">{locale === 'mk' ? 'Прототипна плоча, VCC/GND, шема наспроти распоред, мерење' : 'Breadboard, VCC/GND, schematic vs layout, measuring'}</span>
          </button>
          <button className="startcard" onClick={() => S().go('logic')} data-testid="go-logic">
            <b>{t('logicTools')}</b>
            <span className="muted small">{locale === 'mk' ? 'Табела на вистинитост, Карноова мапа, Де Морган, само NAND' : 'Truth table, Karnaugh map, De Morgan, NAND-only'}</span>
          </button>
          <button className="startcard" onClick={() => S().go('uncertainty')} data-testid="go-uncertainty">
            <b>{t('uncertainty')}</b>
            <span className="muted small">{locale === 'mk' ? 'Тип А и тип Б, комбинирана и проширена неодреденост' : 'Type A and type B, combined and expanded uncertainty'}</span>
          </button>
          <button className="startcard" onClick={() => S().go('authoring')} data-testid="go-authoring">
            <b>{t('authoring')}</b>
            <span className="muted small">{locale === 'mk' ? 'Нова вежба од лабораториски лист: чекори, проверки, прилози' : 'A new lab from a sheet: steps, checks, attachments'}</span>
          </button>
        </div>
      </section>

      <footer className="home-foot muted small">
        {locale === 'mk'
          ? `Верзија ${APP_VERSION}. Работи локално во прелистувачот; проектите се зачувуваат во овој прелистувач (IndexedDB). Панелите на инструментите се оригинални и го следат текот на работа на NI ELVISmx; не е потребен софтвер од National Instruments. NI ELVIS е заштитен знак на National Instruments.`
          : `Version ${APP_VERSION}. Runs locally in the browser; projects are stored in this browser (IndexedDB). The instrument panels are original and follow the NI ELVISmx workflow; no National Instruments software is required. NI ELVIS is a trademark of National Instruments.`}
      </footer>
    </div>
  );
}
