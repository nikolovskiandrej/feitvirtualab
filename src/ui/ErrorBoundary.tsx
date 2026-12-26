// What the user sees when a screen fails to load or to draw, instead of an empty page. The work itself is safe: every
// change is written to this browser's backup copy as it is made (storage/journal.ts), whatever happens to the screen.
import { Component, ErrorInfo, ReactNode } from 'react';
import { useStore } from './store';

/** a part of the program could not be fetched: no connection, an ended sign-in, or a newer version on the server */
const notLoaded = (e: Error) => /dynamically imported module|importing a module script|module script failed|error loading/i.test(e.message);

export class ErrorBoundary extends Component<{ children: ReactNode; /** the 3D view: the flat board is offered instead */ flat?: () => void }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }
  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('screen failed', error, info.componentStack);
  }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const mk = useStore.getState().locale === 'mk';
    const { flat } = this.props;
    const what = notLoaded(error)
      ? mk
        ? 'Дел од апликацијата не се вчита. Проверете ја врската и вчитајте ја страницата повторно.'
        : 'A part of the application did not load. Check the connection and reload the page.'
      : mk
        ? 'Настана грешка при прикажувањето. Вчитајте ја страницата повторно.'
        : 'Something went wrong while drawing this screen. Reload the page.';
    return (
      <div className="screen-error" role="alert" data-testid="screen-error">
        <h2>{flat ? (mk ? '3D приказот не може да се прикаже' : 'The 3D view cannot be shown') : mk ? 'Екранот не може да се прикаже' : 'This screen cannot be shown'}</h2>
        <p>{what}</p>
        <p className="muted">{mk ? 'Вашата работа е зачувана во овој прелистувач.' : 'Your work is stored in this browser.'}</p>
        <div className="row">
          <button className="primary" onClick={() => location.reload()}>
            {mk ? 'Вчитај повторно' : 'Reload'}
          </button>
          {flat ? <button onClick={flat}>{mk ? 'Отвори рамен приказ' : 'Open the flat view'}</button> : null}
        </div>
        <details>
          <summary>{mk ? 'Технички детали' : 'Technical details'}</summary>
          <code>{error.message}</code>
        </details>
      </div>
    );
  }
}
