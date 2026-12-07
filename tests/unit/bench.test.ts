// §14.2 "3D breadboard mapping" and "2D/3D agreement": hole groups, rails, DIP orientation, board supplies,
// instrument grounds, modules, and the converter's circuit compared with an independently drawn 2D circuit.
import { describe, it, expect } from 'vitest';
import { BOARDS } from '../../src/bench/boards';
import { benchToCircuit, dipHoles, emptyBench, picoHoles, BenchDoc } from '../../src/bench/benchdoc';
import { runAnalysis, OpRes } from '../../src/sim/run';
import { docFrom } from './helpers';

const NI = BOARDS['ni-elvis-2plus'];
let wid = 0;
const W = (b: BenchDoc, a: string, c: string) => b.wires.push({ id: `w${++wid}`, a, b: c, color: 'red' });

describe('Board topology', () => {
  it('terminal strips: five holes per half-row, the centre gap separates; signal rows have four holes', () => {
    const b = emptyBench('ni-elvis-2plus');
    const c = benchToCircuit(b);
    expect(c.netOf('A:a5')).toBe(c.netOf('A:e5'));
    expect(c.netOf('A:e5')).not.toBe(c.netOf('A:f5'));
    expect(c.netOf('A:a5')).not.toBe(c.netOf('A:a6'));
    expect(c.holesOf(c.netOf('sig:AI0+:1')!).length).toBe(4);
    // the two +5V rows (left and right strips) are the same supply; all GROUND rows and AIGND are ground
    const fives = NI.holes.filter((h) => NI.groups[h.group].signal === '+5V').map((h) => c.netOf(h.id));
    expect(new Set(fives).size).toBe(1);
    const grounds = NI.holes.filter((h) => ['GROUND', 'AIGND'].includes(NI.groups[h.group].signal ?? '')).map((h) => c.netOf(h.id));
    expect(new Set(grounds)).toEqual(new Set(['0']));
  });
  it('split-rail breadboard: upper and lower rail halves are separate until jumpered', () => {
    const b = emptyBench('breadboard-830-split');
    const top = 'P1:1:1';
    const bottom = 'P1:1:60';
    expect(benchToCircuit(b).netOf(top)).not.toBe(benchToCircuit(b).netOf(bottom));
    W(b, 'P1:1:30', 'P1:1:31');
    const c = benchToCircuit(b);
    expect(c.netOf(top)).toBe(c.netOf(bottom));
    const cont = benchToCircuit(emptyBench('breadboard-830'));
    expect(cont.netOf(top)).toBe(cont.netOf(bottom));
  });
  it('DIP-14 straddles the gap: pin 1 at e10 → pin 7 e16, pin 8 f16, pin 14 f10; rotated 180° mirrors it', () => {
    const h = dipHoles(NI, 'A:e10', 14)!;
    expect([h['1'], h['7'], h['8'], h['14']]).toEqual(['A:e10', 'A:e16', 'A:f16', 'A:f10']);
    const r = dipHoles(NI, 'A:f16', 14)!;
    expect([r['1'], r['7'], r['8'], r['14']]).toEqual(['A:f16', 'A:f10', 'A:e10', 'A:e16']);
    expect(dipHoles(NI, 'A:c10', 14)).toBeNull(); // must straddle the centre gap
    expect(dipHoles(NI, 'A:e50', 14)).toBeNull(); // runs off the block
  });
});

/** NAND gate (74LS00, pins 1,2 → 3) driving user LED0; inputs from DIO0 and DIO1 */
function nandBench(power: boolean, gndWired = true): BenchDoc {
  const b = emptyBench('ni-elvis-2plus');
  b.power = { workstation: power, board: power };
  b.parts.push({ id: 'u1', type: 'ic.74LS00', ref: 'U1', params: { family: 'LS' }, pins: dipHoles(NI, 'A:e10', 14)! });
  W(b, 'sig:+5V:1', 'A:j10'); // pin 14 (f10 row)
  if (gndWired) W(b, 'sig:GROUND:1', 'A:a16'); // pin 7 (e16 row)
  W(b, 'sig:DIO0:1', 'A:a10'); // pin 1
  W(b, 'sig:DIO1:1', 'A:a11'); // pin 2
  W(b, 'A:a12', 'sig:LED0:1'); // pin 3 → LED0
  b.instruments.dio.dir[0] = 'out';
  b.instruments.dio.dir[1] = 'out';
  return b;
}

