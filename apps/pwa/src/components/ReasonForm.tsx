/**
 * Why a booking is cancelled or rejected (PRD §8 item 6: a reason is required). The three usual
 * reasons are one tap; anything else is typed. Replaces the browser's own prompt box, which looks
 * foreign and is easy to dismiss by accident.
 */
import { useState } from 'preact/hooks';
import { t } from '../i18n/index.ts';
import { Field } from './ui.tsx';

const REASONS = ['cancel.reason.patient', 'cancel.reason.doctor', 'cancel.reason.mistake'] as const;

export function ReasonForm(props: {
  /** What the confirming button says ("Cancel booking", "Reject"). */
  confirm: string;
  busy: boolean;
  onConfirm: (reason: string) => void;
  onKeep: () => void;
}) {
  const [reason, setReason] = useState('');
  return (
    <form
      class="reason-form stack"
      aria-label={t('action.cancel.reason')}
      onSubmit={(e) => {
        e.preventDefault();
        if (reason.trim()) props.onConfirm(reason.trim());
      }}
    >
      <strong>{t('action.cancel.reason')}</strong>
      <div class="chips">
        {REASONS.map((key) => (
          <button type="button" aria-pressed={reason === t(key)} onClick={() => setReason(t(key))}>
            {t(key)}
          </button>
        ))}
      </div>
      <Field
        label={t('cancel.reason')}
        value={reason}
        maxLength={200}
        onInput={(e) => setReason(e.currentTarget.value)}
      />
      <div class="actions spread">
        <button type="button" onClick={props.onKeep}>
          {t('cancel.keep')}
        </button>
        <button type="submit" class="danger" disabled={props.busy || !reason.trim()}>
          {props.confirm}
        </button>
      </div>
    </form>
  );
}
