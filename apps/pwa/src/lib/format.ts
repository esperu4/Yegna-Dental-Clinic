/** Dates and times in the user's calendar and language (PRD §6). All logic lives in @yegna/time. */
import {
  type EtPeriod,
  formatEthiopianDate,
  formatEtTime,
  formatIsoDate,
  formatLocalTime,
  parseIsoDate,
  periodLabel,
  toEthiopian,
  toEtTime,
  utcToLocal,
} from '@yegna/time';
import { calendarPref, locale, t } from '../i18n/index.ts';

export function formatDate(localDate: string): string {
  if (calendarPref.value === 'ethiopian')
    return formatEthiopianDate(toEthiopian(parseIsoDate(localDate)), locale.value);
  return formatIsoDate(parseIsoDate(localDate));
}

export function formatTime(localMinutes: number): string {
  return calendarPref.value === 'ethiopian'
    ? formatEtTime(localMinutes, locale.value)
    : formatLocalTime(localMinutes);
}

/** A date range without repeating the year: "Hidar 28 – Tahsas 3, 2019". */
export function formatDateRange(fromDate: string, toDate: string): string {
  if (calendarPref.value !== 'ethiopian') return `${formatDate(fromDate)} – ${formatDate(toDate)}`;
  const from = toEthiopian(parseIsoDate(fromDate));
  const to = toEthiopian(parseIsoDate(toDate));
  const first = formatEthiopianDate(from, locale.value);
  const start = from.year === to.year ? first.slice(0, -`, ${from.year}`.length) : first;
  return `${start} – ${formatEthiopianDate(to, locale.value)}`;
}

/**
 * An hour mark on the day timeline. In ET the period (morning, afternoon…) is shown only where it
 * changes, so the column reads "3:00 morning, 4:00, 5:00, 6:00 midday…" instead of repeating it.
 */
export function formatHourMark(
  localMinutes: number,
  previousMinutes: number | undefined,
): { time: string; period?: string } {
  if (calendarPref.value !== 'ethiopian') return { time: formatLocalTime(localMinutes) };
  const now = toEtTime(localMinutes);
  const before: EtPeriod | undefined =
    previousMinutes === undefined ? undefined : toEtTime(previousMinutes).period;
  return {
    time: `${now.hour}:${String(now.minute).padStart(2, '0')}`,
    ...(now.period !== before ? { period: periodLabel(now.period, locale.value) } : {}),
  };
}

export function formatInstant(utcMs: number): string {
  const l = utcToLocal(utcMs);
  return `${formatDate(l.date)} · ${formatTime(l.minutes)}`;
}

/** A stored E.164 phone as people write it: +251911234567 → 0911 23 45 67. */
export function formatPhone(e164: string | undefined): string {
  if (!e164) return '';
  const national = `0${e164.slice(4)}`;
  return national.length === 10
    ? `${national.slice(0, 4)} ${national.slice(4, 6)} ${national.slice(6, 8)} ${national.slice(8)}`
    : e164;
}

/** A person's initial for their avatar, skipping a title: "Dr. Selam" → "S", "ዶ/ር ሰላም" → "ሰ". */
export function initialOf(name: string | undefined): string {
  const bare = (name ?? '').trim().replace(/^(dr\.?|doctor|ዶ\/ር|ዶክተር)\s+/i, '');
  return (bare || name || '·').trim().charAt(0).toUpperCase();
}

/** A date without the year when it is this year: "Thursday · Tahsas 15" fits one line on a small phone. */
export function formatShortDate(localDate: string, today: string): string {
  const full = formatDate(localDate);
  if (calendarPref.value !== 'ethiopian') return full;
  const { year } = toEthiopian(parseIsoDate(localDate));
  return year === toEthiopian(parseIsoDate(today)).year ? full.replace(`, ${year}`, '') : full;
}

/** A length of time as people say it: 45 → "45 min", 60 → "1 h", 90 → "1 h 30 min". */
export function formatLength(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return t('common.minutes', { n: m });
  return m ? t('common.hm', { h, m }) : t('common.h', { h });
}
