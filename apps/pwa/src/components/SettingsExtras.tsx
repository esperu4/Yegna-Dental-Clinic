/**
 * Settings sections (PRD §8 item 12): notifications (everyone); the times patient reminders and the
 * Doctor's summary go out, and which photo readers are set up (Doctor only).
 */
import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n/index.ts';
import { db } from '../lib/db.ts';
import { fingerprintAvailable } from '../lib/fingerprint.ts';
import { formatTime } from '../lib/format.ts';
import { useLive } from '../lib/live.ts';
import { session } from '../lib/session.ts';
import { sync } from '../lib/sync.ts';
import { Icon } from './icons.tsx';
import { PinField, ShownError, useAction } from './ui.tsx';
import { CREW_PIN_LENGTH, DOCTOR_PIN_LENGTH, isTrivialPin } from '@yegna/shared/client';

/** Local hours offered for evening messages: 15:00–21:00 (9:00–3:00 ET). */
const MESSAGE_HOURS = [15, 16, 17, 18, 19, 20, 21];

export function MessageTimes() {
  const settings = useLive(async () => (await db.settings.get('settings')) ?? null, []);
  const { busy, error, run } = useAction();
  if (settings === undefined) return null;
  const reminder = settings?.patientReminderAt ?? 18 * 60;
  const summary = settings?.doctorSummaryAt ?? 19 * 60;
  const save = (field: 'patientReminderAt' | 'doctorSummaryAt', minutes: number) =>
    void run(async () => {
      await sync.write('settings', 'update', { [field]: minutes }, 'settings');
    });
  const picker = (field: 'patientReminderAt' | 'doctorSummaryAt', value: number, label: string) => (
    <label class="field">
      <span class="label">{label}</span>
      <select
        value={String(value)}
        disabled={busy}
        onChange={(e) => save(field, Number((e.target as HTMLSelectElement).value))}
      >
        {MESSAGE_HOURS.map((h) => (
          <option value={String(h * 60)}>{formatTime(h * 60)}</option>
        ))}
      </select>
    </label>
  );
  return (
    <section class="stack" aria-label={t('settings.messageTimes')}>
      <h2 class="step-title">{t('settings.messageTimes')}</h2>
      {picker('patientReminderAt', reminder, t('settings.reminderAt'))}
      {picker('doctorSummaryAt', summary, t('settings.summaryAt'))}
      {error ? <p class="banner error">{error}</p> : null}
    </section>
  );
}

type Permission = 'default' | 'granted' | 'denied' | 'unsupported';
const permission = (): Permission =>
  typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;

export function NotificationsSetting() {
  const [state, setState] = useState<Permission>(permission());
  return (
    <section class="stack" aria-label={t('wizard.notifications.title')}>
      <h2 class="step-title">{t('wizard.notifications.title')}</h2>
      {state === 'default' ? (
        <button
          type="button"
          class="secondary"
          onClick={() => void Notification.requestPermission().then((p) => setState(p))}
        >
          {t('wizard.notifications.allow')}
        </button>
      ) : (
        <p class="muted">
          {t(
            state === 'granted'
              ? 'wizard.notifications.granted'
              : state === 'denied'
                ? 'wizard.notifications.denied'
                : 'wizard.notifications.unsupported',
          )}
        </p>
      )}
    </section>
  );
}

export function ReaderStatus() {
  const [readers, setReaders] = useState<{ primary: string[]; lastResort: string[] } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    session
      .authed<{ primary: string[]; lastResort: string[] }>('/imports/readers')
      .then(setReaders)
      .catch(() => setFailed(true));
  }, []);
  const all = readers ? [...readers.primary, ...readers.lastResort] : [];
  return (
    <section class="stack" aria-label={t('settings.readers')}>
      <h2 class="step-title">{t('settings.readers')}</h2>
      {failed ? (
        <p class="muted">{t('settings.readers.offline')}</p>
      ) : !readers ? (
        <p class="muted">{t('common.loading')}</p>
      ) : all.length === 0 ? (
        <p class="muted">{t('settings.readers.none')}</p>
      ) : (
        <p>
          {t('settings.readers.list', { list: all.map((id) => id.split(':')[0]).join(', ') })}
          {readers.lastResort.length ? ` ${t('settings.readers.lastResort')}` : ''}
        </p>
      )}
    </section>
  );
}

