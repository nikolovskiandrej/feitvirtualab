// Component library: search, subject filter, groups; click to pick a part (keyboard: Enter), or drag it onto the
// schematic. In bench views the list shows physical packages, Arduino/Pico modules and the wire colours.
import { useMemo, useState } from 'react';
import { COMPONENTS, defaultParams } from '../catalog/components';
import type { Category, ComponentDef } from '../catalog/types';
import { useStore } from './store';
import { t, tr, SUBJECT_TITLES } from '../i18n/i18n';
import { PartSymbol } from './schematic/Symbol';
import { benchPlaceable, WIRE_PALETTE } from './bench/benchEdit';
import { MODULES } from '../bench/boards';
import { Tex } from './Rich';

const CAT: Record<Category, { mk: string; en: string }> = {
  passive: { mk: 'Пасивни елементи', en: 'Passive' },
  sources: { mk: 'Извори и маса', en: 'Sources and ground' },
  semiconductors: { mk: 'Полупроводници', en: 'Semiconductors' },
  'analog-ic': { mk: 'Аналогни интегрални кола', en: 'Analog ICs' },
  logic: { mk: 'Логички елементи', en: 'Logic elements' },
  chips: { mk: 'Дигитални ИК (DIP)', en: 'Digital ICs (DIP)' },
  display: { mk: 'Дисплеи', en: 'Displays' },
  switches: { mk: 'Прекинувачи', en: 'Switches' },
  instruments: { mk: 'Инструменти', en: 'Instruments' },
};
const ORDER: Category[] = ['sources', 'passive', 'semiconductors', 'analog-ic', 'switches', 'logic', 'chips', 'display', 'instruments'];

function Icon({ def }: { def: ComponentDef }) {
  const params = defaultParams(def);
  const g = def.symbol(params);
  const [x0, y0, x1, y1] = g.bbox;
  const pad = 1;
  const w = x1 - x0 + 2 * pad;
  const h = y1 - y0 + 2 * pad;
  return (
    <svg className="libicon" viewBox={`${x0 - pad} ${y0 - pad} ${w} ${h}`} aria-hidden preserveAspectRatio="xMidYMid meet">
      <PartSymbol part={{ id: 'icon', type: def.type, ref: '', x: 0, y: 0, rot: 0, flip: false, params }} />
    </svg>
  );
}

function matches(def: ComponentDef, q: string): boolean {
  if (!q) return true;
  const s = q.toLowerCase();
  return def.title.mk.toLowerCase().includes(s) || def.title.en.toLowerCase().includes(s) || def.type.toLowerCase().includes(s) || def.aliases.some((a) => a.toLowerCase().includes(s));
}

