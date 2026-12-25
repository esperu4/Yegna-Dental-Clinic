/**
 * Today (home) and Week (PRD §8 items 3, 4, 6).
 *
 * Today: a vertical timeline from open to close, the lunch band shaded, blocks hatched, bookings as
 * cards (patient, procedure code, status). Above it: counters (booked · arrived · done) and the
 * waiting strip (arrived patients). The + button opens the booking sheet at the next free slot;
 * tapping an empty part of the timeline opens it at that time. Tapping a card shows its actions.
 *
 * Week: Monday–Saturday, how full each day is at a glance; tap a day to open it.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { BookingRow, PatientRow, ProcedureRow } from '@yegna/shared/client';
import { GRID_STEP_MIN, addDays, localDateOf, utcToLocal, weekdayName, weekdayOf } from '@yegna/time';
import { BookingSheet, type SheetMode } from '../components/BookingSheet.tsx';
import { QuickPrefs } from '../components/QuickPrefs.tsx';
import { SyncPill } from '../components/SyncPill.tsx';
import { Icon } from '../components/icons.tsx';
import { useAction } from '../components/ui.tsx';
import { BlockList, BlockSheet, DayRuleSheet } from '../components/doctorDay.tsx';
import { BookingDetails, NoticeList, StatusChip } from '../components/bookingCards.tsx';
import { locale, t } from '../i18n/index.ts';
import { useDayPlan, useMinute, usePatients, useProcedures, useWeekPlans } from '../lib/dayData.ts';
import {
  formatDate,
  formatDateRange,
  formatHourMark,
  formatLength,
  formatPhone,
  formatShortDate,
  formatTime,
  initialOf,
} from '../lib/format.ts';
import { go } from '../lib/router.ts';
import { session } from '../lib/session.ts';
import {
  type DayPlan,
  cardActions,
  dayRange,
  deskList,
  freeGaps,
  needsAttention,
  startMinOf,
} from '../lib/schedule.ts';
import { sync } from '../lib/sync.ts';

/** Timeline scale: 15 minutes = 30 px, so back-to-back 15-minute bookings never cover each other. */
const PX_PER_MIN = 2;
/** Below this height a card is one line (name and time); the status shows as its colour. */
const ONE_LINE_PX = 46;

export function Home() {
  const today = localDateOf(Date.now());
  const [date, setDate] = useState(today);
  const [view, setView] = useState<'day' | 'week'>('day');
  const [sheet, setSheet] = useState<SheetMode | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  return (
    <main class="screen">
      <header class="hero">
        <div class="hero-row">
          <div class="hero-title">
            <h1>{t(view === 'week' ? 'week.title' : date === today ? 'home.title' : 'day.title')}</h1>
            <LiveClock />
          </div>
          <SyncPill />
          <QuickPrefs />
          <button type="button" class="icon" onClick={() => go('settings')} aria-label={t('nav.settings')}>
            <Icon name="settings" size={22} />
          </button>
        </div>
        <div class="segmented compact hero-seg" role="group" aria-label={t('day.view')}>
          <button type="button" aria-pressed={view === 'day'} onClick={() => setView('day')}>
            {t('day.dayView')}
          </button>
          <button type="button" aria-pressed={view === 'week'} onClick={() => setView('week')}>
            {t('day.weekView')}
          </button>
        </div>
      </header>
      <div class="content">
        <NoticeList onMove={(booking, patient) => setSheet({ kind: 'move', booking, patient })} />
        {view === 'day' ? (
          <DayView
            date={date}
            today={today}
            setDate={setDate}
            onSlot={(startMin) => setSheet({ kind: 'new', date, startMin })}
            onOpen={setOpen}
          />
        ) : (
          <WeekView
            date={date}
            onDay={(d) => {
              setDate(d);
              setView('day');
            }}
          />
        )}
      </div>
      <button
        type="button"
        class="fab"
        aria-label={t('sheet.title')}
        onClick={() => setSheet({ kind: 'new', date, startMin: null })}
      >
        +
      </button>
      {open ? (
        <BookingDetails
          bookingId={open}
          onClose={() => setOpen(null)}
          onMove={(booking, patient) => (setOpen(null), setSheet({ kind: 'move', booking, patient }))}
          onBookNext={(patient) => (
            setOpen(null),
            setSheet({ kind: 'new', date: addDays(date, 7), startMin: null, patient })
          )}
        />
      ) : null}
      {sheet ? <BookingSheet mode={sheet} onClose={() => setSheet(null)} /> : null}
    </main>
  );
}

