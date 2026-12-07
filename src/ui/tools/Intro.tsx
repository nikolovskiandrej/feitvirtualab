// Short optional introduction for first-time students: breadboard groups, VCC/GND, part orientation, schematic vs
// layout, and how meters connect. Each card has one small interactive element and one self-check question.
import { useState } from 'react';
import { useStore } from '../store';
import { Rich } from '../Rich';

type Locale = 'mk' | 'en';
const T = (mk: string, en: string) => ({ mk, en });

function MiniBoard({ locale }: { locale: Locale }) {
  const [hot, setHot] = useState<string | null>(null);
  const P = 14;
  const rows = 10;
  const cols = 'abcdefghij';
  const groupOf = (id: string) => {
    if (id.startsWith('rail')) return id.split(':')[0];
    const m = /^([a-j])(\d+)$/.exec(id)!;
    return `${'abcde'.includes(m[1]) ? 'L' : 'R'}${m[2]}`;
  };
  const g = hot ? groupOf(hot) : null;
  const holes: Array<{ id: string; x: number; y: number }> = [];
  for (let r = 1; r <= rows; r++) {
    for (let k = 0; k < 10; k++) holes.push({ id: `${cols[k]}${r}`, x: 70 + (k < 5 ? k : k + 2) * P, y: 20 + (r - 1) * P });
  }
  for (let r = 1; r <= rows; r++) {
    holes.push({ id: `rail+:${r}`, x: 20, y: 20 + (r - 1) * P });
    holes.push({ id: `rail-:${r}`, x: 36, y: 20 + (r - 1) * P });
  }
  return (
    <div className="row wrap">
      <svg width={260} height={170} className="miniboard" role="img" aria-label={locale === 'mk' ? 'Мала прототипна плоча' : 'Small breadboard'}>
        <rect x={4} y={6} width={250} height={150} rx={6} fill="#f7f7f2" stroke="#ccc" />
        <line x1={14} y1={10} x2={14} y2={150} stroke="#d32f2f" />
        <line x1={42} y1={10} x2={42} y2={150} stroke="#1565c0" />
        <rect x={70 + 4.5 * P} y={10} width={P * 2 - 8} height={140} fill="#e4e1d8" />
        {holes.map((h) => (
          <rect key={h.id} x={h.x - 3.5} y={h.y - 3.5} width={7} height={7} className={`mhole${g && groupOf(h.id) === g ? ' on' : ''}${hot === h.id ? ' me' : ''}`} onMouseEnter={() => setHot(h.id)} onClick={() => setHot(h.id)} />
        ))}
        {cols.split('').map((c, k) => (
          <text key={c} x={70 + (k < 5 ? k : k + 2) * P} y={162} textAnchor="middle" fontSize={9}>
            {c}
          </text>
        ))}
      </svg>
      <p className="small" aria-live="polite">
        {hot
          ? hot.startsWith('rail')
            ? locale === 'mk'
              ? `Шина ${hot[4]}: сите отвори во колоната се поврзани (кај некои плочи шината е поделена на половина).`
              : `Rail ${hot[4]}: every hole in the column is connected (on some boards the rail is split in half).`
            : locale === 'mk'
              ? `Отвор ${hot}: поврзан е со ${'abcde'.includes(hot[0]) ? 'a–e' : 'f–j'} во ред ${hot.slice(1)}. Каналот во средината ги одвојува двете страни.`
              : `Hole ${hot}: connected to ${'abcde'.includes(hot[0]) ? 'a–e' : 'f–j'} of row ${hot.slice(1)}. The centre channel separates the two sides.`
          : locale === 'mk'
            ? 'Поминете со глувчето (или допрете) отвор за да ја видите неговата група.'
            : 'Hover (or tap) a hole to see its group.'}
      </p>
    </div>
  );
}

