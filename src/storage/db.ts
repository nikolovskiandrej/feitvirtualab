// Local persistence in IndexedDB (no server, no account). Stores: projects, exercises (authored or
// imported labs), attachments (local reference files for authoring), settings and (v2) drafts of labs
// being made from handout PDFs (the PDF itself, its extracted text and the reviewed fields).
// Writes are whole-record puts inside a transaction, so a failed save never leaves a half-written project.
import type { Project } from './project';
import { migrateProject } from './project';
import type { Extracted } from '../handout/types';
import type { DraftSpec } from '../handout/spec';

const DB_NAME = 'feit-virtual-lab';
const DB_VERSION = 2;

/** a lab being made from a handout PDF */
export interface DraftRec {
  id: string;
  /** file name of the handout */
  name: string;
  size: number;
  pdf: Blob;
  createdAt: string;
  updatedAt: string;
  extracted: Extracted;
  spec: DraftSpec;
  /** the exercise made from it (kept in sync when the draft is saved again) */
  exerciseId?: string;
  range?: [number, number];
}
export type DraftMeta = Pick<DraftRec, 'id' | 'name' | 'updatedAt' | 'exerciseId'> & { title: string; template: string; open: number };

export interface AttachmentRec {
  id: string;
  exerciseId: string;
  name: string;
  type: string;
  size: number;
  data: Blob;
  addedAt: string;
}

export interface ProjectMeta {
  id: string;
  title: string;
  updatedAt: string;
  view: '2d' | '3d';
  lesson?: string;
  /** completed lesson steps (for the course browser) */
  done?: number;
  board?: string;
}

let dbp: Promise<IDBDatabase> | null = null;

function idb(): IDBFactory {
  const f = (globalThis as { indexedDB?: IDBFactory }).indexedDB;
  if (!f) throw new Error('IndexedDB is not available in this browser');
  return f;
}

export function openDb(): Promise<IDBDatabase> {
  if (dbp) return dbp;
  const opening = connect();
  dbp = opening;
  // a failed attempt is not remembered: the next save (or “Retry”) opens the database again
  opening.catch(() => {
    if (dbp === opening) dbp = null;
  });
  return opening;
}

function connect(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = idb().open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      // version 1 schema; later versions add stores/indices here, keyed on oldVersion
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('exercises')) db.createObjectStore('exercises', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('attachments')) {
        const s = db.createObjectStore('attachments', { keyPath: 'id' });
        s.createIndex('byExercise', 'exerciseId');
      }
      if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings');
      // version 2: drafts of labs made from handout PDFs
      if (!db.objectStoreNames.contains('drafts')) db.createObjectStore('drafts', { keyPath: 'id' });
    };
    req.onsuccess = () => {
      // another tab upgrading the schema must not be blocked by this connection
      req.result.onversionchange = () => {
        req.result.close();
        dbp = null;
      };
      // closed by the browser (storage cleared, disk error): the next use opens it again
      req.result.onclose = () => {
        dbp = null;
      };
      resolve(req.result);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('database upgrade blocked by another tab'));
  });
}

/** for tests: forget the cached connection */
export function resetDbCache(): void {
  dbp = null;
}

function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void, durability?: IDBTransactionDurability): Promise<T | undefined> {
  return openDb().then(
    (db) =>
      new Promise<T | undefined>((resolve, reject) => {
        const t = durability ? db.transaction(store, mode, { durability }) : db.transaction(store, mode);
        const s = t.objectStore(store);
        let result: T | undefined;
        const r = fn(s);
        if (r) r.onsuccess = () => (result = r.result);
        t.oncomplete = () => resolve(result);
        // a failed request aborts the transaction; only then does `t.error` carry the reason (it is still null at 'error')
        t.onabort = () => reject(t.error ?? new Error('transaction aborted'));
      }),
  );
}

/** the stored copy was changed by another tab since this one read it; nothing was written */
export class SaveConflict extends Error {
  constructor() {
    super('the project was changed in another tab');
    this.name = 'SaveConflict';
  }
}

/**
 * Store a project. Resolves when the transaction has committed with strict durability (flushed to disk where the
 * browser supports it): only then may the autosave report "saved" and drop the crash-journal entry it covers.
 * `base` is the newest stored revision this tab knows of: when the stored copy is newer and was made by another tab,
 * the save is refused with `SaveConflict` (compared and written in one transaction) instead of overwriting that work.
 */
