/** The server no longer knows an address this copy of the app asks for: get the new copy. */
import { useState } from 'preact/hooks';
import { Status } from '../components/door.tsx';
import { LanguageSwitch } from '../components/ui.tsx';
import { t } from '../i18n/index.ts';

const WAIT_MS = 15_000;

/** Fetches the new version and opens it. What is stored on the phone is not touched. */
async function update(): Promise<void> {
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    await registration?.update();
    const next = registration?.installing ?? registration?.waiting;
    if (next)
      await new Promise<void>((done) => {
        setTimeout(done, WAIT_MS);
        next.addEventListener('statechange', () => next.state === 'activated' && done());
      });
  } catch {
    // Offline, or no service worker: loading the page again is all there is to do.
  }
  location.reload();
}

export function UpdateNeeded() {
  const [busy, setBusy] = useState(false);
  return (
    <Status icon="device" title={t('update.title')}>
      <p>{t('update.body')}</p>
      <button
        type="button"
        class="primary"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void update();
        }}
      >
        {busy ? t('common.loading') : t('update.now')}
      </button>
      <LanguageSwitch />
    </Status>
  );
}
