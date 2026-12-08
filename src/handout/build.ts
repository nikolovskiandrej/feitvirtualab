// Draft spec → exercise blueprint: required fields first (with what is missing, in Macedonian), then the
// template's builder, a stable id, the provenance record and the structural validation every exercise passes.
// Expected readings are filled in afterwards by calibrate() (lesson worker), followed by the self-test.
import type { Tr } from '../catalog/types';
import type { Exercise } from '../lessons/schema';
import { validateExercise } from '../lessons/schema';
import { exercise } from '../lessons/library/kit';
import type { Blueprint } from './build/common';
import { excerpt, infoStep, slug, SRC_ID, T } from './build/common';
import { buildLd } from './build/ld';
import { buildBjt } from './build/e1';
import type { DraftSpec, Field } from './spec';
import { included, val } from './spec';

export interface Missing {
  key: string;
  label: Tr;
  why: Tr;
}

/** required fields without a value (fields of excluded tasks do not count) */
export function missingFields(spec: DraftSpec): Missing[] {
  const out: Missing[] = [];
  for (const f of spec.fields) {
    if (!f.required) continue;
    if (f.task && !included(spec, f.task)) continue;
    if (f.value === null || f.value === '' || (f.type === 'number' && !Number.isFinite(Number(f.value)))) out.push({ key: f.key, label: f.label, why: f.why ?? T('Задолжително поле без вредност.', 'Required field without a value.') });
  }
  const env = val<string | null>(spec, 'env.board', null);
  if (spec.template === 'ld-logic' && env && env !== 'ni-elvis-2plus')
    out.push({ key: 'env.board', label: T('Работна околина', 'Environment'), why: T('Задачите со логички порти се изведуваат на NI ELVIS II+ (VPS, DIO, LED, AI); изберете ја таа околина.', 'Logic-gate tasks run on the NI ELVIS II+ (VPS, DIO, LEDs, AI); choose that environment.') });
  if (spec.template === 'e1-bjt' && env && env !== 'breadboard-830')
    out.push({ key: 'env.board', label: T('Работна околина', 'Environment'), why: T('Транзисторските задачи се изведуваат на протоборд со лабораториски инструменти (извор, DMM, генератор, осцилоскоп).', 'Transistor tasks run on a breadboard with bench instruments (supply, DMM, generator, scope).') });
  if (!spec.tasks.some((t) => included(spec, t.id))) out.push({ key: 'tasks', label: T('Задачи', 'Tasks'), why: T('Ниедна задача не е вклучена.', 'No task is included.') });
  return out;
}

/** fields still flagged for a look (not blocking) */
export const reviewFields = (spec: DraftSpec): Field[] => spec.fields.filter((f) => f.status === 'review' && !(f.task && !included(spec, f.task)));

function buildNotes(spec: DraftSpec, fileName: string): Blueprint {
  const env = val<string | null>(spec, 'env.board', '2d') ?? '2d';
  const steps = spec.tasks.filter((t) => included(spec, t.id)).map((t) => infoStep(`${slug(t.id)}-info`, slug(t.id), T(`${t.prep ? 'Подготовка' : `Задача ${t.id}`}: ${excerpt(t.text, 700)}`, `${t.prep ? 'Preparation' : `Task ${t.id}`} (handout text): ${excerpt(t.text, 700)}`), t.src));
  const title = String(val(spec, 'meta.title', 'Вежба од PDF'));
  const bench = env !== '2d';
  const board = env === 'ni-elvis-2plus' ? 'ni-elvis-2plus' : 'breadboard-830';
  const ex: Exercise = exercise({
    id: 'x',
    subject: String(val(spec, 'meta.subject', 'OET')) as Exercise['subject'],
    number: val<string | null>(spec, 'meta.number', null) ?? undefined,
    title: T(title, title),
    summary: T(`Вежба внесена од „${fileName}“ — чекорите се текстот на упатството, без автоматски проверки.`, `Exercise imported from “${fileName}” — the steps are the handout text, without automatic checks.`),
    sources: [{ id: SRC_ID, kind: 'lab-sheet', doc: fileName, attachment: fileName }],
    sourceBacked: true,
    workspace: bench ? 'bench' : '2d',
    ...(bench ? { board } : {}),
    steps: steps.length ? steps : [infoStep('info', 'info', T('Упатството нема препознаени задачи.', 'No tasks were recognised in the handout.'), [])],
    ...(env === 'arduino' || env === 'pico' ? { setup: {}, notes: [T('Плочката (Arduino/Pico) се додава од библиотеката на клупата.', 'Add the board (Arduino/Pico) from the bench library.')] } : {}),
  });
  if (env === 'arduino' || env === 'pico') ex.steps[0].demo = [{ op: 'module', module: env === 'arduino' ? 'arduino-uno-r3' : 'pico', id: 'mcu' }];
  return { exercise: ex, cal: [], qcalc: [], consts: {}, notes: [T('Колото не е препознаено: вежбата ги содржи чекорите од упатството без автоматска проверка.', 'The circuit was not recognised: the exercise contains the handout steps without automatic checks.')] };
}

/** FNV-1a of a string → 6 base-36 characters (stable exercise ids for the same handout) */
export function shortHash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36).padStart(6, '0').slice(-6);
}

export interface BuildResult {
  blueprint: Blueprint | null;
  missing: Missing[];
  errors: string[];
}

export function buildBlueprint(spec: DraftSpec, fileName: string, draftId: string): BuildResult {
  const missing = missingFields(spec);
  if (missing.length) return { blueprint: null, missing, errors: [] };
  let bp: Blueprint;
  try {
    bp = spec.template === 'ld-logic' ? buildLd(spec, fileName) : spec.template === 'e1-bjt' ? buildBjt(spec, fileName) : buildNotes(spec, fileName);
  } catch (e) {
    return { blueprint: null, missing: [], errors: [e instanceof Error ? e.message : String(e)] };
  }
  const ex = bp.exercise;
  const number = String(val(spec, 'meta.number', '') ?? '').replace(/\D+/g, '');
  ex.id = `pdf-${ex.subject.toLowerCase()}-${number || 'x'}-${shortHash(draftId)}`;
  const reviewed: Record<string, string | number | boolean | null> = {};
  for (const f of spec.fields) if (f.status === 'edited' || f.status === 'confirmed') reviewed[f.key] = f.value;
  ex.origin = { kind: 'pdf-import', file: fileName, template: spec.template, at: new Date().toISOString(), ...(Object.keys(reviewed).length ? { reviewed } : {}) };
  const v = validateExercise(JSON.parse(JSON.stringify(ex)));
  return { blueprint: bp, missing: [], errors: v.ok ? [] : v.errors };
}
