// Electronics 1 transistor handouts (operating point with the DMM; common-emitter gain with the generator
// and scope) on the classic breadboard bench. Part values, the supply, the measured potentials and the
// formulas of the computed quantities come from the reviewed fields; the expected readings are not typed in
// anywhere: calibrate.ts runs every “Покажи ми” through the simulator and takes the reading of the
// demonstrated circuit, so a handout with other values produces an exercise with other expectations.
import type { Action, Check, Endpoint, Exercise, InventoryItem, Question, RoleSpec, Step } from '../../lessons/schema';
import { all, answer, conn, exercise, GND, notConn, pin, step as mkStep } from '../../lessons/library/kit';
import { between, CH1, CH2, dcv, DCOM, DV, E1_BOARD, FG, fgIs, fgSet, meter, PSP, psIs, put, RAIL, set, supplyOn, w, wave } from '../../lessons/library/e1';
import type { DraftSpec } from '../spec';
import { field, included, suggestFormula, val } from '../spec';
import { Blueprint, CalPoint, excerpt, infoStep, QCalc, refsOf, slug, SRC_ID, T } from './common';

/** 33000 → "33k", 3300 → "3.3k", 1e-4 → "100u" */
export function engStr(v: number): string {
  const steps: Array<[number, string]> = [
    [1e6, 'M'],
    [1e3, 'k'],
    [1, ''],
    [1e-3, 'm'],
    [1e-6, 'u'],
    [1e-9, 'n'],
    [1e-12, 'p'],
  ];
  for (const [m, p] of steps) if (Math.abs(v) >= m * 0.9999) return `${Math.round((v / m) * 1000) / 1000}${p}`;
  return String(v);
}
const nom = (v: number, tol = 0.05) => ({ R: { min: v * (1 - tol), max: v * (1 + tol), unit: 'Ω' } });
const capNom = (v: number) => ({ C: { min: v * 0.9, max: v * 1.1, unit: 'F' } });

/** handout unit → SI unit of the question and a hint for typing the answer */
function unitOf(u: string | undefined): { unit: string; hint: string } {
  switch (u) {
    case 'mA':
      return { unit: 'A', hint: ' (пр. 0.33m или 0.33 mA)' };
    case 'µA':
    case 'uA':
      return { unit: 'A', hint: ' (пр. 12u)' };
    case 'kΩ':
      return { unit: 'Ω', hint: ' (пр. 6.5k)' };
    case 'mV':
      return { unit: 'V', hint: ' (пр. 920m)' };
    case 'V':
      return { unit: 'V', hint: '' };
    case 'dB':
      return { unit: 'dB', hint: '' };
    default:
      return { unit: '', hint: '' };
  }
}
const TOL: Record<string, number> = { IB: 0.15, 'β': 0.2, hie: 0.2, VBE: 0.03, Av: 0.08, Vo: 0.08, 'Av(dB)': 0.03 };

