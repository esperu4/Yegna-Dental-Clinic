/**
 * A phone that is not signed in (ADR 0014). It shows a stranger nothing: no names, only a question.
 * - by default "Do you have a code?": 6 numbers from the Doctor, then wait for the Doctor's yes, then
 *   a PIN. `#/join/<6 numbers>` (the QR code) fills them in and sends them;
 * - `#/setup/<code>`, the Doctor's one-time setup link: name, PIN, fingerprint, paper code;
 * - "I am the Doctor, I have a paper code": the way back in on a new phone.
 * What follows `#/` is taken out of the address bar at once, so it is not kept in the history.
 */
import { useEffect, useState } from 'preact/hooks';
import {
  CREW_PIN_LENGTH,
  DOCTOR_PIN_LENGTH,
  type DeviceKind,
  JOIN_CODE_PATTERN,
  RECOVERY_CODE_LENGTH,
  formatRecoveryCode,
  normalizeRecoveryCode,
} from '@yegna/shared/client';
import { ChoosePin, CodeBoxes, Dots, Status, Step } from '../components/door.tsx';
import { Icon } from '../components/icons.tsx';
import { Field, LanguageSwitch, errorText, useAction } from '../components/ui.tsx';
import { calendarPref, locale, localePicked, t } from '../i18n/index.ts';
import { ApiError, api } from '../lib/api.ts';
import { initialOf } from '../lib/format.ts';
import { preferences } from '../lib/preferences.ts';
import { route, routeParam } from '../lib/router.ts';
import { session } from '../lib/session.ts';

/** What kind of phone this is, as the Doctor's question names it. */
export function deviceKind(
  userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent,
): DeviceKind {
  if (/iPhone/.test(userAgent)) return 'iPhone';
  if (/iPad/.test(userAgent)) return 'iPad';
  if (/Android/.test(userAgent)) return 'Android';
  if (/Windows/.test(userAgent)) return 'Windows';
  if (/Mac/.test(userAgent)) return 'Mac';
  return 'Phone';
}

/** The account's own language comes with it; one chosen on these screens a moment ago wins. */
function keepPickedLanguage(): void {
  const picked = localePicked.value;
  if (picked && picked !== locale.value) void preferences.set({ locale: picked });
}

type Link = { kind: 'setup' | 'join'; secret: string } | null;

/** The setup link or QR code this page was opened with, read once. */
function takeLink(): Link {
  const kind = route.value;
  const secret = routeParam.value;
  if (kind === 'setup' && secret) return { kind, secret };
  if (kind === 'join' && secret && JOIN_CODE_PATTERN.test(secret)) return { kind, secret };
  return null;
}

export function Welcome() {
  const [link, setLink] = useState(takeLink);
  const [paper, setPaper] = useState(false);
  const [typedSetup, setTypedSetup] = useState(false);
  // A link opened while this screen is already up (an installed app, or the same tab) arrives as a
  // route change: read it then too.
  const arrived = route.value === 'setup' || route.value === 'join';
  useEffect(() => {
    if (!arrived) return;
    const next = takeLink();
    if (next) {
      setLink(next);
      void session.noticeSeen();
    }
    history.replaceState(null, '', location.pathname + location.search);
    route.value = 'home';
    routeParam.value = null;
  }, [arrived]);
  // Scanned numbers are sent once. Back on the code screen later, they must not cost a try.
  const waiting = session.pendingJoin.value;
  useEffect(() => {
    if (waiting) setLink(null);
  }, [waiting]);

  if (link?.kind === 'setup' || typedSetup)
    return (
      <DoctorSignsUp
        code={link?.kind === 'setup' ? link.secret : null}
        leave={() => {
          setLink(null);
          setTypedSetup(false);
        }}
      />
    );
  if (session.notice.value === 'revoked') return <SignedOut />;
  if (waiting) return <Waiting />;
  if (paper) return <DoctorComesBack back={() => setPaper(false)} />;
  return (
    <CodeScreen
      key={link?.secret}
      scanned={link?.secret ?? null}
      onPaper={() => {
        setLink(null);
        setPaper(true);
      }}
      onSetup={() => setTypedSetup(true)}
    />
  );
}

