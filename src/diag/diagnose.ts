// Deterministic diagnosis rules (master prompt §10). Each finding is a structured record with a stable
// code, severity, certainty, the affected parts/pins/nets, the measured evidence, and the three answers the
// right panel shows in order: What is happening? Why? What next? Messages are templates filled from the
// actual circuit and results; decisions never depend on the wording.
import { CircuitDoc, PartInst } from '../circuit/doc';
import { COMPONENT_BY_TYPE, getComponent } from '../catalog/components';
import { CHIP_BY_ID } from '../catalog/chips';
import { FAMILIES, FamilyId } from '../catalog/families';
import { DIODE_MODELS } from '../catalog/models';
import type { AnalysisResult, OpRes, TranRes } from '../sim/run';
import type { BuildIssue } from '../sim/build';
import type { BenchConversion, BenchDoc } from '../bench/benchdoc';
import { formatEng } from '../core/units';
import type { Tr } from '../catalog/types';

export type Certainty = 'certain' | 'computed' | 'possible';

export interface Finding {
  code: string;
  severity: 'error' | 'warning' | 'info' | 'ok';
  certainty: Certainty;
  parts: string[];
  pins: Array<{ part: string; pin: string }>;
  nets: string[];
  measurements: Array<{ label: string; value: number; unit: string }>;
  what: Tr;
  why: Tr;
  next: Tr;
  source?: string;
  priority: number;
}

export interface DiagInput {
  doc: CircuitDoc;
  result: AnalysisResult | null;
  /** issues of the circuit actually simulated (build/netlist) when no result exists */
  issues?: BuildIssue[];
  stale?: boolean;
  bench?: { doc: BenchDoc; conv: BenchConversion };
}

/** above this no laboratory supply keeps its voltage (A) */
const SUPPLY_SHORT_A = 5;

/** the current limit of an LED model (A) */
function ledImax(model: unknown): number | undefined {
  const e = DIODE_MODELS.find((m) => m.id === model);
  return e && e.params.kind === 'shockley' ? e.params.m.ledImax : undefined;
}

const T = (mk: string, en: string): Tr => ({ mk, en });
const V = (x: number) => formatEng(x, 'V', 3);
const A = (x: number) => formatEng(x, 'A', 3);

const internal = (id?: string) => !!id && id.startsWith('__');

function refOf(doc: CircuitDoc, id?: string): string {
  if (!id) return '?';
  const p = doc.parts.find((q) => q.id === id);
  return p ? p.ref : id.replace(/^__/, '');
}

function partTitle(p: PartInst): string {
  try {
    return getComponent(p.type).title.mk;
  } catch {
    return p.type;
  }
}

