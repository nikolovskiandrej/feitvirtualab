// Shared pieces of the handout → exercise builders.
import type { Tr } from '../../catalog/types';
import type { Exercise, PageRef, Step } from '../../lessons/schema';
import type { SourceSpot } from '../types';

export const SRC_ID = 'PDF';
export const T = (mk: string, en: string): Tr => ({ mk, en });

/** a measure check whose expected value is taken from the simulated demonstration (see calibrate.ts) */
export interface CalPoint {
  step: string;
  /** index of the measure leaf in the step's check (depth-first) */
  leaf: number;
  /** symbol under which the simulated value is kept for formulas (VC, VB, Vo …) */
  name?: string;
  tolRel: number;
  tolAbs: number;
}
/** a numeric question whose answer follows from a formula over spec values and calibrated measurements */
export interface QCalc {
  question: string;
  /** quantity name; its value is available to later formulas (β = IC / IB) */
  name?: string;
  formula: string;
  /** result unit scale: the question unit is SI (A, Ω, V), the formula works in SI as well */
  tolRel: number;
  tolAbs: number;
}
export interface Blueprint {
  exercise: Exercise;
  cal: CalPoint[];
  qcalc: QCalc[];
  /** symbols known before simulation (part values, settings) */
  consts: Record<string, number>;
  /** things the builder could not do (shown in the review; the exercise is still valid) */
  notes: Tr[];
}

export const refsOf = (src: SourceSpot[] | undefined, max = 3): PageRef[] =>
  (src ?? []).slice(0, max).map((s) => ({ src: SRC_ID, page: s.page, ...(s.rect ? { rect: s.rect.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 1e4) / 1e4) as PageRef['rect'] } : {}), quote: s.text.slice(0, 300) }));

/** the handout's own words, shortened for a step card */
export function excerpt(text: string, max = 520): string {
  const t = text.replace(/_{3,}/g, '…').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('; '));
  return (end > max * 0.5 ? cut.slice(0, end + 1) : cut) + ' …';
}

export function infoStep(id: string, section: string, text: Tr, src: SourceSpot[] | undefined, explain?: Tr): Step {
  return { id, section, kind: 'info', text, ...(explain ? { explain } : {}), refs: refsOf(src) };
}

/** step / question ids from task ids ("I.2#1" → "i-2-1", "Б.1" → "b-1") */
const CYR: Record<string, string> = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e' };
export const slug = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[абвгде]/g, (c) => CYR[c])
    .replace(/β/g, 'beta')
    .replace(/α/g, 'alpha')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'x';