function Dip14({ locale }: { locale: Locale }) {
  const [pin, setPin] = useState<number | null>(null);
  const pins = Array.from({ length: 14 }, (_, i) => i + 1);
  const pos = (n: number) => (n <= 7 ? { x: 30, y: 24 + (n - 1) * 18 } : { x: 130, y: 24 + (14 - n) * 18 });
  return (
    <div className="row wrap">
      <svg width={170} height={160} role="img" aria-label="DIP-14">
        <rect x={40} y={12} width={80} height={136} rx={4} fill="#2a2a2a" />
        <path d="M70 12 A10 10 0 0 0 90 12" fill="#777" />
        <circle cx={52} cy={26} r={3} fill="#bbb" />
        {pins.map((n) => {
          const p = pos(n);
          return (
            <g key={n} onClick={() => setPin(n)} className="dpin" role="button" aria-label={`pin ${n}`}>
              <rect x={p.x - 8} y={p.y - 5} width={16} height={10} fill={pin === n ? '#ffb300' : '#c0c0c0'} />
              <text x={p.x + (n <= 7 ? -14 : 14)} y={p.y + 4} fontSize={9} textAnchor="middle">
                {pin !== null ? n : ''}
              </text>
            </g>
          );
        })}
      </svg>
      <p className="small">{pin ? (locale === 'mk' ? `Пин ${pin}. Гледано одозгора, со засекот горе: пиновите се бројат обратно од стрелките на часовникот, почнувајќи од пин 1 горе лево (точката).` : `Pin ${pin}. Seen from the top with the notch up, pins count anticlockwise from pin 1 at the top left (the dot).`) : locale === 'mk' ? 'Кликнете на пин.' : 'Click a pin.'}</p>
    </div>
  );
}

function SchemVsLayout({ locale }: { locale: Locale }) {
  const [net, setNet] = useState<'a' | 'b' | 'g' | null>(null);
  const c = (n: 'a' | 'b' | 'g') => (net === n ? '#ff6d00' : '#333');
  return (
    <div className="row wrap">
      <svg width={180} height={140} role="img" aria-label={locale === 'mk' ? 'Шема' : 'Schematic'}>
        <text x={4} y={12} fontSize={10}>
          {locale === 'mk' ? 'Шема' : 'Schematic'}
        </text>
        <g onMouseEnter={() => setNet('a')} onClick={() => setNet('a')}>
          <path d="M30 40 V25 H90" stroke={c('a')} strokeWidth={3} fill="none" />
        </g>
        <g onMouseEnter={() => setNet('b')} onClick={() => setNet('b')}>
          <path d="M120 25 H150 V60" stroke={c('b')} strokeWidth={3} fill="none" />
        </g>
        <g onMouseEnter={() => setNet('g')} onClick={() => setNet('g')}>
          <path d="M30 80 V115 H150 V95" stroke={c('g')} strokeWidth={3} fill="none" />
        </g>
        <circle cx={30} cy={60} r={18} fill="none" stroke="#333" strokeWidth={2} />
        <text x={30} y={64} textAnchor="middle" fontSize={11}>
          5V
        </text>
        <rect x={90} y={18} width={30} height={14} fill="#fff" stroke="#333" strokeWidth={2} />
        <text x={105} y={12} textAnchor="middle" fontSize={9}>
          R 220Ω
        </text>
        <path d="M140 60 H160 L150 80 Z" fill="none" stroke="#333" strokeWidth={2} />
        <path d="M140 82 H160" stroke="#333" strokeWidth={2} />
        <path d="M150 82 V95" stroke={c('g')} strokeWidth={3} />
      </svg>
      <svg width={200} height={140} role="img" aria-label={locale === 'mk' ? 'Распоред на плоча' : 'Board layout'}>
        <text x={4} y={12} fontSize={10}>
          {locale === 'mk' ? 'Распоред' : 'Layout'}
        </text>
        <rect x={20} y={20} width={170} height={110} rx={4} fill="#f7f7f2" stroke="#ccc" />
        <line x1={30} y1={25} x2={30} y2={125} stroke="#d32f2f" />
        <line x1={42} y1={25} x2={42} y2={125} stroke="#1565c0" />
        <rect x={60} y={35} width={50} height={8} fill={net === 'a' ? '#ffe0b2' : 'transparent'} />
        <rect x={120} y={35} width={50} height={8} fill={net === 'b' ? '#ffe0b2' : 'transparent'} />
        <rect x={120} y={75} width={50} height={8} fill={net === 'g' ? '#ffe0b2' : 'transparent'} />
        <path d="M30 39 H62" stroke="#d32f2f" strokeWidth={3} onMouseEnter={() => setNet('a')} />
        <rect x={70} y={34} width={40} height={10} rx={4} fill="#d9c3a0" stroke="#555" onMouseEnter={() => setNet('a')} />
        <path d="M110 39 H125" stroke="#888" strokeWidth={2} />
        <circle cx={140} cy={60} r={8} fill="#e53935" onMouseEnter={() => setNet('b')} />
        <path d="M135 39 V55 M145 65 V79" stroke="#888" strokeWidth={2} />
        <path d="M42 79 H125" stroke="#212121" strokeWidth={3} onMouseEnter={() => setNet('g')} />
        <text x={36} y={137} fontSize={8}>
          + −
        </text>
      </svg>
      <p className="small">{locale === 'mk' ? 'Иста електрична врска, два цртежа: шемата покажува кој со кого е поврзан, распоредот — каде физички е секој извод. Поминете со глувчето врз јазол.' : 'One electrical circuit, two drawings: the schematic shows what connects to what, the layout where each lead physically goes. Hover a node.'}</p>
    </div>
  );
}

