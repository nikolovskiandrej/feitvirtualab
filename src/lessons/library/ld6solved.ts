// Solved LD-6, step by step, for learning: the LD-6 lab with every answer written into its step and no questions to
// answer. It is pinned first in the dashboard's project list and opens in “Покажи ми” mode: the platform performs
// each step (parts, wires, instrument settings) and the simulator checks it, so the whole lab can be followed.
import type { Check, Exercise, Question, Step } from '../schema';
import { tr } from './kit';
import { ld6 } from './ld6';

export const LD6_SOLVED_ID = 'ld-6-resena';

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
  const ans = (l: 'mk' | 'en') => right.map((c) => c.text[l]).join('; ') || q.demo || '';
  const why = (l: 'mk' | 'en') => (q.explain ? ` ${q.explain[l]}` : '');
  return { mk: `${q.prompt.mk} → ${ans('mk')}.${why('mk')}`, en: `${q.prompt.en} → ${ans('en')}.${why('en')}` };
}

const base = JSON.parse(JSON.stringify(ld6)) as Exercise;
const steps: Step[] = base.steps.map((s) => {
  const sols = (s.questions ?? []).map((id) => base.questions!.find((q) => q.id === id)!).map(solution);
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
export const ld6Solved: Exercise = {
  ...rest,
  id: LD6_SOLVED_ID,
  title: tr('Решена ЛВ 6 — Поместувачки регистри (чекор по чекор)', 'Solved LD-6 — shift registers (step by step)'),
  summary: tr(
    'Решена вежба за учење: на секој чекор „Покажи ми“ ги поставува деловите, жиците и инструментите, симулаторот го проверува резултатот, а решенијата се напишани во чекорите — без прашања.',
    'A solved lab for learning: at every step “Show me” places the parts, wires and instrument settings, the simulator checks the result, and the answers are written into the steps — no questions.',
  ),
  steps,
};
