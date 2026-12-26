// UI strings. Macedonian is the default locale; English shares the same ids. Student-facing lesson text lives in
// the exercises themselves (Tr objects); this table covers the application chrome.
import type { Tr } from '../catalog/types';

export type Locale = 'mk' | 'en';

const S = {
  app: ['Virtual Lab', 'Virtual Lab'],
  home: ['Почетна', 'Home'],
  courses: ['Курсеви и вежби', 'Courses and labs'],
  start: ['Започни', 'Start'],
  resume: ['Продолжи', 'Resume'],
  restart: ['Почни одново', 'Start over'],
  newSchematic: ['Ново 2D коло', 'New 2D circuit'],
  newBench: ['Нова клупа', 'New bench'],
  openProject: ['Отвори проект', 'Open project'],
  recent: ['Последни проекти', 'Recent projects'],
  noRecent: ['Сè уште нема зачувани проекти.', 'No saved projects yet.'],
  importFile: ['Увези датотека…', 'Import file…'],
  exportFile: ['Извези', 'Export'],
  authoring: ['Автор на вежби', 'Lab authoring'],
  logicTools: ['Логички алатки', 'Logic tools'],
  uncertainty: ['Мерна неодреденост', 'Measurement uncertainty'],
  intro: ['Краток вовед', 'Short introduction'],
  delete: ['Избриши', 'Delete'],
  close: ['Затвори', 'Close'],
  cancel: ['Откажи', 'Cancel'],
  ok: ['Во ред', 'OK'],
  apply: ['Примени', 'Apply'],
  save: ['Зачувај', 'Save'],
  saved: ['Зачувано', 'Saved'],
  saving: ['Се зачувува…', 'Saving…'],
  saveFailed: ['Зачувувањето не успеа', 'Save failed'],
  savedAsCopy: ['Проектот е изменет и во друг таб. Оваа верзија е зачувана како посебна копија.', 'The project was also changed in another tab. This version is saved as a separate copy.'],
  recoveredTitle: ['Вратени се незачуваните промени', 'Unsaved changes were recovered'],
  recoveredBody: [
    'Последните промени не стигнаа да се зачуваат пред страницата да се освежи или затвори. Вратени се од резервната копија во овој прелистувач и сега се зачувани:',
    'The last changes had not been saved when the page was reloaded or closed. They were restored from this browser’s backup copy and are now saved:',
  ],
  recoveredKept: [
    'Дел од незачуваните промени сега не може да се врати (складиштето на прелистувачот не е достапно). Резервната копија е сочувана и ќе се обидеме повторно при следното отворање.',
    'Some unsaved changes cannot be restored now (the browser storage is unavailable). The backup copy is kept and will be tried again at the next start.',
  ],
  recoveredOpen: ['Продолжувате од последните незачувани промени (резервна копија во прелистувачот).', 'Continuing from the last unsaved changes (the browser’s backup copy).'],
  undo: ['Врати', 'Undo'],
  redo: ['Повтори', 'Redo'],
  select: ['Избор', 'Select'],
  wire: ['Жица', 'Wire'],
  label: ['Ознака на јазол', 'Net label'],
  probe: ['Сонда', 'Probe'],
  junction: ['Јазол (точка)', 'Junction'],
  rotate: ['Ротирај', 'Rotate'],
  flip: ['Огледај', 'Mirror'],
  fit: ['Прикажи сè', 'Fit view'],
  zoomIn: ['Зумирај', 'Zoom in'],
  zoomOut: ['Одзумирај', 'Zoom out'],
  run: ['Симулирај', 'Run'],
  running: ['Се пресметува…', 'Running…'],
  loading: ['Се вчитува…', 'Loading…'],
  stop: ['Запри', 'Stop'],
  autoRun: ['Автоматски', 'Auto'],
  analysis: ['Анализа', 'Analysis'],
  'an.op': ['Работна точка (DC)', 'Operating point (DC)'],
  'an.tran': ['Временски одзив', 'Transient'],
  'an.ac': ['Фреквенциски одзив', 'Frequency response'],
  'an.phasor': ['Фазори (синусен режим)', 'Phasors (sinusoidal)'],
  'an.dcsweep': ['DC промена на параметар', 'DC sweep'],
  'an.digital': ['Логичка симулација', 'Logic simulation'],
  'an.bench': ['Мерење на клупата', 'Bench measurement'],
  settings: ['Поставки', 'Settings'],
  library: ['Компоненти', 'Components'],
  search: ['Пребарај…', 'Search…'],
  allCourses: ['Сите предмети', 'All subjects'],
  inspector: ['Својства', 'Properties'],
  guide: ['Водич', 'Guide'],
  results: ['Резултати', 'Results'],
  plots: ['Графици', 'Plots'],
  measurements: ['Мерења', 'Measurements'],
  diagnosis: ['Дијагноза', 'Diagnosis'],
  instruments: ['Инструменти', 'Instruments'],
  nothingSelected: ['Ништо не е избрано. Кликнете на компонента, жица или отвор.', 'Nothing selected. Click a part, wire or hole.'],
  emptyCanvas: ['Празно коло. Повлечете компонента од библиотеката или изберете ја и кликнете на површината.', 'Empty circuit. Drag a part from the library, or pick it and click on the canvas.'],
  view2d: ['Шема (2D)', 'Schematic (2D)'],
  viewBoard: ['Плоча (одозгора)', 'Board (top)'],
  view3d: ['Клупа (3D)', 'Bench (3D)'],
  status: ['Состојба', 'Status'],
  revision: ['ревизија', 'revision'],
  stale: ['застарено', 'stale'],
  noResult: ['Нема резултат', 'No result'],
  nothingToRun: ['Празно коло — нема што да се пресмета. Поставете делови од библиотеката.', 'Empty circuit — nothing to compute. Place parts from the library.'],
  failedSeeDiag: ['причината е во „Дијагноза“', 'the cause is under “Diagnosis”'],
  resultOk: ['Резултат', 'Result'],
  simFailed: ['Симулацијата не успеа', 'Simulation failed'],
  timeout: ['Пресметката трае предолго и е прекината', 'The computation took too long and was stopped'],
  cancelled: ['Прекинато', 'Cancelled'],
  cancelledKept: ['Пресметката е прекината; прикажаниот резултат е од претходна ревизија', 'Stopped; the result shown is from an earlier revision'],
  resultStale: ['Резултатот е од претходна ревизија — симулирај повторно (F5)', 'The result is from an earlier revision — run again (F5)'],
  simCrashed: ['Пресметката прекина неочекувано. Обидете се повторно; ако се повтори, поедноставете го колото.', 'The computation stopped unexpectedly. Try again; if it repeats, simplify the circuit.'],
  openDiag: ['Отвори „Дијагноза“', 'Open “Diagnosis”'],
  modeDemo: ['Покажи ми', 'Show me'],
  modePractice: ['Пробај сам', 'Try it yourself'],
  modeReview: ['Преглед', 'Review'],
  modeFree: ['Слободно составување', 'Free build'],
  check: ['Провери', 'Check'],
  next: ['Следен чекор', 'Next step'],
  prev: ['Претходен', 'Previous'],
  hint: ['Совет', 'Hint'],
  moreHint: ['Уште еден совет', 'Another hint'],
  undoDemo: ['Врати го прикажаното', 'Undo the demonstration'],
  labRestart: ['↺ Од почеток', '↺ Start over'],
  labRestartSure: ['Сигурно? Брише сè', 'Sure? Clears all'],
  labRestarted: ['Вежбата е вратена на почеток: плочата е празна, чекорите се од 1.', 'The lab is back at the start: the board is reset and the steps begin at 1.'],
  recordRow: ['Запиши ред', 'Record row'],
  what: ['Што се случува?', 'What is happening?'],
  why: ['Зошто?', 'Why?'],
  nextAction: ['Што следно?', 'What next?'],
  stepDone: ['Чекорот е завршен', 'Step complete'],
  stepFailed: ['Уште не е исполнето', 'Not met yet'],
  labDone: ['Вежбата е завршена', 'Lab complete'],
  sources: ['Извори', 'Sources'],
  original: ['Оригинална вежба (не е од доставените материјали)', 'Original lab (not from the supplied materials)'],
  sourceBacked: ['Според лабораториски лист', 'From a lab sheet'],
  parts: ['Делови', 'Parts'],
  objectives: ['Цели', 'Objectives'],
  answer: ['Одговор', 'Answer'],
  yourAnswer: ['Вашиот одговор', 'Your answer'],
  correct: ['Точно', 'Correct'],
  power: ['Напојување', 'Power'],
  workstation: ['Работна станица', 'Workstation'],
  boardPower: ['Напојување на плочата', 'Board power'],
  on: ['Вклучено', 'On'],
  off: ['Исклучено', 'Off'],
  measure: ['Измери', 'Measure'],
  reading: ['Читање', 'Reading'],
  reference: ['Референца', 'Reference'],
  certain: ['сигурно', 'certain'],
  numeric: ['нумерички резултат', 'numerical result'],
  possible: ['можно објаснување', 'possible explanation'],
  noFindings: ['Нема пронајдени проблеми за тековниот резултат.', 'No issues found for the current result.'],
  language: ['Јазик', 'Language'],
  reducedMotion: ['Намалено движење', 'Reduced motion'],
  overlays: ['Напони и струи на шемата', 'Voltages and currents on the schematic'],
  connOverlay: ['Покажи поврзани отвори', 'Show connected holes'],
  resetView: ['Почетен поглед', 'Reset view'],
  topView: ['Поглед одозгора', 'Top view'],
  webglMissing: ['3D приказот не е достапен (WebGL). Користете го приказот „Плоча (одозгора)“ — истиот документ и истите мерења.', '3D view unavailable (WebGL). Use the “Board (top)” view — same document, same measurements.'],
  placeHint: ['Кликнете на отворите за изводите по ред:', 'Click the holes for the leads in order:'],
  wireHint: ['Кликнете на почетниот, па на крајниот отвор.', 'Click the start hole, then the end hole.'],
  importErrors: ['Датотеката не може да се увезе:', 'The file cannot be imported:'],
  importWarnings: ['Предупредувања при увоз:', 'Import warnings:'],
  fileContains: ['Датотеката содржи:', 'The file contains:'],
  confirmImport: ['Увези', 'Import'],
  unsupported: ['Не е поддржано', 'Not supported'],
  approx: ['приближна геометрија', 'approximate geometry'],
} as const satisfies Record<string, readonly [string, string]>;