describe('NI ELVIS II+ bench semantics', () => {
  it('board power off: the chip has no supply; board power on: NAND output lights the user LED', () => {
    const off = benchToCircuit(nandBench(false));
    expect(off.issues.some((i) => i.code === 'BOARD_POWER_OFF')).toBe(true);
    const r0 = runAnalysis({ reqId: 1, kind: 'op', doc: off.doc }) as OpRes;
    expect(r0.ok).toBe(true);
    expect(r0.parts.u1[0].flags).toContain('NO_POWER');
    const on = nandBench(true); // DIO0 = DIO1 = 0 → output HIGH
    const c = benchToCircuit(on);
    const r1 = runAnalysis({ reqId: 2, kind: 'op', doc: c.doc }) as OpRes;
    const ledI = r1.i.__led0.A;
    expect(ledI).toBeGreaterThan(2e-3); // LS HIGH (~3.4 V) through 220 Ω + red LED
    expect(r1.parts.__led0[0].state).toBe('forward');
    on.instruments.dio.out[0] = 1;
    on.instruments.dio.out[1] = 1;
    const r2 = runAnalysis({ reqId: 3, kind: 'op', doc: benchToCircuit(on).doc }) as OpRes;
    expect(Math.abs(r2.i.__led0.A)).toBeLessThan(1e-5); // output LOW → LED dark
  });
  it('a missing GND wire leaves the chip unpowered even with the board on', () => {
    const c = benchToCircuit(nandBench(true, false));
    const r = runAnalysis({ reqId: 4, kind: 'op', doc: c.doc }) as OpRes;
    const flags = r.parts.u1[0].flags ?? [];
    expect(flags.some((f) => f === 'NO_POWER' || f === 'LOW_SUPPLY')).toBe(true);
  });
  it('2D/3D agreement: the same divider drawn in 2D and wired on the board gives identical voltages', () => {
    const b = emptyBench('ni-elvis-2plus');
    b.power = { workstation: true, board: true };
    b.instruments.vps = { vpos: 10, vneg: -5, on: true };
    b.parts.push({ id: 'r1', type: 'resistor', ref: 'R1', params: { R: '1k' }, pins: { '1': 'A:a20', '2': 'A:a24' } });
    b.parts.push({ id: 'r2', type: 'resistor', ref: 'R2', params: { R: '2.2k' }, pins: { '1': 'A:b24', '2': 'A:b28' } });
    W(b, 'sig:SUPPLY+:1', 'A:c20');
    W(b, 'A:c28', 'sig:GROUND:2');
    b.parts.push({ id: 'dmm_probe', type: 'resistor', ref: 'RX', params: { R: '1Meg' }, pins: { '1': 'A:d24', '2': 'A:d28' } });
    const c = benchToCircuit(b);
    const r3 = runAnalysis({ reqId: 5, kind: 'op', doc: c.doc }) as OpRes;
    // independently drawn 2D circuit with the documented VPS model (ideal 10 V behind 50 mΩ)
    const twoD = docFrom([
      { type: 'vdc', ref: 'V1', params: { V: '10' }, pins: { '+': 'src', '-': '0' } },
      { type: 'resistor', ref: 'RS', params: { R: '0.05' }, pins: { '1': 'src', '2': 'top' } },
      { type: 'resistor', ref: 'R1', params: { R: '1k' }, pins: { '1': 'top', '2': 'mid' } },
      { type: 'resistor', ref: 'R2', params: { R: '2.2k' }, pins: { '1': 'mid', '2': '0' } },
      { type: 'resistor', ref: 'RX', params: { R: '1Meg' }, pins: { '1': 'mid', '2': '0' } },
    ]);
    const r2 = runAnalysis({ reqId: 6, kind: 'op', doc: twoD }) as OpRes;
    const mid3 = r3.v[c.netOf('A:e24')!];
    expect(Math.abs(mid3 - r2.v.mid)).toBeLessThan(1e-9);
    // remove one connection from the learner attempt: only that part of the circuit changes
    b.wires.splice(b.wires.findIndex((w) => w.b === 'sig:GROUND:2'), 1);
    const c2 = benchToCircuit(b);
    const r4 = runAnalysis({ reqId: 7, kind: 'op', doc: c2.doc }) as OpRes;
    expect(r4.v[c2.netOf('A:e24')!]).toBeCloseTo(10, 3); // no current → no drop across R1
  });
  it('scope BNC cable ties the BNC− row to ground (shield)', () => {
    const b = emptyBench('ni-elvis-2plus');
    b.cables.push({ from: 'SCOPE_CH0', to: 'BNC1' });
    expect(benchToCircuit(b).netOf('sig:BNC1-:1')).toBe('0');
    expect(benchToCircuit(emptyBench('ni-elvis-2plus')).netOf('sig:BNC1-:1')).not.toBe('0');
  });
});

