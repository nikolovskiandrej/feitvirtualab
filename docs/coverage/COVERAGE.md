# Покриеност на курсевите — FEIT Virtual Lab

> Генерирано со `node scripts/coverage-report.mjs` од `docs/coverage/registry.json` (одлуки, состојби, докази) и од библиотеката `src/lessons/library` (инструменти, анализи, делови, чекори, проверки). Не уредувајте рачно. Ажурирано: 2026-12-09.

Состојби: **пронајдено** (discovered) — Пронајдено во материјалите или програмата. · **во тек (опишано)** (specified) — Опишано, но нема употреблива интеракција (во тек). · **имплементирано** (implemented) — Употреблива интеракција без посебен автоматски доказ. · **проверено** (verified) — Употреблива интеракција со автоматски доказ што поминува. · **блокирано** (blocked) — Не може да се изведе; конкретна причина е наведена.

Секоја вежба се смета за проверена само ако (1) „Покажи ми“ ги поминува сите чекори во моторот на лекции (`tests/unit/lessons.test.ts`) и (2) целата вежба е завршена преку интерфејсот во прелистувач (`tests/e2e/j11-library.spec.ts`), плус наведените посебни патеки.

## Збир по предмет

| Предмет | Лаб. вежби во материјалите | Претворени | Проверени | Оригинални лекции (проверени) | Теми: проверени / имплементирани / во тек / блокирани |
|---|---:|---:|---:|---:|---|
| OET — Основи на електротехника | 0 | 0 | 0 | 1 (1) | 5 / 1 / 1 / 0 од 7 |
| OEK — Основи на електрични кола | 0 | 0 | 0 | 1 (1) | 5 / 1 / 1 / 0 од 7 |
| LD — Логички дизајн | 7 | 7 | 7 | 0 (0) | 6 / 0 / 1 / 0 од 7 |
| MEP — Мерења во електротехника | 0 | 0 | 0 | 1 (1) | 3 / 1 / 2 / 0 од 6 |
| E1 — Електроника 1 | 7 | 7 | 7 | 1 (1) | 7 / 0 / 0 / 0 од 7 |
| DIE — Дигитална и индустриска електроника | 0 | 0 | 0 | 1 (1) | 2 / 2 / 2 / 0 од 6 |
| E2 — Електроника 2 (дополнителен пакет) | 0 | 0 | 0 | 1 (1) | 2 / 2 / 1 / 0 од 5 |
| **Вкупно** | **14** | **14** | **14** | **6 (6)** | **30 / 7 / 8 / 0 од 45** |

## Предмети

| ID | Предмет | Шифра, програма, семестар | Програма (јавна) | Материјали |
|---|---|---|---|---|
| OET | Основи на електротехника | 4ФЕИТ06З006, KSIAR, сем. 1 | https://feit.ukim.edu.mk/subject/osnovi-na-elektrotehnika-2/ | Не се доставени лабораториски упатства. |
| OEK | Основи на електрични кола | 4ФЕИТ06Л005, KSIAR, сем. 2 | https://feit.ukim.edu.mk/subject/osnovi-na-elektrichni-kola-2/ | Не се доставени лабораториски упатства. |
| LD | Логички дизајн | 4ФЕИТ05З022, KSIAR, сем. 3 | https://feit.ukim.edu.mk/subject/logichki-dizajn-2/ | 5 лабораториски вежби (практикум, 2025–26), NI ELVIS II+. |
| MEP | Мерења во електротехника | 4ФЕИТ03З006, KSIAR, сем. 3 | https://feit.ukim.edu.mk/subject/merenja-vo-elektrotehnika-2/ | Не се доставени лабораториски упатства. |
| E1 | Електроника 1 | 4ФЕИТ05З018, KSIAR, сем. 3 | https://feit.ukim.edu.mk/subject/elektronika-1-2/ | 7 елаборати ЛВ1–ЛВ7 (класична клупа). |
| DIE | Дигитална и индустриска електроника | 4ФЕИТ05Л009, KSIAR, сем. 4 | https://feit.ukim.edu.mk/subject/digitalna-i-industriska-elektronika-2/ | Не се доставени лабораториски упатства. |
| E2 | Електроника 2 (дополнителен пакет) | 3ФЕИТ05Л020, КХИЕ (не KSIAR; страница од 2018-10-12), сем. 4 | https://feit.ukim.edu.mk/subject/elektronika-2/ | Не се доставени лабораториски упатства (C-15). |

## Лабораториски вежби од доставените материјали

Патеките се релативни во однос на родителот на `materijali/`; содржината е заштитена со `docs/materials-sha256-baseline.txt` (`npm run materials:verify`).

| ID | Документ (страници) | Вежба во апликацијата | Состојба | Конфликти / одлуки |
|---|---|---|---|---|
| SRC-E1-LV1 | `materijali/Лабораториски вежби-20261206/Упатства за вежбите (елаборати)/LV1-E1(+LKDA)-Lab instrumentacija.pdf` (стр. 1–3) — Лабораториска електронска инструментација | `e1-lv1` | проверено | C-07, C-20, C-21 |
| SRC-E1-LV2 | `materijali/Лабораториски вежби-20261206/Упатства за вежбите (елаборати)/LV2-E1-Primena na OZ.pdf` (стр. 1–5) — Примена на операциски засилувач | `e1-lv2` | проверено | C-07, C-22 |
| SRC-E1-LV3 | `materijali/Лабораториски вежби-20261206/Упатства за вежбите (елаборати)/LV3-E1-Staticki k-ki na diodi.pdf` (стр. 1–4) — Статички карактеристики на диоди | `e1-lv3` | проверено | C-07, C-23 |
| SRC-E1-LV4 | `materijali/Лабораториски вежби-20261206/Упатства за вежбите (елаборати)/LV4-E1-Ogranicuvaci.pdf` (стр. 1–3) — Ограничувачи | `e1-lv4` | проверено | C-07 |
| SRC-E1-LV5 | `materijali/Лабораториски вежби-20261206/Упатства за вежбите (елаборати)/LV5-E1-Nasocuvaci.pdf` (стр. 1–2) — Насочувачи | `e1-lv5` | проверено | C-07, C-08, C-24 |
| SRC-E1-LV6 | `materijali/Лабораториски вежби-20261206/Упатства за вежбите (елаборати)/LV6-E1-Staticki k-ki na tranzistor.pdf` (стр. 1–2) — Статички карактеристики на транзистор | `e1-lv6` | проверено | C-04, C-07, C-25 |
| SRC-E1-LV7 | `materijali/Лабораториски вежби-20261206/Упатства за вежбите (елаборати)/LV7-E1-Zasiluvac so tranzistor.pdf` (стр. 1–2) — Засилувач со транзистор | `e1-lv7` | проверено | C-07, C-22, C-25 |
| SRC-LD-1 | `materijali/Лабораториски вежби-практикум-20261206/LD2026_LabVezba_br1.pdf` (стр. 1–4) — Основни логички порти, Булови изрази | `ld-1` | проверено | C-01, C-02, C-12, C-13, C-19 |
| SRC-LD-2 | `materijali/Лабораториски вежби-практикум-20261206/LD2025_LabVezba_br2.pdf` (стр. 1–7) — Компаратор и собирач | `ld-2` | проверено | C-03, C-11, C-12, C-18 |
| SRC-LD-3 | `materijali/Лабораториски вежби-практикум-20261206/LD2026_LabVezba_br3.pdf` (стр. 1–9) — Мултиплексери и демултиплексери | `ld-3` | проверено | C-12, C-14, C-19 |
| SRC-LD-4 | `materijali/Лабораториски вежби-практикум-20261206/LD2026_LabVezba_br4.pdf` (стр. 1–5) — 7-сегментен дисплеј, бројач | `ld-4` | проверено | C-05, C-10, C-12, C-17, C-19 |
| SRC-LD-5 | `materijali/Лабораториски вежби-практикум-20261206/LD2026_LabVezba_br5.pdf` (стр. 1–5) — D и JK флип-флопови | `ld-5` | проверено | C-02, C-06, C-12, C-16 |
| SRC-LD-6 | `materijali/Лабораториски вежби-практикум-20261206/LD2026_LabVezba_br6.pdf` (стр. 1–3) — Поместувачки регистри (74LS164) и CD4017 | `ld-6` | проверено |  |
| SRC-LD-7 | `materijali/Лабораториски вежби-практикум-20261206/LD2026_LabVezba_br7.pdf` (стр. 1–3) — Управување на LED матрица 3×3 со два CD4017 | `ld-7` | проверено |  |

