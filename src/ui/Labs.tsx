// Lab library: the built-in course labs and imported ones, by course, with local progress, practice and the
// worked demonstration („Покажи ми“ for every step). Reached deliberately from the navigation, not the dashboard.
import { useEffect, useMemo, useState } from 'react';
import { useStore } from './store';
import { t, tr, SUBJECT_TITLES } from '../i18n/i18n';
import { LIBRARY } from '../lessons/library';
import type { Exercise } from '../lessons/schema';
import { listProjects, loadProject, ProjectMeta } from '../storage/db';
import { BOARDS } from '../bench/boards';
import { Rich } from './Rich';
import { AppHeader } from './AppHeader';

type Locale = 'mk' | 'en';

export const SUBJECTS = ['OET', 'OEK', 'E1', 'MEP', 'LD', 'DIE', 'E2'];

export function LessonCard({ ex, metas, custom }: { ex: Exercise; metas: ProjectMeta[]; custom: boolean }) {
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
          <a
            className="lab-link"
            href={`#/lab/${encodeURIComponent(ex.id)}`}
            title={locale === 'mk' ? 'Директна врска до вежбата (го отвора последниот обид)' : 'Direct link to the lab (opens the latest attempt)'}
          >
            <Rich text={tr(ex.title, locale)} />
          </a>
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

export default function Labs() {
  const locale = useStore((s) => s.locale) as Locale;
  const custom = useStore((s) => s.custom);
  const subj = useStore((s) => s.libSubject);
  const setSubj = (v: string) => useStore.setState({ libSubject: v });
  const [metas, setMetas] = useState<ProjectMeta[]>([]);
  const [q, setQ] = useState('');
  useEffect(() => {
    void listProjects()
      .then(setMetas)
      .catch(() => setMetas([]));
  }, []);
  const all = useMemo(() => [...LIBRARY.map((ex) => ({ ex, custom: false })), ...custom.map((ex) => ({ ex, custom: true }))], [custom]);
  const shown = all.filter(({ ex }) => (!subj || ex.subject === subj) && (!q || `${tr(ex.title, 'mk')} ${tr(ex.title, 'en')} ${ex.number ?? ''} ${ex.topics.join(' ')}`.toLowerCase().includes(q.toLowerCase())));
  const mk = locale === 'mk';
  return (
    <div className="home labs" data-testid="library">
      <AppHeader active="library" />
      <main id="main" className="page">
        <header className="page-head">
          <h1>{mk ? 'Библиотека на вежби' : 'Lab library'}</h1>
          <p className="muted">{mk ? 'Вежбите по предмети, вашиот напредок и внесените вежби. „Покажи ми“ го изведува секој чекор; користете го намерно, по сопствен обид.' : 'Labs by course, your progress and imported labs. “Show me” performs each step; use it deliberately, after your own attempt.'}</p>
        </header>
        <section className="courses" aria-labelledby="h-courses">
          <h2 id="h-courses" className="sr-only">
            {t('courses')}
          </h2>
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
          {!shown.length ? <p className="muted">{mk ? 'Нема вежби за овој филтер.' : 'No labs match this filter.'}</p> : null}
        </section>
      </main>
    </div>
  );
}