/** The time now on the clinic's clock (ET or 24-hour), ticking each minute. */
function LiveClock() {
  useMinute();
  return (
    <p class="hero-clock">
      <span class="live-dot" aria-hidden="true"></span>
      {t('day.now')} · {formatTime(utcToLocal(Date.now()).minutes)}
    </p>
  );
}

function DayView(props: {
  date: string;
  today: string;
  setDate: (d: string) => void;
  onSlot: (startMin: number) => void;
  onOpen: (bookingId: string) => void;
}) {
  const plan = useDayPlan(props.date);
  const [tool, setTool] = useState<'rule' | 'block' | null>(null);
  const patients = usePatients(plan?.bookings.map((b) => b.patientId) ?? []);
  const procedures = useProcedures();
  if (!plan || !patients || !procedures) return <p class="muted">{t('common.loading')}</p>;
  const attention = needsAttention(plan);
  const attentionIds = new Set(attention.map((b) => b.id));
  const isDoctor = session.current.value?.user.role === 'doctor';

  const isToday = props.date === props.today;
  const { booked, arrived, done } = plan.counts;

  return (
    <div class="day-grid">
      <div class="day-side">
        <section class="day-card">
          <div class="day-picker">
            <button
              type="button"
              class="icon"
              aria-label={t('day.previous')}
              onClick={() => props.setDate(addDays(props.date, -1))}
            >
              <Icon name="back" />
            </button>
            <span data-date={props.date}>
              {weekdayName(weekdayOf(props.date), locale.value)} · {formatShortDate(props.date, props.today)}
            </span>
            <button
              type="button"
              class="icon"
              aria-label={t('day.next')}
              onClick={() => props.setDate(addDays(props.date, 1))}
            >
              <Icon name="forward" />
            </button>
          </div>
          {!isToday ? (
            <button type="button" class="link today-link" onClick={() => props.setDate(props.today)}>
              {t('day.backToToday')}
            </button>
          ) : null}
          <dl class="stats" aria-label={t('day.counts', { booked, arrived, done })}>
            <div>
              <dd>{booked}</dd>
              <dt>{t('day.booked')}</dt>
            </div>
            <div class="stat-arrived">
              <dd>{arrived}</dd>
              <dt>{t('day.arrived')}</dt>
            </div>
            <div class="stat-done">
              <dd>{done}</dd>
              <dt>{t('day.done')}</dt>
            </div>
          </dl>
          {booked ? (
            <span class="day-progress" aria-hidden="true">
              <i style={{ width: `${(done / booked) * 100}%` }} />
              <i class="here" style={{ width: `${(arrived / booked) * 100}%` }} />
            </span>
          ) : null}
        </section>

        {attention.length ? (
          <section class="attention" aria-label={t('day.attention')}>
            <h2>{t('day.attention')}</h2>
            {attention.map((b) => (
              <button type="button" class="attention-row" onClick={() => props.onOpen(b.id)}>
                <span class="booking-name">{patients.get(b.patientId)?.name ?? '…'}</span>
                <span class="small">{formatTime(startMinOf(b))}</span>
                <StatusChip booking={b} />
              </button>
            ))}
          </section>
        ) : null}

        {!plan.day.closed ? (
          <Desk plan={plan} isToday={isToday} patients={patients} onOpen={props.onOpen} skip={attentionIds} />
        ) : null}

        {isDoctor ? (
          <div class="day-tools">
            <button type="button" class="link" onClick={() => setTool('rule')}>
              {t('day.changeDay')}
            </button>
            {!plan.day.closed ? (
              <button type="button" class="link" onClick={() => setTool('block')}>
                {t('day.addBlock')}
              </button>
            ) : null}
          </div>
        ) : null}
        {isDoctor ? <BlockList blocks={plan.blocks} date={plan.date} /> : null}
      </div>
      {tool === 'rule' ? (
        <DayRuleSheet
          date={plan.date}
          day={plan.day}
          rule={plan.rule ?? undefined}
          onClose={() => setTool(null)}
        />
      ) : null}
      {tool === 'block' ? <BlockSheet date={plan.date} day={plan.day} onClose={() => setTool(null)} /> : null}

      <div class="day-main">
        {plan.day.closed ? (
          <p class="banner warn" data-plan-date={plan.date}>
            {plan.holiday
              ? t('day.holiday', { name: locale.value === 'am' ? plan.holiday.nameAm : plan.holiday.nameEn })
              : t('day.closed')}
          </p>
        ) : (
          <>
            {plan.bookings.length === 0 ? (
              <div class="empty-day">
                <img src="/art/quiet.svg" alt="" width="200" height="125" />
                <p>{t('day.empty')}</p>
              </div>
            ) : null}
            <Timeline
              today={props.today}
              plan={plan}
              patients={patients}
              codes={procedures}
              onSlot={props.onSlot}
              onOpen={props.onOpen}
              hidden={attentionIds}
            />
          </>
        )}
      </div>
    </div>
  );
}