## Вежби

### OET

#### `oet-divider` OET-O1 — Делител на напон без и со товар

- **Состојба:** проверено · оригинална лекција — ОЕТ нема доставени упатства; лекција според јавната програма.
- **Извори:** original: FEIT Virtual Lab — original lesson; syllabus: FEIT_Virtual_Lab_Master_Prompt.md §3.3
- **Работен простор / плоча:** 2D уредник · **инструменти:** — · **анализи:** op
- **Делови — генерички:** vdc, resistor · **точни профили:** —
- **Постапка:** 5 чекори (info, connect, measure), 3 цели, 7 прашања, 0 табели (0 редови), ~45 мин
- **Проверки:** all: 4, series: 2, connected: 4, measure: 3, answer: 7
- **Очекувани излези и толеранции** (3 мерни проверки): $\mathrm{meter} \pm 0.2\,\%$; $\mathrm{meter} \pm 0$
- **Објаснувања / насоки:** 2/5 чекори со објаснување, 0 со насоки; секоја проверка дава Што / Зошто / Следно
- **Докази:** `unit/lessons.test.ts` › oet-divider: "Покажи ми" completes every step from a clean session; `e2e/j11-library.spec.ts` › J11 — oet-divider; `e2e/j10-robustness.spec.ts` › J10g — production build

### OEK

#### `oek-rc` OEK-O1 — RC коло: преоден процес и фазори

- **Состојба:** проверено · оригинална лекција — ОЕК нема доставени упатства; лекција според јавната програма.
- **Извори:** original: FEIT Virtual Lab — original lesson; syllabus: FEIT_Virtual_Lab_Master_Prompt.md §3.3
- **Работен простор / плоча:** 2D уредник · **инструменти:** — · **анализи:** tran, phasor
- **Делови — генерички:** vsrc, resistor, capacitor · **точни профили:** —
- **Постапка:** 4 чекори (info, connect, observe), 3 цели, 6 прашања, 0 табели (0 редови), ~45 мин
- **Проверки:** all: 7, connected: 9, any: 2, measure: 4, answer: 6
- **Очекувани излези и толеранции** (4 мерни проверки): $\mathrm{rise} \pm 4\,\%$; $\mathrm{rise} \pm 0\,\mathrm{s}$; $\mathrm{Vmax} \in [4.95, 5.01]\,\mathrm{V}$; $\mathrm{gain} \pm 1\,\%$; $\mathrm{gain} \pm 0$; $\mathrm{phase} \pm 1^\circ$
- **Објаснувања / насоки:** 1/4 чекори со објаснување, 0 со насоки; секоја проверка дава Што / Зошто / Следно
- **Докази:** `unit/lessons.test.ts` › oek-rc: "Покажи ми" completes every step from a clean session; `e2e/j11-library.spec.ts` › J11 — oek-rc; `e2e/j03-rc-phasor-ac.spec.ts` › J3 — RC phasors, transient lag and Bode plot

### LD

#### `ld-1` ЛВ 1 — Булови изрази со основни логички порти (7400, CD4071, CD4069)

- **Состојба:** проверено · извор `SRC-LD-1`
- **Извори:** lab-sheet: materijali/Лабораториски вежби-практикум-20261206/LD2026_LabVezba_br1.pdf (p. 1–4); manual: NI ELVIS II Series User Manual 374629C-01 (June 2011) (Table 2-2, p. 2-9…2-16); datasheet: TI CD4071B (quad 2-input OR)
- **Работен простор / плоча:** клупа, ni-elvis-2plus · **инструменти:** vps, dmm, fgen, scope, dio · **анализи:** bench
- **Делови — генерички:** resistor, led · **точни профили:** ic.74LS00, ic.CD4071B, ic.CD4069UB, led LED_RED
- **Постапка:** 22 чекори (info, set, place, connect, power, measure, answer, observe), 4 цели, 9 прашања, 3 табели (12 редови), ~90 мин
- **Проверки:** all: 14, any: 12, connected: 50, setting: 10, part: 1, power: 1, record: 3, series: 2, answer: 9, measure: 4, logic-table: 1
- **Очекувани излези и толеранции** (4 мерни проверки): $\mathrm{Vmax} \in [4.6, 5.2]\,\mathrm{V}$; $\mathrm{Vmin} \in [-0.2, 0.3]\,\mathrm{V}$; $\mathrm{gain} \in [-\infty, -0.4]$; $\mathrm{Vpp} \in [2.5, \infty]\,\mathrm{V}$
- **Објаснувања / насоки:** 11/22 чекори со објаснување, 2 со насоки; секоја проверка дава Што / Зошто / Следно
- **Докази:** `unit/lessons.test.ts` › ld-1: "Покажи ми" completes every step from a clean session; `e2e/j11-library.spec.ts` › J11 — ld-1; `e2e/j04-ld-bench.spec.ts` › J4 — LD-1 completed on the NI ELVIS II+ board; `e2e/j05-ld-faults.spec.ts` › J5 — missing rail connection and wrong pin are diagnosed; `unit/lessons.test.ts` › LD-1 checks find faults and accept alternatives

#### `ld-2` ЛВ 2 — Магнитуден компаратор (CD4063) и потполн собирач (74HC283)

- **Состојба:** проверено · извор `SRC-LD-2`
- **Извори:** lab-sheet: materijali/Лабораториски вежби-практикум-20261206/LD2025_LabVezba_br2.pdf (p. 1–7); datasheet: TI CD4063B CMOS 4-bit magnitude comparator (SCHS050); manual: NI ELVIS II Series User Manual 374629C-01 (June 2011) (Table 2-2, p. 2-9…2-16)
- **Работен простор / плоча:** клупа, ni-elvis-2plus · **инструменти:** vps, dmm · **анализи:** bench
- **Делови — генерички:** resistor $\times 8$ · **точни профили:** dipswitch8, ic.CD4063B, ic.74HC283
- **Постапка:** 17 чекори (info, set, place, connect, power, answer, measure), 3 цели, 5 прашања, 2 табели (10 редови), ~90 мин
- **Проверки:** all: 59, any: 87, connected: 425, setting: 2, part: 1, series: 48, power: 1, answer: 5, not: 16, not-connected: 16, record: 2
- **Објаснувања / насоки:** 5/17 чекори со објаснување, 2 со насоки; секоја проверка дава Што / Зошто / Следно
- **Докази:** `unit/lessons.test.ts` › ld-2: "Покажи ми" completes every step from a clean session; `e2e/j11-library.spec.ts` › J11 — ld-2

#### `ld-3` ЛВ 3 — Мултиплексери (74HCT153) и демултиплексери (74LS139)

