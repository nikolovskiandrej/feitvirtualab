// Simulation worker: runs one analysis request at a time; results are posted with their buffers transferred.
import { runAnalysis, AnalysisRequest, AnalysisResult } from '../sim/run';

function transferables(res: AnalysisResult): ArrayBuffer[] {
  const seen = new Set<ArrayBuffer>();
  const visit = (x: unknown, depth: number): void => {
    if (depth > 4 || x === null || typeof x !== 'object') return;
    if (ArrayBuffer.isView(x)) {
      const buf = x.buffer as ArrayBuffer;
      if (buf.byteLength > 0) seen.add(buf);
      return;
    }
    if (Array.isArray(x)) return; // traces are small arrays of tuples
    for (const v of Object.values(x as Record<string, unknown>)) visit(v, depth + 1);
  };
  visit(res, 0);
  return [...seen];
}

self.onmessage = (e: MessageEvent<AnalysisRequest>) => {
  const req = e.data;
  let res: AnalysisResult;
  try {
    res = runAnalysis(req);
  } catch (err) {
    res = {
      kind: 'op',
      reqId: req.reqId,
      requested: req.kind,
      docId: req.doc?.id ?? '',
      revision: req.doc?.revision ?? -1,
      ok: false,
      error: `INTERNAL: ${err instanceof Error ? err.message : String(err)}`,
      issues: [],
      pinNet: {},
      elapsedMs: 0,
      v: {},
      i: {},
      power: {},
      parts: {},
      meters: {},
      floating: [],
    };
  }
  (self as unknown as Worker).postMessage(res, transferables(res));
};