export function diagnose(input: DiagInput): Finding[] {
  const { doc, result } = input;
  const out: Finding[] = [];
  const add = (f: Omit<Finding, 'parts' | 'pins' | 'nets' | 'measurements'> & Partial<Pick<Finding, 'parts' | 'pins' | 'nets' | 'measurements'>>) =>
    out.push({ parts: [], pins: [], nets: [], measurements: [], ...f });
  const issues: BuildIssue[] = result ? result.issues : (input.issues ?? []);

  if (input.stale)
    add({
      code: 'RESULT_STALE',
      severity: 'info',
      certainty: 'certain',
      what: T('Прикажаните резултати се од претходна верзија на колото.', 'The displayed results belong to an earlier revision of the circuit.'),
      why: T('Колото е променето по последната анализа.', 'The circuit changed after the last analysis.'),
      next: T('Стартувајте ја анализата повторно.', 'Run the analysis again.'),
      priority: 5,
    });

  // ── bench state ──
  if (input.bench) {
    const { doc: b, conv } = input.bench;
    if (conv.issues.some((i) => i.code === 'BOARD_POWER_OFF'))
      add({
        code: 'BOARD_POWER_OFF',
        severity: 'warning',
        certainty: 'certain',
        what: T('Плочата за прототипови не е напојувана: +5 V, ±15 V, VPS, FGEN и DIO се исклучени.', 'The prototyping board is unpowered: +5 V, ±15 V, VPS, FGEN and DIO are off.'),
        why: T(
          b.power.workstation ? 'Прекинувачот „Prototyping Board Power“ е исклучен.' : 'Работната станица NI ELVIS е исклучена.',
          b.power.workstation ? 'The Prototyping Board Power switch is off.' : 'The NI ELVIS workstation is off.',
        ),
        next: T('Вклучете ја работната станица, потоа прекинувачот за напојување на плочата.', 'Switch on the workstation, then the board power switch.'),
        source: 'NI-374629C p. 2-3',
        priority: 90,
      });
    for (const i of conv.issues) {
      if (i.code === 'HOLE_OCCUPIED')
        add({
          code: 'HOLE_OCCUPIED',
          severity: 'error',
          certainty: 'certain',
          parts: i.part ? [i.part] : [],
          what: T(`Во отворот ${i.holes?.[0]} веќе има извод (${i.detail}).`, `Hole ${i.holes?.[0]} is already occupied (${i.detail}).`),
          why: T('Во еден отвор може да влезе само еден извод или жица.', 'A hole takes one lead or wire end.'),
          next: T('Преместете го изводот во друг отвор од истата редица.', 'Move the lead to another hole of the same row.'),
          priority: 95,
        });
      if (i.code === 'BOARD_SIGNAL_UNSUPPORTED')
        add({
          code: 'BOARD_SIGNAL_UNSUPPORTED',
          severity: 'warning',
          certainty: 'certain',
          parts: i.part ? [i.part] : [],
          what: T(`Сигналот ${i.detail} не е моделиран во оваа верзија.`, `Signal ${i.detail} is not modelled in this version.`),
          why: T('Само моделираните сигнали на плочата влијаат на симулацијата.', 'Only modelled board signals take part in the simulation.'),
          next: T('Користете FGEN, VPS, +5 V, ±15 V, DIO, LED или AI редовите.', 'Use the FGEN, VPS, +5 V, ±15 V, DIO, LED or AI rows.'),
          priority: 40,
        });
      if (i.code === 'SIGNALS_JOINED')
        add({
          code: 'SIGNALS_JOINED',
          severity: 'error',
          certainty: 'certain',
          what: T(`Различни сигнали на плочата се споени: ${i.detail}.`, `Different board signals are joined: ${i.detail}.`),
          why: T('Жица или компонента со нула отпор ги поврзува двата реда.', 'A wire or zero-ohm path connects both rows.'),
          next: T('Отстранете ја жицата меѓу редовите.', 'Remove the wire between the rows.'),
          priority: 96,
        });
    }
    // a part lead alone in its row (nothing else connected)
    for (const p of b.parts) {
      const chip = p.type.startsWith('ic.') ? CHIP_BY_ID[p.type.slice(3)] : undefined;
      const defs = COMPONENT_BY_TYPE[p.type]?.pins(p.params) ?? [];
      for (const [pin, hole] of Object.entries(p.pins)) {
        // an output or an NC pin that is not used stays free; an input or a supply pin does not
        if (chip ? !['in', 'vcc', 'gnd'].includes(chip.pins.find((c) => String(c.num) === pin)?.role ?? 'in') : defs.find((d) => d.id === pin)?.optional) continue;
        const net = conv.netOf(hole);
        if (!net || net === '0') continue;
        const holes = conv.holesOf(net);
        const users = b.parts.filter((q) => Object.values(q.pins).some((h) => conv.netOf(h) === net)).length + b.wires.filter((w) => conv.netOf(w.a) === net || conv.netOf(w.b) === net).length;
        if (users <= 1 && !conv.signalOfNet[net])
          add({
            code: 'LEAD_ALONE',
            severity: 'warning',
            certainty: 'certain',
            parts: [p.id],
            pins: [{ part: p.id, pin }],
            nets: [net],
            what: T(`Изводот ${p.ref}.${pin} е сам во својата група отвори (${holes.length} поврзани отвори).`, `Lead ${p.ref}.${pin} is alone in its hole group (${holes.length} connected holes).`),
            why: T('Отворите се поврзани само во иста група (половина редица или шина); соседна редица не е поврзана.', 'Holes connect only within a group (half-row or bus); a neighbouring row is not connected.'),
            next: T('Ставете го другиот извод или жица во истата истакната група.', 'Put the other lead or a wire into the same highlighted group.'),
            priority: 60,
          });
      }
    }
  }

  // ── static (build) issues ──
  for (const i of issues) {
    if (internal(i.partId)) continue;
    const ref = refOf(doc, i.partId);
    switch (i.code) {
      case 'NO_GROUND':
        add({
          code: 'NO_REFERENCE',
          severity: 'error',
          certainty: 'certain',
          what: T('Колото нема маса (референтен јазол): напоните немаат значење.', 'The circuit has no ground (reference node): voltages are undefined.'),
          why: T('Секој напон се мери во однос на референтен јазол.', 'Every voltage is measured against a reference node.'),
          next: T('Поставете симбол за маса на референтниот јазол (на пр. минус на изворот).', 'Place a ground symbol at the reference node (e.g. the source minus terminal).'),
          priority: 100,
        });
        break;
      case 'VSOURCE_LOOP':
      case 'SOURCE_SHORTED':
      case 'AMMETER_ACROSS_SOURCE':
      case 'AMMETER_LOOP':
        add({
          code: i.code,
          severity: 'error',
          certainty: 'certain',
          parts: [i.partId ?? '', ...(i.devices ?? [])].filter(Boolean),
          nets: i.net ? [i.net] : [],
          what:
            i.code === 'AMMETER_ACROSS_SOURCE'
              ? T(`Амперметарот ${ref} е поврзан паралелно на извор: тоа е краток спој.`, `Ammeter ${ref} is connected across a source: a short circuit.`)
              : i.code === 'SOURCE_SHORTED'
                ? T(`Изворот ${ref} е краткоспоен (двата приклучоци во ист јазол).`, `Source ${ref} is shorted (both terminals on one node).`)
                : T(`Јамка од идеални напонски извори/амперметри (${ref}).`, `Loop of ideal voltage sources/ammeters (${ref}).`),
          why: T('Идеален извор и краток спој не можат да постојат истовремено: струјата би била неограничена.', 'An ideal source and a short cannot coexist: the current would be unbounded.'),
          next:
            i.code === 'AMMETER_ACROSS_SOURCE'
              ? T('Амперметарот се врзува во серија, во гранката чија струја ја мерите.', 'Insert the ammeter in series with the branch whose current you measure.')
              : T('Отстранете ја жицата што ги споила приклучоците или додадете отпорник.', 'Remove the wire that joins the terminals or add a resistor.'),
          priority: 98,
        });
        break;
      case 'CURRENT_SOURCE_OPEN':
        add({
          code: i.code,
          severity: 'error',
          certainty: 'certain',
          parts: i.partId ? [i.partId] : [],
          nets: i.net ? [i.net] : [],
          what: T(`Струјниот извор ${ref} нема затворена патека.`, `Current source ${ref} has no closed path.`),
          why: T('Струјата на идеален струен извор мора некаде да тече.', 'The current of an ideal current source must flow somewhere.'),
          next: T('Затворете го колото преку отпорник или друга гранка.', 'Close the circuit through a resistor or another branch.'),
          priority: 97,
        });
        break;
      case 'NO_DC_PATH':
        if (i.net && i.net.startsWith('__')) break;
        // an oscilloscope input is itself a path to ground (1 MΩ): a coupling capacitor into the scope is a finished circuit
        if (result && 'pinNet' in result && doc.parts.some((p) => p.type === 'scope.probe' && result.pinNet[p.id]?.S === i.net)) break;
        add({
          code: 'FLOATING_NODE',
          severity: 'warning',
          certainty: 'certain',
          nets: i.net ? [i.net] : [],
          what: T(`Јазолот ${i.net} нема еднонасочна патека до масата.`, `Node ${i.net} has no DC path to ground.`),
          why: T('Неговиот напон не е определен (на пр. само кондензатор или отворен прекинувач).', 'Its voltage is undefined (e.g. only a capacitor or an open switch).'),
          next: T('Додадете патека до масата или проверете ги поврзувањата.', 'Add a path to ground or check the connections.'),
          priority: 55,
        });
        break;
      case 'PIN_UNCONNECTED':
        if (doc.parts.find((p) => p.id === i.partId)?.type.startsWith('ic.')) break; // unused IC pins are normal
        add({
          code: 'PIN_UNCONNECTED',
          severity: 'info',
          certainty: 'certain',
          parts: i.partId ? [i.partId] : [],
          what: T(`Приклучокот ${i.detail} не е поврзан.`, `Pin ${i.detail} is not connected.`),
          why: T('Неповрзан приклучок не носи струја.', 'An unconnected pin carries no current.'),
          next: T('Поврзете го ако е дел од колото.', 'Connect it if it belongs to the circuit.'),
          priority: 20,
        });
        break;
      case 'PART_SHORTED':
        add({
          code: 'PART_SHORTED',
          severity: 'warning',
          certainty: 'certain',
          parts: i.partId ? [i.partId] : [],
          what: T(`Двата приклучоци на ${ref} се во ист јазол.`, `Both terminals of ${ref} are on one node.`),
          why: T('Компонентата е премостена и нема напон на неа.', 'The part is bypassed and has no voltage across it.'),
          next: T('Проверете ги жиците околу компонентата.', 'Check the wires around the part.'),
          priority: 50,
        });
        break;
      case 'RAIL_CONFLICT':
      case 'GROUND_DOMAIN_JOINED':
        add({
          code: i.code,
          severity: 'error',
          certainty: 'certain',
          nets: i.net ? [i.net] : [],
          what: T(`Конфликт на напојувања/маси: ${i.detail ?? i.net}.`, `Supply/ground conflict: ${i.detail ?? i.net}.`),
          why: T('Два различни извори или изолирани маси се споени.', 'Two different supplies or isolated grounds are joined.'),
          next: T('Разделете ги или користете исто име на мрежата.', 'Separate them or use the same net name.'),
          priority: 94,
        });
        break;
      case 'PARAM_RANGE': {
        // a value outside the physical range of its parameter: say which, what is allowed and what to do
        const part = doc.parts.find((p) => p.id === i.partId);
        const pd = part ? getComponent(part.type)?.params.find((x) => x.key === i.param) : undefined;
        const name = pd ? pd.label : T(i.param ?? '?', i.param ?? '?');
        const passive = !!pd && pd.gt === 0 && ['Ω', 'F', 'H'].includes(pd.unit ?? '');
        const neg = /^\s*[-−]/.test(i.value ?? '');
        add({
          code: 'PARAM_RANGE',
          severity: 'error',
          certainty: 'certain',
          parts: i.partId ? [i.partId] : [],
          what: i.param
            ? T(`${ref}: ${name.mk} = ${i.value} е надвор од дозволениот опсег (${i.range}). Колото не е пресметано.`, `${ref}: ${name.en} = ${i.value} is outside the allowed range (${i.range}). The circuit was not computed.`)
            : T(`Вредност надвор од опсег кај ${ref}: ${i.detail ?? ''}.`, `Value out of range in ${ref}: ${i.detail ?? ''}.`),
          why: passive
            ? neg
              ? T('Отпорноста, капацитивноста и индуктивноста на пасивен елемент се секогаш позитивни. Негативна вредност би значела елемент што дава енергија, а таков отпорник, кондензатор или калем не постои.', 'The resistance, capacitance and inductance of a passive part are always positive. A negative value would describe a part that supplies energy; no such resistor, capacitor or inductor exists.')
              : T('Нулта вредност не е елемент: 0 Ω е краток спој, а 0 F или 0 H значат дека елементот го нема.', 'A zero value is not a part: 0 Ω is a short circuit, and 0 F or 0 H mean that the part is absent.')
            : T('Моделот ја дефинира оваа големина само во наведениот опсег; надвор од него резултатот не би имал физичко значење.', 'The model defines this quantity only within the stated range; outside it a result would have no physical meaning.'),
          next: passive
            ? T(`Внесете позитивна вредност во инспекторот (на пр. ${pd?.default ?? '1k'}). За краток спој нацртајте жица, а за прекин отстранете го елементот.`, `Enter a positive value in the inspector (e.g. ${pd?.default ?? '1k'}). For a short circuit draw a wire; for an open circuit remove the part.`)
            : T(`Внесете вредност во опсегот ${i.range ?? ''} во инспекторот.`, `Enter a value within ${i.range ?? ''} in the inspector.`),
          priority: 99,
        });
        break;
      }
      case 'PARAM_INVALID':
      case 'PARAM_MISSING':
        add({
          code: i.code,
          severity: 'error',
          certainty: 'certain',
          parts: i.partId ? [i.partId] : [],
          what: T(`Неважечка вредност кај ${ref}: ${i.detail ?? ''}.`, `Invalid value in ${ref}: ${i.detail ?? ''}.`),
          why: T('Вредноста мора да е број со единица, на пр. 4.7k, 100n, 1M (мега), 1m (мили).', 'The value must be a number with a unit, e.g. 4.7k, 100n, 1M (mega), 1m (milli).'),
          next: T('Исправете ја вредноста во инспекторот.', 'Correct the value in the inspector.'),
          priority: 99,
        });
        break;
    }
  }

  // ── failed analysis ──
  if (result && !result.ok && !out.some((f) => f.severity === 'error')) {
    const r = solverReason(result.error);
    add({
      code: r.code,
      severity: 'error',
      certainty: 'certain',
      what: T('Анализата не успеа — нема прикажани вредности.', 'The analysis failed — no values are shown.'),
      why: T(`${r.why.mk} Ова е проблем на нумеричкото решавање, не дијагноза на физичка грешка.`, `${r.why.en} This is a numerical failure, not a diagnosed physical fault.`),
      next: r.next ?? T('Проверете за лебдечки јазли, нереални вредности (на пр. 0 Ω) или скратете го времето на симулација.', 'Check for floating nodes, unrealistic values (e.g. 0 Ω) or shorten the simulated time.'),
      priority: 92,
    });
  }

  // ── result-based rules ──
  if (result && result.ok && (result.kind === 'op' || result.kind === 'tran')) {
    const r = result as OpRes | TranRes;
    const infoOf = (pid: string) => r.parts?.[pid];
    /** the largest current into a part pin (over the observed window of a time-domain result) */
    const iMax = (pid: string, pin: string): number => {
      if (r.kind === 'op') return r.i[pid]?.[pin] ?? 0;
      const a = r.i[pid]?.[pin];
      let m = 0;
      if (a) for (let k = 0; k < a.length; k++) if (r.time[k] >= r.t0 && Math.abs(a[k]) > Math.abs(m)) m = a[k];
      return m;
    };
    const vAt = (net: string | undefined): number | null => {
      if (!net) return null;
      if (r.kind === 'op') return r.v[net] ?? null;
      const a = r.v[net];
      return a ? a[a.length - 1] : null;
    };
    const unpowered = new Set<string>();
    // number of part pins on each net (1 = nothing else connected)
    const netUse = new Map<string, number>();
    for (const pins of Object.values(r.pinNet)) for (const n of Object.values(pins)) netUse.set(n, (netUse.get(n) ?? 0) + 1);
    for (const part of doc.parts) {
      const chip = part.type.startsWith('ic.') ? CHIP_BY_ID[part.type.slice(3)] : undefined;
      const inf = infoOf(part.id)?.[0];
      if (chip && inf) {
        // levels and currents that only exist for an instant (an edge at the end of the run) are not findings
        const flags = (inf.flags ?? []).filter((f) => r.kind === 'op' || !/^(FORBIDDEN_ZONE|OUTPUT_OVERLOAD)/.test(f));
        const pn = r.pinNet[part.id] ?? {};
        const vcc = chip.pins.find((p) => p.role === 'vcc');
        const gnd = chip.pins.find((p) => p.role === 'gnd');
        const supply = [vcc && { part: part.id, pin: String(vcc.num) }, gnd && { part: part.id, pin: String(gnd.num) }].filter(Boolean) as Finding['pins'];
        const vs = inf.values?.vcc ?? 0;
        if (flags.includes('LOW_SUPPLY') || flags.includes('OVERVOLTAGE')) {
          const low = flags.includes('LOW_SUPPLY');
          const fam = FAMILIES[String(part.params.family ?? chip.family) as FamilyId] ?? FAMILIES[chip.family];
          const lim = low ? fam.vccMinSpec : fam.vccAbsMax;
          add({
            code: low ? 'IC_LOW_SUPPLY' : 'IC_OVERVOLTAGE',
            severity: low ? 'warning' : 'error',
            certainty: 'computed',
            parts: [part.id],
            pins: supply,
            measurements: [{ label: `U_${vcc?.name ?? 'CC'}(${part.ref})`, value: vs, unit: 'V' }],
            what: low
              ? T(`Напојувањето на ${part.ref} (${chip.id}) е прениско: ${V(vs)}, а најмалото дозволено е ${V(lim)}.`, `The supply of ${part.ref} (${chip.id}) is too low: ${V(vs)}; the minimum is ${V(lim)}.`)
              : T(`Напојувањето на ${part.ref} (${chip.id}) е превисоко: ${V(vs)}, а најголемото дозволено е ${V(lim)}.`, `The supply of ${part.ref} (${chip.id}) is too high: ${V(vs)}; the absolute maximum is ${V(lim)}.`),
            why: low
              ? T('Колото може да работи, но нивоата и времињата од каталогот не се гарантирани.', 'The IC may work, but the data-sheet levels and timing are not guaranteed.')
              : T('Вистинско интегрирано коло би се оштетило. Симулацијата не го прикажува оштетувањето.', 'A real IC would be damaged. The simulation does not show the damage.'),
            next: T(`Поврзете го ${vcc?.name ?? 'VCC'} на напонот пропишан за колото (за 74LS и 74HC: +5 V).`, `Connect ${vcc?.name ?? 'VCC'} to the voltage specified for the IC (74LS and 74HC: +5 V).`),
            priority: low ? 72 : 94,
          });
        }
        if (flags.includes('NO_POWER') || flags.includes('REVERSE_SUPPLY')) {
          unpowered.add(part.id);
          const vv = vAt(vcc && pn[String(vcc.num)]);
          const vg = vAt(gnd && pn[String(gnd.num)]);
          const vccNet = vcc ? pn[String(vcc.num)] : undefined;
          const gndNet = gnd ? pn[String(gnd.num)] : undefined;
          // decide from connectivity: is VCC on a supplied node, is GND on the reference node?
          const vccOk = vv !== null && vv > 0.9 * (chip.family === 'CD4000' ? 3 : 4.5);
          const gndOk = gndNet === '0';
          add({
            code: flags.includes('REVERSE_SUPPLY') ? 'IC_REVERSE_SUPPLY' : 'IC_NO_SUPPLY',
            severity: 'error',
            certainty: 'certain',
            parts: [part.id],
            pins: supply,
            nets: [vccNet, gndNet].filter(Boolean) as string[],
            measurements: [
              ...(vv !== null ? [{ label: `${part.ref}.${vcc?.num} (${vcc?.name})`, value: vv, unit: 'V' }] : []),
              ...(vg !== null ? [{ label: `${part.ref}.${gnd?.num} (${gnd?.name})`, value: vg, unit: 'V' }] : []),
            ],
            what: T(
              `${part.ref} (${chip.id}) нема напојување: пин ${vcc?.num} (${vcc?.name}) = ${vv === null ? '—' : V(vv)}, пин ${gnd?.num} (${gnd?.name}) = ${vg === null ? '—' : V(vg)}.`,
              `${part.ref} (${chip.id}) is not powered: pin ${vcc?.num} (${vcc?.name}) = ${vv === null ? '—' : V(vv)}, pin ${gnd?.num} (${gnd?.name}) = ${vg === null ? '—' : V(vg)}.`,
            ),
            why: T(
              flags.includes('REVERSE_SUPPLY') ? 'Напојувањето е поврзано со обратен поларитет.' : 'Без напон меѓу VCC и GND излезите на колото не се дефинирани.',
              flags.includes('REVERSE_SUPPLY') ? 'The supply is connected with reversed polarity.' : 'Without voltage between VCC and GND the outputs are undefined.',
            ),
            next:
              vccOk && !gndOk
                ? T(`Проверете ја масата: пин ${gnd?.num} (${gnd?.name}) мора да е поврзан на GROUND.`, `Check ground: pin ${gnd?.num} (${gnd?.name}) must connect to GROUND.`)
                : !vccOk && gndOk
                  ? T(`Поврзете пин ${vcc?.num} (${vcc?.name}) на +5 V (напојувањето мора да е вклучено).`, `Connect pin ${vcc?.num} (${vcc?.name}) to +5 V (the supply must be on).`)
                  : T(`Поврзете пин ${vcc?.num} (${vcc?.name}) на +5 V и пин ${gnd?.num} (${gnd?.name}) на GROUND.`, `Connect pin ${vcc?.num} (${vcc?.name}) to +5 V and pin ${gnd?.num} (${gnd?.name}) to GROUND.`),
            priority: 93,
          });
          continue;
        }
        // TTL inputs float HIGH through the input structure, so the model does not flag them: detect by connectivity
        const ttlFam = String(part.params.family ?? chip.family).startsWith('LS');
        const extra: string[] = [];
        if (ttlFam) {
          const pn = r.pinNet[part.id] ?? {};
          for (const cp of chip.pins) {
            if (cp.role !== 'in') continue;
            const net = pn[String(cp.num)];
            if (net && netUse.get(net) === 1) extra.push(`FLOATING_INPUT:${cp.num}`);
          }
        }
        for (const f of [...flags, ...extra]) {
          const [code, num] = f.split(':');
          const cp = chip.pins.find((p) => String(p.num) === num);
          if (code === 'FLOATING_INPUT' && cp) {
            const ttl = String(part.params.family ?? chip.family).startsWith('LS');
            add({
              code: 'FLOATING_INPUT',
              severity: ttl ? 'warning' : 'error',
              certainty: 'certain',
              parts: [part.id],
              pins: [{ part: part.id, pin: num }],
              nets: [r.pinNet[part.id]?.[num]].filter(Boolean) as string[],
              what: T(`Влезот ${part.ref}.${num} (${cp.bar ? '¬' : ''}${cp.name}) лебди — ништо не го возбудува.`, `Input ${part.ref}.${num} (${cp.bar ? '¬' : ''}${cp.name}) floats — nothing drives it.`),
              why: ttl
                ? T('Кај TTL (74LS) лебдечки влез обично се чита како 1, но тоа не е сигурно.', 'A floating TTL (74LS) input usually reads 1, but that is not reliable.')
                : T('Кај CMOS лебдечки влез е недефиниран (X) и може да осцилира.', 'A floating CMOS input is undefined (X) and may oscillate.'),
              next: cp.bar
                ? T(`Пинот е активен на НИСКО ниво (¬${cp.name}): поврзете го на GROUND за да е активен или на +5 V за да е неактивен.`, `The pin is active LOW (¬${cp.name}): tie it to GROUND to activate or +5 V to deactivate.`)
                : T('Поврзете го на извор на сигнал, на +5 V или на GROUND.', 'Connect it to a signal source, +5 V or GROUND.'),
              priority: 70,
            });
          } else if (code === 'FORBIDDEN_ZONE' && cp) {
            const v = vAt(r.pinNet[part.id]?.[num]);
            add({
              code: 'INPUT_UNDEFINED_LEVEL',
              severity: 'warning',
              certainty: 'computed',
              parts: [part.id],
              pins: [{ part: part.id, pin: num }],
              measurements: v !== null ? [{ label: `${part.ref}.${num}`, value: v, unit: 'V' }] : [],
              what: T(`Напонот на ${part.ref}.${num} (${v === null ? '—' : V(v)}) е во забранетата зона меѓу логичка 0 и 1.`, `The voltage at ${part.ref}.${num} (${v === null ? '—' : V(v)}) is in the forbidden zone between logic 0 and 1.`),
              why: T('Колото не може сигурно да го протолкува нивото.', 'The IC cannot reliably interpret the level.'),
              next: T('Проверете го делителот/отпорникот што го возбудува влезот.', 'Check the divider/resistor driving the input.'),
              priority: 65,
            });
          } else if (code === 'OUTPUT_OVERLOAD' && cp) {
            add({
              code: 'OUTPUT_CONTENTION',
              severity: 'error',
              certainty: 'computed',
              parts: [part.id],
              pins: [{ part: part.id, pin: num }],
              nets: [r.pinNet[part.id]?.[num]].filter(Boolean) as string[],
              what: T(`Излезот ${part.ref}.${num} (${cp.name}) е преоптоварен (> 25 mA).`, `Output ${part.ref}.${num} (${cp.name}) is overloaded (> 25 mA).`),
              why: T('Излезот е поврзан директно на напојување, маса или друг излез (конфликт на возбудувачи).', 'The output is tied directly to a supply, ground or another output (driver contention).'),
              next: T('Отстранете ја директната врска; два излеза се поврзуваат само ако се со отворен колектор или три-состојбени.', 'Remove the direct connection; outputs may share a node only if open-collector or tri-state.'),
              priority: 91,
            });
          }
        }
      }
      // a bench or variable supply that delivers more than any laboratory supply can: practically a short circuit
      if (part.type === 'vps' || (part.type === 'rail' && internal(part.id))) {
        const pins = part.type === 'vps' ? ['+', '-'] : ['V'];
        for (const pin of pins) {
          const i = Math.abs(iMax(part.id, pin));
          if (!(i > SUPPLY_SHORT_A)) continue;
          add({
            code: 'SUPPLY_SHORTED',
            severity: 'error',
            certainty: 'computed',
            parts: [part.id],
            pins: [{ part: part.id, pin }],
            nets: [r.pinNet[part.id]?.[pin]].filter(Boolean) as string[],
            measurements: [{ label: `I(${part.ref}${part.type === 'vps' ? ` ${pin}` : ''})`, value: i, unit: 'A' }],
            what: T(`Напојувањето ${part.ref} е практично кусо врзано: симулираната струја е ${A(i)}.`, `Supply ${part.ref} is practically short-circuited: the simulated current is ${A(i)}.`),
            why: T('Меѓу изводот за напојување и масата нема доволна отпорност. Вистинското напојување би ја ограничило струјата и напонот би паднал.', 'There is not enough resistance between the supply and ground. A real supply would limit the current and its voltage would collapse.'),
            next: T('Најдете ја жицата или компонентата што ги спојува напојувањето и масата и отстранете ја.', 'Find the wire or part that joins the supply and ground, and remove it.'),
            priority: 95,
          });
        }
      }
      // LEDs
      if (part.type === 'led') {
        const max = ledImax(part.params.model);
        const i = iMax(part.id, 'A');
        if (max && i > max)
          add({
            code: 'LED_OVERCURRENT',
            severity: 'warning',
            certainty: 'computed',
            parts: [part.id],
            measurements: [{ label: `I(${part.ref})`, value: i, unit: 'A' }],
            what: T(`Струјата низ ${part.ref} е ${A(i)}, над дозволените ${A(max)}.`, `The current through ${part.ref} is ${A(i)}, above the allowed ${A(max)}.`),
            why: T('LED нема сопствено ограничување на струјата; вистинска диода би прегорела.', 'An LED does not limit its own current; a real one would burn out.'),
            next: T('Додадете отпорник во серија (на пр. 220–330 Ω за 5 V) или зголемете го постојниот.', 'Add a series resistor (e.g. 220–330 Ω at 5 V) or increase the existing one.'),
            priority: 62,
          });
      }
      if (part.type === 'led' && !internal(part.id)) {
        const inf = infoOf(part.id)?.[0];
        const iA = r.kind === 'op' ? r.i[part.id]?.A : undefined;
        if (inf && iA !== undefined && iA < 0.5e-3) {
          const pn = r.pinNet[part.id] ?? {};
          const va = vAt(pn.A);
          const vk = vAt(pn.K);
          const vd = va !== null && vk !== null ? va - vk : null;
          const reversed = vd !== null && vd < -1;
          const noReturn = pn.K && pn.K !== '0' && vk !== null && va !== null && Math.abs(va - vk) < 0.05 && Math.abs(va) > 1;
          add({
            code: 'LED_DARK',
            severity: 'warning',
            certainty: reversed ? 'computed' : 'possible',
            parts: [part.id],
            pins: [
              { part: part.id, pin: 'A' },
              { part: part.id, pin: 'K' },
            ],
            measurements: [
              ...(vd !== null ? [{ label: `U_AK(${part.ref})`, value: vd, unit: 'V' }] : []),
              { label: `I(${part.ref})`, value: iA, unit: 'A' },
            ],
            what: T(`${part.ref} не свети: струја ${A(iA)}${vd !== null ? `, напон анода–катода ${V(vd)}` : ''}.`, `${part.ref} is dark: current ${A(iA)}${vd !== null ? `, anode–cathode voltage ${V(vd)}` : ''}.`),
            why: reversed
              ? T('Диодата е свртена обратно: анодата е на понизок потенцијал од катодата.', 'The LED is reversed: the anode is at a lower potential than the cathode.')
              : noReturn
                ? T('Нема повратна патека: катодата не води кон масата.', 'No return path: the cathode does not lead to ground.')
                : T('Нема доволен напон за проводење (≈1,8–2 V за црвена LED). Можни причини: излезот е на 0, нема напојување или нема повратна патека.', 'Not enough forward voltage (≈1.8–2 V for a red LED). Possible causes: the driving output is 0, no supply, or no return path.'),
            next: reversed
              ? T('Свртете ја LED (подолгиот извод = анода кон позитивниот напон).', 'Turn the LED around (longer lead = anode towards the positive side).')
              : T('Измерете го напонот на анодата во однос на масата: ако е ≈0 V проверете го излезот/напојувањето; ако е висок, проверете ја катодата.', 'Measure the anode voltage to ground: if ≈0 V check the driving output/supply; if high, check the cathode path.'),
            priority: 45,
          });
        }
      }
      // diodes / zeners in breakdown or reverse (information with evidence)
      if ((part.type === 'zener' || part.type === 'diode') && r.kind === 'op') {
        const inf = infoOf(part.id)?.[0];
        if (inf?.state === 'breakdown' && part.type === 'diode')
          add({
            code: 'DIODE_BREAKDOWN',
            severity: 'warning',
            certainty: 'computed',
            parts: [part.id],
            measurements: [
              { label: `U_D(${part.ref})`, value: inf.values?.vd ?? 0, unit: 'V' },
              { label: `I_D(${part.ref})`, value: inf.values?.id ?? 0, unit: 'A' },
            ],
            what: T(`${part.ref} работи во пробој (${V(inf.values?.vd ?? 0)}, ${A(inf.values?.id ?? 0)}).`, `${part.ref} is in breakdown (${V(inf.values?.vd ?? 0)}, ${A(inf.values?.id ?? 0)}).`),
            why: T('Инверзниот напон е поголем од пробојниот напон на моделот.', 'The reverse voltage exceeds the model breakdown voltage.'),
            next: T('Проверете ја ориентацијата и напонот на изворот.', 'Check the orientation and the source voltage.'),
            priority: 50,
          });
      }
      // op-amp saturation
      if ((part.type === 'opamp' || part.type === 'opamp.741dip' || part.type === 'comparator') && r.kind === 'op') {
        const inf = infoOf(part.id)?.[0];
        if (inf && (inf.state === 'sat+' || inf.state === 'sat-'))
          add({
            code: 'OPAMP_SATURATED',
            severity: part.type === 'comparator' ? 'info' : 'warning',
            certainty: 'computed',
            parts: [part.id],
            measurements: [
              { label: 'U_izl', value: inf.values?.vout ?? 0, unit: 'V' },
              { label: 'U_d = U+ − U−', value: inf.values?.vd ?? 0, unit: 'V' },
            ],
            what: T(`Излезот на ${part.ref} е во заситување (${V(inf.values?.vout ?? 0)}), граници ${V(inf.values?.vLo ?? 0)} … ${V(inf.values?.vHi ?? 0)}.`, `${part.ref} output is saturated (${V(inf.values?.vout ?? 0)}), limits ${V(inf.values?.vLo ?? 0)} … ${V(inf.values?.vHi ?? 0)}.`),
            why: T('Потребниот излез (засилување × влез) е надвор од опсегот на напојувањето; правилото „виртуелен краток спој“ тогаш не важи.', 'The required output (gain × input) is outside the supply range; the "virtual short" rule no longer holds.'),
            next: T('Намалете го влезниот сигнал или засилувањето, или проверете ја повратната врска.', 'Reduce the input or the gain, or check the feedback path.'),
            priority: 48,
          });
        if (inf?.state === 'unpowered')
          add({
            code: 'OPAMP_NO_SUPPLY',
            severity: 'error',
            certainty: 'certain',
            parts: [part.id],
            what: T(`${part.ref} нема напојување (V+ / V−).`, `${part.ref} has no supply (V+ / V−).`),
            why: T('Операциониот засилувач работи само меѓу своите напони на напојување.', 'An op-amp operates only between its supply rails.'),
            next: T('Поврзете V+ на +12 V (или +15 V) и V− на −12 V (или −15 V).', 'Connect V+ to +12 V (or +15 V) and V− to −12 V (or −15 V).'),
            priority: 90,
          });
      }
    }
    // meters
    for (const [pid, m] of Object.entries(r.meters ?? {})) {
      const ref = refOf(doc, pid);
      if (m.status === 'open')
        add({
          code: 'METER_OPEN',
          severity: 'info',
          certainty: 'certain',
          parts: [pid],
          what: T(`${ref}: мерните кабли не се поврзани (${m.mode}).`, `${ref}: test leads are not connected (${m.mode}).`),
          why: T(m.unit === 'A' ? 'За струја се користат приклучоците A и COM, во серија.' : 'За напон/отпор се користат VΩ и COM.', m.unit === 'A' ? 'Current uses the A and COM jacks, in series.' : 'Voltage/resistance use the VΩ and COM jacks.'),
          next: T('Поврзете ги двата кабли на точките што ги мерите.', 'Connect both leads to the points you measure.'),
          priority: 30,
        });
      if (m.status === 'powered')
        add({
          code: 'OHM_ON_POWERED',
          severity: 'warning',
          certainty: 'certain',
          parts: [pid],
          what: T(`${ref}: отпорност не може да се мери на коло под напон (${m.detail}).`, `${ref}: resistance cannot be measured on a powered circuit (${m.detail}).`),
          why: T('Омметарот пушта сопствена мерна струја; надворешен напон го расипува мерењето.', 'The ohmmeter injects its own test current; an external voltage corrupts the reading.'),
          next: T('Исклучете го напојувањето (или извадете ја компонентата) и мерете повторно.', 'Switch off the supply (or remove the part) and measure again.'),
          priority: 60,
        });
      if (m.status === 'OL' && m.detail === 'INPUT_LIMIT')
        add({
          code: 'METER_INPUT_LIMIT',
          severity: 'error',
          certainty: 'certain',
          parts: [pid],
          what: T(`${ref}: напонот го надминува дозволениот влез на DMM (60 VDC / 20 Vrms).`, `${ref}: the voltage exceeds the DMM input limit (60 VDC / 20 Vrms).`),
          why: T('Ограничување од упатството на NI ELVIS II.', 'Limit from the NI ELVIS II manual.'),
          next: T('Не мерете повисоки напони со овој инструмент.', 'Do not measure higher voltages with this instrument.'),
          source: 'NI-374629C p. 2-2',
          priority: 85,
        });
    }
  }
  if (result && result.ok && result.kind === 'digital') {
    for (const n of result.contention)
      add({
        code: 'DIGITAL_CONTENTION',
        severity: 'error',
        certainty: 'computed',
        nets: [n],
        what: T(`Конфликт во јазолот ${n}: два излеза возбудуваат различни нивоа (X).`, `Contention at ${n}: two outputs drive different levels (X).`),
        why: T('Обични (totem-pole) излези не смеат да се спојуваат.', 'Ordinary (totem-pole) outputs must not be joined.'),
        next: T('Користете еден возбудувач или излези со отворен колектор / три состојби со дозвола.', 'Use one driver, or open-collector / tri-state outputs with enables.'),
        priority: 91,
      });
    for (const [pid, flags] of Object.entries(result.chipFlags)) {
      const part = doc.parts.find((p) => p.id === pid);
      if (!part) continue;
      if (flags.includes('NO_POWER'))
        add({
          code: 'IC_NO_SUPPLY',
          severity: 'error',
          certainty: 'certain',
          parts: [pid],
          what: T(`${part.ref} нема напојување — излезите се во висока импеданса (Z).`, `${part.ref} has no supply — outputs are high-impedance (Z).`),
          why: T('VCC мора да е на логичка 1, GND на 0.', 'VCC must be at logic 1 and GND at 0.'),
          next: T('Поврзете ги приклучоците за напојување.', 'Connect the supply pins.'),
          priority: 93,
        });
      for (const f of flags.filter((x) => x.startsWith('FLOATING_INPUT')))
        add({
          code: 'FLOATING_INPUT',
          severity: 'warning',
          certainty: 'certain',
          parts: [pid],
          pins: [{ part: pid, pin: f.split(':')[1] }],
          what: T(`${part.ref}: влезот ${f.split(':')[1]} лебди (X).`, `${part.ref}: input ${f.split(':')[1]} floats (X).`),
          why: T('Неповрзан влез нема дефинирана логичка вредност.', 'An unconnected input has no defined logic value.'),
          next: T('Поврзете го влезот на сигнал, 0 или 1.', 'Connect the input to a signal, 0 or 1.'),
          priority: 70,
        });
    }
    if (result.oscillating)
      add({
        code: 'ZERO_DELAY_LOOP',
        severity: 'error',
        certainty: 'computed',
        what: T('Комбинациона јамка без доцнење не се смирува.', 'A combinational loop without delay does not settle.'),
        why: T('Повратна врска без мемориски елемент може да осцилира.', 'Feedback without a storage element may oscillate.'),
        next: T('Прекинете ја јамката или користете флип-флоп.', 'Break the loop or use a flip-flop.'),
        priority: 88,
      });
  }

  // suppression: when a chip has no supply, its downstream LED/level findings are consequences
  const hasPowerFault = out.some((f) => f.code === 'IC_NO_SUPPLY' || f.code === 'BOARD_POWER_OFF');
  const boardOff = out.some((f) => f.code === 'BOARD_POWER_OFF');
  const filtered = out.filter((f) => !(hasPowerFault && f.code === 'LED_DARK' && f.certainty === 'possible') && !(boardOff && (f.code === 'IC_NO_SUPPLY' || f.code === 'OPAMP_NO_SUPPLY')));
  return filtered.sort((a, b) => b.priority - a.priority);
}