- **Состојба:** проверено · извор `SRC-LD-3`
- **Извори:** lab-sheet: materijali/Лабораториски вежби-практикум-20261206/LD2026_LabVezba_br3.pdf (p. 1–9); datasheet: TI SN74HC153 / NXP 74HCT153 dual 4-input multiplexer; datasheet: TI SN74LS139A dual 2-to-4 decoder/demultiplexer; manual: NI ELVIS II Series User Manual 374629C-01 (June 2011) (Table 2-2, p. 2-9…2-16)
- **Работен простор / плоча:** клупа, ni-elvis-2plus · **инструменти:** vps, fgen, dio · **анализи:** bench
- **Делови — генерички:** — · **точни профили:** ic.74HC153, ic.74LS139, ic.CD4069UB, ic.CD4001B
- **Постапка:** 19 чекори (info, set, place, connect, power, observe, answer, measure), 3 цели, 10 прашања, 0 табели (0 редови), ~120 мин
- **Проверки:** all: 21, any: 14, connected: 68, setting: 7, power: 1, measure: 16, answer: 10, logic-table: 2
- **Очекувани излези и толеранции** (16 мерни проверки): $\mathrm{Vpp} \in [1.5, \infty]\,\mathrm{V}$; $\mathrm{Vmin} \in [1.5, \infty]\,\mathrm{V}$; $\mathrm{Vmax} \in [-\infty, 1]\,\mathrm{V}$
- **Објаснувања / насоки:** 6/19 чекори со објаснување, 1 со насоки; секоја проверка дава Што / Зошто / Следно
- **Докази:** `unit/lessons.test.ts` › ld-3: "Покажи ми" completes every step from a clean session; `e2e/j11-library.spec.ts` › J11 — ld-3

#### `ld-4` ЛВ 4 — Управување 7-сегментен дисплеј (CD4511, 74LS193)

- **Состојба:** проверено · извор `SRC-LD-4`
- **Извори:** lab-sheet: materijali/Лабораториски вежби-практикум-20261206/LD2026_LabVezba_br4.pdf (p. 1–5); datasheet: TI CD4511B BCD-to-7-segment latch/decoder/driver (SCHS073); datasheet: TI SN74LS193 synchronous 4-bit up/down binary counter (SDLS074); datasheet: Kingbright SC56-11EWA 14.2 mm common-cathode display; manual: NI ELVIS II Series User Manual 374629C-01 (June 2011) (Table 2-2, p. 2-9…2-16)
- **Работен простор / плоча:** клупа, ni-elvis-2plus · **инструменти:** vps, fgen, dio · **анализи:** bench
- **Делови — генерички:** display.7seg, resistor $\times 8$ · **точни профили:** ic.CD4511B, ic.74LS193, ic.74LS08
- **Постапка:** 16 чекори (info, set, place, power, connect, measure, answer, observe), 3 цели, 5 прашања, 1 табели (10 редови), ~120 мин
- **Проверки:** all: 19, any: 14, connected: 59, setting: 7, part: 1, power: 1, series: 21, answer: 5, record: 1, sequence: 4
- **Објаснувања / насоки:** 7/16 чекори со објаснување, 2 со насоки; секоја проверка дава Што / Зошто / Следно
- **Докази:** `unit/lessons.test.ts` › ld-4: "Покажи ми" completes every step from a clean session; `e2e/j11-library.spec.ts` › J11 — ld-4

#### `ld-5` ЛВ 5 — D флип-флоп (CD4013) и JK флип-флоп (CD4027)

- **Состојба:** проверено · извор `SRC-LD-5`
- **Извори:** lab-sheet: materijali/Лабораториски вежби-практикум-20261206/LD2026_LabVezba_br5.pdf (p. 1–5); datasheet: TI CD4013B dual D flip-flop (SCHS023); datasheet: TI CD4027B dual J-K master-slave flip-flop (SCHS030); manual: NI ELVIS II Series User Manual 374629C-01 (June 2011) (Table 2-2, p. 2-9…2-16)
- **Работен простор / плоча:** клупа, ni-elvis-2plus · **инструменти:** vps, fgen, scope · **анализи:** bench
- **Делови — генерички:** — · **точни профили:** ic.CD4013B, ic.CD4069UB, ic.CD4027B
- **Постапка:** 15 чекори (info, set, place, connect, power, observe, measure), 3 цели, 8 прашања, 1 табели (3 редови), ~120 мин
- **Проверки:** all: 24, any: 25, connected: 116, setting: 27, series: 8, power: 1, sequence: 4, answer: 8, record: 1, measure: 3
- **Очекувани излези и толеранции** (3 мерни проверки): $\mathrm{freq} \pm 5\,\%$
- **Објаснувања / насоки:** 5/15 чекори со објаснување, 1 со насоки; секоја проверка дава Што / Зошто / Следно
- **Докази:** `unit/lessons.test.ts` › ld-5: "Покажи ми" completes every step from a clean session; `e2e/j11-library.spec.ts` › J11 — ld-5

#### `ld-6` ЛВ 6 — Поместувачки регистри (74HC164 / 74LS164) и CD4017

- **Состојба:** проверено · извор `SRC-LD-6`
- **Извори:** lab-sheet: materijali/Лабораториски вежби-практикум-20261206/LD2026_LabVezba_br6.pdf (p. 1–3); datasheet: TI SN74HC164 8-bit parallel-out serial shift register (SCLS115); datasheet: TI CD4071B quad 2-input OR gate (SCHS056); datasheet: TI CD4017B decade counter/divider with 10 decoded outputs (SCHS027); manual: NI ELVIS II Series User Manual 374629C-01 (June 2011) (Table 2-2, p. 2-9…2-16)
- **Работен простор / плоча:** клупа, ni-elvis-2plus · **инструменти:** vps, fgen, dio · **анализи:** bench
- **Делови — генерички:** — · **точни профили:** ic.74HC164, ic.CD4071B, ic.CD4017B
- **Постапка:** 14 чекори (info, observe, set, place, connect, power), 3 цели, 6 прашања, 0 табели (0 редови), ~120 мин
- **Проверки:** answer: 6, all: 33, any: 9, connected: 50, setting: 52, power: 1, sequence: 5
- **Објаснувања / насоки:** 5/14 чекори со објаснување, 0 со насоки; секоја проверка дава Што / Зошто / Следно
- **Докази:** `unit/lessons.test.ts` › ld-6: "Покажи ми" completes every step from a clean session; `e2e/j11-library.spec.ts` › J11 — ld-6

#### `ld-7` ЛВ 7 — Управување на LED матрица со бројачи (CD4017)

- **Состојба:** проверено · извор `SRC-LD-7`
- **Извори:** lab-sheet: materijali/Лабораториски вежби-практикум-20261206/LD2026_LabVezba_br7.pdf (p. 1–3); datasheet: TI CD4017B decade counter/divider with 10 decoded outputs (SCHS027); manual: NI ELVIS II Series User Manual 374629C-01 (June 2011) (Table 2-2, p. 2-9…2-16)
- **Работен простор / плоча:** клупа, ni-elvis-2plus · **инструменти:** vps, fgen, scope · **анализи:** bench
- **Делови — генерички:** resistor $\times 3$, resistor $\times 3$ · **точни профили:** ic.CD4017B $\times 2$, led LED_RED $\times 9$, npn BC109C $\times 3$
- **Постапка:** 16 чекори (answer, set, place, connect, power, observe, compare, measure), 5 цели, 12 прашања, 0 табели (0 редови), ~120 мин
- **Проверки:** all: 24, answer: 12, any: 8, connected: 54, setting: 17, not-connected: 24, series: 6, power: 1, sequence: 2, measure: 2
- **Очекувани излези и толеранции** (2 мерни проверки): $\mathrm{freq} \pm 5\,\%$
- **Објаснувања / насоки:** 13/16 чекори со објаснување, 1 со насоки; секоја проверка дава Што / Зошто / Следно
- **Докази:** `unit/lessons.test.ts` › ld-7: "Покажи ми" completes every step from a clean session; `e2e/j11-library.spec.ts` › J11 — ld-7; `e2e/j21-ld7.spec.ts` › J21 — solved LD-7: pinned after LD-6, every step performed with “Покажи ми”, timing diagram matches; `unit/ld7.test.ts` › the simulated circuit lights D11-D21-D31-D12-D22-D32-D13-D23-D33, one at a time