export type StrId = keyof typeof S;

let current: Locale = 'mk';
const listeners = new Set<() => void>();

export function getLocale(): Locale {
  return current;
}
export function setLocale(l: Locale): void {
  current = l;
  if (typeof document !== 'undefined') document.documentElement.lang = l;
  listeners.forEach((f) => f());
}
export function onLocale(f: () => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}

/** chrome string */
export function t(id: StrId, l: Locale = current): string {
  const e = S[id];
  return e ? e[l === 'mk' ? 0 : 1] : id;
}

/** pick a bilingual lesson/catalog string */
export function tr(x: Tr | undefined | null, l: Locale = current): string {
  if (!x) return '';
  return l === 'mk' ? x.mk || x.en : x.en || x.mk;
}

/** decimal comma for Macedonian */
export function num(x: number, digits = 3, l: Locale = current): string {
  if (!Number.isFinite(x)) return '—';
  const s = Number(x.toPrecision(digits)).toString();
  return l === 'mk' ? s.replace('.', ',') : s;
}

export const SUBJECT_TITLES: Record<string, Tr> = {
  OET: { mk: 'Основи на електротехника', en: 'Fundamentals of Electrical Engineering' },
  OEK: { mk: 'Основи на електрични кола', en: 'Fundamentals of Electrical Circuits' },
  E1: { mk: 'Електроника 1', en: 'Electronics 1' },
  MEP: { mk: 'Мерења во електротехниката', en: 'Measurements in Electrical Engineering' },
  LD: { mk: 'Логички дизајн', en: 'Logic Design' },
  DIE: { mk: 'Дигитална и индустриска електроника', en: 'Digital and Industrial Electronics' },
  E2: { mk: 'Електроника 2 (додаток)', en: 'Electronics 2 (add-on)' },
};

const MONTHS = ['јан.', 'фев.', 'мар.', 'апр.', 'мај', 'јуни', 'јули', 'авг.', 'септ.', 'окт.', 'ноем.', 'дек.'];

/** a date and time for reading: „26 дек. 12:42“, with the year when it is not the current one. Written out here because
 *  browsers without Macedonian month names print “M12 26”. */
export function dateText(iso: string | number, locale: Locale, now = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const two = (n: number) => String(n).padStart(2, '0');
  const time = `${two(d.getHours())}:${two(d.getMinutes())}`;
  const month = locale === 'mk' ? MONTHS[d.getMonth()] : d.toLocaleString('en-GB', { month: 'short' });
  return `${d.getDate()} ${month}${d.getFullYear() === now.getFullYear() ? '' : ` ${d.getFullYear()}`} ${time}`;
}
