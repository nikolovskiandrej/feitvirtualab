// Client side of the simulation worker. One request in flight per channel; a newer request supersedes an
// older one (its promise resolves with `superseded`), so an old result can never overwrite a newer one.
// Cancel terminates the worker (the only way to stop a synchronous solver) and starts a fresh one lazily.
import type { AnalysisRequest, AnalysisResult } from '../sim/run';

export type RunOutcome = { status: 'done'; result: AnalysisResult } | { status: 'superseded' } | { status: 'cancelled' } | { status: 'timeout' } | { status: 'crashed'; error: string };

type Pending = { reqId: number; resolve: (o: RunOutcome) => void; timer: ReturnType<typeof setTimeout> };

export class SimClient {
  private worker: Worker | null = null;
  private seq = 0;
  private pending: Pending | null = null;
  private queued: { req: Omit<AnalysisRequest, 'reqId'>; resolve: (o: RunOutcome) => void; timeoutMs: number } | null = null;
  /** for tests / environments without Worker support: run inline */
  constructor(private inline?: (req: AnalysisRequest) => AnalysisResult) {}

  private ensure(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e: MessageEvent<AnalysisResult>) => this.onResult(e.data);
      this.worker.onerror = (e) => this.onCrash(e.message || 'worker error');
    }
    return this.worker;
  }

  private onResult(res: AnalysisResult): void {
    const p = this.pending;
    if (!p || p.reqId !== res.reqId) return; // stale message from a superseded run
    clearTimeout(p.timer);
    this.pending = null;
    p.resolve({ status: 'done', result: res });
    this.next();
  }

  private onCrash(error: string): void {
    const p = this.pending;
    this.worker?.terminate();
    this.worker = null;
    this.pending = null;
    if (p) {
      clearTimeout(p.timer);
      p.resolve({ status: 'crashed', error });
    }
    this.next();
  }

  private next(): void {
    const q = this.queued;
    if (!q) return;
    this.queued = null;
    this.start(q.req, q.resolve, q.timeoutMs);
  }

  private start(req: Omit<AnalysisRequest, 'reqId'>, resolve: (o: RunOutcome) => void, timeoutMs: number): void {
    const reqId = ++this.seq;
    const full = { ...req, reqId } as AnalysisRequest;
    if (this.inline) {
      Promise.resolve().then(() => resolve({ status: 'done', result: this.inline!(full) }));
      return;
    }
    const timer = setTimeout(() => {
      if (this.pending?.reqId === reqId) {
        this.worker?.terminate();
        this.worker = null;
        this.pending = null;
        resolve({ status: 'timeout' });
        this.next();
      }
    }, timeoutMs);
    this.pending = { reqId, resolve, timer };
    this.ensure().postMessage(full);
  }

  /** Run a request; if one is in flight, this one waits and replaces any request queued earlier. */
  run(req: Omit<AnalysisRequest, 'reqId'>, timeoutMs = 30000): Promise<RunOutcome> {
    return new Promise((resolve) => {
      if (!this.pending) this.start(req, resolve, timeoutMs);
      else {
        this.queued?.resolve({ status: 'superseded' });
        this.queued = { req, resolve, timeoutMs };
      }
    });
  }

  cancel(): void {
    this.queued?.resolve({ status: 'cancelled' });
    this.queued = null;
    if (this.pending) {
      clearTimeout(this.pending.timer);
      this.pending.resolve({ status: 'cancelled' });
      this.pending = null;
      this.worker?.terminate();
      this.worker = null;
    }
  }

  get busy(): boolean {
    return this.pending !== null;
  }
}
