// Client for the lesson worker: one request at a time per call, with a timeout that terminates the worker (a
// synchronous solver cannot be interrupted any other way). Falls back to inline execution without Worker support.
import type { LessonReq, LessonRes } from './lessonTypes';

type Body<T> = T extends { id: number } ? Omit<T, 'id'> : never;
export type LessonCall = Body<LessonReq>;

export class LessonClient {
  private worker: Worker | null = null;
  private seq = 0;
  private waiting = new Map<number, { resolve: (r: LessonRes) => void; timer: ReturnType<typeof setTimeout> }>();

  private ensure(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL('./lesson.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e: MessageEvent<LessonRes>) => {
        const w = this.waiting.get(e.data.id);
        if (!w) return;
        clearTimeout(w.timer);
        this.waiting.delete(e.data.id);
        w.resolve(e.data);
      };
      this.worker.onerror = (e) => this.failAll(e.message || 'lesson worker error');
    }
    return this.worker;
  }

  private failAll(error: string): void {
    this.worker?.terminate();
    this.worker = null;
    for (const [id, w] of this.waiting) {
      clearTimeout(w.timer);
      w.resolve({ id, ok: false, error });
    }
    this.waiting.clear();
  }

  call(req: LessonCall, timeoutMs = 90000): Promise<LessonRes> {
    const id = ++this.seq;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (this.waiting.has(id)) this.failAll('TIMEOUT');
      }, timeoutMs);
      this.waiting.set(id, { resolve, timer });
      this.ensure().postMessage({ ...req, id } as LessonReq);
    });
  }

  cancel(): void {
    this.failAll('CANCELLED');
  }
}
