// Exercise files: a checksummed envelope around one validated exercise, optionally carrying local reference
// attachments the author explicitly selected (PDF / images / text). Imports are data only: the exercise is
// validated structurally, attachments are type- and size-checked, nothing is evaluated or executed.
import { EXERCISE_FORMAT, Exercise, validateExercise } from '../lessons/schema';
import { LIMITS, sha256Hex } from './project';

export const EXERCISE_FILE_FORMAT = 'feit-vlab.exercise-file';

export const ATTACHMENT_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'text/plain'] as const;
export const MAX_ATTACHMENTS = 8;
export const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024;

export interface FileAttachment {
  name: string;
  type: string;
  size: number;
  sha256: string;
  base64: string;
}

export interface ExerciseFile {
  format: typeof EXERCISE_FILE_FORMAT;
  version: 1;
  exportedAt: string;
  app: string;
  sha256: string;
  exercise: Exercise;
  attachments?: FileAttachment[];
}

export interface ImportedAttachment {
  name: string;
  type: string;
  size: number;
  data: Blob;
}

export type ExerciseImport = { ok: true; exercise: Exercise; attachments: ImportedAttachment[]; warnings: string[] } | { ok: false; errors: string[] };

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(b64: string): Uint8Array | null {
  try {
    const s = atob(b64);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

async function bytesSha(bytes: Uint8Array): Promise<string> {
  const buf = await globalThis.crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function exportExercise(ex: Exercise, appVersion: string, attachments: Array<{ name: string; type: string; data: Blob }> = []): Promise<string> {
  const body = JSON.stringify(ex);
  const atts: FileAttachment[] = [];
  for (const a of attachments.slice(0, MAX_ATTACHMENTS)) {
    const bytes = new Uint8Array(await a.data.arrayBuffer());
    atts.push({ name: a.name.slice(0, 120), type: a.type, size: bytes.length, sha256: await bytesSha(bytes), base64: toBase64(bytes) });
  }
  const file: ExerciseFile = { format: EXERCISE_FILE_FORMAT, version: 1, exportedAt: new Date().toISOString(), app: `feit-virtual-lab ${appVersion}`, sha256: await sha256Hex(body), exercise: ex, ...(atts.length ? { attachments: atts } : {}) };
  return JSON.stringify(file, null, 1);
}

/** Parse an exercise file (envelope) or a bare exercise object. `reserved` ids (built-in lessons) are never
 *  overwritten: a colliding id is renamed and reported. */
export async function importExercise(text: string, reserved: Set<string>): Promise<ExerciseImport> {
  if (text.length > LIMITS.fileBytes * 1.4) return { ok: false, errors: ['file is too large'] };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, errors: ['not valid JSON'] };
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ok: false, errors: ['not an exercise file'] };
  const r = raw as Record<string, unknown>;
  const warnings: string[] = [];
  let exRaw: unknown = raw;
  const attachments: ImportedAttachment[] = [];
  if (r.format === EXERCISE_FILE_FORMAT) {
    if (typeof r.version !== 'number' || r.version > 1) return { ok: false, errors: [`file version ${String(r.version)} is newer than this app`] };
    exRaw = r.exercise;
    if (typeof r.sha256 === 'string' && (await sha256Hex(JSON.stringify(exRaw))) !== r.sha256) warnings.push('checksum mismatch: the exercise was modified after export');
    if (r.attachments !== undefined) {
      if (!Array.isArray(r.attachments) || r.attachments.length > MAX_ATTACHMENTS) return { ok: false, errors: [`at most ${MAX_ATTACHMENTS} attachments`] };
      for (const a of r.attachments as unknown[]) {
        const x = a as Partial<FileAttachment>;
        if (typeof x?.name !== 'string' || typeof x.type !== 'string' || typeof x.base64 !== 'string') return { ok: false, errors: ['attachment: malformed entry'] };
        if (!(ATTACHMENT_TYPES as readonly string[]).includes(x.type)) return { ok: false, errors: [`attachment ${x.name.slice(0, 60)}: type ${x.type.slice(0, 40)} is not allowed`] };
        const bytes = fromBase64(x.base64);
        if (!bytes) return { ok: false, errors: [`attachment ${x.name.slice(0, 60)}: not valid base64`] };
        if (bytes.length > MAX_ATTACHMENT_BYTES) return { ok: false, errors: [`attachment ${x.name.slice(0, 60)}: too large`] };
        if (typeof x.sha256 === 'string' && (await bytesSha(bytes)) !== x.sha256) warnings.push(`attachment ${x.name.slice(0, 60)}: checksum mismatch`);
        attachments.push({ name: x.name.slice(0, 120), type: x.type, size: bytes.length, data: new Blob([bytes as BlobPart], { type: x.type }) });
      }
    }
  } else if (r.format !== EXERCISE_FORMAT) return { ok: false, errors: [`not a FEIT Virtual Lab exercise (format "${String(r.format).slice(0, 40)}")`] };
  const v = validateExercise(exRaw);
  if (!v.ok || !v.exercise) return { ok: false, errors: v.errors.slice(0, 30) };
  const ex = v.exercise;
  if (reserved.has(ex.id)) {
    const nid = `${ex.id}-import-${Math.random().toString(36).slice(2, 6)}`;
    warnings.push(`id "${ex.id}" belongs to a built-in lab; imported as "${nid}"`);
    ex.id = nid;
  }
  return { ok: true, exercise: ex, attachments, warnings };
}

/** a short, factual description of what an exercise contains (import preview) */
export function describeExercise(ex: Exercise): Array<[string, string]> {
  const checks = ex.steps.filter((s) => s.check).length;
  return [
    ['id', ex.id],
    ['subject', ex.subject],
    ['workspace', ex.workspace === 'bench' ? `bench (${ex.board ?? 'ni-elvis-2plus'})` : '2D'],
    ['steps', `${ex.steps.length} (${checks} checked)`],
    ['parts', ex.inventory.map((i) => `${i.qty}× ${i.type}`).join(', ') || '—'],
    ['questions', String(ex.questions?.length ?? 0)],
    ['tables', String(ex.tables?.length ?? 0)],
    ['sources', ex.sources.map((s) => s.doc).join('; ') || '—'],
    ['setup', ex.setup.doc ? `${ex.setup.doc.parts.length} parts / ${ex.setup.doc.wires.length} wires` : ex.setup.bench ? `${ex.setup.bench.parts.length} parts / ${ex.setup.bench.wires.length} wires` : 'empty'],
  ];
}
