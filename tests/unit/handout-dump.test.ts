import { writeFileSync, readdirSync } from 'node:fs';
import { it } from 'vitest';
import { pageText } from '../../src/handout/text';
import { analyse } from '../../src/handout/analyze';
import { E1_DIR, LD_DIR, hasMaterials, readHandout } from './handoutPdf';

const OUT = process.env.HANDOUT_DUMP;
it.runIf(hasMaterials && !!OUT)('dump', async () => {
  for (const dir of [LD_DIR, E1_DIR])
    for (const f of (readdirSync(dir) as string[]).filter((x) => x.endsWith('.pdf'))) {
      const ex = await readHandout(`${dir}/${f}`);
      const txt = ex.pages.map((p) => `=== page ${p.n} (${p.lines.length} lines)\n${pageText(p.lines)}`).join('\n');
      writeFileSync(`${OUT}/${f}.txt`, `${txt}\n--- notes ${JSON.stringify(ex.notes)}\n`);
      const a = analyse(ex);
      const brief = (x: { value: unknown; confidence: string; flag?: { mk: string }; src: { page: number }[] }) => ({ v: x.value, c: x.confidence, f: x.flag?.mk, p: x.src.map((s) => s.page) });
      const out = {
        course: brief(a.course), labNo: brief(a.labNo), title: brief(a.title), env: { ...brief(a.env), reasons: a.env.reasons.map((r) => `${r.env}:${r.text}@${r.src.page}`) },
        chips: a.chips.map(brief), values: a.values.map(brief), looseR: a.looseR.map(brief), led: a.hasLed.value,
        fg: a.fg.map(brief), tables: a.tables.map((t) => ({ ...brief(t), v: { ...t.value } })), exprs: a.exprs.map((e) => ({ task: e.value.task, out: e.value.out, text: e.value.text, chips: e.value.chips, p: e.src.map((s) => s.page) })),
        quantities: a.quantities.map(brief), tasks: a.tasks.map((t) => ({ id: t.value.id, prep: t.value.prep, sec: t.value.section, p: t.value.page, figs: t.value.figures, bullets: t.value.bullets.length, text: t.value.text.slice(0, 90) })),
        instruments: a.instruments.map((i) => i.value), labs: a.labs,
      };
      writeFileSync(`${OUT}/${f}.json`, JSON.stringify(out, null, 1));
    }
});
