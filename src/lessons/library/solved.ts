// Solved labs, step by step, for learning: a built-in lab with every answer written into its step and no questions to
// answer. They are pinned first in the dashboard's project list and open in “Покажи ми” mode: the platform performs
// each step (parts, wires, instrument settings) and the simulator checks it, so the whole lab can be followed.
import type { Tr } from '../../catalog/types';
import type { Check, Exercise, Question, Step } from '../schema';

/** the check without its answer leaves (questions are gone; the simulator checks stay) */
function withoutAnswers(c: Check | undefined): Check | undefined {
  if (!c || c.kind === 'answer') return undefined;
  if (c.kind === 'all' || c.kind === 'any') {
    const checks = c.checks.map(withoutAnswers).filter((x): x is Check => !!x);
    if (!checks.length) return undefined;
    return checks.length === 1 ? checks[0] : { ...c, checks };
  }
  return c;
}

/** “question → answer. why” in both languages */
function solution(q: Question): { mk: string; en: string } {
  const right = (q.choices ?? []).filter((c) => q.correct?.includes(c.id));
  const ans = (l: 'mk' | 'en') => right.map((c) => c.text[l]).join('; ') || [q.demo, q.unit].filter(Boolean).join(' ') || '';
  const why = (l: 'mk' | 'en') => (q.explain ? ` ${q.explain[l]}` : '');
  return { mk: `${q.prompt.mk} → ${ans('mk')}.${why('mk')}`, en: `${q.prompt.en} → ${ans('en')}.${why('en')}` };
}

/** the solved walkthrough of a built-in lab */
export function solvedLab(lab: Exercise, id: string, title: Tr, summary: Tr): Exercise {
  const base = JSON.parse(JSON.stringify(lab)) as Exercise;
  const steps: Step[] = base.steps.map((s) => {
    const sols = (s.questions ?? []).map((qid) => base.questions!.find((q) => q.id === qid)!).map(solution);
    const check = withoutAnswers(s.check);
    const { questions: _q, check: _c, ...rest } = s;
    const step: Step = {
      ...rest,
      ...(check ? { check } : {}),
      // a step that only asked a question is now read, not checked
      kind: check ? s.kind : 'info',
    };
    if (sols.length) step.text = { mk: `${s.text.mk} Решение: ${sols.map((x) => x.mk).join(' ')}`, en: `${s.text.en} Solution: ${sols.map((x) => x.en).join(' ')}` };
    return step;
  });
  const { questions: _questions, ...rest } = base;
  return { ...rest, id, title, summary, steps };
}

export const SOLVED_SUMMARY: Tr = {
  mk: 'Решена вежба за учење: на секој чекор „Покажи ми“ ги поставува деловите, жиците и инструментите, симулаторот го проверува резултатот, а решенијата се напишани во чекорите — без прашања.',
  en: 'A solved lab for learning: at every step “Show me” places the parts, wires and instrument settings, the simulator checks the result, and the answers are written into the steps — no questions.',
};
