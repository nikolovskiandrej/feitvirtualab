// The dashboard logo is the favicon: same rounded square, colour and waveform path.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { MARK_FILL, MARK_RADIUS, MARK_WAVE } from '../../src/ui/brandMark';
import { HERE } from './handoutPdf';

describe('brand mark', () => {
  it('matches public/favicon.svg', () => {
    const svg = readFileSync(`${HERE}../../public/favicon.svg`, 'utf8');
    expect(svg).toContain(`<path d="${MARK_WAVE}"`);
    expect(svg).toContain(`rx="${MARK_RADIUS}" fill="${MARK_FILL}"`);
  });
});
