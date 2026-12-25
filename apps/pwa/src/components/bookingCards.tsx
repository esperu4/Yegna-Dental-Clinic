/**
 * Booking cards (PRD §8 item 6): status chip, the details sheet with its actions, and the
 * notices for refused changes and clashes (PRD §7.5). Every action writes to the working copy
 * and syncs (it works offline); only actions the server accepts are offered (cardActions).
 */
import { useEffect, useState } from 'preact/hooks';
import type { BookingRow, PatientRow, SyncRejectReason } from '@yegna/shared/client';
import { utcToLocal } from '@yegna/time';
import { type MessageKey, locale, t } from '../i18n/index.ts';
import { db } from '../lib/db.ts';
import { formatDate, formatPhone, formatShortDate, formatTime, initialOf } from '../lib/format.ts';
import { useLive } from '../lib/live.ts';
import { go } from '../lib/router.ts';
import { type CardAction, cardActions } from '../lib/schedule.ts';
import { session } from '../lib/session.ts';
import { sync } from '../lib/sync.ts';
import { ReasonForm } from './ReasonForm.tsx';
import { Icon, type IconName } from './icons.tsx';
import { useAction } from './ui.tsx';

const STATUS_KEYS: Record<BookingRow['status'], MessageKey> = {
  pending_approval: 'status.pending_approval',
  approved: 'status.approved',
  arrived: 'status.arrived',
  done: 'status.done',
  no_show: 'status.no_show',
  cancelled: 'status.cancelled',
  clash: 'status.clash',
  needs_fixing: 'status.needs_fixing',
};

export function StatusChip(props: { booking: BookingRow & { provisional?: boolean } }) {
  const { booking } = props;
  return (
    <span class={`status status-${booking.status}`}>
      {booking.provisional ? t('status.provisional') : t(STATUS_KEYS[booking.status])}
    </span>
  );
}

const ACTION_KEYS: Record<CardAction, MessageKey> = {
  approve: 'action.approve',
  arrived: 'action.arrived',
  done: 'action.done',
  noShow: 'action.noShow',
  reschedule: 'action.reschedule',
  cancel: 'action.cancel',
  call: 'action.call',
  bookNext: 'action.bookNext',
};

const STATUS_FOR: Partial<Record<CardAction, BookingRow['status']>> = {
  approve: 'approved',
  arrived: 'arrived',
  done: 'done',
  noShow: 'no_show',
};

