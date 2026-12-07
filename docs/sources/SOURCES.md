# Verified public sources (accessed 2026-12-06 with Claude in Chrome, read-only)

Each entry: ID · document · revision · location · claim verified · used by (model / lesson / test).
Local founder materials are cited by relative path under `../materijali/` and are never copied into the app.

## Equipment — NI ELVIS II Series

**NI-374629C** — *NI ELVIS II Series User Manual*, National Instruments, 374629C-01, June 2011.
URL: https://download.ni.com/support/manuals/374629c.pdf

| Location | Claim | Used by |
|---|---|---|
| p. 2-2 (caution) | Scope input limit 10 VDC / 7 Vrms (ELVIS II), 20 Vpk (ELVIS II+); DMM 60 VDC / 20 Vrms | `instruments/scope` range warnings, `instruments/dmm` |
| p. 2-3 | Prototyping Board Power switch + LED controls board power | bench `boardPower` state, diag `NO_BOARD_POWER` |
| p. 2-4 | VPS knobs: positive 0…+12 V, negative 0…−12 V; knobs only active in Manual Mode (LED by knob) | `instruments/vps` |
| p. 2-5 | FGEN knobs (frequency, amplitude) only active in Manual Mode | `instruments/fgen` |
| p. 2-5 | DMM jacks on workstation side: VΩ⊣◁ (red), COM (black), A (red), fuse; DMM V/I/R/diode **not routed to the prototyping board** | bench DMM leads, lesson hints |
| p. 2-5 | Scope CH 0 / CH 1 BNC only; **not internally routed** to the prototyping board | bench scope cables |
| p. 2-5 | FGEN/TRIG BNC: optional FGEN output or digital trigger input | `fgen.route` |
| p. 2-9 Fig. 2-5 | Board sections: AI/PFI rows; DIO rows; user LEDs; D-SUB; counter/timer + DC supply rows; DMM/AO/FGEN/VPS/DC rows; supply indicators; screw terminals; BNC; banana jacks | `boards/niElvis2` layout |
| p. 2-9 | Prototyping board provides ±15 V and +5 V | `boards/niElvis2` fixed rails |
| p. 2-10/2-11 Table 2-2 | Signal list: AI<0..7>±, AISENSE, AIGND, PFI<0..2,5..7,10..11>, BASE, DUT±, AO<0..1>, FGEN, SYNC (TTL synced to FGEN), AM, FM, BANANA<A..D>, BNC<1..2>±, SCREW TERMINAL<1..2>, SUPPLY+ (0…12 V), GROUND, SUPPLY− (−12…0 V), +15 V, −15 V, +5 V, DIO<0..23>, PFI8/CTR0_SOURCE, PFI9/CTR0_GATE, PFI12/CTR0_OUT, PFI3/CTR1_SOURCE, PFI4/CTR1_GATE, PFI13/CTR1_OUT, PFI14/FREQ_OUT, LED<0..7> (“Apply 5 V for 10 mA device”), DSUB SHIELD, DSUB PIN<1..9> | `boards/niElvis2` signal rows |
| p. 2-12/2-13 Table 2-3 | AI differential default; RSE/NRSE mapping AI n− → AI n+8; grounding: signal must be referenced to AI GND | `instruments/scope` AI source, diag `NO_REFERENCE` |
| p. 2-13 | Primary DMM is isolated | DMM model (floating) |
| p. 2-15 | ELVIS II scope via AI engine: 1.25 MS/s 1-ch, 500 kS/s 2-ch, 16-bit; **ELVIS II+ scope: dedicated ADCs, 100 MS/s, 8-bit** | profile `ni-elvis-2plus` |
| p. 2-15 | FGEN routable to FGEN/TRIG BNC or board FGEN terminal; +5 V digital SYNC | `fgen` |
| p. 2-15 | Fixed DC +15 V, −15 V, +5 V; variable 0…+12 V (SUPPLY+), 0…−12 V (SUPPLY−); **all referenced to GROUND** | rails |
| p. 2-16 | DIO lines → port 0, input or output; PFI lines TTL-compatible | `instruments/digital` |
| ch. 1 p. 1-1 | NI ELVISmx soft front panels: ARB, Bode Analyzer, Digital Reader, Digital Writer, DMM, DSA, FGEN, Impedance Analyzer, Oscilloscope, 2-/3-wire I–V analyzers, Variable Power Supplies | instrument set |

**LAB-PHOTO-LD2p5** — `materijali/Лабораториски вежби-практикум-20261206/LD2025_LabVezba_br2.pdf` p. 5 (photo crop):
board silkscreen at user LEDs reads “220 Ohm — LED — Vf=2V, Imax: 20mA”; each distribution-strip
signal row is a row of 4 connected holes with row numbers on both sides. Used by `boards/niElvis2`
(LED terminal model: 220 Ω + red LED to GROUND; row geometry).

**ROOT-SCREENSHOT** — `../Screenshot From 2026-12-06 12-42-39.png`: reseller photo labelled “NI ELVIS II+ /
100 MS/s Oscilloscope”, board silkscreen “NI ELVIS II SERIES PROTOTYPING BOARD”. Used to select the
default profile `ni-elvis-2plus`.

## Components (Texas Instruments datasheets)

