// Crash journal for the autosave. The autosave writes to IndexedDB 0.7 s after the last edit; an edit made just
// before a reload, a tab close or a crash may therefore never reach it, and an IndexedDB write that starts while
// the page is going away may never commit. So every edit the editor marks for saving is also written, synchronously,
// to localStorage (and once more when the page is hidden). One entry per project:
//
//   key   feit-vlab:journal:<project id>
//   value { format: 'feit-vlab.journal', version: 1, id, rev, writtenAt, project }
//
// Ordering uses the project's save revision (`Project.rev`), never the clock. An entry is removed only after a save
// of the same project with a revision at least as new has committed, so a slower, older save can never remove a
// newer entry. At start-up, before anything reads the project list, `recoverJournal()` folds each entry that is
// newer than the stored copy back into IndexedDB and removes it once that save has committed. Entries that are
// malformed or stale are removed; entries this app cannot read (a newer format) and entries whose save failed are
// kept for a later start. The single key used by builds before 2026-12-07 (a bare project, ordered by updatedAt)
// is read the same way.
import type { Project } from './project';
import { migrateProject, PROJECT_VERSION, revOf } from './project';
import { deleteProject, loadProject, saveProject } from './db';

export const JOURNAL_PREFIX = 'feit-vlab:journal:';
/** the one key written by builds before 2026-12-07 (value: the bare project) */
export const LEGACY_JOURNAL_KEY = 'feit-vlab:journal';
export const JOURNAL_FORMAT = 'feit-vlab.journal';
export const JOURNAL_VERSION = 1;

export interface JournalEntry {
  format: typeof JOURNAL_FORMAT;
  version: number;
  id: string;
  rev: number;
  writtenAt: string;
  project: Project;
}

export const journalKey = (id: string): string => JOURNAL_PREFIX + id;

function store(): Storage | null {
  try {
    return (globalThis as { localStorage?: Storage }).localStorage ?? null;
  } catch {
    return null; // storage disabled for this origin
  }
}

/** write the project's journal entry; false when it cannot be written (storage full or disabled: the regular save still runs) */
export function writeJournal(p: Project): boolean {
  const s = store();
  if (!s) return false;
  const entry: JournalEntry = { format: JOURNAL_FORMAT, version: JOURNAL_VERSION, id: p.id, rev: revOf(p), writtenAt: new Date().toISOString(), project: p };
  try {
    s.setItem(journalKey(p.id), JSON.stringify(entry));
    return true;
  } catch {
    return false;
  }
}

/**
 * A save of project `id` at revision `savedRev` has committed: drop its journal entry unless the entry holds a
 * newer revision (an edit made while that save was in flight). Other projects' entries are never touched.
 */
export function clearJournal(id: string, savedRev: number): void {
  const s = store();
  if (!s) return;
  try {
    const k = journalKey(id);
    const raw = s.getItem(k);
    if (raw === null) return;
    let entryRev = Number.NaN;
    try {
      entryRev = (JSON.parse(raw) as { rev?: unknown }).rev as number;
    } catch {
      /* unreadable entry: superseded by the committed save */
    }
    if (Number.isSafeInteger(entryRev) && entryRev > savedRev) return;
    s.removeItem(k);
  } catch {
    /* storage disabled */
  }
}

/** delete a project for good: with its journal entry, which would otherwise bring it back at the next start */
export async function removeProject(id: string): Promise<void> {
  await deleteProject(id);
  clearJournal(id, Number.MAX_SAFE_INTEGER);
}

/** is the journal copy newer than the stored one? revisions when both have one, otherwise the save time */
export function journalIsNewer(j: Project, stored: Project | null): boolean {
  if (!stored) return true;
  if (j.rev !== undefined && stored.rev !== undefined) return j.rev > stored.rev;
  return j.updatedAt > stored.updatedAt;
}

type Parsed = { ok: true; project: Project } | { ok: false; reason: 'malformed' | 'unsupported'; detail: string };

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

function parseProject(raw: unknown): Parsed {
  if (isObj(raw) && typeof raw.version === 'number' && raw.version > PROJECT_VERSION) return { ok: false, reason: 'unsupported', detail: `project version ${raw.version}` };
  const m = migrateProject(raw);
  return m.ok ? { ok: true, project: m.project } : { ok: false, reason: 'malformed', detail: m.errors[0] ?? 'invalid project' };
}

