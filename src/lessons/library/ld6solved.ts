// Solved LD-6, step by step (see solved.ts).
import { tr } from './kit';
import { ld6 } from './ld6';
import { solvedLab, SOLVED_SUMMARY } from './solved';

export const LD6_SOLVED_ID = 'ld-6-resena';

export const ld6Solved = solvedLab(ld6, LD6_SOLVED_ID, tr('Решена ЛВ 6 — Поместувачки регистри (чекор по чекор)', 'Solved LD-6 — shift registers (step by step)'), SOLVED_SUMMARY);