| ID | Document | Location | Claim | Used by |
|---|---|---|---|---|
| TI-SCHS072B | CD4511B, Rev. B (July 2003) | p. 1 display figure; p. 4 truth table | Pinout as lab; LT̅=0 → all segments on; BI̅=0 → blank; LE latches; codes > 9 blanked; **6 = c d e f g (a off), 9 = a b c f g (d off)**; data tPHL 520 ns / tPLH 660 ns typ @5 V | `chips/cd4511`, LD-4 lesson note |
| TI-SCHS050C | CD4063B, Rev. C (Oct 2003) | p. 1 text + terminal assignment; p. 3 truth table | Pinout as lab; single chip: (A<B)in=L, (A=B)in=H, (A>B)in=L; equal words → outputs mirror cascade inputs; VIH min 3.5 V / VIL max 1.5 V @5 V; IOL 0.51 mA min / 1 mA typ @0.4 V | `chips/cd4063` |
| TI-SDLS074 | SN74LS193, rev. March 1988 | p. 1 | Pinout 1 B, 2 QB, 3 QA, 4 DOWN, 5 UP, 6 QC, 7 QD, 8 GND, 9 D, 10 C, 11 LOAD̅, 12 CO̅, 13 BO̅, 14 CLR, 15 A, 16 VCC; count on rising edge of UP or DOWN while the other is HIGH; LOAD̅ low presets asynchronously; CLR high clears; CO̅/BO̅ pulse equal in width to the count input on overflow/underflow | `chips/ls193`, LD-4 |
| TI-SCHS023E | CD4013B, Rev. E (Sept 2016) | p. 10 Table 1 | Rising-edge D; S=1,R=0 → Q=1; S=0,R=1 → Q=0; **S=R=1 → Q=1 and Q̅=1** | `chips/cd4013`, LD-5 |

Lab-sheet pinouts for 7400, CD4071B, CD4069UB, 74HC283, 74HC(T)153, 74LS139, CD4001B, CD4027B and
SC56-11EWA (Kingbright) are reproduced from manufacturer drawings inside the supplied sheets and match
the industry-standard pinouts; they are recorded in `src/catalog/chips/*` with evidence
`lab-sheet + standard pinout` and remain flagged “verify against manufacturer PDF” in
`docs/sources/conflicts.md` until opened.

## Curriculum (FEIT, public pages)

| Subject | Code / programme / semester | URL | Content summary used for coverage |
|---|---|---|---|
| Основи на електротехника | 4ФЕИТ06З006, KSIAR sem 1, 8 ECTS | https://feit.ukim.edu.mk/subject/osnovi-na-elektrotehnika-2/ | charge, Coulomb, E-field, Gauss, potential/voltage, conductors, capacitance, field energy, dielectrics; DC current, resistance, circuit elements/topology, Ohm, Joule, Kirchhoff, DC network methods/theorems; magnetic field, flux, Ampère/Faraday, induction, self/mutual inductance, magnetic energy, magnetization |
| Основи на електрични кола | 4ФЕИТ06Л005, KSIAR sem 2, 7 ECTS | …/osnovi-na-elektrichni-kola-2/ | dependent sources (DC); 1st/2nd-order RC, RL, RLC transients and steady state; sinusoidal sources, phasors, impedance/admittance, phasor-domain KCL/KVL and methods; AC power; three-phase; coupled coils; frequency response, transfer function, series/parallel resonance, passive filters, two-ports |
| Логички дизајн | 4ФЕИТ05З022, KSIAR sem 3, 6 ECTS (3+1+1) | …/logichki-dizajn-2/ | number systems/codes; Boolean & switching algebra; gates; NAND/NOR realization; K-maps; MUX/DEMUX/decoder/encoder/code converters; indicator systems; ROM/PROM, PAL/GAL/PLA; latches, flip-flops, registers; async/sync counters; FSM (Moore/Mealy) design |
| Мерења во електротехника | 4ФЕИТ03З006, KSIAR sem 3 | …/merenja-vo-elektrotehnika-2/ | metrology; static/dynamic characteristics; uncertainty type A/B, Gaussian/Student; converters, AC→DC, measuring amplifiers; analog V/A/Ω/W meters; digital instruments, time/frequency; DVMs; oscilloscope; DC/AC bridges; non-electrical quantities; measuring systems |
| Електроника 1 | 4ФЕИТ05З018, KSIAR sem 3 | …/elektronika-1-2/ | amplifier basics; op-amp linear applications; ideal/real diode, breakdown/Zener, analysis methods, PWL & small-signal models, limiters, rectifiers (half/full/bridge, C filter, ripple, multiplier); pn junction; BJT (Ebers–Moll, PWL); MOSFET; BJT/MOSFET amplifiers, small-signal, frequency dependence |
| Дигитална и индустриска електроника | 4ФЕИТ05Л009, KSIAR sem 4 | …/digitalna-i-industriska-elektronika-2/ | logic-gate parameters; TTL/ECL/NMOS/CMOS/pass-transistor; dynamic CMOS; comb./seq. design; PLDs; ROM…FLASH, SRAM, DRAM; op-amp nonlinear: comparator, Schmitt trigger, multivibrators; 555; precision rectifiers, peak detector; BJT/MOSFET pulse circuits; function generator; DC/DC, DC/AC, AC/AC converters; protection; LEDs/displays/drivers; lasers; photodiode/phototransistor/LDR/optocoupler; fibres |
| Електроника 2 (add-on) | **3ФЕИТ05Л020, programme КХИЕ, year II / sem 4, 6 ECTS, page dated 2018-10-12** — not a KSIAR subject | …/subject/elektronika-2/ | amplifier frequency response, HF amplifier, feedback & stability, sinusoidal oscillators, DC regulators, op-amps in pulse mode, Schmitt trigger, timers, clampers, peak detectors, sawtooth generators, function-generator design, real logic-gate parameters, RTL/DTL/TTL/ECL/CMOS, open collector / wired-OR / tri-state, ECL–TTL interfacing, CMOS/NMOS gates, flip-flop types, bistable/monostable/astable multivibrators |

No Electronics 2 lab sheets were supplied; its package is built from this public syllabus as original lessons.
