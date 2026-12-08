// Logic Design handouts on the NI ELVIS II+: a gate truth table (with and without an LED load), Boolean
// functions realised with the ICs the task allows, and generator/oscilloscope waveforms. Each task becomes
// one section; its first “Покажи ми” clears the earlier circuit (the supply rails stay), so sections can be
// done in any order. Checks follow the circuit (any gate of a chip, any equivalent wiring); the table rows,
// expressions, settings and values come from the reviewed fields.
import { chipFn } from '../analyze';
import { parse as parseBool, evaluate as evalBool, variables } from '../../logic/boolexpr';
import type { Action, Check, Endpoint, Exercise, InventoryItem, MeasureTable, Question, RoleSpec, Step } from '../../lessons/schema';
import { all, any, answer, choiceQ, conn, exercise, exprQ, GND, notConn, numQ, part, pin, power, record, setting, sig } from '../../lessons/library/kit';
import type { DraftSpec } from '../spec';
import { field, flag, included, val } from '../spec';
import { BASIS_TEXT, busBeside, dipHole, Holes, layout, slotsOf, supplyPins, toNetwork } from './synth';
import { Blueprint, excerpt, infoStep, refsOf, slug, SRC_ID, T } from './common';
import type { SourceSpot } from '../types';

const RAIL_KEEP = ['sig:SUPPLY+', 'sig:GROUND', 'BUS'];
const POWER_ON: Action[] = [
  { op: 'power', workstation: true, board: true },
  { op: 'set', path: 'vps.on', value: true },
];
const FIVE = (e: Endpoint): Check => any(conn(e, sig('SUPPLY+')), conn(e, sig('+5V')));
const supplyChecks = (role: string, vcc: number, gnd: number): Check => all(FIVE(pin(role, vcc)), conn(pin(role, gnd), GND));
const onBus = (e: Endpoint): Check => any(...([1, 2, 3] as const).flatMap((n) => ([0, 1] as const).map((c) => conn(e, { hole: `BUS${n}:${c}:1` }))));
const ledLoad = (from: Endpoint, R: number): Check => ({ kind: 'series', a: from, b: GND, chain: [{ type: 'resistor', params: { R: { min: Math.round(R * 0.6), max: Math.round(R * 5), unit: 'Ω' } } }, { type: 'led', forward: true }] });
const powered: Check = all(power(true, true), setting('vps.on', { eq: true }));

const GATE: Record<string, (a: number, b: number) => 0 | 1> = {
  nand: (a, b) => (a && b ? 0 : 1),
  nor: (a, b) => (a || b ? 0 : 1),
  and: (a, b) => (a && b ? 1 : 0),
  or: (a, b) => (a || b ? 1 : 0),
  xor: (a, b) => (a !== b ? 1 : 0),
  xnor: (a, b) => (a === b ? 1 : 0),
  not: (a) => (a ? 0 : 1),
};
const FN_MK: Record<string, string> = { nand: 'НИ (NAND)', nor: 'НИЛИ (NOR)', and: 'И (AND)', or: 'ИЛИ (OR)', xor: 'ексклузивно ИЛИ (XOR)', xnor: 'XNOR', not: 'НЕ (инвертор)' };

/** rails: VPS SUPPLY+ / GROUND to the + / − columns of all three bus strips */
function rails(h: Holes): Action[] {
  const out: Action[] = [{ op: 'set', path: 'vps.vpos', value: 5 }];
  ([1, 2, 3] as const).forEach((n, k) => {
    out.push({ op: 'wire', a: h.take(`sig:SUPPLY+:${k + 1}`), b: h.take(`BUS${n}:0:1`) });
    out.push({ op: 'wire', a: h.take(`sig:GROUND:${k + 1}`), b: h.take(`BUS${n}:1:1`) });
  });
  return out;
}
const railHoles = (h: Holes) => {
  for (let k = 1; k <= 3; k++) {
    h.take(`sig:SUPPLY+:${k}`);
    h.take(`sig:GROUND:${k}`);
    h.take(`BUS${k}:0:1`);
    h.take(`BUS${k}:1:1`);
  }
};