export function BookingDetails(props: {
  bookingId: string;
  onClose: () => void;
  onMove: (booking: BookingRow, patient: PatientRow | undefined) => void;
  onBookNext: (patient: PatientRow) => void;
}) {
  const data = useLive(async () => {
    const booking = await db.bookings.get(props.bookingId);
    if (!booking) return null;
    const [patient, procedure] = await Promise.all([
      db.patients.get(booking.patientId),
      booking.procedureId ? db.procedures.get(booking.procedureId) : undefined,
    ]);
    return { booking, patient: patient?.deletedAt == null ? patient : undefined, procedure };
  }, [props.bookingId]);
  const { busy, error, run } = useAction();
  const [cancelling, setCancelling] = useState(false);
  const role = session.current.value?.user.role ?? 'staff';
  // The booking vanished (e.g. a refused create was rolled back): close the sheet.
  useEffect(() => {
    if (data === null) props.onClose();
  }, [data]);
  if (!data) return null;
  const { booking, patient, procedure } = data;
  const { date, minutes } = utcToLocal(booking.startAt);

  function act(action: CardAction) {
    if (action === 'call') return;
    if (action === 'reschedule') return props.onMove(booking, patient);
    if (action === 'bookNext') return patient && props.onBookNext(patient);
    if (action === 'cancel') return setCancelling(true);
    void run(() =>
      sync.write('bookings', 'update', { status: STATUS_FOR[action] }, booking.id).then(() => undefined),
    );
  }

  const actions = cardActions(booking, role, Date.now())
    // Booking the next visit needs the patient; the other actions work without it.
    .filter((action) => patient || (action !== 'bookNext' && action !== 'call'));
  // One clear next step; the rest are smaller, and cancelling sits apart.
  const main = MAIN_ACTIONS.find((a) => actions.includes(a));
  const more = actions.filter((a) => a !== main && a !== 'cancel');

  return (
    <div class="sheet-backdrop" onClick={(e) => e.target === e.currentTarget && props.onClose()}>
      <section class="sheet stack details" aria-label={patient?.name ?? t('status.clash')}>
        <header class="details-head">
          <span class="avatar" aria-hidden="true">
            {initialOf(patient?.name)}
          </span>
          <div>
            <h2 class="step-title">{patient?.name ?? '…'}</h2>
            <StatusChip booking={booking} />
          </div>
        </header>
        <dl class="facts">
          <div>
            <dt>{t('sheet.time')}</dt>
            <dd>{formatTime(minutes)}</dd>
          </div>
          <div>
            <dt>{t('sheet.duration')}</dt>
            <dd>{t('common.minutes', { n: booking.durationMin })}</dd>
          </div>
          <div>
            <dt>{t('day.title')}</dt>
            <dd>{formatShortDate(date, utcToLocal(Date.now()).date)}</dd>
          </div>
        </dl>
        {procedure ? (
          <p class="details-procedure">
            <span class="code" style={{ background: procedure.color }}>
              {procedure.code}
            </span>
            {locale.value === 'am' ? procedure.nameAm : procedure.nameEn}
          </p>
        ) : null}
        {booking.note ? <p class="banner">{booking.note}</p> : null}
        {booking.status === 'clash' ? <p class="banner warn">{t('notice.clash.move')}</p> : null}
        {booking.status === 'needs_fixing' ? <p class="banner warn">{t('notice.needsFixing.move')}</p> : null}
        {cancelling ? (
          <ReasonForm
            confirm={t('action.cancel')}
            busy={busy}
            onKeep={() => setCancelling(false)}
            onConfirm={(reason) =>
              void run(() =>
                sync
                  .write('bookings', 'update', { status: 'cancelled', cancelReason: reason }, booking.id)
                  .then(props.onClose),
              )
            }
          />
        ) : (
          <>
            {main ? (
              <button type="button" class="primary big" disabled={busy} onClick={() => act(main)}>
                <Icon name="check" />
                {t(ACTION_KEYS[main])}
              </button>
            ) : null}
            <div class="action-grid">
              {more.map((action) =>
                action === 'call' ? (
                  <a class="button" href={`tel:${patient!.phoneE164}`}>
                    <Icon name="call" />
                    <span>
                      {t(ACTION_KEYS.call)} <small>{formatPhone(patient!.phoneE164)}</small>
                    </span>
                  </a>
                ) : (
                  <button type="button" disabled={busy} onClick={() => act(action)}>
                    <Icon name={ACTION_ICONS[action] ?? 'check'} />
                    <span>{t(ACTION_KEYS[action])}</span>
                  </button>
                ),
              )}
            </div>
          </>
        )}
        {error ? <p class="banner error">{error}</p> : null}
        {cancelling ? null : (
          <div class="actions spread">
            {actions.includes('cancel') ? (
              <button type="button" class="danger quiet" disabled={busy} onClick={() => act('cancel')}>
                {t('action.cancel')}
              </button>
            ) : (
              <span />
            )}
            <button type="button" onClick={props.onClose}>
              {t('common.close')}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}

/** The next step for a booking, in the order they happen; the first one allowed is the big button. */
const MAIN_ACTIONS: readonly CardAction[] = ['approve', 'arrived', 'done'];

const ACTION_ICONS: Partial<Record<CardAction, IconName>> = {
  noShow: 'close',
  reschedule: 'move',
  bookNext: 'next',
  arrived: 'check',
  done: 'check',
};

const REASON_KEYS: Partial<Record<SyncRejectReason, MessageKey>> = {
  closed_day: 'sheet.error.closed',
  holiday: 'sheet.error.holiday',
  before_open: 'sheet.error.beforeOpen',
  after_close: 'sheet.error.afterClose',
  in_block: 'sheet.error.inBlock',
  forbidden: 'notice.reason.forbidden',
  invalid_transition: 'notice.reason.changed',
  not_found: 'notice.reason.gone',
  patient_not_found: 'notice.reason.gone',
  procedure_not_found: 'notice.reason.gone',
  phone_taken: 'notice.reason.phoneTaken',
  code_taken: 'procedures.error.codeTaken',
  call_outdated: 'notice.reason.callOutdated',
  import_row_used: 'notice.reason.importRowUsed',
  import_row_not_found: 'notice.reason.importRowGone',
};

/** Refused changes and clashes (PRD §7.5, §9: "a forbidden op is rejected with a reason shown"). */
export function NoticeList(props: {
  onMove: (booking: BookingRow, patient: PatientRow | undefined) => void;
}) {
  const notices = sync.notices.value;
  const rows = useLive(
    async () =>
      Promise.all(
        notices.map(async (n) => {
          const booking = n.entity === 'bookings' ? await db.bookings.get(n.entityId) : undefined;
          const found = booking ? await db.patients.get(booking.patientId) : undefined;
          // Never show a deleted patient (its row may still be on the device until the tombstone arrives).
          const patient = found?.deletedAt == null ? found : undefined;
          return { notice: n, booking: booking?.deletedAt == null ? booking : undefined, patient };
        }),
      ),
    [notices],
  );
  if (!rows?.length) return null;
  return (
    <ul class="notices">
      {rows.map(({ notice, booking, patient }) => (
        <li class="banner warn">
          {notice.kind !== 'rejected' && booking ? (
            <button type="button" class="link" onClick={() => props.onMove(booking, patient)}>
              {t(notice.kind === 'clash' ? 'notice.clash' : 'notice.needsFixing', {
                name: patient?.name ?? '…',
                when: `${formatDate(utcToLocal(booking.startAt).date)} ${formatTime(utcToLocal(booking.startAt).minutes)}`,
                reason: t(REASON_KEYS[notice.reason!] ?? 'notice.reason.other'),
              })}
            </button>
          ) : notice.entity === 'bookings' && notice.fields.importRowId ? (
            // A row from a sheet photo: its sheet offers it again to book (PRD §12, ADR 0010).
            <span>
              {t('notice.importRejected', {
                reason: t(REASON_KEYS[notice.reason!] ?? 'notice.reason.other'),
              })}{' '}
              <button type="button" class="link" onClick={() => go('imports')}>
                {t('notice.openImports')}
              </button>
            </span>
          ) : (
            <span>
              {t('notice.rejected', { reason: t(REASON_KEYS[notice.reason!] ?? 'notice.reason.other') })}
            </span>
          )}
          <button type="button" class="link" onClick={() => void sync.dismissNotice(notice.opId)}>
            {t('notice.dismiss')}
          </button>
        </li>
      ))}
    </ul>
  );
}