export function Library() {
  const view = useStore((s) => s.view);
  const tool = useStore((s) => s.tool);
  const benchTool = useStore((s) => s.benchTool);
  const locale = useStore((s) => s.locale);
  const project = useStore((s) => s.project);
  const lesson = useStore((s) => s.lesson);
  const [q, setQ] = useState('');
  const [subj, setSubj] = useState<string>('');
  const bench = view !== '2d';
  const list = useMemo(() => COMPONENTS.filter((c) => matches(c, q) && (!subj || c.courses.includes(subj as never)) && (!bench || benchPlaceable(c.type))), [q, subj, bench]);
  const inventory = lesson ? new Map(lesson.ex.inventory.map((i) => [i.type, i])) : null;
  const S = useStore.getState;

  const pick = (def: ComponentDef) => {
    if (bench) {
      const inv = inventory?.get(def.type);
      S().setBenchTool({ kind: 'place', type: def.type, params: inv?.params, holes: [] });
    } else {
      const inv = inventory?.get(def.type);
      S().setTool({ kind: 'place', type: def.type, rot: 0, flip: false, params: inv?.params });
    }
    S().say(`${tr(def.title, locale)}: ${bench ? t('placeHint') : locale === 'mk' ? 'кликнете на површината (R ротира, M огледа)' : 'click on the canvas (R rotates, M mirrors)'}`);
  };

  const active = (type: string) => (bench ? benchTool.kind === 'place' && benchTool.type === type : tool.kind === 'place' && tool.type === type);

  return (
    <nav className="library" aria-label={t('library')}>
      <div className="lib-head">
        <input type="search" placeholder={t('search')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('search')} data-testid="lib-search" />
        <select value={subj} onChange={(e) => setSubj(e.target.value)} aria-label={t('allCourses')}>
          <option value="">{t('allCourses')}</option>
          {Object.entries(SUBJECT_TITLES).map(([k, v]) => (
            <option key={k} value={k}>
              {k} — {tr(v, locale)}
            </option>
          ))}
        </select>
      </div>
      {inventory && inventory.size > 0 ? (
        <section className="lib-group inv">
          <h3>{locale === 'mk' ? 'Делови за оваа вежба' : 'Parts for this lab'}</h3>
          <ul>
            {[...inventory.values()].map((it) => {
              const def = COMPONENTS.find((c) => c.type === it.type);
              if (!def || (bench && !benchPlaceable(def.type))) return null;
              return (
                <li key={`inv${it.type}`}>
                  <button className={`libitem${active(def.type) ? ' on' : ''}`} onClick={() => pick(def)} draggable={!bench} onDragStart={(e) => e.dataTransfer.setData('application/x-feit-part', def.type)} title={tr(it.note, locale) || tr(def.title, locale)} data-testid={`inv-${def.type}`}>
                    <Icon def={def} />
                    <span>
                      {tr(def.title, locale)} <Tex tex={`\\times ${it.qty}`} plain={`×${it.qty}`} />
                      {it.params ? <small> {Object.values(it.params).join(' ')}</small> : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
      {bench && project?.bench ? (
        <section className="lib-group">
          <h3>{t('wire')}</h3>
          <div className="palette" role="group" aria-label={locale === 'mk' ? 'Боја на жица' : 'Wire colour'}>
            {WIRE_PALETTE.map((c) => (
              <button
                key={c}
                className={`swatch${benchTool.kind === 'wire' && benchTool.color === c ? ' on' : ''}`}
                style={{ background: c }}
                aria-label={`${t('wire')} ${c}`}
                onClick={() => S().setBenchTool({ kind: 'wire', color: c })}
              />
            ))}
          </div>
          <p className="muted small">{locale === 'mk' ? 'Боите служат само за прегледност: црвена жица не е извор на напон.' : 'Colours only organise the wiring: a red wire is not a voltage source.'}</p>
          <div className="modules">
              {(['arduino-uno-r3', 'pico'] as const).map((m) => (
                <button key={m} className={`libitem${benchTool.kind === 'module' && benchTool.module === m ? ' on' : ''}`} onClick={() => S().setBenchTool({ kind: 'module', module: m })} data-testid={`lib-module-${m}`}>
                  <span>{tr(MODULES[m].title, locale)}</span>
                </button>
              ))}
          </div>
        </section>
      ) : null}
      {ORDER.map((cat) => {
        const items = list.filter((c) => c.category === cat);
        if (!items.length) return null;
        return (
          <section className="lib-group" key={cat}>
            <h3>{CAT[cat][locale]}</h3>
            <ul>
              {items.map((def) => (
                <li key={def.type}>
                  <button
                    className={`libitem${active(def.type) ? ' on' : ''}`}
                    data-type={def.type}
                    data-testid={`lib-${def.type}`}
                    onClick={() => pick(def)}
                    draggable={!bench}
                    onDragStart={(e) => {
                      e.dataTransfer.setData('application/x-feit-part', def.type);
                      e.dataTransfer.effectAllowed = 'copy';
                    }}
                    title={`${tr(def.title, locale)}${def.description ? ' — ' + tr(def.description, locale) : ''} [${def.fidelity(defaultParams(def))}] ${def.courses.join(' ')}`}
                  >
                    <Icon def={def} />
                    <span>{tr(def.title, locale)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {!list.length ? <p className="muted pad">{locale === 'mk' ? 'Нема компоненти за ова пребарување.' : 'No parts match this search.'}</p> : null}
    </nav>
  );
}