const CARDS = [
  {
    title: T('Прототипна плоча', 'The breadboard'),
    text: T('Отворите во ист ред (a–e или f–j) се поврзани со метална лента одвнатре. Шините по должината служат за напојување (+) и маса (−).', 'Holes in one row (a–e or f–j) are joined by a metal strip inside. The long rails carry the supply (+) and ground (−).'),
    widget: 'board',
    q: { prompt: T('Дали отворите a5 и f5 се поврзани?', 'Are holes a5 and f5 connected?'), choices: [T('Да', 'Yes'), T('Не, каналот ги одвојува', 'No, the channel separates them')], correct: 1 },
  },
  {
    title: T('VCC и GND', 'VCC and GND'),
    text: T('VCC (на пр. +5 V) е напонот на напојувањето, GND (маса) е заедничката референтна точка од 0 V. Секое коло треба затворена патека: од изворот, низ колото, назад до масата. Бојата на жицата е само за прегледност.', 'VCC (e.g. +5 V) is the supply voltage, GND (ground) the common 0 V reference. Every circuit needs a closed path: from the source, through the circuit, back to ground. Wire colour is only for clarity.'),
    widget: null,
    q: { prompt: T('Дали црвена жица сама по себе носи напон?', 'Does a red wire carry a voltage by itself?'), choices: [T('Да, црвено е секогаш +', 'Yes, red is always +'), T('Не, напонот зависи од тоа каде е поврзана', 'No, the voltage depends on where it connects')], correct: 1 },
  },
  {
    title: T('Делови и ориентација', 'Parts and orientation'),
    text: T('Отпорникот нема поларитет. LED има анода (подолг извод) и катода (K, рамна страна); свети само кога струјата тече од A кон K. Интегралното коло има засек и точка кај пин 1.', 'A resistor has no polarity. An LED has an anode (longer lead) and a cathode (K, flat side); it lights only when current flows from A to K. An IC has a notch and a dot at pin 1.'),
    widget: 'dip',
    q: { prompt: T('На DIP-14 гледан одозгора, кој пин е спроти пин 1?', 'On a DIP-14 seen from the top, which pin is opposite pin 1?'), choices: [T('8', '8'), T('14', '14'), T('7', '7')], correct: 1 },
  },
  {
    title: T('Шема наспроти распоред', 'Schematic versus layout'),
    text: T('Една шема може да се состави на плоча на многу начини. Важно е кои изводи се во ист јазол, а не каде точно е жицата.', 'One schematic can be built on a board in many ways. What matters is which leads share a node, not where exactly the wire runs.'),
    widget: 'schem',
    q: { prompt: T('Две жици на шемата се вкрстуваат без точка. Дали се поврзани?', 'Two schematic wires cross without a dot. Are they connected?'), choices: [T('Да', 'Yes'), T('Не', 'No')], correct: 1 },
  },
  {
    title: T('Мерење', 'Measuring'),
    text: T('Волтметарот се поврзува паралелно на елементот, амперметарот во серија (колото се прекинува и мерачот се вметнува). Отпорност се мери на исклучено коло. Масите на осцилоскопот и генераторот се заеднички.', 'A voltmeter goes across (in parallel with) the element, an ammeter in series (break the circuit and insert the meter). Resistance is measured with the circuit off. Scope and generator grounds are common.'),
    widget: null,
    q: { prompt: T('Како се поврзува амперметар?', 'How is an ammeter connected?'), choices: [T('Паралелно', 'In parallel'), T('Во серија', 'In series')], correct: 1 },
  },
];