export function partDisplayName(doc: CircuitDoc, id: string): string {
  const p = doc.parts.find((q) => q.id === id);
  return p ? `${p.ref} — ${partTitle(p)}` : id;
}

/**
 * The solver's own message (English, technical), told in the student's language. Known messages are explained; an
 * unknown one is quoted so that nothing is hidden.
 */
export function solverReason(err: string | undefined): { code: string; why: { mk: string; en: string }; next?: { mk: string; en: string } } {
  const e = (err ?? '').trim();
  const at = (x: string) => formatEng(Number(x), 's', 4);
  let m = /^time budget exceeded at t=([-+0-9.eE]+) s$/.exec(e);
  if (m)
    return {
      code: 'SIM_BUDGET',
      why: { mk: `Пресметката го достигна временското ограничување на симулаторот и запре кај t = ${at(m[1])}.`, en: `The computation reached the simulator's time limit and stopped at t = ${at(m[1])}.` },
      next: { mk: 'Скратете го времето на симулација или зголемете го чекорот, па симулирајте повторно.', en: 'Shorten the simulated time or enlarge the step, then run again.' },
    };
  m = /^Time step too small at t=([-+0-9.eE]+) s/.exec(e);
  if (m)
    return {
      code: 'SIM_TIMESTEP',
      why: { mk: `Чекорот на интеграција стана премал кај t = ${at(m[1])}: Њутновата постапка не конвергираше.`, en: `The integration step became too small at t = ${at(m[1])}: Newton's method did not converge.` },
    };
  if (/^Initial operating point failed/.test(e)) return { code: 'SIM_INITIAL_OP', why: { mk: 'Почетната работна точка (t = 0) не може да се пресмета.', en: 'The initial operating point (t = 0) could not be computed.' } };
  if (/^INTERNAL:/.test(e)) return { code: 'SIM_INTERNAL', why: { mk: 'Внатрешна грешка во симулаторот.', en: 'An internal simulator error.' } };
  return { code: 'SIM_FAILED', why: { mk: `Решавачот пријави: ${e || 'непозната грешка'}.`, en: `The solver reported: ${e || 'unknown error'}.` } };
}