export function buildLd(spec: DraftSpec, fileName: string): Blueprint {
  const notes: Blueprint['notes'] = [];
  const steps: Step[] = [];
  const roles: RoleSpec[] = [];
  const tables: MeasureTable[] = [];
  const questions: Question[] = [];
  const inventory: InventoryItem[] = [];
  const addInv = (type: string, params?: Record<string, string>) => {
    const k = inventory.find((i) => i.type === type && JSON.stringify(i.params ?? {}) === JSON.stringify(params ?? {}));
    if (k) k.qty++;
    else inventory.push({ type, ...(params ? { params } : {}), qty: 1 });
  };
  const chipType = (key: string | null): string | null => (key ? (val<string | null>(spec, key, null) as string | null) : null);
  const chipText = (key: string): string => field(spec, key)?.label.mk.replace(/^Интегрирано коло\s+/, '').replace(/\s*\(.*$/, '') ?? key;
  const envSrc = field(spec, 'env.board')?.src;
  let first = true;
  let didPower = false;
  let chipNo = 0;
  let loadNo = 0;
  const instruments = new Set<string>(['vps']);

  steps.push(
    infoStep(
      'intro',
      'intro',
      T(
        'NI ELVIS II+: лево се редовите со сигнали (AI, FGEN, SUPPLY+, GROUND, +5V …), во средина протобордот со шини (bus) и редови од по 5 поврзани дупки, десно DIO и LED0–7. Секој ред од 4 дупки во сигналната лента е ист сигнал.',
        'NI ELVIS II+: signal rows on the left (AI, FGEN, SUPPLY+, GROUND, +5V …), the breadboard with bus strips and 5-hole rows in the middle, DIO and LED0–7 on the right. Each 4-hole signal row is one signal.',
      ),
      envSrc,
      T('Вежбата е создадена од внесениот PDF; ознаката „стр. N“ го отвора местото во упатството.', 'The exercise was made from the imported PDF; the “p. N” marker opens the place in the handout.'),
    ),
  );

  /** first steps of a bench section: rails (once) or a clear that keeps them */
  const opening = (sec: string, src: SourceSpot[] | undefined): Action[] => {
    if (first) {
      first = false;
      const h = new Holes();
      steps.push({
        id: `${sec}-vps`,
        section: sec,
        kind: 'set',
        text: T('Со VPS (SUPPLY+) доведете 5 V во колона „+“ на шините, а маса (GROUND) во соседната колона „−“. Поставете SUPPLY+ на 5 V, но не го пуштајте уште (STOP).', 'Bring 5 V from the VPS (SUPPLY+) to the “+” bus column and GROUND to the neighbouring “−” column. Set SUPPLY+ to 5 V but do not run it yet (STOP).'),
        targets: [{ signal: 'SUPPLY+' }, { signal: 'GROUND' }, { control: 'vps.vpos' }],
        demo: rails(h),
        // either column may carry 5 V (as the handout says), but never both rails on one: that is a short circuit
        check: all(onBus(sig('SUPPLY+')), onBus(GND), notConn(sig('SUPPLY+'), GND), setting('vps.vpos', { min: 4.9, max: 5.1 })),
        refs: refsOf(src),
      });
      return [];
    }
    return [{ op: 'clear', keep: RAIL_KEEP }];
  };
  const powerStep = (sec: string) => {
    if (didPower) return;
    didPower = true;
    steps.push({
      id: `${sec}-power`,
      section: sec,
      kind: 'power',
      text: T('Вклучете го NI ELVIS II+ (прекинувачот на работната станица и „Prototyping Board Power“) и пуштете го VPS (RUN).', 'Turn on the NI ELVIS II+ (workstation switch and “Prototyping Board Power”) and run the VPS.'),
      explain: T('Без напојување на плочата редовите SUPPLY+/+5V се без напон; чипот не работи и LED не светат.', 'Without board power the SUPPLY+/+5V rows carry no voltage; the chip does not work and LEDs stay dark.'),
      targets: [{ control: 'power.workstation' }, { control: 'power.board' }, { control: 'vps.on' }],
      demo: POWER_ON,
      check: powered,
    });
  };

  for (const task of spec.tasks) {
    if (!included(spec, task.id)) continue;
    const sec = slug(task.id);
    const tsrc = task.src;
    if (task.kind === 'info') {
      steps.push(infoStep(`${sec}-info`, sec, T(`${task.prep ? 'За дома / подготовка' : `Задача ${task.id}`}: ${excerpt(task.text)}`, `${task.prep ? 'Preparation' : `Task ${task.id}`} (handout text): ${excerpt(task.text)}`), tsrc));
      continue;
    }

    // ── gate truth table, unloaded and with an LED load
    if (task.kind === 'gate-table') {
      const type = chipType(val<string | null>(spec, `task.${task.id}.chip`, null));
      const fn = chipFn(type);
      const sp = type ? supplyPins(type) : null;
      const slot = type ? slotsOf(type)[0] : undefined;
      if (!type || !fn || !sp || !slot) {
        notes.push(T(`Задача ${task.id}: колото не е логичка порта од каталогот — задачата е само текст.`, `Task ${task.id}: the IC is not a catalogue logic gate — text only.`));
        steps.push(infoStep(`${sec}-info`, sec, T(`Задача ${task.id}: ${excerpt(task.text)}`, `Task ${task.id}: ${excerpt(task.text)}`), tsrc));
        continue;
      }
      const U = `U${++chipNo}`;
      const G = `${U}g`;
      roles.push({ role: U, type, label: T(`${type.slice(3)} (${FN_MK[fn]})`, `${type.slice(3)} (${fn.toUpperCase()})`) }, { role: G, slotOf: U });
      addInv(type);
      const two = fn !== 'not';
      const rows = String(val(spec, `task.${task.id}.rows`, '0 0; 0 5; 5 0; 5 5'))
        .split(/[;\n]/)
        .map((r) => r.trim().split(/[\s,]+/).filter(Boolean).map(Number))
        .filter((r) => r.length >= (two ? 2 : 1) && r.every((v) => Number.isFinite(v)))
        .map((r) => r.slice(0, two ? 2 : 1).map((v) => (v >= 2.5 ? 1 : 0)) as number[]);
      if (!rows.length) rows.push(...(two ? [[0, 0], [0, 1], [1, 0], [1, 1]] : [[0], [1]]));
      const load = flag(spec, `task.${task.id}.load`, true);
      const R = Number(val(spec, `task.${task.id}.R`, 220)) || 220;
      const site = 'A:e10';
      const h = new Holes();
      railHoles(h);
      const pre = opening(sec, tsrc);
      const holeA = h.nearPin(site, sp.n, slot.a);
      const holeB = two ? h.nearPin(site, sp.n, slot.b!) : '';
      const busRow = (n: number) => Number(/\d+$/.exec(dipHole(site, sp.n, n))![0]);
      const level = (hole: string, n: number, bit: number) => `BUS${busBeside(site, sp.n, n)}:${bit ? 0 : 1}:${busRow(n)}`;
      const ins: Array<{ name: string; hole: string; pinNo: number; pinName: string }> = [{ name: 'A', hole: holeA, pinNo: slot.a, pinName: 'A' }];
      if (two) ins.push({ name: 'B', hole: holeB, pinNo: slot.b!, pinName: 'B' });
      const cur = rows[0].slice();
      const tIn = ins.map((i) => ({ name: i.name, at: pin(U, i.pinName, G) }));
      const want = (r: number[]) => (GATE[fn] as (a: number, b: number) => 0 | 1)(r[0], r[1] ?? 0);
      const tU: MeasureTable = {
        id: `${sec}-u`,
        title: T(`Табела — ${FN_MK[fn]} порта${load ? ', излез без товар' : ''}`, `Table — ${fn.toUpperCase()} gate${load ? ', unloaded output' : ''}`),
        inputs: tIn,
        outputs: [
          { name: 'VY', q: 'V', at: pin(U, 'Y', G) },
          { name: 'Y', q: 'logic', at: pin(U, 'Y', G) },
        ],
        rows: rows.map((r) => ({ in: Object.fromEntries(ins.map((i, k) => [i.name, r[k] as 0 | 1])), expect: { Y: want(r) } })),
      };
      tables.push(tU);
      const recordDemo = (table: string): Action[] => {
        const out: Action[] = [];
        rows.forEach((r) => {
          ins.forEach((i, k) => {
            if (cur[k] !== r[k]) {
              out.push({ op: 'unwire', a: i.hole, b: level(i.hole, i.pinNo, cur[k]) });
              out.push({ op: 'wire', a: i.hole, b: level(i.hole, i.pinNo, r[k]) });
              cur[k] = r[k];
            }
          });
          out.push({ op: 'record', table });
        });
        return out;
      };
      steps.push({
        id: `${sec}-chip`,
        section: sec,
        kind: 'place',
        text: T(`Поставете го ${type.slice(3)} преку централниот процеп (засекот нагоре, пин 1 горе лево) и поврзете пин ${sp.vcc} (VCC) на +5 V и пин ${sp.gnd} (GND) на маса.`, `Place the ${type.slice(3)} across the centre gap (notch up, pin 1 top left) and connect pin ${sp.vcc} (VCC) to +5 V and pin ${sp.gnd} (GND) to ground.`),
        explain: T('Пиновите се бројат спротивно од стрелките на часовникот почнувајќи од засекот. Без напојување колото не работи.', 'Pins are numbered counter-clockwise from the notch. Without supply the IC does not work.'),
        targets: [{ role: U }, { role: U, pin: String(sp.vcc) }, { role: U, pin: String(sp.gnd) }],
        demo: [...pre, { op: 'place', role: U, type, dip: site }, { op: 'wire', a: h.nearPin(site, sp.n, sp.vcc), b: h.bus(busBeside(site, sp.n, sp.vcc), 0, busRow(sp.vcc)) }, { op: 'wire', a: h.nearPin(site, sp.n, sp.gnd), b: h.bus(busBeside(site, sp.n, sp.gnd), 1, busRow(sp.gnd)) }],
        check: all(part(U), supplyChecks(U, sp.vcc, sp.gnd)),
        hints: [T(`${type.slice(3)}: VCC е пин ${sp.vcc}, GND е пин ${sp.gnd}.`, `${type.slice(3)}: VCC is pin ${sp.vcc}, GND is pin ${sp.gnd}.`)],
        refs: refsOf(tsrc),
      });
      steps.push({
        id: `${sec}-inputs`,
        section: sec,
        kind: 'connect',
        persist: false,
        text: T(`Изберете една порта. Поврзете ${two ? 'ги двата влеза' : 'го влезот'} според првиот ред од табелата (${ins.map((i, k) => `${i.name} = ${rows[0][k] ? '5 V' : '0 V'}`).join(', ')}).`, `Choose one gate. Connect ${two ? 'both inputs' : 'the input'} as in the first table row (${ins.map((i, k) => `${i.name} = ${rows[0][k] ? '5 V' : '0 V'}`).join(', ')}).`),
        hints: [T(`Порта 1: ${two ? `влезови пин ${slot.a} и ${slot.b}` : `влез пин ${slot.a}`}, излез пин ${slot.y}.`, `Gate 1: ${two ? `inputs pins ${slot.a} and ${slot.b}` : `input pin ${slot.a}`}, output pin ${slot.y}.`)],
        targets: ins.map((i) => ({ role: U, pin: String(i.pinNo) })),
        demo: ins.map((i, k) => ({ op: 'wire', a: i.hole, b: level(i.hole, i.pinNo, rows[0][k]) }) as Action),
        check: all(...ins.map((i, k) => (rows[0][k] ? FIVE(pin(U, i.pinName, G)) : conn(pin(U, i.pinName, G), GND)))),
        refs: refsOf(tsrc),
      });
      powerStep(sec);
      const outHole = h.nearPin(site, sp.n, slot.y);
      instruments.add('dmm');
      steps.push({
        id: `${sec}-dmm`,
        section: sec,
        kind: 'connect',
        text: T('Поврзете го DMM (DCV): VΩ на излезот на портата, COM на маса.', 'Connect the DMM (DCV): VΩ to the gate output, COM to ground.'),
        explain: T('DMM-приклучоците се на работната станица: потребни се кабли до плочата.', 'The DMM jacks are on the workstation: use leads to the board.'),
        targets: [{ role: U, pin: String(slot.y) }],
        demo: [{ op: 'set', path: 'dmm.mode', value: 'DCV' }, { op: 'wire', a: 'T:DMM_V', b: outHole }, { op: 'wire', a: 'T:DMM_COM', b: h.bus(1, 1, 44) }],
        check: all(conn(sig('DMM_V'), pin(U, 'Y', G)), conn(sig('DMM_COM'), GND), setting('dmm.mode', { eq: 'DCV' })),
      });
      steps.push({
        id: `${sec}-rec-u`,
        section: sec,
        kind: 'measure',
        table: tU.id,
        text: T(`Пополнете ја табелата${load ? ' (без товар)' : ''}: за секоја комбинација преместете ги слободните краеви на жичките на +5 V или маса и запишете го VY.`, `Fill in the table${load ? ' (unloaded)' : ''}: for each combination move the free wire ends to +5 V or ground and record VY.`),
        explain: T('Влезната комбинација се чита од колото; табелата сама го препознава редот.', 'The input combination is read from the circuit; the table recognises the row itself.'),
        demo: recordDemo(tU.id),
        check: record(tU.id),
        refs: refsOf(tsrc.slice(-1)),
      });
      if (load) {
        const Rr = `R${++loadNo}`;
        const Dr = `D${loadNo}`;
        roles.push({ role: Rr, type: 'resistor', params: { R: { min: Math.round(R * 0.6), max: Math.round(R * 5), unit: 'Ω' } }, label: T(`R = ${R} Ω`, `R = ${R} Ω`) }, { role: Dr, type: 'led' });
        addInv('resistor', { R: String(R) });
        addInv('led');
        const tL: MeasureTable = { ...tU, id: `${sec}-l`, title: T(`Табела — ${FN_MK[fn]} порта, излез со отпорник и LED`, `Table — ${fn.toUpperCase()} gate, output with resistor and LED`), outputs: [...tU.outputs, { name: 'LED', q: 'led', read: { led: Dr } }], rows: tU.rows.map((r) => ({ ...r, expect: { ...r.expect, LED: r.expect!.Y } })) };
        tables.push(tL);
        steps.push({
          id: `${sec}-load`,
          section: sec,
          kind: 'place',
          text: T(`Направете STOP на VPS, па на излезот поврзете отпорник ${R} Ω и LED во серија кон маса (анодата кон отпорникот). Потоа пак RUN.`, `STOP the VPS, then connect a ${R} Ω resistor and an LED in series from the output to ground (anode towards the resistor). Then RUN again.`),
          explain: T('Излезот не смее директно на маса или на 5 V. Отпорникот ја ограничува струјата низ LED.', 'Never tie the output directly to ground or 5 V. The resistor limits the LED current.'),
          targets: [{ role: U, pin: String(slot.y) }],
          demo: [{ op: 'set', path: 'vps.on', value: false }, { op: 'place', role: Rr, type: 'resistor', params: { R: String(R) }, pins: { '1': h.nearPin(site, sp.n, slot.y), '2': 'A:b30' } }, { op: 'place', role: Dr, type: 'led', params: { model: 'LED_RED' }, pins: { A: 'A:a30', K: h.bus(1, 1, 30) } }, { op: 'set', path: 'vps.on', value: true }],
          check: all(ledLoad(pin(U, 'Y', G), R), setting('vps.on', { eq: true })),
          refs: refsOf(tsrc),
        });
        steps.push({ id: `${sec}-rec-l`, section: sec, kind: 'measure', table: tL.id, text: T('Повторно пополнете ја табелата, сега со товар.', 'Fill in the table again, now with the load.'), demo: recordDemo(tL.id), check: record(tL.id) });
        const qid = `q-${sec}-load`;
        questions.push(
          choiceQ(qid, T('Што се случува со VY за Y = 1 кога ќе се приклучат отпорникот и LED?', 'What happens to VY for Y = 1 when the resistor and LED are connected?'), [
            ['lower', T('Се намалува (излезот дава струја низ товарот)', 'It drops (the output sources current into the load)')],
            ['same', T('Останува ист', 'It stays the same')],
            ['higher', T('Се зголемува', 'It rises')],
          ], ['lower'], T('Излезниот степен има внатрешен отпор: струјата низ LED прави пад на напон, па високото ниво паѓа.', 'The output stage has internal resistance: the LED current causes a voltage drop, so the high level falls.')),
        );
        steps.push({ id: `${sec}-qload`, section: sec, kind: 'answer', text: T('Споредете ги двете табели.', 'Compare the two tables.'), questions: [qid], check: answer(qid) });
      }
      continue;
    }

    // ── Boolean function with the allowed ICs
    if (task.kind === 'function') {
      const exprText = String(val(spec, `task.${task.id}.expr`, ''));
      let e;
      try {
        e = parseBool(exprText);
      } catch {
        notes.push(T(`Задача ${task.id}: изразот „${exprText}“ не може да се прочита.`, `Task ${task.id}: the expression “${exprText}” cannot be read.`));
        continue;
      }
      const vars = variables(e).sort();
      const allowedNames = String(val(spec, `task.${task.id}.chips`, '')).split(/[,;\s]+/).filter(Boolean);
      const chipKeys = spec.fields.filter((f) => f.key.startsWith('chip.'));
      const allowed = chipKeys.filter((f) => !allowedNames.length || allowedNames.some((n) => chipText(f.key).toUpperCase() === n.toUpperCase() || String(f.value).toUpperCase().includes(n.replace(/^CD|^74(LS|HC|HCT)?/i, '').toUpperCase())));
      const chipFor: Record<string, string> = {};
      for (const f of allowed) {
        const t = String(f.value ?? '');
        const fn = chipFn(t);
        if (fn && !chipFor[fn]) chipFor[fn] = t;
      }
      const net = toNetwork(e, new Set(Object.keys(chipFor)));
      if (!net || vars.length > 6 || vars.length === 0) {
        notes.push(T(`Задача ${task.id}: функцијата не може да се реализира со ${allowedNames.join(', ') || 'дадените кола'}.`, `Task ${task.id}: the function cannot be built with ${allowedNames.join(', ') || 'the given ICs'}.`));
        steps.push(infoStep(`${sec}-info`, sec, T(`Задача ${task.id}: ${excerpt(task.text)}`, `Task ${task.id}: ${excerpt(task.text)}`), tsrc));
        continue;
      }
      const load = flag(spec, `task.${task.id}.load`, false);
      const R = 220;
      const h = new Holes();
      railHoles(h);
      const pre = opening(sec, tsrc);
      const loadRoles = { R: `R${loadNo + 1}`, D: `D${loadNo + 1}` };
      const L = layout(net, chipFor, h, { rolePrefix: 'U', firstRole: chipNo + 1, load: load ? 'led' : 'board', R, loadRoles });
      chipNo += L.chips.length;
      for (const c of L.chips) {
        roles.push({ role: c.role, type: c.type, label: T(c.type.slice(3), c.type.slice(3)) });
        addInv(c.type);
      }
      if (load) {
        loadNo++;
        roles.push({ role: loadRoles.R, type: 'resistor', params: { R: { min: 130, max: 1100, unit: 'Ω' } }, label: T(`R = ${R} Ω`, `R = ${R} Ω`) }, { role: loadRoles.D, type: 'led' });
        addInv('resistor', { R: String(R) });
        addInv('led');
      }
      instruments.add('dio');
      const outName = 'F';
      const read = load ? { led: loadRoles.D } : { boardLed: 0 };
      const basis = BASIS_TEXT[net.basis];
      const qid = `q-${sec}-form`;
      questions.push(exprQ(qid, T(`Запишете ја ${outName} = ${exprText} во облик за реализација со ${basis.mk}.`, `Write ${outName} = ${exprText} in a form for ${basis.en}.`), vars, exprText, net.form, undefined, T(`Еден облик: ${outName} = ${net.form}`, `One form: ${outName} = ${net.form}`)));
      steps.push({ id: `${sec}-form`, section: sec, kind: 'answer', text: T(`Задача ${task.id}: ${outName} = ${exprText} треба да се реализира со ${allowedNames.join(', ') || 'дадените кола'}. Прво трансформирајте го изразот.`, `Task ${task.id}: realise ${outName} = ${exprText} with ${allowedNames.join(', ') || 'the given ICs'}. First transform the expression.`), questions: [qid], check: answer(qid), formula: net.basis === 'nand' || net.basis === 'nor' || net.basis === 'or-not' || net.basis === 'and-not' ? 'demorgan' : undefined, refs: refsOf(tsrc) });
      steps.push({
        id: `${sec}-chips`,
        section: sec,
        kind: 'place',
        text: T(`Поставете ги колата (${L.chips.map((c) => c.type.slice(3)).join(', ')}) и поврзете им напојување (VCC/VDD на +5 V, GND/VSS на маса).`, `Place the ICs (${L.chips.map((c) => c.type.slice(3)).join(', ')}) and supply them (VCC/VDD to +5 V, GND/VSS to ground).`),
        targets: L.chips.map((c) => ({ role: c.role })),
        demo: [...pre, ...L.place],
        check: all(...L.chips.map((c) => { const sp = supplyPins(c.type)!; return all(part(c.role), supplyChecks(c.role, sp.vcc, sp.gnd)); })),
        hints: L.chips.map((c) => { const sp = supplyPins(c.type)!; return T(`${c.type.slice(3)}: напојување пин ${sp.vcc}, маса пин ${sp.gnd}.`, `${c.type.slice(3)}: supply pin ${sp.vcc}, ground pin ${sp.gnd}.`); }),
        refs: refsOf(tsrc),
      });
      powerStep(sec);
      const inputs = vars.map((v, k) => ({ name: v, control: { dio: k }, at: sig(`DIO${k}`) as Endpoint }));
      const gateHint = L.gatePins.map((g) => `${g.role}: ${g.ins.join(', ')} → ${g.out}`).join('; ');
      steps.push({
        id: `${sec}-wire`,
        section: sec,
        kind: 'connect',
        text: T(`Поврзете ја шемата: ${vars.map((v, k) => `${v} од DIO${k}`).join(', ')}; излезот ${outName} ${load ? `преку отпорник ${R} Ω и LED на маса` : 'на LED0 од плочата'}. Во панелот DIO поставете ги линиите како излези.`, `Wire the circuit: ${vars.map((v, k) => `${v} from DIO${k}`).join(', ')}; the output ${outName} ${load ? `through a ${R} Ω resistor and an LED to ground` : 'to the board LED0'}. Set the DIO lines as outputs in the DIO panel.`),
        explain: T(`Еден облик со ${basis.mk}: ${outName} = ${net.form}. Проверката ги менува DIO-линиите и ја споредува целата таблица на вистинитост — секоја еквивалентна шема е прифатена.`, `One form with ${basis.en}: ${outName} = ${net.form}. The check steps the DIO lines and compares the whole truth table — any equivalent circuit is accepted.`),
        hints: [T(`Предлог (порти: влезови → излез): ${gateHint}`, `Suggested (gates: inputs → output): ${gateHint}`), T('Ако некој ред не се совпаѓа, следете го сигналот од DIO-линијата до излезот за тој ред.', 'If a row does not match, follow the signal from the DIO line to the output for that row.')],
        targets: [...vars.map((_, k) => ({ signal: `DIO${k}` })), ...(load ? [] : [{ signal: 'LED0' }])],
        demo: L.wires,
        check: all(powered, { kind: 'logic-table', inputs, outputs: [{ name: outName, read }], expr: { [outName]: exprText } }),
        refs: refsOf(tsrc),
      });
      if (flag(spec, `task.${task.id}.table`, false)) {
        const n = vars.length;
        const rows = Array.from({ length: 1 << n }, (_, r) => vars.map((_, k) => (r >> (n - 1 - k)) & 1));
        const t: MeasureTable = {
          id: `${sec}-t`,
          title: T(`Табела — ${outName} = ${exprText}`, `Table — ${outName} = ${exprText}`),
          inputs: vars.map((v, k) => ({ name: v, at: sig(`DIO${k}`) })),
          outputs: [{ name: outName, q: 'led', read }],
          rows: rows.map((r) => ({ in: Object.fromEntries(vars.map((v, k) => [v, r[k] as 0 | 1])), expect: { [outName]: evalBool(e!, Object.fromEntries(vars.map((v, k) => [v, r[k] as 0 | 1]))) } })),
        };
        tables.push(t);
        const demo: Action[] = [];
        rows.forEach((r) => {
          r.forEach((b, k) => demo.push({ op: 'set', path: `dio.out.${k}`, value: b }));
          demo.push({ op: 'record', table: t.id });
        });
        steps.push({ id: `${sec}-rec`, section: sec, kind: 'measure', table: t.id, text: T('Пополнете ја таблицата на вистинитост: менувајте ги DIO-излезите и запишете го излезот за секоја комбинација.', 'Fill in the truth table: change the DIO outputs and record the output for every combination.'), demo, check: record(t.id), refs: refsOf(tsrc.slice(-1)) });
      }
      continue;
    }

    // ── waveforms with the function generator and the scope
    if (task.kind === 'waveform') {
      instruments.add('fgen');
      instruments.add('scope');
      const base = task.id.split('#')[0];
      const sub = task.id.includes('#');
      const shape = String(val(spec, `task.${task.id}.shape`, 'square')) as 'square' | 'triangle' | 'sine';
      const freq = Number(val(spec, `task.${task.id}.freq`, 1000));
      const vpp = Number(val(spec, `task.${task.id}.vpp`, 5));
      const offset = Number(val(spec, `task.${task.id}.offset`, 0));
      const vmax = offset + vpp / 2;
      const vmin = offset - vpp / 2;
      const tol = Math.max(0.25, 0.06 * vpp);
      const win = Math.min(0.5, Math.max(4e-3, 4 / freq));
      const settings = all(
        setting('fgen.shape', { eq: shape }),
        setting('fgen.freq', { min: freq * 0.99, max: freq * 1.01 }),
        setting('fgen.vpp', { min: vpp - 0.05 * vpp, max: vpp + 0.05 * vpp }),
        setting('fgen.offset', { min: offset - 0.1, max: offset + 0.1 }),
        setting('fgen.on', { eq: true }),
      );
      const shapeMk = { square: 'правоаголен', triangle: 'триаголен', sine: 'синусен' }[shape];
      const setDemo: Action[] = [
        { op: 'set', path: 'fgen.shape', value: shape },
        { op: 'set', path: 'fgen.freq', value: freq },
        { op: 'set', path: 'fgen.vpp', value: vpp },
        { op: 'set', path: 'fgen.offset', value: offset },
        { op: 'set', path: 'fgen.on', value: true },
      ];
      if (!sub) {
        const type = chipType(val<string | null>(spec, `task.${task.id}.chip`, null));
        const fn = chipFn(type);
        const sp = type ? supplyPins(type) : null;
        const slot = type ? slotsOf(type)[0] : undefined;
        const h = new Holes();
        railHoles(h);
        const pre = opening(sec, tsrc);
        steps.push({
          id: `${sec}-fgen`,
          section: sec,
          kind: 'set',
          text: T(`Функциски генератор: ${shapeMk}, f = ${freq} Hz, Vpp = ${vpp} V, DC offset = ${offset} V (сигнал од ${vmin} V до ${vmax} V). Вклучете го и проверете го на AI0 пред да го приклучите на колото.`, `Function generator: ${shape}, f = ${freq} Hz, Vpp = ${vpp} V, DC offset = ${offset} V (${vmin} V to ${vmax} V). Turn it on and check it on AI0 before connecting it to the circuit.`),
          explain: T('Офсетот го поместува сигналот во опсегот на логичките нивоа (0…5 V); без него влезот би одел под 0 V.', 'The offset moves the signal into the logic range (0…5 V); without it the input would go below 0 V.'),
          targets: [{ control: 'fgen' }, { signal: 'FGEN' }, { signal: 'AI0+' }],
          demo: [...pre, ...setDemo, { op: 'wire', a: h.take('sig:FGEN:1'), b: h.take('sig:AI0+:1') }, { op: 'wire', a: h.take('sig:AI0-:1'), b: h.take('sig:GROUND#2:1') }],
          check: all(settings, { kind: 'measure', q: 'Vmax', at: sig('AI0+'), ref: sig('AI0-'), expect: { min: vmax - tol, max: vmax + tol }, window: win }, { kind: 'measure', q: 'Vmin', at: sig('AI0+'), ref: sig('AI0-'), expect: { min: vmin - tol, max: vmin + tol }, window: win }),
          refs: refsOf(field(spec, `task.${task.id}.freq`)?.src),
        });
        if (!type || !fn || !sp || !slot) {
          notes.push(T(`Задача ${task.id}: нема логичка порта за поврзување — само поставување на генераторот.`, `Task ${task.id}: no logic gate to connect — generator settings only.`));
          continue;
        }
        const U = `U${++chipNo}`;
        const G = `${U}g`;
        roles.push({ role: U, type, label: T(type.slice(3), type.slice(3)) }, { role: G, slotOf: U });
        addInv(type);
        const site = 'A:e10';
        const rowOf = (n: number) => Number(/\d+$/.exec(dipHole(site, sp.n, n))![0]);
        const two = fn !== 'not';
        const passive = fn === 'nand' || fn === 'and' ? 1 : 0; // the level that lets the FG signal through
        const inverting = fn === 'nand' || fn === 'nor' || fn === 'not' || (fn === 'xor' && passive === 1);
        steps.push({
          id: `${sec}-wire`,
          section: sec,
          kind: 'connect',
          text: T(`Поставете го ${type.slice(3)} со напојување (пин ${sp.vcc} на +5 V, пин ${sp.gnd} на маса). FGEN на влезот A на една порта${two ? `, другиот влез на ${passive ? '+5 V' : 'маса'}` : ''}; AI1 на излезот на портата.`, `Place the ${type.slice(3)} with supply (pin ${sp.vcc} to +5 V, pin ${sp.gnd} to ground). FGEN to input A of one gate${two ? `, the other input to ${passive ? '+5 V' : 'ground'}` : ''}; AI1 on the gate output.`),
          explain: T(two ? `Со едниот влез на ${passive ? '1' : '0'} портата го пропушта сигналот${inverting ? ' инвертиран' : ''}.` : 'Инверторот го превртува сигналот.', two ? `With one input at ${passive}, the gate passes the signal${inverting ? ' inverted' : ''}.` : 'The inverter flips the signal.'),
          targets: [{ role: U }, { signal: 'FGEN' }, { signal: 'AI1+' }],
          demo: [
            { op: 'place', role: U, type, dip: site },
            { op: 'wire', a: h.nearPin(site, sp.n, sp.vcc), b: h.bus(busBeside(site, sp.n, sp.vcc), 0, rowOf(sp.vcc)) },
            { op: 'wire', a: h.nearPin(site, sp.n, sp.gnd), b: h.bus(busBeside(site, sp.n, sp.gnd), 1, rowOf(sp.gnd)) },
            { op: 'wire', a: h.signal('FGEN'), b: h.nearPin(site, sp.n, slot.a) },
            ...(two ? [{ op: 'wire', a: h.nearPin(site, sp.n, slot.b!), b: h.bus(busBeside(site, sp.n, slot.b!), passive ? 0 : 1, rowOf(slot.b!)) } as Action] : []),
            { op: 'wire', a: h.nearPin(site, sp.n, slot.y), b: h.take('sig:AI1+:1') },
            { op: 'wire', a: h.take('sig:AI1-:1'), b: h.take('sig:GROUND#2:2') },
            ...(didPower ? [] : POWER_ON),
          ],
          check: all(
            part(U),
            supplyChecks(U, sp.vcc, sp.gnd),
            two ? any(all(conn(pin(U, 'A', G), sig('FGEN')), passive ? FIVE(pin(U, 'B', G)) : conn(pin(U, 'B', G), GND)), all(conn(pin(U, 'B', G), sig('FGEN')), passive ? FIVE(pin(U, 'A', G)) : conn(pin(U, 'A', G), GND))) : conn(pin(U, 'A', G), sig('FGEN')),
            conn(sig('AI1+'), pin(U, 'Y', G)),
            powered,
          ),
          hints: [T(`Порта 1: влез${two ? 'ови' : ''} пин ${slot.a}${two ? ` и ${slot.b}` : ''}, излез пин ${slot.y}.`, `Gate 1: input${two ? 's' : ''} pin ${slot.a}${two ? ` and ${slot.b}` : ''}, output pin ${slot.y}.`)],
          refs: refsOf(tsrc),
        });
        didPower = true;
        const q = spec.fields.filter((f) => f.key.startsWith('q.') && f.key.endsWith('.measure'));
        void q;
        const qs: string[] = [];
        const shapeQ = `q-${sec}-shape`;
        questions.push(
          choiceQ(shapeQ, T('Какви се двата сигнали по облик?', 'How do the two signals compare in shape?'), [
            ['inv', T(`Ист облик${inverting ? ', излезот е инвертиран' : ', во фаза'}`, `Same shape${inverting ? ', the output is inverted' : ', in phase'}`)],
            ['other', T(inverting ? 'Ист облик и фаза' : 'Излезот е инвертиран', inverting ? 'Same shape and phase' : 'The output is inverted')],
            ['tri', T('Излезот е триаголен', 'The output is triangular')],
          ], ['inv']),
        );
        qs.push(shapeQ);
        const ranges: Record<string, [number, number, string]> = { 'VI(1)': [vmax - tol, vmax + tol, String(vmax)], 'VI(0)': [vmin - tol, vmin + tol, String(vmin)], 'VO(1)': [2.4, 5.2, '3.5'], 'VO(0)': [-0.1, 0.5, '0.1'] };
        for (const [name, [lo, hi, demo]] of Object.entries(ranges)) {
          if (!spec.fields.some((f) => f.key === `q.${name}.measure`)) continue;
          const id = `q-${sec}-${slug(name)}`;
          questions.push(numQ(id, T(`${name} — ${name.startsWith('VI') ? 'влез' : 'излез'}, ${name.endsWith('(1)') ? 'високо' : 'ниско'} ниво`, `${name} — ${name.startsWith('VI') ? 'input' : 'output'}, ${name.endsWith('(1)') ? 'high' : 'low'} level`), 'V', { min: lo, max: hi }, demo));
          qs.push(id);
        }
        steps.push({
          id: `${sec}-scope`,
          section: sec,
          kind: 'observe',
          text: T('Набљудувајте ги AI0 (влез) и AI1 (излез) на осцилоскопот и одговорете.', 'Observe AI0 (input) and AI1 (output) on the scope and answer.'),
          questions: qs,
          check: all({ kind: 'measure', q: 'gain', at: sig('AI1+'), ref: sig('AI0+'), expect: inverting ? { max: -0.4 } : { min: 0.4 }, window: win }, ...qs.map((x) => answer(x))),
          refs: refsOf(tsrc.slice(-1)),
        });
        continue;
      }
      // sub-part: another generator setting on the same circuit
      steps.push({
        id: `${sec}-fgen`,
        section: slug(base),
        kind: 'set',
        text: T(`Поставете го генераторот: ${shapeMk}, f = ${freq} Hz, Vpp = ${vpp} V, DC offset = ${offset} V.`, `Set the generator: ${shape}, f = ${freq} Hz, Vpp = ${vpp} V, DC offset = ${offset} V.`),
        targets: [{ control: 'fgen' }],
        demo: setDemo,
        check: settings,
        refs: refsOf(tsrc),
      });
      const qid = `q-${sec}-out`;
      questions.push(
        choiceQ(qid, T(`Со ${shapeMk} влез, каков е излезот?`, `With a ${shape} input, what is the output?`), [
          ['square', T('Правоаголен: портата го споредува влезот со својот праг на преминување', 'Square: the gate compares the input with its switching threshold')],
          ['same', T(`${shapeMk[0].toUpperCase()}${shapeMk.slice(1)}, ист како влезот`, `${shape}, the same as the input`)],
        ], ['square']),
      );
      steps.push({
        id: `${sec}-obs`,
        section: slug(base),
        kind: 'observe',
        text: T('Набљудувајте го излезот на AI1 и напишете што заклучувате за неговиот облик.', 'Observe the output on AI1 and state what you conclude about its shape.'),
        questions: [qid],
        check: all({ kind: 'measure', q: 'Vmax', at: sig('AI1+'), ref: sig('AI1-'), expect: { min: 2.4, max: 5.3 }, window: win }, { kind: 'measure', q: 'Vmin', at: sig('AI1+'), ref: sig('AI1-'), expect: { min: -0.3, max: 0.6 }, window: win }, answer(qid)),
      });
    }
  }

  const title = String(val(spec, 'meta.title', 'Вежба од PDF'));
  const number = val<string | null>(spec, 'meta.number', null);
  const ex: Exercise = exercise({
    id: 'x',
    subject: String(val(spec, 'meta.subject', 'LD')) as Exercise['subject'],
    number: number ?? undefined,
    title: T(title, title),
    summary: T(`Вежба внесена од „${fileName}“: ${spec.tasks.filter((t) => included(spec, t.id) && t.kind !== 'info').map((t) => t.title.mk).join('; ') || 'чекори од упатството'}.`, `Exercise imported from “${fileName}”.`),
    objectives: spec.tasks.filter((t) => included(spec, t.id) && t.kind !== 'info').map((t) => t.title),
    topics: ['ld.gates'],
    sources: [{ id: SRC_ID, kind: 'lab-sheet', doc: fileName, loc: `стр. 1–${Math.max(1, ...spec.fields.flatMap((f) => f.src.map((s) => s.page)))}`, attachment: fileName }],
    sourceBacked: true,
    workspace: 'bench',
    board: 'ni-elvis-2plus',
    instruments: [...instruments],
    inventory,
    roles,
    tables,
    questions,
    steps,
    notes: notes.length ? notes : undefined,
  });
  return { exercise: ex, cal: [], qcalc: [], consts: {}, notes };
}
