// Entry point: local styles (KaTeX CSS and fonts are bundled from node_modules), crash-journal recovery, persisted
// settings, custom labs.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'katex/dist/katex.min.css';
import './ui/styles.css';
import { App } from './ui/App';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { restoreSettings, useStore } from './ui/store';
import { recoverJournal, RecoveryReport } from './storage/journal';
import { unlockFromUrl } from './ui/owner';

const root = document.getElementById('root');
if (!root) throw new Error('#root missing');

/** longest wait for the journal recovery before the app starts anyway (the journal then stays for the next start) */
const RECOVERY_WAIT_MS = 5000;

async function recover(): Promise<RecoveryReport | null> {
  let gaveUp = false;
  const timer = new Promise<null>((r) => setTimeout(() => r(null), RECOVERY_WAIT_MS));
  const work = recoverJournal({ canApply: () => !gaveUp }).catch(() => null);
  const report = await Promise.race([work, timer]);
  if (!report) gaveUp = true; // a late recovery writes nothing more: no change under an already open project list
  return report;
}

async function boot(): Promise<void> {
  // The last edits of an interrupted session go back into storage before anything reads the project list or opens
  // a project, so the home screen and the editor never start from the stale stored copy.
  await unlockFromUrl().catch(() => undefined);
  const report = await recover();
  if (report && (report.recovered.length || report.kept.some((k) => k.reason === 'storage'))) {
    useStore.setState({ recovered: report.recovered.map(({ id, title }) => ({ id, title })), recoveryKept: report.kept.filter((k) => k.reason === 'storage').length });
  }
  void restoreSettings();
  void useStore.getState().loadCustom();
  createRoot(root!).render(
    <StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </StrictMode>,
  );
}

void boot();
