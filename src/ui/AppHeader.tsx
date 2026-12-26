// Shell header of the screens around the workbench: the mark and name, the main navigation (dashboard, lab library,
// tools) and the language / motion settings. The workbench and the tool screens keep their own toolbars.
import { useState } from 'react';
import { useStore } from './store';
import { signOut } from './auth';
import type { Screen } from './store';
import { t } from '../i18n/i18n';
import { BrandMark } from './Brand';

type Locale = 'mk' | 'en';

export function AppHeader({ active }: { active: Screen }) {
  const locale = useStore((s) => s.locale) as Locale;
  const reducedMotion = useStore((s) => s.reducedMotion);
  const auth = useStore((s) => s.auth);
  const [stuck, setStuck] = useState(false);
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
        <div className="seg" role="group" aria-label={t('language')}>
          <button className={locale === 'mk' ? 'on' : ''} aria-pressed={locale === 'mk'} onClick={() => S().setLocale('mk')}>
            МК
          </button>
          <button className={locale === 'en' ? 'on' : ''} aria-pressed={locale === 'en'} onClick={() => S().setLocale('en')}>
            EN
          </button>
        </div>
        <label className="small motion">
          <input type="checkbox" checked={reducedMotion} onChange={(e) => S().set('reducedMotion', e.target.checked)} /> {t('reducedMotion')}
        </label>
        {auth ? (
          <div className="appbar-acct" data-testid="account">
            <span className="acct-name" title={mk ? 'Најавен корисник' : 'Signed-in user'}>
              <span className="acct-dot" aria-hidden="true" />
              {auth.user}
            </span>
            <button className="mini ghost" onClick={() => void signOut().then((ok) => setStuck(!ok))} data-testid="btn-logout">
              {mk ? 'Одјави се' : 'Sign out'}
            </button>
            {stuck ? (
              <span className="acct-error" role="alert">
                {mk ? 'Одјавувањето не успеа. Проверете ја врската.' : 'Sign-out failed. Check the connection.'}
              </span>
            ) : null}
          </div>
        ) : null}
        {active === 'home' ? (
          <span className="appbar-credit" data-testid="credit">
            {mk ? 'направено од Андреј Николовски' : 'made by Andrej Nikolovski'}
          </span>
        ) : null}
      </div>
    </header>
  );
}
