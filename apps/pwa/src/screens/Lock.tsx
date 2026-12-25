/**
 * Every morning (ADR 0014): one touch opens the app, also with no internet; the PIN is the backup.
 * Shown after 24 h without use. Everything is checked on the phone.
 */
import { useState } from 'preact/hooks';
import { utcToLocal } from '@yegna/time';
import { PinPad } from '../components/door.tsx';
import { Icon } from '../components/icons.tsx';
import { LanguageSwitch } from '../components/ui.tsx';
import { t } from '../i18n/index.ts';
import { initialOf } from '../lib/format.ts';
import { session } from '../lib/session.ts';

export function Lock() {
  const user = session.current.value?.user;
  const name = user?.name ?? '';
  const length = session.pinLength.value;
  const canTouch = session.fingerprint.value !== null;
  // Without a paper code the Doctor could never come back: signing out is not offered.
  const stuck = user?.role === 'doctor' && !session.paperCode.value;
  const [usePin, setUsePin] = useState(!canTouch);
  const [forgot, setForgot] = useState(false);
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function touch() {
    setBusy(true);
    setError(null);
    const ok = await session.unlockWithFingerprint();
    setBusy(false);
    if (!ok) setError(t('finger.failed'));
  }

  async function open(value: string) {
    if (busy || value.length < 4) return;
    setBusy(true);
    const res = await session.unlock(value);
    setBusy(false);
    setPin('');
    if (res.ok) return;
    setError(
      res.reason === 'locked'
        ? t('error.locked', { minutes: Math.ceil(res.retryAfterMs / 60_000) })
        : t('error.wrongPin'),
    );
  }

  return (
    <main class="lock">
      <div class="lock-top">
        <LanguageSwitch />
      </div>
      <span class="avatar big" aria-hidden="true">
        {initialOf(name)}
      </span>
      <h1>{t(utcToLocal(Date.now()).minutes < 12 * 60 ? 'lock.morning' : 'lock.hello', { name })}</h1>
      {forgot ? (
        <div class="lock-forgot">
          <p>
            {t(stuck ? 'lock.noPaper' : user?.role === 'doctor' ? 'lock.forgotDoctor' : 'lock.forgotCrew')}
          </p>
          {stuck ? null : (
            <button type="button" class="danger" onClick={() => void session.signOut()}>
              {t('settings.signOut')}
            </button>
          )}
          <button type="button" class="link" onClick={() => setForgot(false)}>
            {t('common.back')}
          </button>
        </div>
      ) : usePin ? (
        <>
          <p>{t('lock.title')}</p>
          <PinPad
            length={length}
            value={pin}
            disabled={busy}
            onEnter={() => void open(pin)}
            onInput={(v) => {
              setError(null);
              setPin(v);
              if (length && v.length === length) void open(v);
            }}
          />
          {error ? (
            <p class="lock-error" role="alert">
              {error}
            </p>
          ) : null}
          {length === null ? (
            <button
              type="button"
              class="lock-open"
              disabled={busy || pin.length < 4}
              onClick={() => void open(pin)}
            >
              {t('lock.unlock')}
            </button>
          ) : null}
          <div class="lock-links">
            {canTouch ? (
              <button type="button" class="link" onClick={() => setUsePin(false)}>
                {t('lock.useFinger')}
              </button>
            ) : null}
            <button type="button" class="link" onClick={() => setForgot(true)}>
              {t('lock.forgot')}
            </button>
          </div>
        </>
      ) : (
        <>
          <button
            type="button"
            class="lock-finger"
            disabled={busy}
            aria-label={t('lock.touch')}
            onClick={() => void touch()}
          >
            <Icon name="finger" size={84} />
          </button>
          <p aria-hidden="true">{t('lock.touch')}</p>
          {error ? (
            <p class="lock-error" role="alert">
              {error}
            </p>
          ) : null}
          <button type="button" class="link" onClick={() => setUsePin(true)}>
            {t('lock.usePin')}
          </button>
        </>
      )}
    </main>
  );
}