### MEP

#### `mep-loading` MEP-O1 — Оптоварување од волтметар и мерна несигурност

- **Состојба:** проверено · оригинална лекција — МЕП нема доставени упатства; лекција според јавната програма.
- **Извори:** original: FEIT Virtual Lab — original lesson; syllabus: FEIT_Virtual_Lab_Master_Prompt.md §3.3; manual: NI 374629C p. 2-2, 2-13 (DMM input, isolation)
- **Работен простор / плоча:** 2D уредник · **инструменти:** — · **анализи:** op
- **Делови — генерички:** vdc, resistor · **точни профили:** —
- **Постапка:** 5 чекори (info, connect, measure, answer), 3 цели, 6 прашања, 0 табели (0 редови), ~45 мин
- **Проверки:** all: 4, series: 1, connected: 2, param: 2, measure: 2, answer: 6
- **Очекувани излези и толеранции** (2 мерни проверки): $\mathrm{meter} \pm 0.2\,\%$; $\mathrm{meter} \pm 0$
- **Објаснувања / насоки:** 2/5 чекори со објаснување, 0 со насоки; секоја проверка дава Што / Зошто / Следно
- **Докази:** `unit/lessons.test.ts` › mep-loading: "Покажи ми" completes every step from a clean session; `e2e/j11-library.spec.ts` › J11 — mep-loading; `e2e/j06-mep-uncertainty.spec.ts` › J6 — MEP: loaded and ideal DMM readings

### E1

#### `e1-lv1` ЛВ 1 — Лабораториска електронска инструментација

- **Состојба:** проверено · извор `SRC-E1-LV1`
- **Извори:** lab-sheet: materijali/Лабораториски вежби-20261206/Упатства за вежбите (елаборати)/LV1-E1(+LKDA)-Lab instrumentacija.pdf (p. 1–3)
- **Работен простор / плоча:** клупа, breadboard-830 · **инструменти:** ps, fgen, scope, dmm · **анализи:** bench
- **Делови — генерички:** resistor, resistor, resistor · **точни профили:** —
- **Постапка:** 13 чекори (info, measure, observe, connect, answer), 3 цели, 14 прашања, 0 табели (0 редови), ~90 мин
- **Проверки:** all: 28, connected: 29, setting: 24, measure: 11, answer: 14, series: 1, part: 2, any: 7, not-connected: 2
- **Очекувани излези и толеранции** (11 мерни проверки): $\mathrm{meter} \pm 0.5\,\%$; $\mathrm{meter} \pm 0$; $\mathrm{Vpp} \pm 2\,\%$; $\mathrm{Vpp} \pm 0\,\mathrm{V}$; $\mathrm{freq} \pm 1\,\%$; $\mathrm{freq} \pm 0\,\mathrm{Hz}$; $\mathrm{Vmin} \pm 0.1\,\mathrm{V}$; $\mathrm{Vmax} \pm 0.1\,\mathrm{V}$; $\mathrm{freq} \pm 2\,\%$; $\mathrm{meter} \pm 1\,\%$
- **Објаснувања / насоки:** 2/13 чекори со објаснување, 1 со насоки; секоја проверка дава Што / Зошто / Следно
- **Докази:** `unit/lessons.test.ts` › e1-lv1: "Покажи ми" completes every step from a clean session; `e2e/j11-library.spec.ts` › J11 — e1-lv1

#### `e1-lv2` ЛВ 2 — Примена на операциски засилувач

- **Состојба:** проверено · извор `SRC-E1-LV2`
- **Извори:** lab-sheet: materijali/Лабораториски вежби-20261206/Упатства за вежбите (елаборати)/LV2-E1-Primena na OZ.pdf (p. 1–5); datasheet: TI μA741 general-purpose op-amp (SLOS094)
- **Работен простор / плоча:** клупа, breadboard-830 · **инструменти:** ps, fgen, scope, dmm · **анализи:** bench
- **Делови — генерички:** resistor $\times 2$, resistor, resistor, pot · **точни профили:** opamp.741dip
- **Постапка:** 7 чекори (info, place, connect, observe, measure), 3 цели, 6 прашања, 0 табели (0 редови), ~90 мин
- **Проверки:** all: 20, connected: 35, setting: 14, any: 6, measure: 4, answer: 6
- **Очекувани излези и толеранции** (4 мерни проверки): $\mathrm{gain} \pm 5\,\%$; $\mathrm{gain} \pm 0$; $\mathrm{meter} \pm 0.06$; $\mathrm{Vavg} \pm 0.2\,\mathrm{V}$; $\mathrm{Vpp} \in [0.36, 0.46]\,\mathrm{V}$
- **Објаснувања / насоки:** 3/7 чекори со објаснување, 1 со насоки; секоја проверка дава Што / Зошто / Следно
- **Докази:** `unit/lessons.test.ts` › e1-lv2: "Покажи ми" completes every step from a clean session; `e2e/j11-library.spec.ts` › J11 — e1-lv2

#### `e1-lv3` ЛВ 3 — Статички карактеристики на полупроводнички диоди

- **Состојба:** проверено · извор `SRC-E1-LV3`
- **Извори:** lab-sheet: materijali/Лабораториски вежби-20261206/Упатства за вежбите (елаборати)/LV3-E1-Staticki k-ki na diodi.pdf (p. 1–4)
- **Работен простор / плоча:** клупа, breadboard-830 · **инструменти:** fgen, scope · **анализи:** bench
- **Делови — генерички:** resistor, resistor · **точни профили:** diode 1N4001, zener ZENER_3V3, led LED_RED
- **Постапка:** 7 чекори (info, connect, observe), 3 цели, 5 прашања, 0 табели (0 редови), ~90 мин
- **Проверки:** all: 21, any: 6, connected: 30, setting: 18, measure: 7, answer: 5
- **Очекувани излези и толеранции** (7 мерни проверки): $\mathrm{Vmax} \in [0.6, 1]\,\mathrm{V}$; $\mathrm{Vmin} \in [-\infty, -9]\,\mathrm{V}$; $\mathrm{Vmax} \in [0.008, 0.036]\,\mathrm{V}$; $\mathrm{Vmin} \in [-3.9, -3]\,\mathrm{V}$; $\mathrm{Vmax} \in [1.5, 2.4]\,\mathrm{V}$; $\mathrm{Vmin} \in [-4.9, -1.5]\,\mathrm{V}$
- **Објаснувања / насоки:** 1/7 чекори со објаснување, 0 со насоки; секоја проверка дава Што / Зошто / Следно
- **Докази:** `unit/lessons.test.ts` › e1-lv3: "Покажи ми" completes every step from a clean session; `e2e/j11-library.spec.ts` › J11 — e1-lv3

