// Formula cards shown in the “Зошто” (Why) panel. Each card is plain data: KaTeX source lines, a short
// explanation and the symbols with units. Lesson steps reference cards by id (`step.formula`).
import type { Tr } from '../catalog/types';

export interface FormulaCard {
  id: string;
  title: Tr;
  /** KaTeX display lines */
  tex: string[];
  explain: Tr;
  vars?: Array<{ sym: string; mk: string; en: string; unit?: string }>;
  /** validity limits of the formula (model assumptions) */
  limits?: Tr;
}

const tr = (mk: string, en: string): Tr => ({ mk, en });

export const FORMULAS: FormulaCard[] = [
  {
    id: 'divider',
    title: tr('Делител на напон', 'Voltage divider'),
    tex: ['I = \\dfrac{V_A}{R_1 + R_2}', 'V_2 = V_A\\,\\dfrac{R_2}{R_1 + R_2}', 'R_2 \\parallel R_3 = \\dfrac{R_2 R_3}{R_2 + R_3}'],
    explain: tr('Низ серијата тече истата струја; напоните се делат пропорционално на отпорностите. Паралелен товар ја намалува долната отпорност и излезниот напон.', 'The same current flows through the series string; the voltages divide in proportion to the resistances. A parallel load lowers the bottom resistance and the output voltage.'),
    vars: [
      { sym: 'V_A', mk: 'напон на изворот', en: 'source voltage', unit: 'V' },
      { sym: 'R_1, R_2', mk: 'отпорности на делителот', en: 'divider resistances', unit: 'Ω' },
    ],
  },
  {
    id: 'thevenin',
    title: tr('Тевенинов еквивалент и максимална моќност', 'Thévenin equivalent and maximum power'),
    tex: ['V_{th} = V\\,\\dfrac{R_2}{R_1 + R_2},\\quad R_{th} = R_1 \\parallel R_2', 'V_L = V_{th}\\,\\dfrac{R_L}{R_{th} + R_L}', 'P_{max} = \\dfrac{V_{th}^2}{4 R_{th}}\\quad (R_L = R_{th})'],
    explain: tr('Секое линеарно коло гледано од два приклучока е еден извор Vth во серија со Rth. Товарот добива најмногу моќност кога RL = Rth.', 'Any linear circuit seen from two terminals is one source Vth in series with Rth. The load receives maximum power when RL = Rth.'),
  },
  {
    id: 'opamp-inverting',
    title: tr('Инвертирачки засилувач', 'Inverting amplifier'),
    tex: ['A_v = \\dfrac{v_o}{v_i} = -\\dfrac{R_F}{R_1}', 'A_v[\\mathrm{dB}] = 20\\log_{10}\\left|A_v\\right|'],
    explain: tr('Повратната врска го држи инвертирачкиот влез на 0 V (виртуелна маса); струјата v_i/R_1 тече низ R_F.', 'Feedback holds the inverting input at 0 V (virtual ground); the current v_i/R_1 flows through R_F.'),
    limits: tr('Важи додека излезот е подалеку од напојувањето (без заситување) и на фреквенции многу пониски од GBW/(1 + RF/R1).', 'Valid while the output stays away from the supply rails (no saturation) and well below GBW/(1 + RF/R1).'),
  },
  {
    id: 'opamp-summer',
    title: tr('Инвертирачки суматор', 'Inverting summer'),
    tex: ['v_o = -R_F\\left(\\dfrac{v_1}{R_1} + \\dfrac{v_2}{R_2}\\right)'],
    explain: tr('Струите од влезовите се собираат во виртуелната маса и сите течат низ R_F.', 'The input currents add at the virtual ground and all flow through R_F.'),
  },
  {
    id: 'opamp-noninverting',
    title: tr('Неинвертирачки засилувач', 'Non-inverting amplifier'),
    tex: ['A_v = 1 + \\dfrac{R_F}{R_1}'],
    explain: tr('Делителот R_F–R_1 го враќа делот 1/A_v од излезот на инвертирачкиот влез.', 'The R_F–R_1 divider feeds the fraction 1/A_v of the output back to the inverting input.'),
  },
  {
    id: 'gbw',
    title: tr('Производ засилување–опсег', 'Gain–bandwidth product'),
    tex: ['f_{3\\mathrm{dB}} = \\dfrac{GBW}{A_{cl}}', '\\left|A(f)\\right| = \\dfrac{A_{cl}}{\\sqrt{1 + (f/f_{3\\mathrm{dB}})^2}},\\quad \\varphi = -\\arctan\\dfrac{f}{f_{3\\mathrm{dB}}}'],
    explain: tr('Отворената јамка паѓа со −20 dB/декада; затворената јамка го следи A_cl сè до пресекот со неа.', 'The open-loop gain falls at −20 dB/decade; the closed loop keeps A_cl until it meets that line.'),
    limits: tr('Модел со еден доминантен пол.', 'Single dominant-pole model.'),
  },
  {
    id: 'ripple',
    title: tr('Насочување и брановитост', 'Rectification and ripple'),
    tex: ['V_{avg} = \\dfrac{V_m}{\\pi}\\ \\text{(полубранов)},\\quad V_{avg} = \\dfrac{2V_m}{\\pi}\\ \\text{(целобранов)}', '\\Delta V \\approx \\dfrac{V_m}{f R C}\\ \\text{(полубранов)},\\quad \\Delta V \\approx \\dfrac{V_m}{2 f R C}\\ \\text{(целобранов)}'],
    explain: tr('Кондензаторот се полни до врвот и се празни преку товарот додека диодите не водат.', 'The capacitor charges to the peak and discharges through the load while the diodes are off.'),
    limits: tr('Приближно за ΔV ≪ V_m.', 'Approximate for ΔV ≪ V_m.'),
  },
  {
    id: 'limiter',
    title: tr('Праг на ограничувач', 'Limiter threshold'),
    tex: ['v_X = v_{in}\\,\\dfrac{R_2 + R_3}{R_1 + R_2 + R_3}\\quad (\\text{диодите не водат})', 'v_X \\approx V_F + V_Z\\quad (\\text{ограничување})', 'v_{in,th} = (V_F + V_Z)\\,\\dfrac{R_1 + R_2 + R_3}{R_2 + R_3}'],
    explain: tr('Прагот се изведува за конкретната топологија: под прагот колото е линеарен делител, над него гранката со диодите го држи јазолот.', 'The threshold is derived for the actual topology: below it the circuit is a linear divider, above it the diode branch holds the node.'),
    limits: tr('V_F и V_Z зависат од струјата и од избраниот модел.', 'V_F and V_Z depend on the current and on the selected model.'),
  },
  {
    id: 'bjt-bias',
    title: tr('Работна точка на BJT со делител', 'BJT bias with a base divider'),
    tex: ['V_{th} = V_{CC}\\dfrac{R_2}{R_1 + R_2},\\quad R_{th} = R_1 \\parallel R_2', 'I_B = \\dfrac{V_{th} - V_{BE}}{R_{th} + (\\beta + 1) R_E},\\quad I_C = \\beta I_B', 'V_{CE} = V_{CC} - I_C R_C - I_E R_E,\\quad V_{BE} = V_B - V_E'],
    explain: tr('Делителот ја поставува базата; R_E дава негативна повратна врска што ја стабилизира I_C.', 'The divider sets the base; R_E gives negative feedback that stabilises I_C.'),
  },
  {
    id: 'ce-gain',
    title: tr('Засилување со заеднички емитер', 'Common-emitter gain'),
    tex: ['r_e = \\dfrac{V_T}{I_E},\\quad h_{ie} = \\dfrac{V_T}{I_B} = \\beta r_e', 'A_v \\approx -\\dfrac{R_C}{r_e + R_E}\\quad (R_E\\ \\text{непремостен})'],
    explain: tr('Сигналот на базата го менува емитерскиот напон; струјата низ R_E + r_e ја дава струјата на колекторот.', 'The base signal moves the emitter; the current through R_E + r_e sets the collector current.'),
    vars: [{ sym: 'V_T', mk: 'термички напон ≈ 25,9 mV на 300 K', en: 'thermal voltage ≈ 25.9 mV at 300 K', unit: 'V' }],
  },
  {
    id: 'rc-step',
    title: tr('Полнење на RC коло', 'RC charging'),
    tex: ['v_C(t) = V\\left(1 - e^{-t/\\tau}\\right),\\quad \\tau = RC', 't_{10\\text{–}90\\%} = \\tau \\ln 9 \\approx 2{,}2\\,\\tau'],
    explain: tr('По една временска константа кондензаторот е на 63 % од крајниот напон, по 5τ практично полн.', 'After one time constant the capacitor is at 63 % of the final voltage, after 5τ practically full.'),
  },
  {
    id: 'rc-phasor',
    title: tr('RC во синусен режим', 'RC in sinusoidal steady state'),
    tex: ['\\underline{Z}_C = \\dfrac{1}{j\\omega C}', '\\underline{H} = \\dfrac{\\underline{V}_C}{\\underline{V}_{in}} = \\dfrac{1}{1 + j\\omega R C}', 'f_c = \\dfrac{1}{2\\pi R C}:\\ |\\underline{H}| = \\tfrac{1}{\\sqrt2},\\ \\varphi = -45^\\circ'],
    explain: tr('Фазорите се врвни вредности со синусна референца; на f_c реактансата е еднаква на R.', 'Phasors are peak values with a sine reference; at f_c the reactance equals R.'),
  },
  {
    id: 'uncertainty',
    title: tr('Мерна несигурност', 'Measurement uncertainty'),
    tex: ['\\bar x = \\dfrac{1}{n}\\sum x_i,\\quad s = \\sqrt{\\dfrac{\\sum (x_i - \\bar x)^2}{n - 1}}', 'u_A = \\dfrac{s}{\\sqrt n},\\quad u_B = \\dfrac{a}{\\sqrt 3}', 'u_c = \\sqrt{u_A^2 + u_B^2},\\quad U = k\\,u_c\\ (k = 2)'],
    explain: tr('Тип A се добива од повторени мерења, тип B од спецификацијата (граница ±a, правоаголна распределба). Систематската грешка не се намалува со повторување.', 'Type A comes from repeated readings, type B from the specification (limit ±a, rectangular distribution). A systematic error does not shrink with repetition.'),
  },
  {
    id: '555-astable',
    title: tr('555 астабилен', '555 astable'),
    tex: ['t_H = \\ln 2\\,(R_A + R_B) C,\\quad t_L = \\ln 2\\, R_B C', 'f = \\dfrac{1}{\\ln 2\\,(R_A + 2R_B)\\,C},\\quad D = \\dfrac{R_A + R_B}{R_A + 2R_B}'],
    explain: tr('Кондензаторот осцилира меѓу 1/3 и 2/3 VCC; ln 2 доаѓа од полнењето кон VCC и празнењето кон 0 V.', 'The capacitor swings between 1/3 and 2/3 VCC; ln 2 comes from charging towards VCC and discharging towards 0 V.'),
  },
  {
    id: 'demorgan',
    title: tr('Де Морганови закони', 'De Morgan’s laws'),
    tex: ['\\overline{A \\cdot B} = \\bar A + \\bar B', '\\overline{A + B} = \\bar A \\cdot \\bar B'],
    explain: tr('„Туркање на балонче“: инверзијата преминува низ портата, а И станува ИЛИ (и обратно).', '“Pushing the bubble”: the inversion moves through the gate and AND becomes OR (and vice versa).'),
  },
  {
    id: 'full-adder',
    title: tr('Целосен собирач', 'Full adder'),
    tex: ['S = A \\oplus B \\oplus C_{in}', 'C_{out} = AB + C_{in}(A \\oplus B) = AB + AC_{in} + BC_{in}'],
    explain: tr('Збирот е непарноста на трите бита; преносот е 1 кога барем два бита се 1.', 'The sum is the parity of the three bits; the carry is 1 when at least two bits are 1.'),
  },
  {
    id: 'kmap',
    title: tr('Карноова карта', 'Karnaugh map'),
    tex: ['00 \\to 01 \\to 11 \\to 10\\ \\text{(Греј редослед)}', '\\text{група од } 2^k \\text{ ќелии} \\Rightarrow \\text{се елиминираат } k \\text{ променливи}'],
    explain: tr('Соседните ќелии се разликуваат во една променлива, вклучувајќи ги рабовите; „не е важно“ (X) може да се вклучи во група ако помага.', 'Adjacent cells differ in one variable, edges included; a don’t-care (X) may join a group when it helps.'),
  },
];

export const FORMULA_BY_ID: Record<string, FormulaCard> = Object.fromEntries(FORMULAS.map((f) => [f.id, f]));