/**
 * At the desk: who is here, who is late, who is next, each with the one thing to do
 * about them now. "Arrived" and "Done" are a single tap; the name opens the full card. On other days
 * it lists only patients still marked as arrived, so nobody stays open by mistake.
 */
function Desk(props: {
  plan: DayPlan;
  patients: Map<string, PatientRow>;
  onOpen: (id: string) => void;
  isToday: boolean;
  /** Already listed under "Needs attention". */
  skip: ReadonlySet<string>;
}) {
  useMinute();
  const { busy, error, run } = useAction();
  const role = session.current.value?.user.role ?? 'staff';
  const now = Date.now();
  const nowMin = utcToLocal(now).minutes;
  const rows = deskList(props.plan, nowMin).filter(
    (b) => !props.skip.has(b.id) && (props.isToday || b.status === 'arrived'),
  );
  if (!rows.length) return null;
  const set = (b: BookingRow, status: 'arrived' | 'done') =>
    void run(() => sync.write('bookings', 'update', { status }, b.id).then(() => undefined));

  return (
    <section class="desk" aria-label={t('day.desk')}>
      <h2>{t('day.desk')}</h2>
      <ul>
        {rows.map((b) => {
          const patient = props.patients.get(b.patientId);
          const name = patient?.name ?? '…';
          const here = b.status === 'arrived';
          const wait = startMinOf(b) - nowMin;
          const can = cardActions(b, role, now);
          const status = here ? 'done' : 'arrived';
          return (
            <li class={here ? 'is-here' : wait < 0 ? 'is-late' : 'is-next'}>
              <button type="button" class="desk-who" onClick={() => props.onOpen(b.id)}>
                <span class="avatar" aria-hidden="true">
                  {initialOf(patient?.name)}
                </span>
                <span>
                  <strong>{name}</strong>
                  <span class="small">
                    {here
                      ? `${t('status.arrived')} · ${formatTime(startMinOf(b))}`
                      : wait < 0
                        ? t('day.late', { n: -wait })
                        : `${t('day.nextUp')} · ${
                            wait < 60
                              ? t('day.inMinutes', { n: wait })
                              : t('day.inHours', { h: Math.floor(wait / 60), m: wait % 60 })
                          }`}
                  </span>
                </span>
              </button>
              {!here && wait < 0 && patient ? (
                <a
                  class="button round"
                  href={`tel:${patient.phoneE164}`}
                  aria-label={`${t('action.call')} ${formatPhone(patient.phoneE164)}`}
                >
                  <Icon name="call" />
                </a>
              ) : null}
              {can.includes(status) ? (
                <button
                  type="button"
                  class={here ? 'primary' : 'secondary'}
                  disabled={busy}
                  aria-label={t('day.quick', { action: t(here ? 'action.done' : 'action.arrived'), name })}
                  onClick={() => set(b, status)}
                >
                  {t(here ? 'action.done' : 'action.arrived')}
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
      {error ? <p class="banner error">{error}</p> : null}
    </section>
  );
}

function Timeline(props: {
  /** Today's date: draws the now line, fades the hours already past, and scrolls to now. */
  today: string;
  plan: DayPlan;
  patients: Map<string, PatientRow>;
  codes: Map<string, ProcedureRow>;
  onSlot: (startMin: number) => void;
  onOpen: (id: string) => void;
  /** Bookings already listed under "Needs attention" that would fall off the chart. */
  hidden: ReadonlySet<string>;
}) {
  const { plan } = props;
  useMinute();
  const nowLine = useRef<HTMLDivElement>(null);
  const isToday = plan.date === props.today;
  // Opening today's schedule brings the current time into view, only if it is below the fold, and
  // only as far as needed: the header and the day's counts stay on screen when they can.
  useEffect(() => {
    const line = nowLine.current;
    if (!isToday || !line) return;
    const bottom = line.getBoundingClientRect().top + 140 - window.innerHeight;
    if (bottom > 0) window.scrollBy({ top: bottom });
  }, [plan.date]);
  if (plan.day.closed) return null;
  const { openAt, closeAt, lunchStart, lunchEnd } = plan.day;
  const nowMin = utcToLocal(Date.now()).minutes;
  // How much of the day is behind us: all of it for past days, up to now for today.
  const pastUntil =
    plan.date < props.today ? closeAt : isToday ? Math.min(Math.max(nowMin, openAt), closeAt) : openAt;
  const y = (min: number) => (min - openAt) * PX_PER_MIN;
  const hours: number[] = [];
  for (let m = Math.ceil(openAt / 60) * 60; m <= closeAt; m += 60) hours.push(m);
  const columns = clashColumns(plan.bookings);
  // Free stretches still ahead (none for past days).
  const gaps = plan.date < props.today ? [] : freeGaps(plan, isToday ? nowMin : 0);

  function slotAt(e: MouseEvent) {
    const top = (e.currentTarget as HTMLElement).getBoundingClientRect().top;
    const min = openAt + Math.floor((e.clientY - top) / PX_PER_MIN / GRID_STEP_MIN) * GRID_STEP_MIN;
    if (min >= openAt && min < closeAt) props.onSlot(min);
  }

  return (
    <div
      class="timeline"
      data-plan-date={plan.date}
      style={{ height: `${y(closeAt)}px` }}
      onClick={slotAt}
      aria-label={t('day.timeline')}
    >
      {pastUntil > openAt ? (
        <div class="past" style={{ height: `${y(pastUntil)}px` }} aria-hidden="true"></div>
      ) : null}
      {isToday && nowMin >= openAt && nowMin <= closeAt ? (
        <div class="now-line" ref={nowLine} style={{ top: `${y(nowMin)}px` }} aria-hidden="true">
          <span>{formatHourMark(nowMin, undefined).time}</span>
        </div>
      ) : null}
      {hours.map((m, i) => {
        const mark = formatHourMark(m, hours[i - 1]);
        return (
          <div class="hour" style={{ top: `${y(m)}px` }} aria-hidden="true">
            <span>
              <b>{mark.time}</b>
              {mark.period ? <small>{mark.period}</small> : null}
            </span>
          </div>
        );
      })}
      {lunchStart !== null && lunchEnd !== null ? (
        <div
          class="band lunch"
          style={{ top: `${y(lunchStart)}px`, height: `${(lunchEnd - lunchStart) * PX_PER_MIN}px` }}
        >
          <span>{t('hours.lunch')}</span>
        </div>
      ) : null}
      {plan.blocks.map((b) => {
        // A block may start before this day or end after it: clip it to the open hours.
        const from = Math.max(openAt, minuteOnDay(b.startAt, plan.date));
        const to = Math.min(closeAt, minuteOnDay(b.endAt, plan.date));
        return to > from ? (
          <div class="band block" style={{ top: `${y(from)}px`, height: `${(to - from) * PX_PER_MIN}px` }}>
            <span>{b.reason ?? t('day.blocked')}</span>
          </div>
        ) : null;
      })}
      {gaps.map((g) => (
        <div
          class="gap"
          style={{ top: `${y(g.from)}px`, height: `${(g.to - g.from) * PX_PER_MIN}px` }}
          aria-hidden="true"
        >
          <span>+ {t('day.freeFor', { time: formatLength(g.to - g.from) })}</span>
        </div>
      ))}
      {plan.bookings.map((b) => {
        const start = startMinOf(b);
        if (props.hidden.has(b.id) && (start < openAt || start + b.durationMin > closeAt)) return null;
        const patient = props.patients.get(b.patientId);
        const procedure = b.procedureId ? props.codes.get(b.procedureId) : undefined;
        const col = columns.get(b.id) ?? 0;
        const height = b.durationMin * PX_PER_MIN;
        const now = isToday && start <= nowMin && nowMin < start + b.durationMin;
        return (
          <button
            type="button"
            class={`booking status-${b.status}${(b as { provisional?: boolean }).provisional ? ' provisional' : ''}${height < ONE_LINE_PX ? ' one-line' : ''}${now ? ' is-now' : ''}${col ? ' second' : ''}`}
            style={{
              top: `${y(start)}px`,
              height: `${height - 2}px`,
              left: col ? '55%' : undefined,
            }}
            onClick={(e) => {
              e.stopPropagation();
              props.onOpen(b.id);
            }}
          >
            <span class="avatar" aria-hidden="true">
              {initialOf(patient?.name)}
            </span>
            <span class="booking-name">{patient?.name ?? '…'}</span>
            <span class="small booking-when">
              {height < ONE_LINE_PX ? formatHourMark(start, undefined).time : formatTime(start)}
              {procedure ? (
                <span class="code" style={{ background: procedure.color }}>
                  {procedure.code}
                </span>
              ) : null}
            </span>
            <StatusChip booking={b} />
          </button>
        );
      })}
    </div>
  );
}

/** Minutes since midnight of `utcMs` on `date`: below 0 if earlier, 1440 or more if later. */
function minuteOnDay(utcMs: number, date: string): number {
  return (utcMs - dayRange(date).start) / 60_000;
}

/** Overlapping bookings (clashes) are drawn side by side: the later one in a second column. */
function clashColumns(bookings: readonly BookingRow[]): Map<string, number> {
  const columns = new Map<string, number>();
  bookings.forEach((b, i) => {
    const overlaps = bookings
      .slice(0, i)
      .some(
        (o) =>
          columns.get(o.id) === 0 &&
          o.startAt < b.startAt + b.durationMin * 60_000 &&
          b.startAt < o.startAt + o.durationMin * 60_000,
      );
    columns.set(b.id, overlaps ? 1 : 0);
  });
  return columns;
}

function WeekView(props: { date: string; onDay: (date: string) => void }) {
  // The week (Monday–Saturday) containing the selected date.
  const monday = addDays(props.date, -((weekdayOf(props.date) + 6) % 7));
  const plans = useWeekPlans(monday, 6);
  if (!plans) return <p class="muted">{t('common.loading')}</p>;
  return (
    <>
      <section class="day-card week-card">
        <div class="day-picker">
          <button
            type="button"
            class="icon"
            aria-label={t('week.previous')}
            onClick={() => props.onDay(addDays(monday, -7))}
          >
            <Icon name="back" />
          </button>
          <span>{formatDateRange(monday, addDays(monday, 5))}</span>
          <button
            type="button"
            class="icon"
            aria-label={t('week.next')}
            onClick={() => props.onDay(addDays(monday, 7))}
          >
            <Icon name="forward" />
          </button>
        </div>
      </section>
      <ul class="week">
        {plans.map((plan) => {
          const fill = fullness(plan);
          const isToday = plan.date === localDateOf(Date.now());
          return (
            <li class={isToday ? 'is-today' : plan.date < localDateOf(Date.now()) ? 'is-past' : undefined}>
              <button
                type="button"
                aria-current={isToday ? 'date' : undefined}
                onClick={() => props.onDay(plan.date)}
              >
                <span class="week-day">
                  <strong>{weekdayName(weekdayOf(plan.date), locale.value)}</strong>
                  <span class="muted small">{formatDate(plan.date)}</span>
                </span>
                {needsAttention(plan).length ? (
                  <span class="attention-count">
                    {t('week.attention', { n: needsAttention(plan).length })}
                  </span>
                ) : null}
                {plan.day.closed ? (
                  <span class="muted">{t('day.closed')}</span>
                ) : (
                  <span class="week-fill">
                    <span class="meter" aria-hidden="true">
                      <span style={{ width: `${Math.round(fill * 100)}%` }} />
                    </span>
                    <span class="small">
                      {t('week.booked', { n: plan.counts.booked, free: Math.round((1 - fill) * 100) })}
                    </span>
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** Share of the open minutes (lunch excluded) taken by active or done bookings. */
function fullness(plan: DayPlan): number {
  if (plan.day.closed) return 1;
  const lunch =
    plan.day.lunchStart !== null && plan.day.lunchEnd !== null ? plan.day.lunchEnd - plan.day.lunchStart : 0;
  const open = plan.day.closeAt - plan.day.openAt - lunch;
  // Clash and needs-fixing bookings take no time until they are fixed.
  const used = plan.bookings
    .filter((b) => b.status !== 'no_show' && b.status !== 'clash' && b.status !== 'needs_fixing')
    .reduce((sum, b) => sum + b.durationMin, 0);
  return open > 0 ? Math.min(1, used / open) : 1;
}
