// Shell header of the screens around the workbench: the mark and name, the main navigation (dashboard, lab library,
// tools) and the settings (language, motion). The workbench and the tool screens keep their own toolbars.
import { useStore } from './store';
import type { Screen } from './store';
import { BrandMark } from './Brand';
import { Settings } from './Settings';

type Locale = 'mk' | 'en';

export function AppHeader({ active }: { active: Screen }) {
  const locale = useStore((s) => s.locale) as Locale;
  const S = useStore.getState;
  const mk = locale === 'mk';
  const nav: Array<[Screen, string, string]> = [
    ['home', mk ? 'Почетна' : 'Dashboard', 'nav-home'],
    ['library', mk ? 'Библиотека на вежби' : 'Lab library', 'nav-library'],
  ];
  return (
    <header className="appbar" data-testid="appbar">
      <button className="appbar-brand" onClick={() => S().go('home')} aria-label={mk ? 'Virtual Lab — почетна' : 'Virtual Lab — dashboard'}>
        <BrandMark size={26} />
        <span>Virtual Lab</span>
      </button>
      <nav aria-label={mk ? 'Главна навигација' : 'Main navigation'}>
        <ul>
          {nav.map(([s, label, id]) => (
            <li key={s}>
              <a
                href={s === 'home' ? '#/' : `#/${s}`}
                aria-current={active === s ? 'page' : undefined}
                data-testid={id}
                onClick={(e) => {
                  e.preventDefault();
                  S().go(s);
                }}
              >
                {label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <div className="appbar-set">
        <Settings />
        {active === 'home' ? (
          <span className="appbar-credit" data-testid="credit">
            {mk ? 'направено од Андреј Николовски' : 'made by Andrej Nikolovski'}
          </span>
        ) : null}
      </div>
    </header>
  );
}