#### `e1-lv4` ЛВ 4 — Кола за нелинеарно обликување на сигнали

- **Состојба:** проверено · извор `SRC-E1-LV4`
- **Извори:** lab-sheet: materijali/Лабораториски вежби-20261206/Упатства за вежбите (елаборати)/LV4-E1-Ogranicuvaci.pdf (p. 1–3)
- **Работен простор / плоча:** клупа, breadboard-830 · **инструменти:** fgen, scope · **анализи:** bench
- **Делови — генерички:** resistor · **точни профили:** diode 1N4001, zener ZENER_3V3 $\times 2$
- **Постапка:** 7 чекори (info, connect, observe), 3 цели, 4 прашања, 0 табели (0 редови), ~90 мин
- **Проверки:** all: 12, part: 7, any: 3, connected: 13, not-connected: 6, setting: 16, measure: 6, answer: 4
- **Очекувани излези и толеранции** (6 мерни проверки): $\mathrm{Vmax} \in [-\infty, 1]\,\mathrm{V}$; $\mathrm{Vmin} \in [-\infty, -8]\,\mathrm{V}$; $\mathrm{Vmin} \in [-1, \infty]\,\mathrm{V}$; $\mathrm{Vmax} \in [8, \infty]\,\mathrm{V}$; $\mathrm{Vmax} \in [3.4, 4.6]\,\mathrm{V}$; $\mathrm{Vmin} \in [-4.6, -3.4]\,\mathrm{V}$
- **Објаснувања / насоки:** 1/7 чекори со објаснување, 1 со насоки; секоја проверка дава Што / Зошто / Следно
- **Докази:** `unit/lessons.test.ts` › e1-lv4: "Покажи ми" completes every step from a clean session; `e2e/j11-library.spec.ts` › J11 — e1-lv4

#### `e1-lv5` ЛВ 5 — Насочувачи

- **Состојба:** проверено · извор `SRC-E1-LV5`
- **Извори:** lab-sheet: materijali/Лабораториски вежби-20261206/Упатства за вежбите (елаборати)/LV5-E1-Nasocuvaci.pdf (p. 1–2); lab-sheet: materijali/Лабораториски вежби-20261206/Упатства за вежбите (елаборати)/LV1-E1(+LKDA)-Lab instrumentacija.pdf (p. 2 (notes on instrument grounds))
- **Работен простор / плоча:** клупа, breadboard-830 · **инструменти:** fgen, scope · **анализи:** bench
- **Делови — генерички:** resistor, capacitor.elec · **точни профили:** diode 1N4001 $\times 4$
- **Постапка:** 9 чекори (info, connect, observe), 3 цели, 7 прашања, 0 табели (0 редови), ~90 мин
- **Проверки:** all: 16, connected: 22, any: 2, setting: 20, measure: 10, answer: 7, not-connected: 1
- **Очекувани излези и толеранции** (10 мерни проверки): $\mathrm{Vmax} \in [8.8, 9.8]\,\mathrm{V}$; $\mathrm{Vmin} \in [-0.1, 0.1]\,\mathrm{V}$; $\mathrm{Vavg} \in [2.6, 3.2]\,\mathrm{V}$; $\mathrm{Vavg} \in [8.4, 9.6]\,\mathrm{V}$; $\mathrm{Vpp} \in [0.1, 0.3]\,\mathrm{V}$; $\mathrm{Vmax} \in [7.8, 9.2]\,\mathrm{V}$; $\mathrm{Vmin} \in [-0.15, 0.15]\,\mathrm{V}$; $\mathrm{Vavg} \in [5, 5.9]\,\mathrm{V}$; $\mathrm{Vavg} \in [7.6, 9]\,\mathrm{V}$; $\mathrm{Vpp} \in [0.03, 0.15]\,\mathrm{V}$
- **Објаснувања / насоки:** 1/9 чекори со објаснување, 2 со насоки; секоја проверка дава Што / Зошто / Следно
- **Докази:** `unit/lessons.test.ts` › e1-lv5: "Покажи ми" completes every step from a clean session; `e2e/j11-library.spec.ts` › J11 — e1-lv5

#### `e1-lv6` ЛВ 6 — Статички карактеристики на биполарен транзистор

- **Состојба:** проверено · извор `SRC-E1-LV6`
- **Извори:** lab-sheet: materijali/Лабораториски вежби-20261206/Упатства за вежбите (елаборати)/LV6-E1-Staticki k-ki na tranzistor.pdf (p. 1–2)
- **Работен простор / плоча:** клупа, breadboard-830 · **инструменти:** ps, dmm · **анализи:** bench
- **Делови — генерички:** resistor, resistor, resistor, resistor · **точни профили:** npn BC109C
- **Постапка:** 8 чекори (info, connect, power, measure, answer), 3 цели, 8 прашања, 0 табели (0 редови), ~90 мин
- **Проверки:** all: 15, any: 4, connected: 24, setting: 6, measure: 4, answer: 8
- **Очекувани излези и толеранции** (4 мерни проверки): $\mathrm{meter} \pm 1\,\%$; $\mathrm{meter} \pm 0.002$
- **Објаснувања / насоки:** 1/8 чекори со објаснување, 0 со насоки; секоја проверка дава Што / Зошто / Следно
- **Докази:** `unit/lessons.test.ts` › e1-lv6: "Покажи ми" completes every step from a clean session; `e2e/j11-library.spec.ts` › J11 — e1-lv6

#### `e1-lv7` ЛВ 7 — Засилувач со биполарен транзистор (заеднички емитер)

- **Состојба:** проверено · извор `SRC-E1-LV7`
- **Извори:** lab-sheet: materijali/Лабораториски вежби-20261206/Упатства за вежбите (елаборати)/LV7-E1-Zasiluvac so tranzistor.pdf (p. 1–2)
- **Работен простор / плоча:** клупа, breadboard-830 · **инструменти:** ps, fgen, scope, dmm · **анализи:** bench
- **Делови — генерички:** resistor, resistor, resistor, resistor, capacitor.elec, capacitor.elec · **точни профили:** npn BC109C
- **Постапка:** 4 чекори (info, connect, answer, observe), 3 цели, 10 прашања, 0 табели (0 редови), ~90 мин
- **Проверки:** all: 14, any: 4, connected: 21, not-connected: 2, setting: 8, answer: 10, measure: 1
- **Очекувани излези и толеранции** (1 мерни проверки): $\mathrm{gain} \in [-10.2, -8.4]$
- **Објаснувања / насоки:** 1/4 чекори со објаснување, 0 со насоки; секоја проверка дава Што / Зошто / Следно
- **Докази:** `unit/lessons.test.ts` › e1-lv7: "Покажи ми" completes every step from a clean session; `e2e/j11-library.spec.ts` › J11 — e1-lv7

#### `e1-limiter-zd3r` E1-O1 — Ограничувач: генератор, зенерова диода, обична диода, три отпорници