/** Opening with a finger, on phones that can (ADR 0014). */
export function FingerSetting() {
  const [can, setCan] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const on = session.fingerprint.value !== null;
  useEffect(() => {
    void fingerprintAvailable().then(setCan);
  }, []);
  if (!can && !on) return null;
  async function change() {
    setBusy(true);
    setFailed(false);
    if (on) await session.turnOffFingerprint();
    else setFailed(!(await session.turnOnFingerprint()));
    setBusy(false);
  }
  return (
    <section class="card panel stack" aria-label={t('finger.setting')}>
      <h2 class="step-title">{t('finger.setting')}</h2>
      <p class="muted">{t(on ? 'finger.on' : 'finger.off')}</p>
      <button type="button" class="secondary" disabled={busy} onClick={() => void change()}>
        {t(on ? 'finger.turnOff' : 'finger.use')}
      </button>
      {failed ? (
        <p class="banner warn" role="alert">
          {t('finger.failed')}
        </p>
      ) : null}
    </section>
  );
}

/** One's own PIN: 6 numbers for the Doctor, 4 for the crew (ADR 0014). */
export function ChangeMyPin() {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const { busy, error, setError, run } = useAction();
  if (!open) {
    return (
      <>
        <button
          type="button"
          class="row"
          onClick={() => {
            setMessage(null);
            setOpen(true);
          }}
        >
          <span class="row-label">
            <Icon name="lock" />
            {t('settings.changePin')}
          </span>
          <span aria-hidden="true">
            <Icon name="forward" size={18} />
          </span>
        </button>
        {message ? (
          <p class="banner" role="status">
            {message}
          </p>
        ) : null}
      </>
    );
  }
  function save(e: Event) {
    e.preventDefault();
    setMessage(null);
    const doctor = session.current.value?.user.role === 'doctor';
    if (next.length !== (doctor ? DOCTOR_PIN_LENGTH : CREW_PIN_LENGTH)) {
      return setError(t(doctor ? 'error.doctorPinFormat' : 'error.fourDigits'));
    }
    if (next !== repeat) return setError(t('error.pinMismatch'));
    if (isTrivialPin(next)) return setError(t('error.pinTrivial'));
    void run(async () => {
      const result = await session.changePin(current, next);
      if (!result.ok) {
        throw new ShownError(
          result.reason === 'locked'
            ? t('settings.changePin.locked', { minutes: Math.ceil(result.retryAfterMs / 60_000) })
            : t('settings.changePin.wrong'),
        );
      }
      setOpen(false);
      setCurrent('');
      setNext('');
      setRepeat('');
      setMessage(t('settings.changePin.done'));
    });
  }
  return (
    <form class="stack" onSubmit={save} aria-label={t('settings.changePin')}>
      <h2 class="step-title">{t('settings.changePin')}</h2>
      <PinField label={t('settings.changePin.current')} value={current} onInput={setCurrent} />
      <PinField label={t('settings.changePin.next')} value={next} onInput={setNext} />
      <PinField label={t('settings.changePin.repeat')} value={repeat} onInput={setRepeat} />
      <div class="actions spread">
        <button type="button" disabled={busy} onClick={() => setOpen(false)}>
          {t('common.cancel')}
        </button>
        <button type="submit" class="primary" disabled={busy}>
          {t('common.save')}
        </button>
      </div>
      {error ? <p class="banner error">{error}</p> : null}
    </form>
  );
}
