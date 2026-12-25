/**
 * The last screens of coming in, once the phone has its device token (ADR 0014): the fingerprint
 * (skipped silently on phones that can't), the Doctor's paper code, "You are in". Closing the app here
 * loses nothing: the paper code is asked for again (screens/DoorGate.tsx) and the fingerprint is in
 * Settings.
 */
import { useEffect, useState } from 'preact/hooks';
import { FingerStep, PaperStrip, Status, Step } from '../components/door.tsx';
import { useAction } from '../components/ui.tsx';
import { t } from '../i18n/index.ts';
import { doorWatch } from '../lib/door.ts';
import { fingerprintAvailable } from '../lib/fingerprint.ts';
import { initialOf } from '../lib/format.ts';
import { goInstead } from '../lib/router.ts';
import { type Intro as IntroState, session } from '../lib/session.ts';

export function Intro(props: { intro: IntroState }) {
  const { kind, pin } = props.intro;
  const [finger, setFinger] = useState<boolean | null>(null);
  useEffect(() => {
    void fingerprintAvailable().then(setFinger);
  }, []);
  const leave = (to: 'home' | 'wizard') => {
    goInstead(to);
    session.intro.value = null;
  };

  if (finger === null) return <p class="loading">{t('common.loading')}</p>;
  if (finger)
    return (
      <FingerStep
        {...(kind === 'setup' ? { progress: { at: 3, of: 4 } } : {})}
        onDone={() => setFinger(false)}
      />
    );
  if (kind === 'join') return <YouAreIn onShow={() => leave('home')} />;
  return <PaperCodeStep pin={pin} kind={kind} onDone={() => leave(kind === 'setup' ? 'wizard' : 'home')} />;
}

function YouAreIn(props: { onShow: () => void }) {
  const name = session.current.value?.user.name ?? '';
  return (
    <Status avatar={initialOf(name)} title={t('in.title', { name })}>
      <p>{t('in.body')}</p>
      <button type="button" class="primary" onClick={props.onShow}>
        {t('in.show')}
      </button>
    </Status>
  );
}

/** Makes a paper code with the PIN just typed and shows it once. */
export function PaperCodeStep(props: {
  pin: string;
  kind: 'setup' | 'recover' | 'again';
  onDone: () => void;
}) {
  const [code, setCode] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  const make = () =>
    void run(async () => {
      const res = await session.authed<{ code: string }>('/admin/paper-code', { body: { pin: props.pin } });
      setCode(res.code);
    });
  useEffect(make, []);
  const written = () =>
    void run(async () => {
      await session.authed('/admin/paper-code/written', { method: 'POST' });
      doorWatch.paperWritten();
      props.onDone();
    });
  const back = props.kind === 'recover';
  return (
    <Step
      title={t(back ? 'back.doneTitle' : 'paper.title')}
      sub={t(back ? 'back.doneBody' : 'paper.body')}
      {...(props.kind === 'setup' ? { progress: { at: 4, of: 4 } } : {})}
      foot={
        code ? (
          <button type="button" class="primary" disabled={busy} onClick={written}>
            {t('paper.written')}
          </button>
        ) : error ? (
          <button type="button" class="primary" disabled={busy} onClick={make}>
            {t('common.retry')}
          </button>
        ) : null
      }
    >
      {back ? <p class="center">{t('back.newCode')}</p> : null}
      {code ? <PaperStrip code={code} /> : error ? null : <p class="muted center">{t('common.loading')}</p>}
      {code ? <p class="muted center">{t('paper.keep')}</p> : null}
      {error ? (
        <p class="banner error" role="alert">
          {error}
        </p>
      ) : null}
    </Step>
  );
}