- **Состојба:** проверено · оригинална лекција — Случајот од белешките на основачот (генератор, зенерова и обична диода, три отпорници) го нема во доставените датотеки (C-09).
- **Извори:** original: FEIT Virtual Lab — original lesson; syllabus: FEIT_Virtual_Lab_Master_Prompt.md §3.3
- **Работен простор / плоча:** 2D уредник · **инструменти:** scope · **анализи:** tran
- **Делови — генерички:** vsrc, resistor · **точни профили:** diode 1N4001, zener ZENER_3V3
- **Постапка:** 5 чекори (info, connect, answer, observe), 3 цели, 6 прашања, 0 табели (0 редови), ~45 мин
- **Проверки:** all: 10, connected: 16, any: 3, answer: 6, measure: 5, param: 2
- **Очекувани излези и толеранции** (5 мерни проверки): $\mathrm{Vmax} \in [3.85, 4.3]\,\mathrm{V}$; $\mathrm{Vmin} \pm 1\,\%$; $\mathrm{Vmin} \pm 0\,\mathrm{V}$; $\mathrm{Vmax} \in [1.9, 2.15]\,\mathrm{V}$; $\mathrm{Vmin} \pm 1.5\,\%$; $\mathrm{Vmax} \pm 1.2\,\%$; $\mathrm{Vmax} \pm 0\,\mathrm{V}$
- **Објаснувања / насоки:** 2/5 чекори со објаснување, 0 со насоки; секоја проверка дава Што / Зошто / Следно
- **Докази:** `unit/lessons.test.ts` › e1-limiter-zd3r: "Покажи ми" completes every step from a clean session; `e2e/j11-library.spec.ts` › J11 — e1-limiter-zd3r; `e2e/j02-zener-limiter.spec.ts` › J2 — Zener limiter

### DIE

#### `die-555` DIE-O1 — Тајмер 555 — астабилен мултивибратор

- **Состојба:** проверено · оригинална лекција — ДИЕ нема доставени упатства; лекција според јавната програма.
- **Извори:** original: FEIT Virtual Lab — original lesson; syllabus: FEIT_Virtual_Lab_Master_Prompt.md §3.3; datasheet: TI NE555 precision timer (SLFS022)
- **Работен простор / плоча:** 2D уредник · **инструменти:** — · **анализи:** tran
- **Делови — генерички:** vdc, resistor, capacitor · **точни профили:** timer555
- **Постапка:** 3 чекори (info, connect, observe), 3 цели, 3 прашања, 0 табели (0 редови), ~45 мин
- **Проверки:** all: 8, connected: 17, any: 3, measure: 4, answer: 3
- **Очекувани излези и толеранции** (4 мерни проверки): $\mathrm{freq} \pm 6\,\%$; $\mathrm{freq} \pm 0\,\mathrm{Hz}$; $\mathrm{duty} \pm 3\,\%$; $\mathrm{Vmax} \in [3.2, 3.5]\,\mathrm{V}$; $\mathrm{Vmin} \in [1.5, 1.8]\,\mathrm{V}$
- **Објаснувања / насоки:** 1/3 чекори со објаснување, 0 со насоки; секоја проверка дава Што / Зошто / Следно
- **Докази:** `unit/lessons.test.ts` › die-555: "Покажи ми" completes every step from a clean session; `e2e/j11-library.spec.ts` › J11 — die-555; `e2e/j07-die-e2.spec.ts` › J7a — DIE: NE555 astable

### E2

#### `e2-opamp-bw` E2-O1 — Фреквенциски одзив на засилувач со операциски засилувач

- **Состојба:** проверено · оригинална лекција — Е2 нема доставени упатства; лекција според јавната програма (C-15).
- **Извори:** original: FEIT Virtual Lab — original lesson; syllabus: FEIT_Virtual_Lab_Master_Prompt.md §3.3; datasheet: TI μA741 (SLOS094): unity-gain bandwidth ≈ 1 MHz
- **Работен простор / плоча:** 2D уредник · **инструменти:** — · **анализи:** phasor
- **Делови — генерички:** rail, vsrc, resistor · **точни профили:** opamp uA741
- **Постапка:** 4 чекори (info, connect, observe), 3 цели, 5 прашања, 0 табели (0 редови), ~45 мин
- **Проверки:** all: 7, connected: 13, any: 2, measure: 3, answer: 5
- **Очекувани излези и толеранции** (3 мерни проверки): $\mathrm{gain} \pm 1\,\%$; $\mathrm{gain} \pm 0$; $\mathrm{gain} \pm 5\,\%$; $\mathrm{phase} \pm 5^\circ$
- **Објаснувања / насоки:** 1/4 чекори со објаснување, 0 со насоки; секоја проверка дава Што / Зошто / Следно
- **Докази:** `unit/lessons.test.ts` › e2-opamp-bw: "Покажи ми" completes every step from a clean session; `e2e/j11-library.spec.ts` › J11 — e2-opamp-bw; `e2e/j07-die-e2.spec.ts` › J7b — E2: non-inverting μA741 stage

## Теми по предмет (водена, слободна работа, објаснување)

### OET

| ID | Тема | Состојба | Водени лекции | Слободна работа | Објаснување | Доказ | Забелешка |
|---|---|---|---|---|---|---|---|
| OET.reference | Напон во однос на референца, разлика на потенцијали, насока на струја, моќност | проверено | `oet-divider` | 2D уредник: маса, волтметар/амперметар, сонди, табела „Мерења“ (напони, струи, моќности). | „Вовед“ (референтен јазол, затворена патека), десен панел „Дијагноза“. | `e2e/j01-2d-editor.spec.ts` › J1 — draw, measure, change, undo and export a 2D circuit; `e2e/j10-robustness.spec.ts` › J10g — production build; `unit/dc.test.ts` (KCL) |  |
| OET.elements | Идеални извори, отпорност, прекинувачи, сериска/паралелна врска, отворено/краток спој, VCC/GND | проверено | `oet-divider`, `e1-lv1` | vdc, idc, vsrc, switch, switch.spdt, rail, ground, resistor, pot. | Дијагноза: јамка од идеални извори (VSOURCE_LOOP), лебдечки јазли, параметар надвор од опсег. | `e2e/j10-robustness.spec.ts` › J10c — a failed simulation is reported at its cause; `unit/diagnose.test.ts` (VSOURCE_LOOP); `unit/bounds.test.ts` (PARAM_RANGE) |  |
| OET.ohm-kirchhoff | Омов закон, KCL, KVL, еквивалентна отпорност, моќност и енергија | проверено | `oet-divider`, `e1-lv1` | DC работна точка и DC пребришување на кое било поврзано коло. | Картичка „Делител на напон“, објаснувања во лекциите. | `unit/dc.test.ts` (KCL); `e2e/j01-2d-editor.spec.ts` › J1 — draw, measure, change, undo and export a 2D circuit |  |
| OET.divider | Делител на напон/струја, неоптоварен и оптоварен | проверено | `oet-divider`, `mep-loading` | Делител со товар во 2D, промена на отпорници и повторна симулација. | Картичка „Делител“; споредба пресметано/симулирано во лекцијата. | `e2e/j10-robustness.spec.ts` › J10g — production build |  |
| OET.thevenin | Тевенен/Нортон, суперпозиција, пренос на максимална моќност | имплементирано | `oet-divider` | Тевенен е дел од лекцијата oet-divider; суперпозиција и максимална моќност само слободно (извори поставени на 0, DC пребришување на товарот). | Картичка „Тевенен“. | `e2e/j10-robustness.spec.ts` › J10g — production build | Суперпозиција и пренос на максимална моќност немаат водена лекција ниту посебен тест. |
| OET.fields | Електростатика, капацитивност, електрично и магнетно поле, флукс | во тек (опишано) | — | — | — | — | Нема алатка за поле или калкулатор за капацитивност/флукс; темата е само во програмата. Не се прикажува како симулирана. |
| OET.novice | Почетни операции: вклучување напојување, избор на референца, мерач, напојено коло наспроти затворена патека | проверено | `ld-1`, `e1-lv1` | Клупа: прекинувачи за напојување, DMM, сонди; 2D: маса и мерачи. | „Вовед“ со прашања; дијагноза NO_BOARD_POWER. | `e2e/j04-ld-bench.spec.ts` › J4 — LD-1 completed on the NI ELVIS II+ board; `e2e/j10-robustness.spec.ts` › J10e — the minimum supported viewport (360 × 640) |  |

