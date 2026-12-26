// The live bench and its scope: a time base that does not fit the signal may not stop the simulation, and an editing
// or addressing mistake may not leave a wire to nowhere, a blank page or a changed program.
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyBench } from '../../src/bench/benchdoc';
import { addWire, moveWireEnd, setInstrument } from '../../src/ui/bench/benchEdit';
import { runAnalysis, TranRes } from '../../src/sim/run';
import { docFrom } from './helpers';

const rc = (freq: string) =>
  docFrom([
    { type: 'vsrc', ref: 'V1', params: { shape: 'sine', amp: '1', freq }, pins: { '+': 'in', '-': '0' } },
    { type: 'resistor', ref: 'R1', params: { R: '1k' }, pins: { '1': 'in', '2': 'out' } },
    { type: 'capacitor', ref: 'C1', params: { C: '100n' }, pins: { '1': 'out', '2': '0' } },
  ]);
const live = (freq: string, window: number, maxPeriods?: number) => runAnalysis({ reqId: 1, kind: 'bench', doc: rc(freq), window, maxPeriods }) as TranRes;
const span = (r: TranRes) => r.time[r.time.length - 1] - r.t0;

describe('live window', () => {
  it('a slow time base is limited to the given number of periods; a fitting one and explicit windows are kept', () => {
    expect(span(live('1k', 1, 50))).toBeCloseTo(0.05, 6);
    expect(span(live('1k', 0.01, 50))).toBeCloseTo(0.01, 6);
    expect(span(live('1k', 0.2))).toBeCloseTo(0.2, 6); // lesson checks name their own window
  });
  it('the slowest source keeps two of its periods', () => {
    const doc = docFrom([
      { type: 'vsrc', ref: 'V1', params: { shape: 'sine', amp: '1', freq: '5' }, pins: { '+': 'a', '-': '0' } },
      { type: 'vsrc', ref: 'V2', params: { shape: 'sine', amp: '1', freq: '500' }, pins: { '+': 'b', '-': '0' } },
      { type: 'resistor', ref: 'R1', params: { R: '1k' }, pins: { '1': 'a', '2': 'b' } },
    ]);
    const r = runAnalysis({ reqId: 1, kind: 'bench', doc, window: 3, maxPeriods: 50 }) as TranRes;
    expect(span(r)).toBeCloseTo(0.4, 6);
  });
});

describe('bench edits', () => {
  it('a wire end cannot be moved into the hole of its other end, or to a hole that does not exist', () => {
    const b = addWire(emptyBench('breadboard-830'), 'M:a1', 'M:a5')!;
    const id = b.wires[0].id;
    expect(moveWireEnd(b, id, 'b', 'M:a1')).toBeNull();
    expect(moveWireEnd(b, id, 'b', 'X:a1')).toBeNull();
    expect(moveWireEnd(b, id, 'b', 'M:a9')!.wires[0]).toMatchObject({ a: 'M:a1', b: 'M:a9' });
  });
  it('a setting path from an exercise file reaches settings only, never the objects behind them', () => {
    const b = emptyBench();
    expect(() => setInstrument(b, '__proto__.polluted', 1)).toThrow(/no setting/);
    expect(() => setInstrument(b, 'constructor.prototype.polluted', 1)).toThrow(/no setting/);
    expect(() => setInstrument(b, 'vps.__proto__', 1)).toThrow(/no setting/);
    expect(({} as { polluted?: unknown }).polluted).toBeUndefined();
    expect(setInstrument(b, 'scope.src1', 'AI3').instruments.scope.src1).toBe('AI3');
  });
});

describe('start address', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('a malformed link does not stop the program at start', async () => {
    vi.resetModules();
    vi.stubGlobal('location', { hash: '#/draft/%' });
    const { useStore } = await import('../../src/ui/store');
    expect(useStore.getState().screen).toBe('review');
    expect(useStore.getState().draftId).toBe('%');
  });
});
