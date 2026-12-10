/**
 * Doctor-only clinic configuration (PRD §8 items 2 and 12): procedures, weekly hours, and the
 * first-run setup wizard (hours → procedures → Telegram → notifications → team).
 */
import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import { TelegramLink } from '../components/TelegramLink.tsx';
import { HoursEditor, ProcedureManager } from '../components/clinicConfig.tsx';
import { Screen } from '../components/ui.tsx';
import { type MessageKey, t } from '../i18n/index.ts';
import { back, go } from '../lib/router.ts';

export function Procedures() {
  return (
    <Screen title={t('procedures.title')} back={back}>
      <ProcedureManager />
    </Screen>
  );
}

export function ClinicHours() {
  return (
    <Screen title={t('hours.title')} back={back}>
      <HoursEditor />
    </Screen>
  );
}

type NotificationState = 'default' | 'granted' | 'denied' | 'unsupported';

function notificationState(): NotificationState {
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
}

const NOTIFICATION_MESSAGES: Record<Exclude<NotificationState, 'default'>, MessageKey> = {
  granted: 'wizard.notifications.granted',
  denied: 'wizard.notifications.denied',
  unsupported: 'wizard.notifications.unsupported',
};

/** Permission is asked during onboarding, for the sync notifications (PRD §7.7). */
function NotificationStep() {
  const [state, setState] = useState<NotificationState>(notificationState());
  return (
    <div class="stack">
      <p>{t('wizard.notifications.body')}</p>
      {state === 'default' ? (
        <button
          type="button"
          class="secondary"
          onClick={() => void Notification.requestPermission().then((p) => setState(p))}
        >
          {t('wizard.notifications.allow')}
        </button>
      ) : (
        <p class="banner">{t(NOTIFICATION_MESSAGES[state])}</p>
      )}
    </div>
  );
}

/** Standard hours are already in place; the editor opens only if the Doctor's differ. */
function HoursStep() {
  const [open, setOpen] = useState(false);
  return (
    <div class="stack">
      <p class="banner">{t('wizard.hours.ready')}</p>
      {open ? (
        <HoursEditor />
      ) : (
        <button type="button" class="secondary" onClick={() => setOpen(true)}>
          {t('wizard.hours.change')}
        </button>
      )}
    </div>
  );
}

interface Step {
  title: MessageKey;
  body?: MessageKey;
  content?: () => JSX.Element;
}

const STEPS: readonly Step[] = [
  { title: 'hours.title', content: () => <HoursStep /> },
  { title: 'procedures.title', body: 'wizard.procedures.body', content: () => <ProcedureManager /> },
  {
    title: 'wizard.telegram.title',
    body: 'wizard.telegram.body',
    content: () => <TelegramLink heading={false} />,
  },
  { title: 'wizard.notifications.title', content: () => <NotificationStep /> },
  {
    title: 'wizard.team.title',
    body: 'wizard.team.body',
    content: () => (
      <button type="button" class="secondary" onClick={() => go('users')}>
        {t('wizard.team.go')}
      </button>
    ),
  },
];

/**
 * The short guided setup after the Doctor's first sign-in (owner's redesign, 2026-12-10): standard
 * hours are already set, procedures are one tap each, Telegram is one tap, then the team. Language
 * is switched in every header. Every step can be skipped; reachable again from Settings.
 */
export function SetupWizard() {
  const [index, setIndex] = useState(0);
  const step = STEPS[index]!;
  const last = index === STEPS.length - 1;
  const finish = () => go('home');
  return (
    <Screen title={t('wizard.title')} {...(index > 0 ? { back: () => setIndex(index - 1) } : {})}>
      <div
        class="progress"
        role="progressbar"
        aria-valuemin={1}
        aria-valuemax={STEPS.length}
        aria-valuenow={index + 1}
        aria-label={t('wizard.step', { n: index + 1, total: STEPS.length })}
      >
        {STEPS.map((_, i) => (
          <span class={i <= index ? 'on' : undefined} />
        ))}
      </div>
      <h2 class="step-title">{t(step.title)}</h2>
      {step.body ? <p>{t(step.body)}</p> : null}
      {step.content?.()}
      <div class="actions spread wizard-actions">
        <button type="button" class="link" onClick={finish}>
          {t('wizard.skip')}
        </button>
        <button type="button" class="primary" onClick={last ? finish : () => setIndex(index + 1)}>
          {last ? t('wizard.done') : t('common.next')}
        </button>
      </div>
    </Screen>
  );
}
