// The settings of the shell (language, reduced motion): one button in the header and a dialog with the same controls
// and the same stored values as before. The browser returns the focus to the button when the dialog closes.
import { useRef } from 'react';
import { useStore } from './store';
import { t } from '../i18n/i18n';

const LANGS = [
  ['mk', 'Македонски'],
  ['en', 'English'],
] as const;

export function Settings() {
  const locale = useStore((s) => s.locale);
  const reducedMotion = useStore((s) => s.reducedMotion);
  const dialog = useRef<HTMLDialogElement>(null);
  const S = useStore.getState;
  return (
    <>
      <button className="mini ghost" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()} data-testid="btn-settings">
        {t('settings')}
      </button>
      <dialog ref={dialog} className="settings" aria-labelledby="h-settings" onClick={(e) => (e.target === e.currentTarget ? e.currentTarget.close() : undefined)} data-testid="settings">
        <form method="dialog">
          <h2 id="h-settings">{t('settings')}</h2>
          <fieldset>
            <legend>{t('language')}</legend>
            {LANGS.map(([id, name]) => (
              <label key={id} lang={id}>
                <input type="radio" name="locale" value={id} checked={locale === id} onChange={() => S().setLocale(id)} /> {name}
              </label>
            ))}
          </fieldset>
          <label>
            <input type="checkbox" checked={reducedMotion} onChange={(e) => S().set('reducedMotion', e.target.checked)} /> {t('reducedMotion')}
          </label>
          <button>{t('close')}</button>
        </form>
      </dialog>
    </>
  );
}
