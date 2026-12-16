// Solved LD-7, step by step (see solved.ts).
import { tr } from './kit';
import { ld7 } from './ld7';
import { solvedLab, SOLVED_SUMMARY } from './solved';

export const LD7_SOLVED_ID = 'ld-7-resena';

export const ld7Solved = solvedLab(ld7, LD7_SOLVED_ID, tr('Решена ЛВ 7 — LED матрица со бројачи CD4017 (чекор по чекор)', 'Solved LD-7 — LED matrix with CD4017 counters (step by step)'), SOLVED_SUMMARY);