/** read and validate one entry (new or legacy format) */
export function parseEntry(key: string, text: string): Parsed {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'malformed', detail: 'not JSON' };
  }
  if (key === LEGACY_JOURNAL_KEY) return parseProject(raw);
  if (!isObj(raw) || raw.format !== JOURNAL_FORMAT || typeof raw.version !== 'number') return { ok: false, reason: 'malformed', detail: 'not a journal entry' };
  if (raw.version > JOURNAL_VERSION) return { ok: false, reason: 'unsupported', detail: `journal version ${raw.version}` };
  const id = key.slice(JOURNAL_PREFIX.length);
  if (raw.id !== id || !Number.isSafeInteger(raw.rev) || (raw.rev as number) < 0) return { ok: false, reason: 'malformed', detail: 'id or revision' };
  const p = parseProject(raw.project);
  if (!p.ok) return p;
  if (p.project.id !== id) return { ok: false, reason: 'malformed', detail: 'entry holds another project' };
  p.project.rev = raw.rev as number;
  return p;
}

/** the valid journal copy of one project, if any (for opening a project whose last save failed in this session) */
export function readJournal(id: string): Project | null {
  const s = store();
  if (!s) return null;
  try {
    const raw = s.getItem(journalKey(id));
    if (raw === null) return null;
    const p = parseEntry(journalKey(id), raw);
    return p.ok ? p.project : null;
  } catch {
    return null;
  }
}

export interface RecoveryReport {
  /** projects whose newer journal copy is now stored */
  recovered: Array<{ id: string; title: string; rev: number }>;
  /** entries removed without being applied */
  discarded: Array<{ key: string; reason: 'stale' | 'malformed'; detail?: string }>;
  /** entries left in place for a later start */
  kept: Array<{ key: string; reason: 'unsupported' | 'storage' | 'deferred'; detail?: string }>;
}

/**
 * Fold the journal left by an interrupted session into IndexedDB. Run once at start-up before the project list or
 * a project is read. Safe to repeat: an applied entry is removed after its save commits, and an entry that is not
 * newer than the stored copy is removed without writing. `canApply` is asked just before each write; when it
 * returns false (the caller gave up waiting) nothing more is written and the entries stay for the next start.
 */
export async function recoverJournal(opts: { canApply?: () => boolean } = {}): Promise<RecoveryReport> {
  const report: RecoveryReport = { recovered: [], discarded: [], kept: [] };
  const s = store();
  if (!s) return report;
  let keys: string[] = [];
  try {
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (k !== null && (k.startsWith(JOURNAL_PREFIX) || k === LEGACY_JOURNAL_KEY)) keys.push(k);
    }
  } catch {
    return report;
  }
  // current-format entries first; a legacy entry for the same project is then compared with the result
  keys = [...keys.filter((k) => k !== LEGACY_JOURNAL_KEY).sort(), ...keys.filter((k) => k === LEGACY_JOURNAL_KEY)];
  const drop = (k: string) => {
    try {
      s.removeItem(k);
    } catch {
      /* storage disabled */
    }
  };
  for (const key of keys) {
    let text: string | null = null;
    try {
      text = s.getItem(key);
    } catch {
      text = null;
    }
    if (text === null) continue;
    const parsed = parseEntry(key, text);
    if (!parsed.ok) {
      if (parsed.reason === 'unsupported') report.kept.push({ key, reason: 'unsupported', detail: parsed.detail });
      else {
        drop(key);
        report.discarded.push({ key, reason: 'malformed', detail: parsed.detail });
      }
      continue;
    }
    const p = parsed.project;
    let stored: Project | null;
    try {
      stored = await loadProject(p.id);
    } catch (e) {
      report.kept.push({ key, reason: 'storage', detail: e instanceof Error ? e.message : String(e) });
      continue;
    }
    if (!journalIsNewer(p, stored)) {
      drop(key);
      report.discarded.push({ key, reason: 'stale' });
      continue;
    }
    if (opts.canApply && !opts.canApply()) {
      report.kept.push({ key, reason: 'deferred' });
      continue;
    }
    try {
      await saveProject(p);
    } catch (e) {
      report.kept.push({ key, reason: 'storage', detail: e instanceof Error ? e.message : String(e) });
      continue;
    }
    // remove only what was applied: a newer entry written meanwhile (another tab) stays for its own recovery
    try {
      if (s.getItem(key) === text) s.removeItem(key);
    } catch {
      /* storage disabled */
    }
    report.recovered.push({ id: p.id, title: p.title, rev: revOf(p) });
  }
  return report;
}
