// §14.2 "App storage and import": save, reload, export, re-import; invalid or newer-version input cannot
// corrupt the saved project.
import 'fake-indexeddb/auto';
import { describe, it, expect } from 'vitest';
import { newProject, exportProject, importProject, migrateProject } from '../../src/storage/project';
import { saveProject, loadProject, listProjects, deleteProject } from '../../src/storage/db';
import { docFrom } from './helpers';
import { runAnalysis, OpRes } from '../../src/sim/run';

const sample = () => {
  const p = newProject('Делител');
  p.doc = docFrom([
    { type: 'vdc', ref: 'V1', params: { V: '10' }, pins: { '+': 'top', '-': '0' } },
    { type: 'resistor', ref: 'R1', params: { R: '1k' }, pins: { '1': 'top', '2': 'mid' } },
    { type: 'resistor', ref: 'R2', params: { R: '1k' }, pins: { '1': 'mid', '2': '0' } },
  ]);
  return p;
};

describe('IndexedDB projects', () => {
  it('save → list → load round-trip, then the loaded project simulates', async () => {
    const p = sample();
    await saveProject(p);
    const list = await listProjects();
    expect(list.some((m) => m.id === p.id && m.title === 'Делител')).toBe(true);
    const q = (await loadProject(p.id))!;
    expect(q.doc.parts.length).toBe(3);
    const r = runAnalysis({ reqId: 1, kind: 'op', doc: q.doc }) as OpRes;
    expect(r.v.mid).toBeCloseTo(5, 9);
    await deleteProject(p.id);
    expect(await loadProject(p.id)).toBeNull();
  });
});

describe('Export / import', () => {
  it('exported file re-imports with a fresh id and a verified checksum', async () => {
    const p = sample();
    const text = await exportProject(p, '0.1.0');
    const r = await importProject(text);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.project.id).not.toBe(p.id);
    expect(r.warnings).toEqual([]);
    expect(r.project.doc.parts.map((x) => x.ref)).toEqual(['V1', 'R1', 'R2']);
  });
  it('a modified file imports with a checksum warning; malformed input is rejected with reasons', async () => {
    const text = await exportProject(sample(), '0.1.0');
    const tampered = text.replace('"10"', '"12"');
    const r = await importProject(tampered);
    expect(r.ok && r.warnings[0]).toMatch(/checksum/);
    expect((await importProject('{not json')).ok).toBe(false);
    const bad = JSON.parse(text);
    bad.project.doc.parts[0].type = 'evil.script';
    const rb = await importProject(JSON.stringify(bad));
    expect(rb.ok).toBe(false);
    if (!rb.ok) expect(rb.errors.join(' ')).toMatch(/unknown component type/);
    const fn = JSON.parse(text);
    fn.project.doc.parts[0].params.V = { toString: 'alert(1)' };
    const rf = await importProject(JSON.stringify(fn));
    expect(rf.ok).toBe(false);
  });
  it('a newer project version is refused (the stored project is untouched)', async () => {
    const p = sample();
    await saveProject(p);
    const raw = JSON.parse(JSON.stringify(p));
    raw.version = 99;
    const m = migrateProject(raw);
    expect(m.ok).toBe(false);
    if (!m.ok) expect(m.errors[0]).toMatch(/newer/);
    expect((await loadProject(p.id))!.version).toBe(1);
  });
});
