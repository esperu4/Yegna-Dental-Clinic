/**
 * Approvals (Doctor; PRD §8 item 7, §10): bookings waiting for approval, grouped by day, with
 * "Approve all for this day" and per-booking Approve / Reject (reject = cancel with a reason).
 */
import { useState } from 'preact/hooks';
import { utcToLocal, weekdayName, weekdayOf } from '@yegna/time';
import { ReasonForm } from '../components/ReasonForm.tsx';
import { Icon } from '../components/icons.tsx';
import { EmptyState, Screen, useAction } from '../components/ui.tsx';
import { locale, t } from '../i18n/index.ts';
import { useApprovals } from '../lib/dayData.ts';
import { formatDate, formatShortDate, formatTime, initialOf } from '../lib/format.ts';
import { sync } from '../lib/sync.ts';

export function Approvals() {
  const data = useApprovals();
  const { busy, error, run } = useAction();
  const [rejecting, setRejecting] = useState<string | null>(null);
  if (!data) return null;
  const { days, patients } = data;

  const approve = (ids: string[]) =>
    void run(async () => {
      for (const id of ids) await sync.write('bookings', 'update', { status: 'approved' }, id);
    });
  const reject = (id: string, reason: string) =>
    void run(() =>
      sync
        .write('bookings', 'update', { status: 'cancelled', cancelReason: reason }, id)
        .then(() => setRejecting(null)),
    );

  return (
    <Screen title={t('approvals.title')}>
      {days.length === 0 ? <EmptyState>{t('approvals.empty')}</EmptyState> : null}
      {days.map((day) => (
        <section class="stack" aria-label={formatDate(day.date)}>
          <h2 class="step-title">
            {weekdayName(weekdayOf(day.date), locale.value)} ·{' '}
            {formatShortDate(day.date, utcToLocal(Date.now()).date)}
          </h2>
          <button
            type="button"
            class="primary"
            disabled={busy}
            onClick={() => approve(day.bookings.map((b) => b.id))}
          >
            {t('approvals.all', { n: day.bookings.length })}
          </button>
          <ul class="list">
            {day.bookings.map((b) => {
              const patient = patients.get(b.patientId);
              return (
                <li class="approval">
                  <span class="person">
                    <span class="avatar" aria-hidden="true">
                      {initialOf(patient?.deletedAt == null ? patient?.name : undefined)}
                    </span>
                    <span class="grow">
                      <strong>{patient?.deletedAt == null ? (patient?.name ?? '…') : '…'}</strong>
                      <span class="muted small">
                        {formatTime(utcToLocal(b.startAt).minutes)} ·{' '}
                        {t('common.minutes', { n: b.durationMin })}
                      </span>
                    </span>
                  </span>
                  {rejecting === b.id ? (
                    <ReasonForm
                      confirm={t('approvals.reject')}
                      busy={busy}
                      onKeep={() => setRejecting(null)}
                      onConfirm={(reason) => reject(b.id, reason)}
                    />
                  ) : (
                    <div class="pair">
                      <button
                        type="button"
                        class="danger quiet"
                        disabled={busy}
                        onClick={() => setRejecting(b.id)}
                      >
                        {t('approvals.reject')}
                      </button>
                      <button type="button" class="secondary" disabled={busy} onClick={() => approve([b.id])}>
                        <Icon name="check" />
                        {t('action.approve')}
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {error ? <p class="banner error">{error}</p> : null}
    </Screen>
  );
}
