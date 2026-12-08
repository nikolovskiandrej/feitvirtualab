import type { Exercise } from '../lessons/schema';
import type { LessonProgress, StepResult } from '../lessons/session';
import type { Work } from '../lessons/actions';
import type { CheckOutcome } from '../lessons/checks';
import type { RunKind } from '../sim/run';
import type { Blueprint } from '../handout/build/common';

export type LessonReq =
  | { id: number; op: 'evaluate'; ex: Exercise; progress: LessonProgress; work: Work; idx: number; lastRun?: { kind: RunKind; docId: string; revision: number } | null }
  | { id: number; op: 'demo'; ex: Exercise; progress: LessonProgress; work: Work; idx: number }
  | { id: number; op: 'record'; ex: Exercise; progress: LessonProgress; work: Work; table: string }
  | { id: number; op: 'reference'; ex: Exercise }
  | { id: number; op: 'selftest'; ex: Exercise }
  | { id: number; op: 'calibrate'; blueprint: Blueprint };

export type { SelfTestStep } from '../lessons/selftest';
import type { SelfTestStep } from '../lessons/selftest';

export type LessonRes =
  | { id: number; ok: true; op: 'evaluate'; result: StepResult }
  | { id: number; ok: true; op: 'demo'; work: Work; progress: LessonProgress }
  | { id: number; ok: true; op: 'record'; progress: LessonProgress; outcome: CheckOutcome }
  | { id: number; ok: true; op: 'reference'; works: Work[] }
  | { id: number; ok: true; op: 'selftest'; steps: SelfTestStep[] }
  | { id: number; ok: true; op: 'calibrate'; exercise: Exercise; problems: string[]; steps: SelfTestStep[] }
  | { id: number; ok: false; error: string };

type Dist<T> = T extends { op: infer O } ? (O extends string ? O : never) : never;
export type LessonOp = Dist<LessonReq>;
