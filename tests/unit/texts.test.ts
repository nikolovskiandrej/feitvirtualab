// Small texts of the interface: dates, and the row of a step in the guide's list.
import { describe, expect, it } from 'vitest';
import { dateText } from '../../src/i18n/i18n';
import { stepLead } from '../../src/ui/lessons/LessonPanel';

describe('dateText', () => {
  const d = new Date(2026, 11, 6, 9, 5);
  it('names the month in Macedonian, whatever the browser knows about the language', () => {
    expect(dateText(d.getTime(), 'mk', new Date(2026, 11, 26))).toBe('6 дек. 09:05');
    expect(dateText(d.getTime(), 'en', new Date(2026, 11, 26))).toBe('6 Dec 09:05');
  });
  it('gives the year when it is another one, and a dash for a damaged date', () => {
    expect(dateText(d.getTime(), 'mk', new Date(2027, 0, 1))).toBe('6 дек. 2026 09:05');
    expect(dateText('not a date', 'mk')).toBe('—');
  });
});

describe('stepLead', () => {
  it('ends with the first clause, not inside a number, brackets or a formula', () => {
    expect(stepLead('Поврзете ги анодите по редици: D1, D2 и D3 на R1.')).toBe('Поврзете ги анодите по редици');
    expect(stepLead('Временски дијаграм (стр. 2): бројачот U1 го брои тактот.')).toBe('Временски дијаграм (стр. 2)');
    expect(stepLead('Поставете го изворот на 3.3 V. Потоа измерете.')).toBe('Поставете го изворот на 3.3 V');
    expect(stepLead('Пресметајте го изразот $a, b$ за двете вредности, потоа споредете.')).toBe('Пресметајте го изразот $a, b$ за двете вредности');
  });
  it('a short label is joined with what follows it', () => {
    expect(stepLead('Чекор 1: 74HCT153 — пин 8 на маса, пин 16 на +5 V.')).toBe('Чекор 1: 74HCT153');
    expect(stepLead('Без знаци на крајот')).toBe('Без знаци на крајот');
  });
});
