// Device model library. Every model carries a fidelity label shown in the UI next to results.
//   'textbook'      – idealised teaching model (ideal diode, constant drop, ideal op-amp)
//   'approximation' – educational fit to typical datasheet behaviour (not a manufacturer SPICE model)
// No model here is presented as a verified manufacturer macromodel.
import { DiodeModel, BjtModel, MosModel } from '../sim/devices/semis';
import { OpAmpModel } from '../sim/devices/opamp';

export type Fidelity = 'textbook' | 'approximation' | 'verified' | 'illustrative';

export interface ModelEntry<T> {
  id: string;
  title: { mk: string; en: string };
  fidelity: Fidelity;
  params: T;
  note?: { mk: string; en: string };
  evidence?: string[];
}

export interface PwlDiodeModel {
  VON: number;
  RON: number;
  /** reverse breakdown (Zener) voltage magnitude; undefined = none */
  VZ?: number;
  RZ?: number;
}

export type AnyDiodeModel = { kind: 'shockley'; m: DiodeModel } | { kind: 'pwl'; m: PwlDiodeModel };

export const DIODE_MODELS: Array<ModelEntry<AnyDiodeModel>> = [
  {
    id: '1N4001',
    title: { mk: '1N4001 (исправувачка Si)', en: '1N4001 (rectifier, Si)' },
    fidelity: 'approximation',
    params: { kind: 'shockley', m: { IS: 14.11e-9, N: 1.984, RS: 33.89e-3, BV: 75, IBV: 10e-6, NBV: 1 } },
    note: {
      mk: 'Шоклиев модел приспособен на типичната директна карактеристика (≈0,57 V @ 1 mA, ≈0,69 V @ 10 mA). Без модел на обратно опоравување.',
      en: 'Shockley fit to the typical forward curve (≈0.57 V @ 1 mA, ≈0.69 V @ 10 mA). No reverse-recovery model.',
    },
  },
  {
    id: '1N4148',
    title: { mk: '1N4148 (сигнална Si)', en: '1N4148 (small-signal Si)' },
    fidelity: 'approximation',
    params: { kind: 'shockley', m: { IS: 2.52e-9, N: 1.752, RS: 0.568, BV: 100, IBV: 5e-6, NBV: 1, CJO: 4e-12 } },
  },
  {
    id: 'ZENER_3V3',
    title: { mk: 'Зенер 3,3 V (BZX79-C3V3 тип)', en: 'Zener 3.3 V (BZX79-C3V3 type)' },
    fidelity: 'approximation',
    params: { kind: 'shockley', m: { IS: 1e-14, N: 1.0, RS: 5, BV: 3.3, IBV: 1e-3, NBV: 2 } },
    note: {
      mk: 'Пробивот е моделиран со експоненцијален член: |V| ≈ 3,3 V при 1 mA.',
      en: 'Breakdown modelled exponentially: |V| ≈ 3.3 V at 1 mA.',
    },
  },
  {
    id: 'ZENER_2V2',
    title: { mk: 'Зенер 2,2 V (02BZ2.2 тип)', en: 'Zener 2.2 V (02BZ2.2 type)' },
    fidelity: 'approximation',
    params: { kind: 'shockley', m: { IS: 1e-14, N: 1.0, RS: 8, BV: 2.2, IBV: 1e-3, NBV: 3 } },
    note: {
      mk: 'Нисконапонските зенер диоди имаат мек колено; моделот го прикажува тоа со поголем NBV.',
      en: 'Low-voltage Zeners have a soft knee; modelled with a larger NBV.',
    },
  },
  {
    id: 'ZENER_5V1',
    title: { mk: 'Зенер 5,1 V', en: 'Zener 5.1 V' },
    fidelity: 'approximation',
    params: { kind: 'shockley', m: { IS: 1e-14, N: 1.0, RS: 3, BV: 5.1, IBV: 1e-3, NBV: 1 } },
  },
  {
    id: 'LED_RED',
    title: { mk: 'Црвена LED (≈2,0 V @ 20 mA)', en: 'Red LED (≈2.0 V @ 20 mA)' },
    fidelity: 'approximation',
    params: {
      kind: 'shockley',
      m: { IS: 2.2e-18, N: 2.0, RS: 5, BV: 5, IBV: 10e-6, ledInom: 10e-3, ledImax: 30e-3, color: '#e0262b' },
    },
    note: {
      mk: 'Приспособено на ознаката на NI ELVIS плочата „LED, Vf=2V, Imax: 20mA“ и SC56-11EWA типичен Vf.',
      en: 'Fitted to the NI ELVIS board legend “LED, Vf=2V, Imax: 20mA” and SC56-11EWA typical Vf.',
    },
    evidence: ['LAB-PHOTO-LD2p5'],
  },
  {
    id: 'LED_GREEN',
    title: { mk: 'Зелена LED (≈2,1 V @ 20 mA)', en: 'Green LED (≈2.1 V @ 20 mA)' },
    fidelity: 'approximation',
    params: {
      kind: 'shockley',
      m: { IS: 3.1e-19, N: 2.0, RS: 5, BV: 5, IBV: 10e-6, ledInom: 10e-3, ledImax: 30e-3, color: '#25b04a' },
    },
  },
  {
    id: 'LED_YELLOW',
    title: { mk: 'Жолта LED (≈2,05 V @ 20 mA)', en: 'Yellow LED (≈2.05 V @ 20 mA)' },
    fidelity: 'approximation',
    params: {
      kind: 'shockley',
      m: { IS: 8e-19, N: 2.0, RS: 5, BV: 5, IBV: 10e-6, ledInom: 10e-3, ledImax: 30e-3, color: '#f2c200' },
    },
  },
  {
    id: 'IDEAL',
    title: { mk: 'Идеална диода (прекинувач)', en: 'Ideal diode (switch)' },
    fidelity: 'textbook',
    params: { kind: 'pwl', m: { VON: 0, RON: 0.01 } },
    note: { mk: 'Пад 0 V кога спроведува, бесконечна отпорност кога не спроведува.', en: '0 V drop when on, open when off.' },
  },
  {
    id: 'CONST_07',
    title: { mk: 'Модел со константен пад 0,7 V', en: 'Constant-drop model 0.7 V' },
    fidelity: 'textbook',
    params: { kind: 'pwl', m: { VON: 0.7, RON: 0.01 } },
  },
  {
    id: 'PWL_06_20',
    title: { mk: 'Сегментно-линеарен модел (0,6 V, 20 Ω)', en: 'Piecewise-linear model (0.6 V, 20 Ω)' },
    fidelity: 'textbook',
    params: { kind: 'pwl', m: { VON: 0.6, RON: 20 } },
  },
  {
    id: 'ZENER_IDEAL_3V3',
    title: { mk: 'Идеален зенер 3,3 V (сегментно-линеарен)', en: 'Ideal Zener 3.3 V (PWL)' },
    fidelity: 'textbook',
    params: { kind: 'pwl', m: { VON: 0.7, RON: 0.01, VZ: 3.3, RZ: 0.01 } },
  },
];

