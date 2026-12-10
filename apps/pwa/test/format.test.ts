import { afterEach, describe, expect, it } from 'vitest';
import { calendarPref, locale } from '../src/i18n/index.ts';
import { formatDate, formatDateRange, formatHourMark } from '../src/lib/format.ts';

afterEach(() => {
  calendarPref.value = 'ethiopian';
  locale.value = 'en';
});

describe('formatDateRange', () => {
  it('ET: names the year once when both ends share it', () => {
    calendarPref.value = 'ethiopian';
    locale.value = 'en';
    // 2026-12-07 is Hidar 28, 2019; 2026-12-12 is Tahsas 3, 2019.
    expect(formatDateRange('2026-12-07', '2026-12-12')).toBe('Hidar 28 – Tahsas 3, 2019');
  });

  it('ET: keeps both years across the Ethiopian new year', () => {
    calendarPref.value = 'ethiopian';
    locale.value = 'en';
    // 2027-09-10 is Pagume 5, 2019; 2027-09-13 is Meskerem 3, 2020.
    expect(formatDateRange('2027-09-10', '2027-09-13')).toMatch(/2019 – .*2020$/);
  });

  it('GC: both full dates', () => {
    calendarPref.value = 'gregorian';
    expect(formatDateRange('2026-12-07', '2026-12-12')).toBe(
      `${formatDate('2026-12-07')} – ${formatDate('2026-12-12')}`,
    );
  });
});

describe('formatHourMark', () => {
  it('ET: shows the period only where it changes', () => {
    calendarPref.value = 'ethiopian';
    locale.value = 'en';
    expect(formatHourMark(9 * 60, undefined)).toEqual({ time: '3:00', period: 'morning' });
    expect(formatHourMark(10 * 60, 9 * 60)).toEqual({ time: '4:00' });
    expect(formatHourMark(12 * 60, 11 * 60)).toEqual({ time: '6:00', period: 'midday' });
  });

  it('GC: the 24-hour time and no period', () => {
    calendarPref.value = 'gregorian';
    expect(formatHourMark(13 * 60, 12 * 60)).toEqual({ time: '13:00' });
  });
});

describe('initialOf', () => {
  it('skips a title', async () => {
    const { initialOf } = await import('../src/lib/format.ts');
    expect(initialOf('Dr. Selam')).toBe('S');
    expect(initialOf('ዶ/ር ሰላም')).toBe('ሰ');
    expect(initialOf('hana')).toBe('H');
    expect(initialOf(undefined)).toBe('·');
  });
});
