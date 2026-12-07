// Input bounds and run bounds. A parameter outside its physical range (−5k for a resistor) is refused by the
// simulator with a located, localized diagnosis instead of being simulated; signed quantities stay signed; SI text
// keeps its precision. A transient that exceeds the simulator's time budget stops and is explained in words.
import { describe, expect, it } from 'vitest';
import { COMPONENT_BY_TYPE, inParamRange, paramRange } from '../../src/catalog/components';
import { parseEng } from '../../src/core/units';
import { runAnalysis } from '../../src/sim/run';
import { buildCircuit, paramOutOfRange } from '../../src/sim/build';
import { runTran } from '../../src/sim/engine';
import { diagnose, solverReason } from '../../src/diag/diagnose';
import { docFrom } from './helpers';

const def = (type: string, key: string) => COMPONENT_BY_TYPE[type].params.find((p) => p.key === key)!;

describe('parameter bounds', () => {
  it('passive values must be positive; signed source values and offsets stay valid', () => {
    expect(paramRange(def('resistor', 'R'))).toBe('> 0 Ω');
    expect(inParamRange(def('resistor', 'R'), -5000)).toBe(false);
    expect(inParamRange(def('resistor', 'R'), 0)).toBe(false);
    expect(inParamRange(def('resistor', 'R'), 1e-3)).toBe(true);
    expect(inParamRange(def('capacitor', 'C'), -1e-9)).toBe(false);
    expect(inParamRange(def('inductor', 'L'), 0)).toBe(false);
    expect(inParamRange(def('vdc', 'V'), -5)).toBe(true);
    expect(def('vdc', 'V').gt).toBeUndefined();
    expect(def('vdc', 'V').min).toBeUndefined();
    expect(inParamRange(def('vsrc', 'offset'), -2.5)).toBe(true);
  });

  it('the builder refuses −5k for R1 with the parameter, its range and the typed value', () => {
    const doc = docFrom([
      { type: 'vdc', ref: 'V1', params: { V: '10' }, pins: { '+': 'A', '-': '0' } },
      { type: 'resistor', ref: 'R1', params: { R: '-5k' }, pins: { '1': 'A', '2': '0' } },
    ]);
    const r1 = doc.parts.find((p) => p.ref === 'R1')!;
    expect(paramOutOfRange(COMPONENT_BY_TYPE.resistor, r1)).toEqual({ key: 'R', range: '> 0 Ω', value: '-5k' });
    const res = runAnalysis({ reqId: 1, kind: 'op', doc } as never);
    expect(res.ok).toBe(false);
    expect(res.error).toBe('PARAM_RANGE');
    const issue = res.issues.find((i) => i.code === 'PARAM_RANGE')!;
    expect(issue).toMatchObject({ severity: 'error', partId: r1.id, param: 'R', range: '> 0 Ω', value: '-5k' });
    const f = diagnose({ doc, result: res }).find((x) => x.code === 'PARAM_RANGE')!;
    expect(f.severity).toBe('error');
    expect(f.what.mk).toBe('R1: Отпорност = -5k е надвор од дозволениот опсег (> 0 Ω). Колото не е пресметано.');
    expect(f.why.mk).toMatch(/позитивн/);
    expect(f.next.mk).toMatch(/^Внесете позитивна вредност во инспекторот/);
    // nothing in the diagnosis claims a result
    expect(diagnose({ doc, result: res }).some((x) => x.severity === 'ok')).toBe(false);
  });

  it('a negative source voltage is simulated with its sign; SI suffixes keep their precision', () => {
    const doc = docFrom([
      { type: 'vdc', ref: 'V1', params: { V: '-5' }, pins: { '+': 'A', '-': '0' } },
      { type: 'resistor', ref: 'R1', params: { R: '4.7k' }, pins: { '1': 'A', '2': '0' } },
    ]);
    const res = runAnalysis({ reqId: 2, kind: 'op', doc } as never) as { ok: boolean; v: Record<string, number> };
    expect(res.ok).toBe(true);
    expect(res.v.A).toBeCloseTo(-5, 9);
    expect(parseEng('4.7k', 'Ω')).toMatchObject({ ok: true, value: 4700 });
    expect(parseEng('1.0005k', 'Ω')).toMatchObject({ ok: true, value: 1000.5 });
    expect(parseEng('2,2', 'Ω')).toMatchObject({ ok: true, value: 2.2 });
  });
});

describe('run bounds', () => {
  it('a transient over the time budget stops with a truncated result; the diagnosis explains it in words', () => {
    const specs: Parameters<typeof docFrom>[0] = [{ type: 'vsrc', ref: 'V1', params: { shape: 'sine', amp: '1', freq: '100k' }, pins: { '+': 'N0', '-': '0' } }];
    for (let k = 1; k <= 40; k++) {
      specs.push({ type: 'resistor', ref: `R${k}`, params: { R: '1k' }, pins: { '1': `N${k - 1}`, '2': `N${k}` } });
      specs.push({ type: 'capacitor', ref: `C${k}`, params: { C: '1n' }, pins: { '1': `N${k}`, '2': '0' } });
    }
    const b = buildCircuit(docFrom(specs), { sim: { timeBudgetMs: 25 } });
    const t0 = Date.now();
    const r = runTran(b.circuit, { tstop: 1, tstep: 1e-6 });
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(r.ok).toBe(false);
    expect(r.truncated).toBe(true);
    expect(r.error).toMatch(/^time budget exceeded at t=/);
    expect(r.stoppedAt!).toBeLessThan(1);
    const why = solverReason(r.error);
    expect(why.code).toBe('SIM_BUDGET');
    expect(why.why.mk).toMatch(/^Пресметката го достигна временското ограничување на симулаторот и запре кај t = /);
    expect(why.why.mk).not.toMatch(/budget|exceeded/);
    expect(why.next!.mk).toMatch(/Скратете го времето на симулација/);
  });

  it('other solver messages are told in words; an unknown one is quoted, never hidden', () => {
    expect(solverReason('Time step too small at t=1.2345e-3 s (Newton failed)').why.mk).toMatch(/^Чекорот на интеграција стана премал кај t = 1[.,]23\d* ms/);
    expect(solverReason('Initial operating point failed: singular').code).toBe('SIM_INITIAL_OP');
    expect(solverReason('INTERNAL: boom').code).toBe('SIM_INTERNAL');
    expect(solverReason('something new').why.mk).toBe('Решавачот пријави: something new.');
  });
});
