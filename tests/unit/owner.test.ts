// The author's solved walkthroughs are pinned only in a browser unlocked with the private key (owner.ts): a wrong
// key leaves the browser locked, the right one (checked against its SHA-256) unlocks it, `off` locks it again. A shared
// link opens the solved lab by its id in any browser.
import { beforeEach, describe, expect, it } from 'vitest';
import { applyKey, isOwner, OWNER_SHA256, sha256hex } from '../../src/ui/owner';
import { findExercise } from '../../src/ui/store';

const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
};

describe('owner unlock', () => {
  beforeEach(() => mem.clear());
  it('hashes with SHA-256', async () => {
    expect(await sha256hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(OWNER_SHA256).toMatch(/^[0-9a-f]{64}$/);
  });
  it('a wrong key stays locked; the right key unlocks; off locks again', async () => {
    expect(await applyKey('wrong')).toBe(false);
    expect(findExercise('ld-6-resena', [])?.id).toBe('ld-6-resena');
    expect(findExercise('ld-6', [])?.id).toBe('ld-6');
    const testHash = await sha256hex('test-key');
    expect(await applyKey('test-key', testHash)).toBe(true);
    expect(isOwner()).toBe(true);
    expect(findExercise('ld-6-resena', [])?.id).toBe('ld-6-resena');
    expect(await applyKey('off')).toBe(false);
    expect(findExercise('ld-6-resena', [])?.id).toBe('ld-6-resena');
  });
});
