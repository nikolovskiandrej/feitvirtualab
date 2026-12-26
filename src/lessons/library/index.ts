// The built-in course library: every exercise is plain data validated like an imported file.
import type { Exercise } from '../schema';
import { LD_LESSONS } from './ld';
import { ld2 } from './ld2';
import { ld3 } from './ld3';
import { ld4 } from './ld4';
import { ld5 } from './ld5';
import { ld6 } from './ld6';
import { ld6Solved } from './ld6solved';
import { ld7 } from './ld7';
import { ld7Solved } from './ld7solved';
import { e1lv1, e1lv2, e1lv3, e1lv4 } from './e1';
import { e1lv5, e1lv6, e1lv7 } from './e1b';
import { ORIGINAL_LESSONS } from './originals';

export const LIBRARY: Exercise[] = [...LD_LESSONS, ld2, ld3, ld4, ld5, ld6, ld7, e1lv1, e1lv2, e1lv3, e1lv4, e1lv5, e1lv6, e1lv7, ...ORIGINAL_LESSONS];

/** solved walkthroughs: opened from the dashboard (pinned in the project list), not listed in the library */
export const SOLVED: Exercise[] = [ld7Solved, ld6Solved];

/** no prototype: an id from a link or a file is found only when it is a lab */
export const LESSON_BY_ID: Record<string, Exercise> = Object.assign(Object.create(null), Object.fromEntries([...LIBRARY, ...SOLVED].map((e) => [e.id, e])));