export async function saveProject(p: Project, base?: number): Promise<void> {
  // round-trip through JSON: stored data is plain (no class instances, no functions)
  const plain = JSON.parse(JSON.stringify(p)) as Project;
  let conflict = false;
  let refused: unknown = null; // `put` itself threw: that is the reason to report, not the abort that follows
  await tx<unknown>(
    'projects',
    'readwrite',
    (s) => {
      if (base === undefined) return void s.put(plain);
      const r = s.get(p.id) as IDBRequest<Project | undefined>;
      r.onsuccess = () => {
        const cur = r.result;
        conflict = !!cur && (cur.rev ?? 0) > base && cur.by !== plain.by;
        if (conflict) return;
        try {
          s.put(plain);
        } catch (e) {
          refused = e;
          s.transaction.abort();
        }
      };
    },
    'strict',
  ).catch((e) => {
    throw refused ?? e;
  });
  if (conflict) throw new SaveConflict();
}

export async function loadProject(id: string): Promise<Project | null> {
  const raw = await tx<unknown>('projects', 'readonly', (s) => s.get(id));
  if (!raw) return null;
  const m = migrateProject(raw);
  if (!m.ok) throw new Error(`stored project cannot be opened: ${m.errors.join('; ')}`);
  return m.project;
}

export async function listProjects(): Promise<ProjectMeta[]> {
  const all = (await tx<Project[]>('projects', 'readonly', (s) => s.getAll() as IDBRequest<Project[]>)) ?? [];
  return all
    .map((p) => ({ id: p.id, title: p.title, updatedAt: p.updatedAt, view: p.view, lesson: p.lesson?.exerciseId, done: p.lesson ? Object.keys(p.lesson.done ?? {}).length : undefined, board: p.bench?.board }))
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

export async function deleteProject(id: string): Promise<void> {
  await tx('projects', 'readwrite', (s) => s.delete(id));
}

export async function putExercise(ex: { id: string }): Promise<void> {
  await tx('exercises', 'readwrite', (s) => s.put(JSON.parse(JSON.stringify(ex))));
}

export async function listExercises<T>(): Promise<T[]> {
  return ((await tx<T[]>('exercises', 'readonly', (s) => s.getAll() as IDBRequest<T[]>)) ?? []) as T[];
}

export async function deleteExercise(id: string): Promise<void> {
  await tx('exercises', 'readwrite', (s) => s.delete(id));
}

export async function putAttachment(a: AttachmentRec): Promise<void> {
  await tx('attachments', 'readwrite', (s) => s.put(a));
}

export async function getAttachment(id: string): Promise<AttachmentRec | undefined> {
  return tx<AttachmentRec>('attachments', 'readonly', (s) => s.get(id));
}

export async function listAttachments(exerciseId: string): Promise<AttachmentRec[]> {
  return ((await tx<AttachmentRec[]>('attachments', 'readonly', (s) => s.index('byExercise').getAll(exerciseId) as IDBRequest<AttachmentRec[]>)) ?? []) as AttachmentRec[];
}

export async function deleteAttachment(id: string): Promise<void> {
  await tx('attachments', 'readwrite', (s) => s.delete(id));
}

export async function getSetting<T>(key: string): Promise<T | undefined> {
  return tx<T>('settings', 'readonly', (s) => s.get(key));
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  await tx('settings', 'readwrite', (s) => s.put(value, key));
}

// ───────────── drafts (PDF → exercise) ─────────────

export async function putDraft(d: DraftRec): Promise<void> {
  await tx('drafts', 'readwrite', (s) => s.put(d), 'strict');
}
export async function getDraft(id: string): Promise<DraftRec | undefined> {
  return tx<DraftRec>('drafts', 'readonly', (s) => s.get(id) as IDBRequest<DraftRec>);
}
export async function deleteDraft(id: string): Promise<void> {
  await tx('drafts', 'readwrite', (s) => s.delete(id));
}
export async function listDrafts(): Promise<DraftMeta[]> {
  const all = (await tx<DraftRec[]>('drafts', 'readonly', (s) => s.getAll() as IDBRequest<DraftRec[]>)) ?? [];
  return all
    .map((d) => ({
      id: d.id,
      name: d.name,
      updatedAt: d.updatedAt,
      exerciseId: d.exerciseId,
      title: String(d.spec.fields.find((f) => f.key === 'meta.title')?.value ?? d.name),
      template: d.spec.template,
      open: d.spec.fields.filter((f) => f.status === 'review' || f.status === 'missing').length,
    }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