export const BJT_MODELS: Array<ModelEntry<BjtModel>> = [
  {
    id: 'BC109C',
    title: { mk: 'BC109C (NPN, hFE група C)', en: 'BC109C (NPN, hFE group C)' },
    fidelity: 'approximation',
    params: { type: 'npn', IS: 1.8e-14, BF: 500, BR: 5, NF: 1, NR: 1, VAF: 100, CJE: 10e-12, CJC: 4e-12, TF: 0.5e-9 },
    note: {
      mk: 'β≈500 (група C: 420–800). VBE≈0,67 V при 3,6 mA.',
      en: 'β≈500 (group C: 420–800). VBE≈0.67 V at 3.6 mA.',
    },
  },
  {
    id: 'BC109B',
    title: { mk: 'BC109B (NPN, β≈200; блиску до Multisim BC109BP од упатството)', en: 'BC109B (NPN, β≈200; close to the worksheet Multisim BC109BP)' },
    fidelity: 'approximation',
    params: { type: 'npn', IS: 1.8e-14, BF: 200, BR: 5, NF: 1, NR: 1, VAF: 100, CJE: 10e-12, CJC: 4e-12, TF: 0.5e-9 },
  },
  {
    id: '2N3904',
    title: { mk: '2N3904 (NPN, β≈200)', en: '2N3904 (NPN, β≈200)' },
    fidelity: 'approximation',
    params: { type: 'npn', IS: 6.734e-15, BF: 200, BR: 0.74, NF: 1, NR: 1, VAF: 74, CJE: 4.5e-12, CJC: 3.6e-12, TF: 0.3e-9 },
  },
  {
    id: '2N3906',
    title: { mk: '2N3906 (PNP, β≈180)', en: '2N3906 (PNP, β≈180)' },
    fidelity: 'approximation',
    params: { type: 'pnp', IS: 1.41e-14, BF: 180, BR: 4, NF: 1, NR: 1, VAF: 20, CJE: 8.1e-12, CJC: 4.5e-12, TF: 0.6e-9 },
  },
  {
    id: 'NPN_IDEAL',
    title: { mk: 'Учебен NPN (β=100, без Early ефект)', en: 'Textbook NPN (β=100, no Early effect)' },
    fidelity: 'textbook',
    params: { type: 'npn', IS: 1e-14, BF: 100, BR: 1, NF: 1, NR: 1, VAF: Infinity, CJE: 0, CJC: 0, TF: 0 },
  },
  {
    id: 'PNP_IDEAL',
    title: { mk: 'Учебен PNP (β=100)', en: 'Textbook PNP (β=100)' },
    fidelity: 'textbook',
    params: { type: 'pnp', IS: 1e-14, BF: 100, BR: 1, NF: 1, NR: 1, VAF: Infinity, CJE: 0, CJC: 0, TF: 0 },
  },
];