export function buildBjt(spec: DraftSpec, fileName: string): Blueprint {
  const notes: Blueprint['notes'] = [];
  const steps: Step[] = [];
  const questions: Question[] = [];
  const cal: CalPoint[] = [];
  const qcalc: QCalc[] = [];
  const num = (k: string) => Number(val(spec, `part.${k}`, NaN));
  const R1 = num('R1');
  const R2 = num('R2');
  const RC = num('RC');
  const RE = num('RE');
  const VCC = num('VCC');
  const model = String(val(spec, 'part.T', 'BC109C'));
  const CS1 = num('CS1');
  const CS2 = num('CS2');
  const consts: Record<string, number> = { R1, R2, RC, RE, VCC, VT: 0.025852 };
  const roles: RoleSpec[] = [
    { role: 'Q1', type: 'npn', params: { model: { eq: model } }, label: T(`T = ${model}`, `T = ${model}`) },
    { role: 'R1', type: 'resistor', params: nom(R1), label: T(`R1 = ${engStr(R1)}Ω`, `R1 = ${engStr(R1)}Ω`) },
    { role: 'R2', type: 'resistor', params: nom(R2), label: T(`R2 = ${engStr(R2)}Ω`, `R2 = ${engStr(R2)}Ω`) },
    { role: 'RC', type: 'resistor', params: nom(RC), label: T(`RC = ${engStr(RC)}Ω`, `RC = ${engStr(RC)}Ω`) },
    { role: 'RE', type: 'resistor', params: nom(RE), label: T(`RE = ${engStr(RE)}Ω`, `RE = ${engStr(RE)}Ω`) },
  ];
  const inventory: InventoryItem[] = [
    { type: 'npn', params: { model }, qty: 1 },
    ...[R1, R2, RC, RE].map((r) => ({ type: 'resistor', params: { R: engStr(r) }, qty: 1 })),
  ];
  const biasChecks = (): Check => all(between('R1', PSP, pin('Q1', 'B')), between('R2', pin('Q1', 'B'), GND), between('RC', PSP, pin('Q1', 'C')), between('RE', pin('Q1', 'E'), GND));
  const BIAS: Action[] = [
    ...RAIL,
    put('Q1', 'npn', { C: 'M:e30', B: 'M:e31', E: 'M:e32' }, { model }),
    put('R1', 'resistor', { '1': 'M:a25', '2': 'M:a31' }, { R: engStr(R1) }),
    w('M:b25', 'P1:1:25'),
    put('R2', 'resistor', { '1': 'M:b31', '2': 'M:a35' }, { R: engStr(R2) }),
    w('M:b35', 'P1:0:35'),
    put('RC', 'resistor', { '1': 'M:a27', '2': 'M:a30' }, { R: engStr(RC) }),
    w('M:b27', 'P1:1:27'),
    put('RE', 'resistor', { '1': 'M:a32', '2': 'M:a37' }, { R: engStr(RE) }),
    w('M:b37', 'P1:0:37'),
  ];
  const values = `R1 = ${engStr(R1)}Ω, R2 = ${engStr(R2)}Ω, RC = ${engStr(RC)}Ω, RE = ${engStr(RE)}Ω, VCC = ${VCC} V, T = ${model}`;
  const partsSrc = ['R1', 'R2', 'RC', 'RE', 'VCC', 'T'].flatMap((k) => field(spec, `part.${k}`)?.src ?? []).slice(0, 1);
  const instruments = new Set(['ps', 'dmm']);
  let built = false;

  for (const task of spec.tasks) {
    if (!included(spec, task.id)) continue;
    const sec = slug(task.id);
    if (task.kind === 'info') {
      steps.push(infoStep(`${sec}-info`, sec, T(`${task.prep ? 'Подготовка (дома)' : `Задача ${task.id}`}: ${excerpt(task.text)}`, `${task.prep ? 'Preparation' : `Task ${task.id}`} (handout text): ${excerpt(task.text)}`), task.src));
      continue;
    }
    if (task.kind === 'bjt-bias') {
      steps.push(infoStep(`${sec}-intro`, sec, T(`Задача ${task.id}: ${excerpt(task.text, 300)}`, `Task ${task.id}: the DC operating point of the transistor stage (handout text in Macedonian).`), task.src));
      steps.push(
        mkStep({
          id: `${sec}-build`,
          section: sec,
          kind: 'connect',
          text: T(`Состави го колото: R1 од VCC до базата, R2 од базата до маса, RC од VCC до колекторот, RE од емитерот до маса (${values}).`, `Build the circuit: R1 from VCC to the base, R2 from the base to ground, RC from VCC to the collector, RE from the emitter to ground (${values}).`),
          explain: T('Шемата е на сликата во упатството; вредностите се од текстот. Проверката ја следи поврзаноста, не точните дупки.', 'The schematic is the figure of the handout; the values are from its text. The check follows connectivity, not exact holes.'),
          hints: [T('Пинови на транзисторот во предлогот: колектор, база, емитер во три соседни реда (C, B, E).', 'Transistor pins in the suggestion: collector, base, emitter in three neighbouring rows (C, B, E).')],
          targets: [{ role: 'Q1' }],
          demo: BIAS,
          check: biasChecks(),
          refs: refsOf(partsSrc.concat(task.src).slice(0, 3)),
        }),
      );
      steps.push(mkStep({ id: `${sec}-power`, section: sec, kind: 'power', text: T(`VCC = ${VCC} V: поставете го изворот и вклучете го.`, `VCC = ${VCC} V: set the supply and switch it on.`), targets: [{ control: 'ps' }], demo: supplyOn(VCC), check: psIs(VCC), refs: refsOf(field(spec, 'part.VCC')?.src) }));
      built = true;
      // DMM: one step per measured potential, in the order of the handout
      const NODES: Record<string, { at: Endpoint; hole: string; mk: string; en: string }> = {
        VCC: { at: PSP, hole: 'P1:1:50', mk: 'напонот на напојување VCC', en: 'the supply voltage VCC' },
        VC: { at: pin('Q1', 'C'), hole: 'M:b30', mk: 'потенцијалот на колекторот VC', en: 'the collector potential VC' },
        VE: { at: pin('Q1', 'E'), hole: 'M:b32', mk: 'потенцијалот на емитерот VE', en: 'the emitter potential VE' },
        VB: { at: pin('Q1', 'B'), hole: 'M:c31', mk: 'потенцијалот на базата VB', en: 'the base potential VB' },
      };
      const measured = spec.fields.filter((f) => /^q\..+\.measure$/.test(f.key) && f.value === true).map((f) => f.key.slice(2, -8));
      const list = measured.filter((m) => NODES[m]);
      for (const m of measured) if (!NODES[m] && !['Vo', 'Av'].includes(m)) notes.push(T(`${m}: се мери, но мерната точка не е позната — прескокнато.`, `${m}: measured, but the measuring point is unknown — skipped.`));
      if (!list.length) list.push('VCC', 'VC', 'VE', 'VB');
      list.forEach((m, k) => {
        const n = NODES[m];
        const id = `${sec}-dmm-${m.toLowerCase()}`;
        const demo: Action[] = k === 0 ? [set('dmm.mode', 'DCV'), w('T:DMM_COM', 'P1:0:50'), w('T:DMM_V', n.hole)] : [{ op: 'unwire', a: 'T:DMM_V' }, w('T:DMM_V', n.hole)];
        steps.push(
          mkStep({
            id,
            section: sec,
            kind: 'measure',
            text: T(`Со DMM (DCV, COM на маса) измерете го ${n.mk}.`, `With the DMM (DCV, COM to ground) measure ${n.en}.`),
            targets: [{ signal: 'DMM_V' }],
            demo,
            check: all(conn(DV, n.at), conn(DCOM, GND), dcv, meter({ min: -1e9, max: 1e9 })),
            refs: refsOf(field(spec, `q.${m}.measure`)?.src),
          }),
        );
        cal.push({ step: id, leaf: 3, name: m, tolRel: 0.01, tolAbs: 0.002 });
      });
      // computed quantities → numeric questions
      const computed = spec.fields.filter((f) => /^q\..+\.formula$/.test(f.key) && !['Vo', 'Av', 'Av(dB)'].includes(f.key.slice(2, -8)));
      const qids: string[] = [];
      for (const f of computed) {
        const name = f.key.slice(2, -8);
        const formula = String(f.value || suggestFormula(name) || '');
        if (!formula) continue;
        const u = unitOf(/\[(.+)\]/.exec(f.label.mk)?.[1]);
        const id = `q-${sec}-${slug(name)}`;
        questions.push({ id, prompt: T(`${name} = ${formula}${u.hint}`, `${name} = ${formula}${u.hint}`), type: 'number', unit: u.unit, expect: { min: -1e12, max: 1e12 }, demo: '0' });
        qcalc.push({ question: id, name, formula, tolRel: TOL[name] ?? 0.02, tolAbs: 0 });
        qids.push(id);
      }
      if (qids.length)
        steps.push(
          mkStep({
            id: `${sec}-calc`,
            section: sec,
            kind: 'answer',
            text: T('Пресметајте ги величините од измерените вредности (формулите се од упатството).', 'Compute the quantities from the measured values (formulas from the handout).'),
            explain: spec.fields.some((x) => x.key.endsWith('.formula') && x.hint) ? T(`Исправени формули во прегледот: ${spec.fields.filter((x) => x.key.endsWith('.formula') && x.hint).map((x) => `${x.key.slice(2, -8)} = ${x.value} (${x.hint!.mk})`).join('; ')}.`, 'Some formulas were corrected in the review.') : undefined,
            formula: 'bjt-bias',
            questions: qids,
            check: all(...qids.map((q) => answer(q))),
            refs: refsOf(computed.flatMap((x) => x.src).slice(0, 3)),
          }),
        );
      continue;
    }
    if (task.kind === 'bjt-amp') {
      if (!(CS1 > 0 && CS2 > 0)) {
        notes.push(T('Засилувач: недостасуваат CS1/CS2 — задачата е прескокната.', 'Amplifier: CS1/CS2 missing — task skipped.'));
        continue;
      }
      instruments.add('fgen');
      instruments.add('scope');
      roles.push({ role: 'CS1', type: 'capacitor.elec', params: capNom(CS1), label: T(`CS1 = ${engStr(CS1)}F`, `CS1 = ${engStr(CS1)}F`) }, { role: 'CS2', type: 'capacitor.elec', params: capNom(CS2), label: T(`CS2 = ${engStr(CS2)}F`, `CS2 = ${engStr(CS2)}F`) });
      inventory.push({ type: 'capacitor.elec', params: { C: engStr(CS1) }, qty: 1 }, { type: 'capacitor.elec', params: { C: engStr(CS2) }, qty: 1 });
      const amp = Number(val(spec, `task.${task.id}.amp`, 0.1));
      const kind = String(val(spec, `task.${task.id}.ampKind`, 'peak'));
      const freq = Number(val(spec, `task.${task.id}.freq`, 1000));
      const vpp = kind === 'pp' ? amp : kind === 'rms' ? amp * 2 * Math.SQRT2 : amp * 2;
      const viPeak = vpp / 2;
      consts.Vi = kind === 'pp' ? vpp : kind === 'rms' ? viPeak / Math.SQRT2 : viPeak;
      steps.push(
        mkStep({
          id: `${sec}-build`,
          section: sec,
          kind: 'connect',
          text: T(`${built ? 'Надоградете го' : 'Состави го'} засилувачот: ${built ? '' : `${values}; `}CS1 = ${engStr(CS1)}F од влезот до базата и CS2 = ${engStr(CS2)}F од колекторот до излезот („+“ кон транзисторот). Генераторот на влезот (CS1), CH1 на влезот, CH2 на излезот (по CS2).`, `${built ? 'Extend' : 'Build'} the amplifier: CS1 = ${engStr(CS1)}F from the input to the base and CS2 = ${engStr(CS2)}F from the collector to the output (“+” towards the transistor). Generator at the input (CS1), CH1 on the input, CH2 on the output (after CS2).`),
          explain: T('Кондензаторите не ја менуваат еднонасочната работна точка; на 1 kHz се речиси кратко споени.', 'The capacitors do not change the DC operating point; at 1 kHz they are nearly short circuits.'),
          targets: [{ role: 'Q1' }],
          demo: [...(built ? [] : [...BIAS, ...supplyOn(VCC)]), put('CS1', 'capacitor.elec', { '+': 'M:d31', '-': 'M:a40' }, { C: engStr(CS1) }), put('CS2', 'capacitor.elec', { '+': 'M:c30', '-': 'M:a42' }, { C: engStr(CS2) }), w('T:FG+', 'M:b40'), w('T:CH1', 'M:c40'), w('T:CH2', 'M:b42')],
          check: all(biasChecks(), conn(pin('CS1', '+'), pin('Q1', 'B')), conn(pin('CS2', '+'), pin('Q1', 'C')), notConn(pin('CS1', '-'), GND), notConn(pin('CS2', '-'), GND), conn(pin('CS1', '-'), FG), conn(CH1, FG), conn(CH2, pin('CS2', '-'))),
          refs: refsOf(task.src),
        }),
      );
      const fsrc = field(spec, `task.${task.id}.amp`)?.src;
      steps.push(
        mkStep({
          id: `${sec}-fgen`,
          section: sec,
          kind: 'set',
          text: T(`Генератор: синус, Vi = ${engStr(amp)}V (${kind === 'pp' ? 'врв-до-врв' : kind === 'rms' ? 'ефективна вредност' : 'амплитуда'}), f = ${freq} Hz, без DC offset. Напојувањето VCC = ${VCC} V мора да е вклучено.`, `Generator: sine, Vi = ${engStr(amp)}V (${kind === 'pp' ? 'peak-to-peak' : kind === 'rms' ? 'RMS' : 'amplitude'}), f = ${freq} Hz, no DC offset. The supply VCC = ${VCC} V must be on.`),
          targets: [{ control: 'fgen' }],
          demo: [...fgSet('sine', Math.round(vpp * 1e4) / 1e4, freq), set('scope.v1', 0.05), set('scope.v2', 0.5)],
          check: all(fgIs('sine', [vpp * 0.95, vpp * 1.05], [freq * 0.99, freq * 1.01]), psIs(VCC)),
          refs: refsOf(fsrc),
        }),
      );
      const id = `${sec}-gain`;
      const qids: string[] = [];
      const addQ = (name: string, prompt: string, unit: string, formula: string, tol: number) => {
        const qid = `q-${sec}-${slug(name)}`;
        questions.push({ id: qid, prompt: T(prompt, prompt), type: 'number', unit, expect: { min: -1e12, max: 1e12 }, demo: '0' });
        qcalc.push({ question: qid, name: name === 'Av' ? undefined : name, formula, tolRel: tol, tolAbs: 0 });
        qids.push(qid);
      };
      addQ('Vo', `Vo (${kind === 'pp' ? 'врв-до-врв' : kind === 'rms' ? 'ефективна' : 'амплитуда'}) (пр. 920m)`, 'V', 'abs(Av) * Vi', 0.08);
      addQ('Av', 'Av = Vo/Vi (со знак: излезот е во противфаза)', '', 'Av', 0.08);
      addQ('Av(dB)', 'Av(dB) = 20·log10(|Vo/Vi|)', 'dB', '20 * log10(abs(Av))', 0.03);
      steps.push(
        mkStep({
          id,
          section: sec,
          kind: 'observe',
          text: T('Измерете го излезниот напон Vo со осцилоскопот (CH2) и пресметајте го засилувањето.', 'Measure the output voltage Vo with the scope (CH2) and compute the gain.'),
          explain: T('Засилувачот со заеднички емитер ја превртува фазата: Av е негативно. Без премостен RE, Av ≈ −RC/(re + RE).', 'A common-emitter stage inverts: Av is negative. With RE not bypassed, Av ≈ −RC/(re + RE).'),
          questions: qids,
          formula: 'ce-gain',
          check: all(wave('gain', CH2, { min: -1e9, max: 1e9 }, CH1), ...qids.map((q) => answer(q))),
          refs: refsOf(spec.fields.filter((f) => f.key === 'q.Vo.measure' || f.key === 'q.Av(dB).formula').flatMap((f) => f.src)),
        }),
      );
      cal.push({ step: id, leaf: 0, name: 'Av', tolRel: 0.08, tolAbs: 0 });
    }
  }

  const title = String(val(spec, 'meta.title', 'Вежба од PDF'));
  const number = val<string | null>(spec, 'meta.number', null);
  const ex: Exercise = exercise({
    id: 'x',
    subject: String(val(spec, 'meta.subject', 'E1')) as Exercise['subject'],
    number: number ?? undefined,
    title: T(title, title),
    summary: T(`Вежба внесена од „${fileName}“: ${values}.`, `Exercise imported from “${fileName}”: ${values}.`),
    objectives: spec.tasks.filter((t) => included(spec, t.id) && t.kind !== 'info').map((t) => t.title),
    topics: ['e1.bjt', 'e1.bjt.bias'],
    sources: [{ id: SRC_ID, kind: 'lab-sheet', doc: fileName, loc: 'стр. 1', attachment: fileName }],
    sourceBacked: true,
    workspace: 'bench',
    board: E1_BOARD,
    instruments: [...instruments],
    inventory,
    roles,
    questions,
    steps,
    notes: notes.length ? notes : undefined,
  });
  return { exercise: ex, cal, qcalc, consts, notes };
}
