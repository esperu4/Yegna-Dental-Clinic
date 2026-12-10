/**
 * First screen on a phone that is not signed in (owner's redesign, 2026-12-10: no codes to type,
 * no PINs handed over):
 * - by default: tap your name, then type your PIN (names from GET /names; typing is the fallback
 *   when offline or when your name is not listed);
 * - `#/setup/<code>`, the Doctor's setup link: name and a 6-digit PIN, nothing else;
 * - `#/join/<token>`, an invite from the Doctor: "Welcome, Hana" and choose a PIN.
 * A link's secret is taken out of the address bar at once, so it is not kept in the history.
 * The phone's name in Settings → Phones is made up from the person and the device.
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { DOCTOR_PIN_LENGTH, type JoinInfo, isTrivialPin } from '@yegna/shared/client';
import { Field, LanguageSwitch, PinField, pinProblem, useAction } from '../components/ui.tsx';
import { calendarPref, locale, t } from '../i18n/index.ts';
import { ApiError, api } from '../lib/api.ts';
import { initialOf } from '../lib/format.ts';
import { go, route, routeParam } from '../lib/router.ts';
import { session } from '../lib/session.ts';

/** "Hana · Android": how this phone shows in the Doctor's list of phones. */
export function deviceLabelFor(
  name: string,
  userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent,
) {
  const kind = /iPhone/.test(userAgent)
    ? 'iPhone'
    : /iPad/.test(userAgent)
      ? 'iPad'
      : /Android/.test(userAgent)
        ? 'Android'
        : /Windows/.test(userAgent)
          ? 'Windows'
          : /Mac/.test(userAgent)
            ? 'Mac'
            : 'Phone';
  return `${name.trim()} · ${kind}`.slice(0, 60);
}

type Link = { kind: 'setup' | 'join'; secret: string } | null;

/** A setup or invite link this page was opened with, read once. */
function takeLink(): Link {
  const kind = route.value;
  const secret = routeParam.value;
  if ((kind === 'setup' || kind === 'join') && secret) return { kind, secret };
  return null;
}

function ToothMark() {
  return (
    <div class="welcome-mark" aria-hidden="true">
      <svg viewBox="0 0 32 32" width="64" height="64" fill="none" stroke="currentColor" stroke-width="1.4">
        <path d="M10 4c-4 0-6 3-6 7 0 5 2 7 3 11 1 4 2 6 3.5 6s2-3 2.5-6c.4-2 1.2-3 3-3s2.6 1 3 3c.5 3 1 6 2.5 6s2.5-2 3.5-6c1-4 3-6 3-11 0-4-2-7-6-7-2.5 0-3.6 1.2-6 1.2S12.5 4 10 4Z" />
      </svg>
    </div>
  );
}

/** The signed-out screens' frame: a green band with the mark and title, the form on a card. */
function AuthShell(props: {
  title: string;
  subtitle?: string | undefined;
  back?: (() => void) | undefined;
  children: ComponentChildren;
}) {
  return (
    <main class="auth">
      <header class="auth-hero">
        <div class="auth-top">
          {props.back ? (
            <button type="button" class="icon" onClick={props.back} aria-label={t('common.back')}>
              ‹
            </button>
          ) : (
            <span class="auth-brand">{t('app.name')}</span>
          )}
          <LanguageSwitch />
        </div>
        <ToothMark />
        <h1>{props.title}</h1>
        {props.subtitle ? <p>{props.subtitle}</p> : null}
      </header>
      <section class="auth-card stack">{props.children}</section>
    </main>
  );
}

export function Welcome() {
  const [link, setLink] = useState(takeLink);
  const [manualSetup, setManualSetup] = useState(false);
  // A link opened while this screen is already up (an installed app, or the same tab) arrives as a
  // route change: read it then too, and take the secret out of the address bar.
  const pending = route.value === 'setup' || route.value === 'join' ? takeLink() : null;
  useEffect(() => {
    if (!pending && !link) return;
    if (pending) setLink(pending);
    history.replaceState(null, '', location.pathname + location.search);
    route.value = 'home';
    routeParam.value = null;
  }, [pending?.secret]);

  if (link?.kind === 'join') return <JoinForm token={link.secret} />;
  if (link?.kind === 'setup' || manualSetup)
    return <SetupForm code={link?.secret ?? null} back={link ? undefined : () => setManualSetup(false)} />;
  return <SignIn onSetup={() => setManualSetup(true)} />;
}

/** Tap your name, then your PIN. */
function SignIn(props: { onSetup: () => void }) {
  const [names, setNames] = useState<string[] | null>(null);
  const [setupNeeded, setSetupNeeded] = useState(false);
  const [name, setName] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    api<string[]>('/names')
      .then(setNames)
      .catch(() => setNames([]));
    api<{ needed: boolean }>('/setup')
      .then((r) => setSetupNeeded(r.needed))
      .catch(() => setSetupNeeded(false));
  }, []);

  if (name !== null || typing)
    return (
      <PinSignIn
        name={name}
        back={() => {
          setName(null);
          setTyping(false);
        }}
      />
    );

  return (
    <AuthShell title={setupNeeded ? t('welcome.title') : t('welcome.who')}>
      {session.notice.value === 'revoked' ? <p class="banner warn">{t('error.revoked')}</p> : null}
      {setupNeeded ? (
        <>
          <p class="welcome-lead">{t('welcome.notSetUp')}</p>
          <button type="button" class="link" onClick={props.onSetup}>
            {t('welcome.haveCode')}
          </button>
        </>
      ) : (
        <>
          {names === null ? <p class="muted">{t('common.loading')}</p> : null}
          <div class="name-list">
            {names?.map((n) => (
              <button type="button" class="name-pick" onClick={() => setName(n)}>
                <span class="avatar" aria-hidden="true">
                  {initialOf(n)}
                </span>
                <span>{n}</span>
              </button>
            ))}
          </div>
          <button type="button" class="link" onClick={() => setTyping(true)}>
            {t('welcome.notListed')}
          </button>
        </>
      )}
    </AuthShell>
  );
}

