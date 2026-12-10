// Address-bar routes for the screens around the workbench. `#/library`, `#/draft/<id>` and `#/tools/<tool>` follow
// the screen; `#/project/<id>` and `#/lab/<id>` are direct links that open a saved project or a lab (its latest
// saved attempt, otherwise a new attempt in “Покажи ми”: a shared lab link is followed step by step). The workbench itself does not write the address, so a reload
// returns to the dashboard, where recovery notices and recent work are shown. Other fragments (`#main`) are ignored.
import type { Screen, State } from './store';
import { findExercise, useStore } from './store';
import { listProjects, loadProject } from '../storage/db';

export type Route = { name: 'home' } | { name: 'library'; subject?: string } | { name: 'draft'; id: string } | { name: 'tool'; tool: Screen } | { name: 'project'; id: string } | { name: 'lab'; id: string };

const TOOLS: Screen[] = ['authoring', 'logic', 'uncertainty', 'intro'];

export function parseHash(h: string): Route | null {
  if (h === '' || h === '#' || h === '#/') return { name: 'home' };
  if (!h.startsWith('#/')) return null;
  const [a, b] = h
    .slice(2)
    .split('/')
    .map((x) => {
      try {
        return decodeURIComponent(x);
      } catch {
        return x;
      }
    });
  if (a === 'library') return { name: 'library', ...(b ? { subject: b } : {}) };
  if (a === 'draft' && b) return { name: 'draft', id: b };
  if (a === 'tools' && TOOLS.includes(b as Screen)) return { name: 'tool', tool: b as Screen };
  if (a === 'project' && b) return { name: 'project', id: b };
  if (a === 'lab' && b) return { name: 'lab', id: b };
  return { name: 'home' };
}

export function hashOf(s: Pick<State, 'screen' | 'draftId'>): string | null {
  switch (s.screen) {
    case 'home':
      return '';
    case 'library':
      return '#/library';
    case 'review':
      return s.draftId ? `#/draft/${encodeURIComponent(s.draftId)}` : '';
    case 'work':
      return null; // left as it is (a direct link stays usable; otherwise the dashboard)
    default:
      return `#/tools/${s.screen}`;
  }
}

/** the screen a route names; returns false when the target does not exist */
export async function applyRoute(r: Route): Promise<boolean> {
  const S = useStore.getState;
  switch (r.name) {
    case 'home':
      S().go('home');
      return true;
    case 'library':
      useStore.setState({ libSubject: r.subject ?? S().libSubject });
      S().go('library');
      return true;
    case 'draft':
      S().openDraft(r.id);
      return true;
    case 'tool':
      S().go(r.tool);
      return true;
    case 'project': {
      const p = await loadProject(r.id).catch(() => null);
      if (!p) return false;
      S().openProject(p);
      return true;
    }
    case 'lab': {
      await S().loadCustom();
      const ex = findExercise(r.id, S().custom);
      if (!ex) return false;
      const saved = (await listProjects().catch(() => [])).find((m) => m.lesson === ex.id);
      const p = saved ? await loadProject(saved.id).catch(() => null) : null;
      if (p) S().openProject(p);
      else S().startLesson(ex, 'demo');
      return true;
    }
  }
}

/** keep the address bar and the screen in step (called once from the app shell) */
export function startRouting(): () => void {
  let applying = false;
  const write = (s: State) => {
    if (applying) return;
    const h = hashOf(s);
    if (h === null) {
      // the workbench opened from a screen: drop that screen's fragment so a reload lands on the dashboard
      if (!/^#\/(project|lab)\//.test(location.hash)) history.replaceState(history.state, '', location.pathname + location.search);
      return;
    }
    const cur = /^#\/|^$/.test(location.hash) ? location.hash : '';
    if (cur === h) return;
    history.pushState(null, '', h || location.pathname + location.search);
  };
  const follow = () => {
    const r = parseHash(location.hash);
    if (!r) return;
    applying = true;
    void applyRoute(r)
      .catch(() => false)
      .then((ok) => {
        if (!ok) {
          useStore.getState().say(useStore.getState().locale === 'mk' ? 'Врската води до проект или вежба што не постои во овој прелистувач.' : 'The link points to a project or lab that does not exist in this browser.');
          history.replaceState(null, '', location.pathname + location.search);
          useStore.getState().go('home');
        }
      })
      .finally(() => {
        applying = false;
        if (useStore.getState().routing) useStore.setState({ routing: false });
      });
  };
  const unsub = useStore.subscribe((s, prev) => {
    if (s.screen !== prev.screen || s.draftId !== prev.draftId) write(s);
  });
  window.addEventListener('hashchange', follow);
  window.addEventListener('popstate', follow);
  if (location.hash && location.hash !== '#/') follow();
  return () => {
    unsub();
    window.removeEventListener('hashchange', follow);
    window.removeEventListener('popstate', follow);
  };
}
