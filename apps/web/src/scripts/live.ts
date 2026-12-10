/**
 * The site's one script island (PRD §15: any island ≤ 15 KB gzipped). Every page reads fine
 * without it; it only makes the visit details live:
 * - `[data-live]`: open or closed right now in Addis Ababa, and when that changes;
 * - `[data-now]`: the time on the Ethiopian clock and today's Ethiopian date;
 * - `[data-copy]`: copy a text (the address) and say so.
 */
import { type Weekday, formatEthiopianDate, formatEtTime, toEthiopian, weekdayName } from '@yegna/time';
import { LIVE, type Locale } from '../lib/site';

const locale: Locale = document.documentElement.lang === 'am' ? 'am' : 'en';
const fill = (s: string, values: Record<string, string>) =>
  s.replace(/\{(\w+)\}/g, (_, k) => values[k] ?? '');
const say = (key: keyof typeof LIVE, values: Record<string, string> = {}) => fill(LIVE[key][locale], values);

/** Addis Ababa is UTC+3 all year (no daylight saving). */
function addisNow() {
  const d = new Date(Date.now() + 3 * 3_600_000);
  return {
    date: { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() },
    weekday: d.getUTCDay() as Weekday,
    minutes: d.getUTCHours() * 60 + d.getUTCMinutes(),
  };
}

function duration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const parts = [];
  if (h) parts.push(`${h} ${say('hours')}`);
  if (m || !h) parts.push(`${m} ${say('minutes')}`);
  return parts.join(' ');
}

function status(el: HTMLElement, now: ReturnType<typeof addisNow>) {
  const opens = Number(el.dataset.opens);
  const closes = Number(el.dataset.closes);
  const days = (el.dataset.days ?? '').split(',').map(Number);
  const openToday = days.includes(now.weekday);
  const isOpen = openToday && now.minutes >= opens && now.minutes < closes;
  let detail: string;
  if (isOpen) {
    detail = say('closesAt', { t: formatEtTime(closes, locale), d: duration(closes - now.minutes) });
  } else {
    let ahead = openToday && now.minutes < opens ? 0 : 1;
    while (ahead < 7 && !days.includes(((now.weekday + ahead) % 7) as Weekday)) ahead++;
    const when =
      ahead === 0
        ? say('today')
        : ahead === 1
          ? say('tomorrow')
          : say('on', { day: weekdayName(((now.weekday + ahead) % 7) as Weekday, locale) });
    detail = say('opensAt', { when, t: formatEtTime(opens, locale) });
  }
  el.dataset.state = isOpen ? 'open' : 'closed';
  el.querySelector('[data-state-label]')!.textContent = say(isOpen ? 'open' : 'closed');
  el.querySelector('[data-state-detail]')!.textContent = detail;
}

function tick() {
  const now = addisNow();
  for (const el of document.querySelectorAll<HTMLElement>('[data-live]')) status(el, now);
  for (const el of document.querySelectorAll<HTMLElement>('[data-now]')) {
    el.textContent = say('now', {
      t: formatEtTime(now.minutes, locale),
      day: weekdayName(now.weekday, locale),
      date: formatEthiopianDate(toEthiopian(now.date), locale),
    });
    el.hidden = false;
  }
}

/**
 * Everything below starts once the page has loaded and the browser is idle: rewriting the status
 * and clock during load made the browser lay the whole Ge'ez page out again (Lighthouse blocking
 * time on the Amharic pages). Until then the page shows the static hours, which are always true.
 */
function start() {
  tick();
  setInterval(tick, 30_000);

  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-copy]')) {
    if (!navigator.clipboard) continue;
    button.hidden = false;
    const label = button.textContent;
    button.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(button.dataset.copy!);
        button.textContent = button.dataset.done!;
        setTimeout(() => (button.textContent = label), 2000);
      } catch {
        // Copy refused (e.g. no permission): the address stays on the page to copy by hand.
      }
    });
  }

  // The hero's tools: a tap plays that tool on the tooth diagram (CSS animates [data-tool]).
  const diagram = document.querySelector<SVGSVGElement>('.tooth-diagram');
  const toolButtons = document.querySelectorAll<HTMLButtonElement>('button[data-tool]');
  if (diagram && toolButtons.length) {
    toolButtons[0]!.closest<HTMLElement>('.tools')!.hidden = false;
    for (const button of toolButtons) {
      button.addEventListener('click', () => {
        diagram.removeAttribute('data-tool');
        void diagram.getBoundingClientRect(); // restart the animation even for the same tool
        diagram.setAttribute('data-tool', button.dataset.tool!);
        for (const b of toolButtons) b.setAttribute('aria-pressed', String(b === button));
      });
    }
  }

  // Sections glide in as they scroll into view. Without the script (or with reduced motion,
  // see site.css) everything is simply there.
  document.documentElement.classList.add('js');
  const reveal =
    'IntersectionObserver' in window
      ? new IntersectionObserver(
          (entries) => {
            for (const e of entries) {
              if (!e.isIntersecting) continue;
              e.target.classList.add('in');
              reveal?.unobserve(e.target);
            }
          },
          { rootMargin: '0px 0px -6% 0px' },
        )
      : null;
  for (const el of document.querySelectorAll('.reveal')) {
    if (reveal) reveal.observe(el);
    else el.classList.add('in');
  }
}

const whenIdle = (fn: () => void) =>
  'requestIdleCallback' in window ? requestIdleCallback(fn, { timeout: 2500 }) : setTimeout(fn, 300);
if (document.readyState === 'complete') whenIdle(start);
else addEventListener('load', () => whenIdle(start), { once: true });