function PinSignIn(props: { name: string | null; back: () => void }) {
  const [name, setName] = useState(props.name ?? '');
  const [pin, setPin] = useState('');
  const { busy, error, setError, run } = useAction();
  function submit(e: Event) {
    e.preventDefault();
    if (!name.trim()) return setError(t('error.required'));
    const problem = pinProblem(pin);
    if (problem) return setError(t(problem));
    void run(() => session.enrol({ name, pin, deviceLabel: deviceLabelFor(name) }));
  }
  return (
    <AuthShell title={props.name ?? t('enrol.title')} back={props.back}>
      <form onSubmit={submit} class="stack">
        {props.name ? null : (
          <Field
            label={t('field.name')}
            value={name}
            autoComplete="name"
            onInput={(e) => setName(e.currentTarget.value)}
          />
        )}
        <PinField
          label={props.name ? t('welcome.pinFor', { name: props.name }) : t('field.pin')}
          value={pin}
          onInput={setPin}
          autoFocus
        />
        {error ? <p class="banner error">{error}</p> : null}
        <button type="submit" class="primary" disabled={busy}>
          {busy ? t('common.loading') : t('welcome.signIn')}
        </button>
      </form>
    </AuthShell>
  );
}

/** The Doctor's setup link (or a code typed by hand): name and a 6-digit PIN. */
function SetupForm(props: { code: string | null; back: (() => void) | undefined }) {
  const [code, setCode] = useState(props.code ?? '');
  const [name, setName] = useState('');
  const [pin, setPin] = useState('');
  const [repeat, setRepeat] = useState('');
  const { busy, error, setError, run } = useAction();
  function submit(e: Event) {
    e.preventDefault();
    if (!code.trim() || !name.trim()) return setError(t('error.required'));
    const problem = pinProblem(pin, repeat);
    if (problem) return setError(t(problem));
    if (pin.length !== DOCTOR_PIN_LENGTH) return setError(t('error.pinDoctorLength'));
    if (isTrivialPin(pin)) return setError(t('error.pinTrivial'));
    void run(async () => {
      await session.setup({
        code: code.trim(),
        name,
        pin,
        deviceLabel: deviceLabelFor(name),
        locale: locale.value,
        calendar: calendarPref.value,
      });
      // First run: the short guided setup (PRD §8 item 2).
      go('wizard');
    });
  }
  return (
    <AuthShell title={t('setup.welcome')} subtitle={t('setup.short')} back={props.back}>
      <form onSubmit={submit} class="stack">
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
          value={name}
          autoComplete="name"
          onInput={(e) => setName(e.currentTarget.value)}
        />
        <PinField label={t('field.doctorPin')} value={pin} onInput={setPin} />
        <PinField label={t('field.pinRepeat')} value={repeat} onInput={setRepeat} />
        {error ? <p class="banner error">{error}</p> : null}
        <button type="submit" class="primary" disabled={busy}>
          {busy ? t('common.loading') : t('common.start')}
        </button>
      </form>
    </AuthShell>
  );
}

/** An invite from the Doctor: "Welcome, Hana", then choose a PIN. */
function JoinForm(props: { token: string }) {
  const [info, setInfo] = useState<JoinInfo | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [pin, setPin] = useState('');
  const [repeat, setRepeat] = useState('');
  const { busy, error, setError, run } = useAction();
  useEffect(() => {
    api<JoinInfo>('/join/info', { body: { token: props.token } })
      .then(setInfo)
      .catch((err) =>
        err instanceof ApiError && err.code === 'invite_invalid' ? setInvalid(true) : setInfo(null),
      );
  }, []);
  function submit(e: Event) {
    e.preventDefault();
    if (!info) return;
    const problem = pinProblem(pin, repeat);
    if (problem) return setError(t(problem));
    // Six digits for everyone who joins from a link (the sign-in screen lists names).
    if (pin.length !== DOCTOR_PIN_LENGTH) return setError(t('error.pinSixDigits'));
    if (isTrivialPin(pin)) return setError(t('error.pinTrivial'));
    void run(() => session.join({ token: props.token, pin, deviceLabel: deviceLabelFor(info.name) }));
  }
  return (
    <AuthShell
      title={info ? t('join.title', { name: info.name }) : t('welcome.title')}
      subtitle={info ? t('join.body') : undefined}
    >
      {invalid ? (
        <p class="banner warn">{t('join.invalid')}</p>
      ) : !info ? (
        <p class="muted">{t('common.loading')}</p>
      ) : (
        <form onSubmit={submit} class="stack">
          <PinField label={t('field.pin6')} value={pin} onInput={setPin} autoFocus />
          <PinField label={t('field.pinRepeat')} value={repeat} onInput={setRepeat} />
          {error ? <p class="banner error">{error}</p> : null}
          <button type="submit" class="primary" disabled={busy}>
            {busy ? t('common.loading') : t('common.start')}
          </button>
        </form>
      )}
    </AuthShell>
  );
}