export default function Intro() {
  const locale = useStore((s) => s.locale) as Locale;
  const [i, setI] = useState(0);
  const [ans, setAns] = useState<Record<number, number>>({});
  const c = CARDS[i];
  const a = ans[i];
  return (
    <div className="tools-page intro" data-testid="intro">
      <nav className="intro-steps" aria-label={locale === 'mk' ? 'Делови од воведот' : 'Intro parts'}>
        {CARDS.map((x, k) => (
          <button key={k} className={`${k === i ? 'on' : ''}${ans[k] === CARDS[k].q.correct ? ' done' : ''}`} onClick={() => setI(k)} aria-current={k === i ? 'step' : undefined}>
            {k + 1}. <Rich text={x.title[locale]} />
          </button>
        ))}
      </nav>
      <section className="tool-card">
        <h3>
          {i + 1}/{CARDS.length} — <Rich text={c.title[locale]} />
        </h3>
        <p>
          <Rich text={c.text[locale]} />
        </p>
        {c.widget === 'board' ? <MiniBoard locale={locale} /> : c.widget === 'dip' ? <Dip14 locale={locale} /> : c.widget === 'schem' ? <SchemVsLayout locale={locale} /> : null}
        <fieldset className="question">
          <legend>
            <Rich text={c.q.prompt[locale]} />
          </legend>
          {c.q.choices.map((ch, k) => (
            <label key={k}>
              <input type="radio" name={`iq${i}`} checked={a === k} onChange={() => setAns({ ...ans, [i]: k })} /> <Rich text={ch[locale]} />
            </label>
          ))}
          {a !== undefined ? <p className={`verdict ${a === c.q.correct ? 'ok' : 'bad'}`}>{a === c.q.correct ? (locale === 'mk' ? '✓ Точно.' : '✓ Correct.') : locale === 'mk' ? 'Не баш — прочитајте го текстот погоре повторно.' : 'Not quite — reread the text above.'}</p> : null}
        </fieldset>
        <div className="row">
          <button onClick={() => setI(Math.max(0, i - 1))} disabled={i === 0}>
            ← {locale === 'mk' ? 'Претходно' : 'Previous'}
          </button>
          {i < CARDS.length - 1 ? (
            <button className="primary" onClick={() => setI(i + 1)}>
              {locale === 'mk' ? 'Следно' : 'Next'} →
            </button>
          ) : (
            <button className="primary" onClick={() => useStore.getState().go('home')}>
              {locale === 'mk' ? 'Кон вежбите' : 'To the labs'}
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