### OEK

| ID | Тема | Состојба | Водени лекции | Слободна работа | Објаснување | Доказ | Забелешка |
|---|---|---|---|---|---|---|---|
| OEK.dc-controlled | DC анализа со независни и зависни извори | проверено | — | vcvs, vccs, cccs, ccvs, idc, isrc во 2D уредникот. | — | `unit/dc.test.ts` (vcvs) | Без водена лекција: само слободна работа. |
| OEK.transients | RC, RL, RLC преодни процеси, почетни услови, прекинување | проверено | `oek-rc` | Временска анализа; switch.timed за прекинување во зададен момент. | Картичка „RC скок“. | `e2e/j03-rc-phasor-ac.spec.ts` › J3 — RC phasors, transient lag and Bode plot; `unit/transient.test.ts` (RLC) |  |
| OEK.phasors | Фазори, импеданса/адмитанса, предност и задоцнување | проверено | `oek-rc` | Фазорска анализа со фазорски дијаграм. | Картичка „RC фазори“. | `e2e/j03-rc-phasor-ac.spec.ts` › J3 — RC phasors, transient lag and Bode plot; `unit/ac.test.ts` (phasor) |  |
| OEK.power | Активна, реактивна и привидна моќност, фактор на моќност | имплементирано | — | Ватметар (meter.w) во 2D. | — | `unit/run.test.ts` (meter.w) | Нема водена лекција; реактивна моќност и фактор на моќност немаат посебен приказ ниту тест. |
| OEK.three-phase | Трифазни мрежи (ѕвезда/триаголник, линиски/фазни величини) | во тек (опишано) | — | — | — | — | Нема трифазен извор ни линиски/фазни прикази; нема доставени ОЕК упатства за обемот. |
| OEK.coupled-filters | Спрегнати калеми, трансформатор, резонанција, преносна функција, пасивни филтри | проверено | `oek-rc` | coupled, transformer; AC анализа со Боде дијаграм и $f(-3\,\mathrm{dB})$. | — | `e2e/j03-rc-phasor-ac.spec.ts` › J3 — RC phasors, transient lag and Bode plot; `unit/ac.test.ts` (coupled) | Резонанција и двопорти немаат водена лекција; параметри на двопорт не се прикажуваат. |
| OEK.linked-views | Поврзани шема, временски облик, фазорски дијаграм и Боде | проверено | `oek-rc` | — | — | `e2e/j03-rc-phasor-ac.spec.ts` › J3 — RC phasors, transient lag and Bode plot |  |

### LD

| ID | Тема | Состојба | Водени лекции | Слободна работа | Објаснување | Доказ | Забелешка |
|---|---|---|---|---|---|---|---|
| LD.boolean | Булова алгебра, вистинитосни табели, SOP/POS, Карноови мапи, небитни состојби | проверено | `ld-1`, `ld-2`, `ld-3` | Алатки за логика: израз $\to$ табела, Карноова мапа, минимални покривања. | Картичка „Карноова мапа“. | `unit/boolean.test.ts` (kmap) |  |
| LD.gates-demorgan | Основни порти, Де Морган, „турни го меурчето“, еквивалентност | проверено | `ld-1` | Порти во 2D (gate.*), чипови 74xx/CD40xx на клупа; De Morgan чекори и проверка на еквивалентност. | Картичка „Де Морган“. | `e2e/j04-ld-bench.spec.ts` › J4 — LD-1 completed on the NI ELVIS II+ board; `unit/boolean.test.ts` (bubble) |  |
| LD.combinational | NAND/NOR реализации, мултиплексери, демултиплексери, декодери, кодери, индикатори | проверено | `ld-1`, `ld-3`, `ld-4` | 74HC153, 74LS139, 74LS138, 74LS151, 74LS148, CD4511B, 7-сегментен дисплеј. | — | `unit/chips.test.ts` (74LS139) |  |
| LD.arithmetic | Собирачи и компаратори | проверено | `ld-2` | 74HC283, CD4063B, 74LS85. | Картичка „Потполн собирач“. | `unit/chips.test.ts` (CD4063) |  |
| LD.sequential | Леч кола, флип-флопови, такт, регистри, бројачи | проверено | `ld-4`, `ld-5`, `ld-6`, `ld-7` | ff.d, ff.jk, ff.t, latch.d, latch.sr, CD4013B, CD4027B, 74LS74, 74LS112, 74LS193, 74LS192, 74LS90, 74LS93, 74HC164, CD4017B. | — | `unit/sequential.test.ts` (CD4013) |  |
| LD.rom-pld-fsm | ROM, PLA/PAL/GAL, автомати на состојби (Мур/Мили) | во тек (опишано) | — | — | — | — | Нема модели на ROM/PLD ниту приказ на дијаграм на состојби; доставените ЛД вежби 1–5 не ги опфаќаат. |
| LD.bench-chips | Точни чипови на клупа: VCC/GND, ориентација, пинови, референца | проверено | `ld-1`, `ld-2`, `ld-3`, `ld-4`, `ld-5`, `ld-6`, `ld-7` | NI ELVIS II+ плоча (2D и 3D), DIP пакувања. | Дијагноза: недостасува напојување на чип, погрешен пин. | `e2e/j04-ld-bench.spec.ts` › J4 — LD-1 completed on the NI ELVIS II+ board; `e2e/j05-ld-faults.spec.ts` › J5 — missing rail connection and wrong pin are diagnosed; `e2e/j09-bench-reopen.spec.ts` › J9 — reopen a saved 3D bench |  |

### MEP

| ID | Тема | Состојба | Водени лекции | Слободна работа | Објаснување | Доказ | Забелешка |
|---|---|---|---|---|---|---|---|
| MEP.meters | Волтметар, амперметар, омметар, DMM: вметнување, оптоварување, опсег | проверено | `mep-loading`, `e1-lv1`, `e1-lv6` | meter.v, meter.a, DMM на клупа (влез $10\,\mathrm{M\Omega}$, опсези). | — | `e2e/j06-mep-uncertainty.spec.ts` › J6 — MEP: loaded and ideal DMM readings; `e2e/j09-bench-reopen.spec.ts` › J9 — reopen a saved 3D bench |  |
| MEP.scope | Осцилоскоп: канали, XY, маса на инструментите | проверено | `e1-lv1`, `e1-lv3`, `e1-lv4`, `e1-lv5`, `ld-1`, `ld-5` | — | — | `e2e/j04-ld-bench.spec.ts` › J4 — LD-1 completed on the NI ELVIS II+ board |  |
| MEP.uncertainty | Мерна несигурност тип А и Б, комбинирана и проширена, заокружување | проверено | `mep-loading` | Алатка „Мерна несигурност“. | Картичка „Несигурност“. | `e2e/j06-mep-uncertainty.spec.ts` › J6 — MEP: loaded and ideal DMM readings |  |
| MEP.repeated | Повторени мерења со документиран модел на грешка и детерминистичко семе | во тек (опишано) | — | — | — | — | Отчитувањата за тип А ги внесува студентот; нема генератор на расфрлани отчитувања со семе. |
| MEP.wattmeter-bridges | Ватметар и мостови | имплементирано | — | meter.w; Витстонов мост може да се состави од отпорници (DC). | — | `unit/run.test.ts` (meter.w) | Нема водена лекција; AC мостови не се проверени. |
| MEP.least-squares | Метод на најмали квадрати, мерни трансформатори, класа на точност | во тек (опишано) | — | — | — | — | Не е имплементирано; нема доставени МЕП упатства што ги бараат. |