describe('Classic bench and modules', () => {
  it('classic bench: generator ground and scope grounds are chassis-tied (one node)', () => {
    const c = benchToCircuit(emptyBench('breadboard-830'));
    expect(c.netOf('T:FGG')).toBe('0');
    expect(c.netOf('T:CH1G')).toBe('0');
    expect(c.netOf('T:CH2G')).toBe('0');
    expect(c.netOf('T:DMM_COM')).not.toBe('0'); // the DMM is floating
  });
  it('Pico on the breadboard: GP15 HIGH (3.3 V) drives an LED through 330 Ω; GND pins are one node', () => {
    const b = emptyBench('breadboard-830');
    const bb = BOARDS['breadboard-830'];
    b.modules.push({ id: 'pico1', module: 'pico', at: 'M:c5', io: { GP15: { mode: 'out', value: 1 } } });
    const h = picoHoles(bb, 'M:c5')!;
    expect(h['1']).toBe('M:c5');
    expect(h['20']).toBe('M:c24');
    expect(h['21']).toBe('M:h24');
    expect(h['40']).toBe('M:h5');
    // GP15 is physical pin 20 → row 24 left; LED from a24 to a30, resistor a30… use separate rows
    b.parts.push({ id: 'r1', type: 'resistor', ref: 'R1', params: { R: '330' }, pins: { '1': 'M:a24', '2': 'M:a30' } });
    b.parts.push({ id: 'd1', type: 'led', ref: 'D1', params: { model: 'LED_RED' }, pins: { A: 'M:b30', K: 'M:b32' } });
    W(b, 'M:c32', 'M:a7'); // to physical pin 3 (GND, row 7)
    const c = benchToCircuit(b);
    expect(c.netOf('M:a7')).toBe('0');
    expect(c.netOf('M:a12')).toBe('0'); // pin 8 is GND too
    const r = runAnalysis({ reqId: 8, kind: 'op', doc: c.doc }) as OpRes;
    const i = r.i.d1.A;
    // independent estimate: (3.3 − ~1.8 V) / (330 + 50) Ω ≈ 3.9 mA; model LED_RED gives ~1.75–1.95 V
    expect(i).toBeGreaterThan(3e-3);
    expect(i).toBeLessThan(4.6e-3);
  });
  it('Arduino Uno: SDA is the same node as A4; D13 HIGH = 5 V source', () => {
    const b = emptyBench('breadboard-830');
    b.modules.push({ id: 'uno', module: 'arduino-uno-r3', io: { D13: { mode: 'out', value: 1 } } });
    const c = benchToCircuit(b);
    expect(c.netOf('M:uno:A4')).toBe(c.netOf('M:uno:H9'));
    expect(c.netOf('M:uno:PWR6')).toBe('0');
    b.parts.push({ id: 'r1', type: 'resistor', ref: 'R1', params: { R: '1k' }, pins: { '1': 'M:a10', '2': 'M:a14' } });
    W(b, 'M:uno:H6', 'M:b10'); // D13 header pin
    W(b, 'M:b14', 'M:uno:PWR7'); // GND
    const r = runAnalysis({ reqId: 9, kind: 'op', doc: benchToCircuit(b).doc }) as OpRes;
    expect(r.i.r1['1']).toBeCloseTo(5 / 1025, 6); // 5 V through 25 Ω output + 1 kΩ
  });
});
