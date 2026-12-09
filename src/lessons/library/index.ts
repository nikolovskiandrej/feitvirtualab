// The built-in course library: every exercise is plain data validated like an imported file.
import type { Exercise } from '../schema';
import { LD_LESSONS } from './ld';
import { ld2 } from './ld2';
import { ld3 } from './ld3';
import { ld4 } from './ld4';
import { ld5 } from './ld5';
import { ld6 } from './ld6';
import { e1lv1, e1lv2, e1lv3, e1lv4 } from './e1';
import { e1lv5, e1lv6, e1lv7 } from './e1b';
import { ORIGINAL_LESSONS } from './originals';

export const LIBRARY: Exercise[] = [...LD_LESSONS, ld2, ld3, ld4, ld5, ld6, e1lv1, e1lv2, e1lv3, e1lv4, e1lv5, e1lv6, e1lv7, ...ORIGINAL_LESSONS];

export const LESSON_BY_ID: Record<string, Exercise> = Object.fromEntries(LIBRARY.map((e) => [e.id, e]));