function ToothMark() {
  return (
    <span class="step-tooth" aria-hidden="true">
      <Icon name="tooth" size={56} />
    </span>
  );
}

const minutesFor = (err: ApiError) => Math.max(1, Math.ceil((err.retryAfterMs ?? 60_000) / 60_000));

/** Too many wrong codes. Opens by itself when the time is over. */
function Closed(props: { minutes: number; onOpen: () => void }) {
  const [minutes, setMinutes] = useState(props.minutes);
  useEffect(() => {
    const timer = setTimeout(() => (minutes > 1 ? setMinutes(minutes - 1) : props.onOpen()), 60_000);
    return () => clearTimeout(timer);
  }, [minutes]);
  return (
    <Status icon="lock" tone="bad" title={t('door.closedTitle')}>
      <p>{t('door.closedBody')}</p>
      <p class="muted">{t('door.closedFor', { minutes })}</p>
      <LanguageSwitch />
    </Status>
  );
}

function CodeScreen(props: { scanned: string | null; onPaper: () => void; onSetup: () => void }) {
  const [code, setCode] = useState(props.scanned ?? '');
  const [left, setLeft] = useState<number | null>(null);
  const [closed, setClosed] = useState<number | null>(null);
  const [notSetUp, setNotSetUp] = useState(false);
  const { busy, error, setError, run } = useAction();

  function join() {
    if (busy || code.length !== 6) return;
    void run(async () => {
      try {
        await session.useCode(code, deviceKind());
      } catch (err) {
        if (!(err instanceof ApiError)) throw err;
        if (err.code === 'locked') setClosed(minutesFor(err));
        else if (err.code === 'code_invalid') setLeft(err.triesLeft ?? 1);
        else throw err;
      }
    });
  }
  useEffect(() => {
    // The numbers were scanned from the Doctor's screen: nothing left to type.
    if (props.scanned) join();
    api<{ needed: boolean }>('/setup')
      .then((r) => setNotSetUp(r.needed))
      .catch(() => undefined);
  }, []);

  if (closed !== null)
    return (
      <Closed
        minutes={closed}
        onOpen={() => {
          setClosed(null);
          setLeft(null);
          setCode('');
        }}
      />
    );
  if (notSetUp)
    return (
      <Step
        title={t('app.name')}
        sub={t('welcome.notSetUp')}
        art={<ToothMark />}
        foot={
          <button type="button" class="link" onClick={props.onSetup}>
            {t('welcome.haveCode')}
          </button>
        }
      />
    );
  return (
    <Step
      title={t('door.codeTitle')}
      sub={t('door.codeSub')}
      art={<ToothMark />}
      foot={
        <>
          {code.length === 6 && left === null ? (
            <button type="submit" form="join-code" class="primary" disabled={busy}>
              {busy ? t('common.loading') : t('door.join')}
            </button>
          ) : null}
          <button type="button" class="link small" onClick={props.onPaper}>
            {t('door.paperLink')}
          </button>
        </>
      }
    >
      <form
        id="join-code"
        class="stack"
        onSubmit={(e) => {
          e.preventDefault();
          join();
        }}
      >
        <CodeBoxes
          value={code}
          wrong={left !== null}
          onInput={(v) => {
            // After a wrong code the next key starts a new one.
            setCode(left !== null && v.length === 6 ? '' : v);
            setLeft(null);
            setError(null);
          }}
        />
        {left !== null ? (
          <>
            <p class="wrong-code" role="alert">
              {left === 1 ? t('door.wrongLast') : t('door.wrong', { n: left })}
            </p>
            <p class="muted center">{t('door.nothing')}</p>
          </>
        ) : (
          <p class="muted center">{t('door.noCode')}</p>
        )}
        {error ? (
          <p class="banner error" role="alert">
            {error}
          </p>
        ) : null}
      </form>
    </Step>
  );
}

/** How often a waiting phone asks whether the Doctor answered: quickly at first, then gently. */
const askAgainMs = (waitedMs: number) => (waitedMs < 2 * 60_000 ? 2_500 : 10_000);

