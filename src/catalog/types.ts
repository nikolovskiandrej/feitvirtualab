import type { Circuit, Device } from '../sim/engine';
import type { PartInst, ParamValue } from '../circuit/doc';
import type { L } from '../logic/values';
import type { Fidelity } from './models';

export type SubjectId = 'OET' | 'OEK' | 'E1' | 'MEP' | 'LD' | 'DIE' | 'E2';

export interface Tr {
  mk: string;
  en: string;
}

export interface PinDef {
  id: string;
  name: string;
  x: number;
  y: number;
  /** physical package pin number, if any */
  num?: number;
  /** role hint for display / diagnostics */
  role?: 'power' | 'ground' | 'in' | 'out' | 'passive';
  bar?: boolean;
  /** normally left unconnected when its function is not used (offset null, NC, decimal point) */
  optional?: boolean;
}

export interface ParamOption {
  value: string;
  label: Tr;
}

export interface ParamDef {
  key: string;
  label: Tr;
  kind: 'number' | 'enum' | 'bool' | 'text';
  unit?: string;
  default: ParamValue;
  /** inclusive lower bound */
  min?: number;
  /** inclusive upper bound */
  max?: number;
  /** exclusive lower bound (a resistance, capacitance, inductance or frequency must be > 0) */
  gt?: number;
  options?: ParamOption[] | (() => ParamOption[]);
  hint?: Tr;
  showIf?: (p: Record<string, ParamValue>) => boolean;
  /** interactive control shown on the part itself (switch state, logic input) */
  live?: boolean;
}

export interface SymText {
  x: number;
  y: number;
  t: string;
  size?: number;
  anchor?: 'start' | 'middle' | 'end';
  bar?: boolean;
}

export interface SymbolGeom {
  bbox: [number, number, number, number];
  paths: string[];
  filled?: string[];
  circles?: Array<[number, number, number, boolean?]>;
  texts?: SymText[];
}

export interface BuildCtx {
  circuit: Circuit;
  node(net: string): number;
  /** unique internal net for a subcircuit node */
  internal(partId: string, name: string): number;
  add(partId: string, d: Device): void;
  opts: { startup: L; strict: boolean; meterLoading: boolean };
  warn(partId: string, code: string, detail?: string): void;
}

export type Category =
  | 'passive'
  | 'sources'
  | 'semiconductors'
  | 'analog-ic'
  | 'logic'
  | 'chips'
  | 'display'
  | 'switches'
  | 'instruments';

export interface ComponentDef {
  type: string;
  title: Tr;
  category: Category;
  aliases: string[];
  refPrefix: string;
  pins(p: Record<string, ParamValue>): PinDef[];
  params: ParamDef[];
  symbol(p: Record<string, ParamValue>): SymbolGeom;
  /** short value label displayed next to the symbol */
  label?(p: Record<string, ParamValue>): string;
  build(ctx: BuildCtx, part: PartInst, nets: Record<string, string>): void;
  fidelity(p: Record<string, ParamValue>): Fidelity;
  courses: SubjectId[];
  description?: Tr;
  /** physical package used by the 3D bench */
  pkg?: PackageKind;
  /** digital-only part usable by the pure event-driven engine */
  digital?: boolean;
  /** instrument parts are rendered differently and excluded from BOM */
  instrument?: boolean;
}

export type PackageKind =
  | { kind: 'axial'; body: 'resistor' | 'diode' | 'zener' }
  | { kind: 'radial'; body: 'capacitor' | 'electrolytic' }
  | { kind: 'led'; color: string }
  | { kind: 'dip'; pins: number; label: string }
  | { kind: 'to92'; label: string }
  | { kind: 'pot' }
  | { kind: 'switch' }
  | { kind: 'inductor' }
  | { kind: 'sevenseg'; common: 'cathode' | 'anode' };