### E1

| ID | Тема | Состојба | Водени лекции | Слободна работа | Објаснување | Доказ | Забелешка |
|---|---|---|---|---|---|---|---|
| E1.models | Идеален, делумно линеарен и документиран модел на елемент (видлив избор) | проверено | `e1-limiter-zd3r` | Модел на диода во инспекторот. | — | `e2e/j02-zener-limiter.spec.ts` › J2 — Zener limiter; `unit/transient.test.ts` (Shockley-model Zener) |  |
| E1.diodes | Диоди, LED, зенерови диоди: поларизација, пробив | проверено | `e1-lv3` | diode, zener, led во 2D и на клупа. | — | `unit/transient.test.ts` (Diode and Zener limiter) |  |
| E1.limiters | Ограничувачи, вклучително генератор + зенерова + обична диода + три отпорници | проверено | `e1-lv4`, `e1-limiter-zd3r` | — | Картичка „Ограничувач“; прагови изведени за изградената топологија. | `e2e/j02-zener-limiter.spec.ts` › J2 — Zener limiter |  |
| E1.rectifiers | Полубранов, полнобранов и мостен насочувач, кондензаторски филтер, бранување | проверено | `e1-lv5` | Клупа и 2D; временска анализа. | Картичка „Бранување“. | `unit/transient.test.ts` (full-wave bridge) | Сечење и фиксирање на ниво (clamping) и множители само слободно. |
| E1.transistors | BJT и MOSFET: области на работа, поларизација, засилувач, прекинувач | проверено | `e1-lv6`, `e1-lv7` | npn, pnp, nmos, pmos во 2D. | Картички „Поларизација на BJT“, „Засилување ЗЕ“. | `unit/devices.test.ts` (nmos) | MOSFET нема водена лекција (само слободно). |
| E1.opamps | Операциски засилувач: инвертирачки, неинвертирачки, следач, собирач, интегратор | проверено | `e1-lv2`, `e2-opamp-bw` | opamp.ideal, opamp (μA741), opamp.741dip на клупа. | Картички „Инвертирачки“, „Собирач“, „Неинвертирачки“. | `e2e/j07-die-e2.spec.ts` › J7b — E2: non-inverting μA741 stage | Следач и интегратор само слободно. |
| E1.instruments | Лабораториски инструменти на класична клупа | проверено | `e1-lv1` | — | — | преку водените лекции |  |

### DIE

| ID | Тема | Состојба | Водени лекции | Слободна работа | Објаснување | Доказ | Забелешка |
|---|---|---|---|---|---|---|---|
| DIE.families | Логички фамилии: TTL/CMOS прагови, излезни степени, отворен колектор, pull-up, три состојби, доцнење | проверено | `ld-1` | 74LS05, gate.ocnot, 74HC125, gate.tribuf; параметри на фамилии. | — | `unit/digital.test.ts` (ocnot); `unit/chips.test.ts` (74HC125) |  |
| DIE.555 | Тајмер 555, мултивибратори | проверено | `die-555` | timer555 (астабилен; моностабилен слободно). | Картичка „555 астабилен“. | `e2e/j07-die-e2.spec.ts` › J7a — DIE: NE555 astable; `unit/sequential.test.ts` (555) |  |
| DIE.comparators | Компаратори и Шмитови кола | имплементирано | — | comparator, comparator.oc, 74HC14, CD40106B. | — | `unit/sequential.test.ts` (74HC14) | Нема водена лекција. |
| DIE.power | Напојувања и конвертори (DC/DC, DC/AC, AC/AC), заштита | во тек (опишано) | — | reg78xx (линеарен регулатор) слободно. | — | — | Прекинувачки конвертори не се моделирани; reg78xx нема тест. |
| DIE.opto | LED, дисплеи и драјвери, оптоелектроника | имплементирано | `ld-4` | led, display.7seg, CD4511B, opto.4n25. | — | преку водените лекции | Фотодиода, фототранзистор, LDR и оптички влакна не се моделирани; opto.4n25 нема тест. |
| DIE.memory-pld | Мемории (ROM…FLASH, SRAM, DRAM) и програмабилна логика | во тек (опишано) | — | — | — | — | Не е имплементирано. |

### E2

| ID | Тема | Состојба | Водени лекции | Слободна работа | Објаснување | Доказ | Забелешка |
|---|---|---|---|---|---|---|---|
| E2.frequency | Фреквенциски одзив на засилувач, повратна врска | проверено | `e2-opamp-bw` | AC анализа, Боде, GBW на μA741. | Картичка „GBW“. | `e2e/j07-die-e2.spec.ts` › J7b — E2: non-inverting μA741 stage |  |
| E2.oscillators | Синусни осцилатори, стабилност | во тек (опишано) | — | Делови постојат (opamp, RC) за слободна работа. | — | — | Стартување на осцилатор не е проверено; нема лекција. |
| E2.pulse | Импулсни кола: Шмитово коло, тајмери, мултивибратори | проверено | `die-555` | — | — | `e2e/j07-die-e2.spec.ts` › J7a — DIE: NE555 astable | Заеднички модел со ДИЕ (555). |
| E2.regulators-shaping | Регулатори, фиксатори, детектори на врв, пилест генератор | имплементирано | — | reg78xx, диоди, кондензатори, опамп во 2D. | — | — | Нема водена лекција ниту посебен тест. |
| E2.gate-circuits | Логички кола на ниво на транзистор (RTL/DTL/TTL/ECL/CMOS), отворен колектор, три состојби | имплементирано | — | npn, nmos, pmos за транзисторски порти; чипови со отворен колектор и три состојби. | — | `unit/devices.test.ts` (nmos) | Нема водена лекција; ECL не е моделиран. |

## Празнини во материјалите

| ID | Предмети | Што недостасува | Каде | Решение |
|---|---|---|---|---|
| G-01 | OET, OEK, MEP, DIE, E2 | Лабораториски упатства на ФЕИТ за овие предмети. | Папката materijali/ содржи само ЛД и Е1 вежби. | Оригинални лекции според јавните програми (sourceBacked: false), означени во апликацијата. |
| G-02 | E1 | Ограничувач со генератор, зенерова, обична диода и три отпорници. | Не е во доставените датотеки (C-09). | Оригинална лекција e1-limiter-zd3r. (C-09) |
| G-03 | E1 | Вредности што листовите ги оставаат празни или двосмислени. | LV1 стр. 1–2, LV2/LV7 стр. 1, LV3 стр. 1–2, LV6 стр. 2. | Документирани избори во conflicts.md. (C-20, C-21, C-22, C-23, C-25) |
| G-04 | LD | Пиновите на 7400, CD4071B, CD4069UB, 74HC283, 74HC(T)153, 74LS139, CD4001B, CD4027B, SC56-11EWA не се споредени со PDF од производителот. | Цртежи во доставените листови. | Стандардни пинови; означени „потврди“ во conflicts.md. |
| G-05 | E2 | Важечка KSIAR програма за Електроника 2. | Единствената јавна страница е КХИЕ, 2018 (C-15). | Посебен дополнителен пакет според таа страница. (C-15) |
| G-06 | E1 | NI ELVIS за Е1: листовите опишуваат класична клупа. | Сите Е1 листови (C-07). | Е1 вежбите се на класична клупа со breadboard-830. (C-07) |

Деталите за секој конфликт и претпоставка: `docs/sources/conflicts.md`; верификувани јавни извори: `docs/sources/SOURCES.md`.