/** The code was right: wait for the Doctor's yes, then choose a PIN. */
function Waiting() {
  const [name, setName] = useState<string | null>(null);
  const [ended, setEnded] = useState(false);
  const [offline, setOffline] = useState(false);
  const { busy, error, run } = useAction();
  useEffect(() => {
    if (name !== null || ended) return;
    const since = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    async function ask() {
      clearTimeout(timer);
      try {
        const status = await session.joinStatus();
        if (stopped) return;
        setOffline(false);
        if (status.state === 'approved') return setName(status.name);
        if (status.state === 'ended') return setEnded(true);
      } catch {
        if (stopped) return;
        setOffline(true);
      }
      if (document.visibilityState === 'visible')
        timer = setTimeout(() => void ask(), askAgainMs(Date.now() - since));
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') void ask();
    };
    void ask();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [name, ended]);

  if (ended)
    return (
      <Status icon="exit" title={t('door.endedTitle')}>
        <p>{t('door.endedBody')}</p>
        <button type="button" class="primary" onClick={() => void session.forgetJoin()}>
          {t('door.newCode')}
        </button>
      </Status>
    );
  if (name !== null)
    return (
      <ChoosePin
        length={CREW_PIN_LENGTH}
        title={t('join.welcome', { name })}
        sub={t('pin.fourBody')}
        art={
          <span class="avatar big" aria-hidden="true">
            {initialOf(name)}
          </span>
        }
        busy={busy}
        error={error}
        onDone={(pin) =>
          void run(async () => {
            try {
              await session.finishJoin(pin);
              keepPickedLanguage();
            } catch (err) {
              if (err instanceof ApiError && err.code === 'join_ended') return setEnded(true);
              throw err;
            }
          })
        }
      />
    );
  return (
    <Status icon="shield" title={t('door.rightTitle')}>
      <p role="status">{offline ? t('door.offline') : t('door.rightBody')}</p>
      <Dots />
      <LanguageSwitch />
    </Status>
  );
}

function SignedOut() {
  return (
    <Status icon="exit" title={t('door.outTitle')}>
      <p>{t('door.outBody')}</p>
      <p class="muted">{t('door.outHelp')}</p>
      <button type="button" class="link" onClick={() => void session.noticeSeen()}>
        {t('door.newCode')}
      </button>
      <LanguageSwitch />
    </Status>
  );
}

/** The one-time setup link: welcome, name, PIN twice. The rest follows once in (screens/Intro.tsx). */
function DoctorSignsUp(props: { code: string | null; leave: () => void }) {
  const [at, setAt] = useState<'hello' | 'name' | 'pin'>('hello');
  const [code, setCode] = useState(props.code ?? '');
  const [name, setName] = useState('');
  const [closed, setClosed] = useState(false);
  const { busy, error, setError, run } = useAction();
  useEffect(() => {
    void (async () => {
      const { needed } = await api<{ needed: boolean }>('/setup');
      // Unless it was this very phone that set it up, and the answer got lost.
      if (!needed && !(await session.setupUnanswered())) setClosed(true);
    })().catch(() => undefined);
  }, []);

  if (closed)
    return (
      <Status icon="lock" title={t('door.closedTitle')}>
        <p>{t('doctor.closed')}</p>
        <button type="button" class="primary" onClick={props.leave}>
          {t('common.continue')}
        </button>
        <LanguageSwitch />
      </Status>
    );
  if (at === 'hello')
    return (
      <Step
        title={t('doctor.welcome')}
        sub={t('doctor.welcomeBody')}
        art={<img class="step-face" src="/art/doctor.svg" alt="" width="132" height="132" />}
        foot={
          <>
            <button type="button" class="primary" onClick={() => setAt('name')}>
              {t('common.start')}
            </button>
            <p class="muted small center">{t('doctor.once')}</p>
          </>
        }
      >
        <p class="center">{t('doctor.fourSteps')}</p>
      </Step>
    );
  if (at === 'name')
    return (
      <Step
        title={t('doctor.nameTitle')}
        progress={{ at: 1, of: 4 }}
        back={() => setAt('hello')}
        foot={
          <button type="submit" form="doctor-name" class="primary">
            {t('common.next')}
          </button>
        }
      >
        <form
          id="doctor-name"
          class="stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim() || !code.trim()) return setError(t('error.required'));
            setError(null);
            setAt('pin');
          }}
        >
          {props.code ? null : (
            <Field
              label={t('field.setupCode')}
              value={code}
              autoComplete="off"
              onInput={(e) => setCode(e.currentTarget.value)}
            />
          )}
          <Field
            label={t('field.name')}
            hint={t('doctor.nameHint')}
            value={name}
            maxLength={80}
            autoComplete="name"
            autoFocus
            onInput={(e) => setName(e.currentTarget.value)}
          />
          {error ? (
            <p class="banner error" role="alert">
              {error}
            </p>
          ) : null}
        </form>
      </Step>
    );
  return (
    <ChoosePin
      length={DOCTOR_PIN_LENGTH}
      twice
      title={t('pin.six')}
      sub={t('pin.sixBody')}
      progress={{ at: 2, of: 4 }}
      back={() => setAt('name')}
      busy={busy}
      error={error}
      onDone={(pin) =>
        void run(async () => {
          try {
            await session.setup({
              code: code.trim(),
              name: name.trim(),
              pin,
              deviceLabel: `${name.trim()} · ${deviceKind()}`.slice(0, 60),
              locale: locale.value,
              calendar: calendarPref.value,
            });
          } catch (err) {
            if (err instanceof ApiError && err.code === 'already_set_up') return setClosed(true);
            if (err instanceof ApiError && err.code === 'invalid_credentials')
              return setError(t('error.invalidCode'));
            throw err;
          }
        })
      }
    />
  );
}

