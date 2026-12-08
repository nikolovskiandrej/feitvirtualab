import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { runAnalysis } from '../../src/sim/run';
import { analyse } from '../../src/handout/analyze';
import { proposeSpec, setField } from '../../src/handout/spec';
import { buildBlueprint } from '../../src/handout/build';
import { calibrate } from '../../src/handout/calibrate';
import { selfTest } from '../../src/lessons/selftest';
import { E1_DIR, LD_DIR, hasMaterials, readHandout } from './handoutPdf';
const OUT = process.env.HANDOUT_DUMP;
it.runIf(hasMaterials && !!OUT)('peek', async () => {
  for (const f of [`${LD_DIR}/LD2026_LabVezba_br1.pdf`, `${E1_DIR}/LV6-E1-Staticki k-ki na tranzistor.pdf`, `${E1_DIR}/LV7-E1-Zasiluvac so tranzistor.pdf`]) {
    const ex = await readHandout(f);
    const spec = proposeSpec(analyse(ex));
    const b = buildBlueprint(spec, ex.name, 'peek');
    const lines: string[] = [`template ${spec.template}`, `missing ${JSON.stringify(b.missing.map((m) => m.key))}`, `errors ${JSON.stringify(b.errors)}`];
    for (const fl of spec.fields) lines.push(`  F ${fl.key} = ${JSON.stringify(fl.value)} [${fl.status}]${fl.why ? ' — ' + fl.why.mk : ''}`);
    for (const t of spec.tasks) lines.push(`  T ${t.id} ${t.kind}`);
    if (b.blueprint) {
      const t0 = Date.now();
      const c = calibrate(b.blueprint, { sim: (r) => runAnalysis({ reqId: 0, ...r }) });
      lines.push(`calibrated ${Date.now() - t0}ms values ${JSON.stringify(c.values)} problems ${JSON.stringify(c.problems)}`);
      for (const q of c.exercise.questions ?? []) lines.push(`  Q ${q.id} ${q.type} ${JSON.stringify(q.expect ?? q.correct)} demo=${q.demo}`);
      const st = selfTest(c.exercise, { sim: (r) => runAnalysis({ reqId: 0, ...r }) });
      for (const s of st) lines.push(`  S ${s.ok ? 'OK ' : 'BAD'} ${s.id} demo=${s.hasDemo} check=${s.hasCheck} ${s.detail.mk.slice(0, 160)}`);
    }
    writeFileSync(`${OUT}/peek-${f.split('/').pop()}.txt`, lines.join('\n'));
  }
}, 600000);
