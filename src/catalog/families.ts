// Logic-family electrical profiles used by the mixed-signal IC model.
// Values are typical/limit figures from manufacturer datasheets of the families (TI CD4000B series
// SCHS050C/SCHS072B at VDD = 5 V; 74HC/HCT and 74LS family data sheets). The output Thevenin values are
// educational approximations chosen to reproduce the datasheet VOH/VOL-vs-current points.

export type FamilyId = 'LS' | 'HC' | 'HCT' | 'CD4000' | 'IDEAL' | 'CD4511OUT';

export interface LogicFamily {
  id: FamilyId;
  title: string;
  vccNom: number;
  /** below this supply the device is treated as unpowered (outputs high impedance) */
  vccMinFunctional: number;
  vccMinSpec: number;
  vccMaxSpec: number;
  vccAbsMax: number;
  vil(vcc: number): number;
  vih(vcc: number): number;
  /** typical switching threshold used by the default (non-strict) input model */
  vth(vcc: number): number;
  input: 'ttl' | 'cmos';
  ttlPullup?: number;
  rOH(vcc: number): number;
  vOHdrop: number;
  rOL(vcc: number): number;
  tpd: number;
  tr: number;
  /** quiescent supply resistance (VCC to GND) */
  rq: number;
  fidelity: 'approximation' | 'ideal';
  evidence: string[];
}

export const FAMILIES: Record<FamilyId, LogicFamily> = {
  LS: {
    id: 'LS',
    title: '74LS (Low-power Schottky TTL)',
    vccNom: 5,
    vccMinFunctional: 4.0,
    vccMinSpec: 4.75,
    vccMaxSpec: 5.25,
    vccAbsMax: 7,
    vil: () => 0.8,
    vih: () => 2.0,
    vth: () => 1.35,
    input: 'ttl',
    ttlPullup: 12e3,
    rOH: () => 90,
    vOHdrop: 1.5,
    rOL: () => 15,
    tpd: 10e-9,
    tr: 6e-9,
    rq: 2.5e3,
    fidelity: 'approximation',
    evidence: ['TI-SDLS074'],
  },
  HC: {
    id: 'HC',
    title: '74HC (High-speed CMOS)',
    vccNom: 5,
    vccMinFunctional: 1.8,
    vccMinSpec: 2,
    vccMaxSpec: 6,
    vccAbsMax: 7,
    vil: (v) => 0.3 * v,
    vih: (v) => 0.7 * v,
    vth: (v) => 0.5 * v,
    input: 'cmos',
    rOH: () => 45,
    vOHdrop: 0,
    rOL: () => 35,
    tpd: 12e-9,
    tr: 7e-9,
    rq: 1e6,
    fidelity: 'approximation',
    evidence: [],
  },
  HCT: {
    id: 'HCT',
    title: '74HCT (CMOS, TTL-compatible inputs)',
    vccNom: 5,
    vccMinFunctional: 4.0,
    vccMinSpec: 4.5,
    vccMaxSpec: 5.5,
    vccAbsMax: 7,
    vil: () => 0.8,
    vih: () => 2.0,
    vth: () => 1.4,
    input: 'cmos',
    rOH: () => 45,
    vOHdrop: 0,
    rOL: () => 35,
    tpd: 15e-9,
    tr: 7e-9,
    rq: 1e6,
    fidelity: 'approximation',
    evidence: [],
  },
  CD4000: {
    id: 'CD4000',
    title: 'CD4000B (CMOS)',
    vccNom: 5,
    vccMinFunctional: 2.5,
    vccMinSpec: 3,
    vccMaxSpec: 18,
    vccAbsMax: 20,
    vil: (v) => 0.3 * v,
    vih: (v) => 0.7 * v,
    vth: (v) => 0.5 * v,
    input: 'cmos',
    // TI CD4063B @5 V: IOL ≥ 0.51 mA (typ 1 mA) at VO = 0.4 V ⇒ ≈ 400 Ω typical; improves with VDD
    rOH: (v) => 400 * (5 / Math.max(v, 3)),
    vOHdrop: 0,
    rOL: (v) => 400 * (5 / Math.max(v, 3)),
    tpd: 125e-9,
    tr: 100e-9,
    rq: 5e6,
    fidelity: 'approximation',
    evidence: ['TI-SCHS050C'],
  },
  CD4511OUT: {
    id: 'CD4511OUT',
    title: 'CD4511B (CMOS inputs, NPN emitter-follower segment outputs)',
    vccNom: 5,
    vccMinFunctional: 2.5,
    vccMinSpec: 3,
    vccMaxSpec: 18,
    vccAbsMax: 20,
    vil: (v) => 0.3 * v,
    vih: (v) => 0.7 * v,
    vth: (v) => 0.5 * v,
    input: 'cmos',
    rOH: () => 30,
    vOHdrop: 0.6,
    rOL: () => 400,
    tpd: 600e-9,
    tr: 100e-9,
    rq: 5e6,
    fidelity: 'approximation',
    evidence: ['TI-SCHS072B'],
  },
  IDEAL: {
    id: 'IDEAL',
    title: 'Ideal logic (abstract 2D gates, implicit 0/5 V)',
    vccNom: 5,
    vccMinFunctional: 0,
    vccMinSpec: 0,
    vccMaxSpec: 100,
    vccAbsMax: 1e9,
    vil: () => 2.5,
    vih: () => 2.5,
    vth: () => 2.5,
    input: 'cmos',
    rOH: () => 10,
    vOHdrop: 0,
    rOL: () => 10,
    tpd: 10e-9,
    tr: 1e-9,
    rq: 1e12,
    fidelity: 'ideal',
    evidence: [],
  },
};