export const MOS_MODELS: Array<ModelEntry<MosModel>> = [
  {
    id: '2N7000',
    title: { mk: '2N7000 (N-канален, засилен)', en: '2N7000 (N-channel enhancement)' },
    fidelity: 'approximation',
    params: { type: 'nmos', VTO: 2.1, KP: 0.1, LAMBDA: 0.01, CGS: 25e-12, CGD: 5e-12 },
    note: { mk: 'VGS(th) типично 2,1 V (опсег 0,8–3 V).', en: 'VGS(th) typ. 2.1 V (range 0.8–3 V).' },
  },
  {
    id: 'IRF540',
    title: { mk: 'IRF540 (моќен N-канален)', en: 'IRF540 (power N-channel)' },
    fidelity: 'approximation',
    params: { type: 'nmos', VTO: 3.5, KP: 20, LAMBDA: 0.005, CGS: 1.5e-9, CGD: 0.2e-9 },
  },
  {
    id: 'NMOS_EDU',
    title: { mk: 'Учебен NMOS (VT=1 V, β=1 mA/V²)', en: 'Textbook NMOS (VT=1 V, β=1 mA/V²)' },
    fidelity: 'textbook',
    params: { type: 'nmos', VTO: 1, KP: 1e-3, LAMBDA: 0, CGS: 0, CGD: 0, NSS: 1 },
  },
  {
    id: 'PMOS_EDU',
    title: { mk: 'Учебен PMOS (|VT|=1 V, β=1 mA/V²)', en: 'Textbook PMOS (|VT|=1 V, β=1 mA/V²)' },
    fidelity: 'textbook',
    params: { type: 'pmos', VTO: 1, KP: 1e-3, LAMBDA: 0, CGS: 0, CGD: 0, NSS: 1 },
  },
];

export const OPAMP_MODELS: Array<ModelEntry<OpAmpModel>> = [
  {
    id: 'uA741',
    title: { mk: 'μA741', en: 'μA741' },
    fidelity: 'approximation',
    params: { A0: 2e5, GBW: 1e6, SR: 0.5e6, Rin: 2e6, Rout: 75, headHi: 1.8, headLo: 1.8, Iq: 1.7e-3, vsMin: 6 },
    note: {
      mk: 'A0=2·10⁵, GBW=1 MHz, SR=0,5 V/µs, излез до ≈1,8 V од напојувањето.',
      en: 'A0=2·10⁵, GBW=1 MHz, SR=0.5 V/µs, output within ≈1.8 V of the rails.',
    },
  },
  {
    id: 'LM358',
    title: { mk: 'LM358 (еднонапојувачки)', en: 'LM358 (single-supply)' },
    fidelity: 'approximation',
    params: { A0: 1e5, GBW: 1e6, SR: 0.3e6, Rin: 1e7, Rout: 50, headHi: 1.5, headLo: 0.02, Iq: 0.7e-3, vsMin: 3 },
  },
  {
    id: 'TL081',
    title: { mk: 'TL081 (JFET влез)', en: 'TL081 (JFET input)' },
    fidelity: 'approximation',
    params: { A0: 2e5, GBW: 3e6, SR: 13e6, Rin: 1e12, Rout: 50, headHi: 1.5, headLo: 1.5, Iq: 1.4e-3, vsMin: 7 },
  },
  {
    id: 'COMP_PP',
    title: { mk: 'Компаратор (брз, push-pull)', en: 'Comparator (fast, push-pull)' },
    fidelity: 'textbook',
    params: { A0: 2e5, GBW: 1e8, SR: 1e9, Rin: 1e9, Rout: 20, headHi: 0.1, headLo: 0.1, Iq: 1e-3, vsMin: 2 },
  },
];

export function findModel<T>(list: Array<ModelEntry<T>>, id: string): ModelEntry<T> {
  return list.find((m) => m.id === id) ?? list[0];
}