/** The paper code on a new phone, then a new PIN. The new paper code follows in screens/Intro.tsx. */
function DoctorComesBack(props: { back: () => void }) {
  const [code, setCode] = useState('');
  const [right, setRight] = useState(false);
  const [closed, setClosed] = useState<number | null>(null);
  const { busy, error, setError, run } = useAction();

  const explain = (err: unknown) => {
    if (err instanceof ApiError && err.code === 'locked') return setClosed(minutesFor(err));
    setRight(false);
    setError(err instanceof ApiError && err.code === 'code_invalid' ? t('error.paperWrong') : errorText(err));
  };

  if (closed !== null) return <Closed minutes={closed} onOpen={() => setClosed(null)} />;
  if (right)
    return (
      <ChoosePin
        length={DOCTOR_PIN_LENGTH}
        twice
        title={t('pin.six')}
        sub={t('pin.sixNew')}
        back={() => setRight(false)}
        busy={busy}
        error={error}
        onDone={(pin) =>
          void run(async () => {
            try {
              await session.recover(code, pin, deviceKind());
              keepPickedLanguage();
            } catch (err) {
              // Offline: stay here, the same numbers can be sent again.
              if (err instanceof ApiError && err.code === 'offline') throw err;
              explain(err);
            }
          })
        }
      />
    );
  return (
    <Step
      title={t('back.title')}
      sub={t('back.body')}
      art={<img class="step-face" src="/art/doctor.svg" alt="" width="132" height="132" />}
      back={props.back}
      foot={
        <button
          type="submit"
          form="paper-code"
          class="primary"
          disabled={busy || code.length < RECOVERY_CODE_LENGTH}
        >
          {busy ? t('common.loading') : t('back.open')}
        </button>
      }
    >
      <form
        id="paper-code"
        class="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            try {
              // Sent before, and the answer never came: the code may be used up, but not for this phone.
              if (!(await session.recoverUnanswered())) await session.checkPaperCode(code);
              setRight(true);
            } catch (err) {
              explain(err);
            }
          });
        }}
      >
        <label class="field">
          <span class="visually-hidden">{t('paper.label')}</span>
          <input
            class="paper-code"
            value={formatRecoveryCode(code)}
            placeholder="···· ···· ····"
            autoComplete="off"
            autoCapitalize="characters"
            spellcheck={false}
            maxLength={16}
            onInput={(e) => {
              const v = normalizeRecoveryCode(e.currentTarget.value).slice(0, RECOVERY_CODE_LENGTH);
              e.currentTarget.value = formatRecoveryCode(v);
              setCode(v);
              setError(null);
            }}
          />
        </label>
        {error ? (
          <p class="banner error" role="alert">
            {error}
          </p>
        ) : null}
      </form>
    </Step>
  );
}
