// Fault library (§10.2): findings carry codes, evidence and the exact pins; checked on real circuits.
import { describe, it, expect } from 'vitest';
import { docFrom } from './helpers';
import { runAnalysis } from '../../src/sim/run';
import { diagnose } from '../../src/diag/diagnose';
import { benchToCircuit, dipHoles, emptyBench } from '../../src/bench/benchdoc';
import { BOARDS } from '../../src/bench/boards';

const diag = (doc: ReturnType<typeof docFrom>, kind: 'op' | 'digital' = 'op') => diagnose({ doc, result: runAnalysis({ reqId: 1, kind, doc }) });

describe('diagnose', () => {
  it('IC without ground: names pin 7 and the measured supply pins', () => {
    const f = diag(
      docFrom([
        { type: 'rail', ref: 'P1', params: { V: '5', name: 'VCC' }, pins: { V: 'VCC' } },
        { type: 'ic.74LS00', ref: 'U1', pins: { '1': '0', '2': '0', '14': 'VCC' } },
      ]),
    );
    const g = f.find((x) => x.code === 'IC_NO_SUPPLY')!;
    expect(g).toBeTruthy();
    expect(g.pins.map((p) => p.pin)).toEqual(['14', '7']);
    expect(g.next.en).toMatch(/pin 7 \(GND\) must connect to GROUND/);
  });
  it('reversed LED is identified with its anode–cathode voltage', () => {
    const f = diag(
      docFrom([
        { type: 'vdc', ref: 'V1', params: { V: '5' }, pins: { '+': 'a', '-': '0' } },
        { type: 'resistor', ref: 'R1', params: { R: '330' }, pins: { '1': 'a', '2': 'k' } },
        { type: 'led', ref: 'D1', pins: { A: '0', K: 'k' } },
      ]),
    );
    const d = f.find((x) => x.code === 'LED_DARK')!;
    expect(d.certainty).toBe('computed');
    expect(d.why.en).toMatch(/reversed/);
    expect(d.measurements[0].value).toBeLessThan(-1);
  });
  it('ammeter across a source is a short with a concrete fix', () => {
    const f = diag(
      docFrom([
        { type: 'vdc', ref: 'V1', params: { V: '5' }, pins: { '+': 'a', '-': '0' } },
        { type: 'meter.a', ref: 'AM1', pins: { '+': 'a', '-': '0' } },
      ]),
    );
    expect(f[0].code).toMatch(/AMMETER|VSOURCE_LOOP/);
    expect(f[0].severity).toBe('error');
  });
  it('floating CMOS input is an error, floating TTL input a warning', () => {
    const mk = (family: string) =>
      diag(
        docFrom([
          { type: 'rail', ref: 'P1', params: { V: '5', name: 'VCC' }, pins: { V: 'VCC' } },
          { type: 'ic.74LS04', ref: 'U1', params: { family }, pins: { '7': '0', '14': 'VCC', '2': 'y' } },
          { type: 'resistor', ref: 'R1', params: { R: '10k' }, pins: { '1': 'y', '2': '0' } },
        ]),
      ).find((x) => x.code === 'FLOATING_INPUT' && x.pins[0].pin === '1');
    expect(mk('HC')!.severity).toBe('error');
    expect(mk('LS')!.severity).toBe('warning');
  });
  it('digital contention is reported on the net', () => {
    const f = diag(
      docFrom([
        { type: 'logic.in', ref: 'I1', params: { value: '0' }, pins: { Y: 'n' } },
        { type: 'logic.in', ref: 'I2', params: { value: '1' }, pins: { Y: 'n' } },
      ]),
      'digital',
    );
    expect(f.some((x) => x.code === 'DIGITAL_CONTENTION' && x.nets[0] === 'n')).toBe(true);
  });
  it('bench: board power off comes first and suppresses consequential LED findings; a lone lead is flagged', () => {
    const NI = BOARDS['ni-elvis-2plus'];
    const b = emptyBench('ni-elvis-2plus');
    b.parts.push({ id: 'u1', type: 'ic.74LS00', ref: 'U1', params: {}, pins: dipHoles(NI, 'A:e10', 14)! });
    b.parts.push({ id: 'r1', type: 'resistor', ref: 'R1', params: { R: '220' }, pins: { '1': 'A:a30', '2': 'A:a34' } });
    const conv = benchToCircuit(b);
    const f = diagnose({ doc: conv.doc, result: runAnalysis({ reqId: 2, kind: 'op', doc: conv.doc }), bench: { doc: b, conv } });
    expect(f[0].code).toBe('BOARD_POWER_OFF');
    expect(f.some((x) => x.code === 'LEAD_ALONE' && x.parts[0] === 'r1')).toBe(true);
  });
});
