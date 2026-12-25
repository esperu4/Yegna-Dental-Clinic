/**
 * The building blocks of coming in (ADR 0014, docs/design/joining-screens.png): one question per
 * screen, a green band on top, the answer in the middle, one big button at the bottom.
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { formatRecoveryCode, isTrivialPin } from '@yegna/shared/client';
import { t } from '../i18n/index.ts';
import { session } from '../lib/session.ts';
import { Icon, type IconName } from './icons.tsx';
import { LanguageSwitch } from './ui.tsx';

/** Moves the screen reader (and the page) to a new step's title. */
function useFocusTitle(title: string) {
  const ref = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    if (!document.activeElement || document.activeElement === document.body)
      ref.current?.focus({ preventScroll: true });
  }, [title]);
  return ref;
}

/** One question. `at` of `of` small steps when there are several. */
export function Step(props: {
  title: string;
  sub?: string | undefined;
  art?: ComponentChildren;
  progress?: { at: number; of: number };
  back?: (() => void) | undefined;
  children?: ComponentChildren;
  foot?: ComponentChildren;
}) {
  const title = useFocusTitle(props.title);
  return (
    <main class="step">
      <header class="step-band">
        <div class="step-top">
          {props.back ? (
            <button type="button" class="icon" onClick={props.back} aria-label={t('common.back')}>
              <Icon name="back" size={24} />
            </button>
          ) : (
            <span class="step-brand">{t('app.name')}</span>
          )}
          <LanguageSwitch />
        </div>
        {props.progress ? (
          <div
            class="step-progress"
            role="img"
            aria-label={t('wizard.step', { n: props.progress.at, total: props.progress.of })}
          >
            {Array.from({ length: props.progress.of }, (_, i) => (
              <span class={i < props.progress!.at ? 'on' : undefined} />
            ))}
          </div>
        ) : null}
        {props.art}
        <h1 ref={title} tabIndex={-1}>
          {props.title}
        </h1>
        {props.sub ? <p>{props.sub}</p> : null}
      </header>
      <div class="step-body">{props.children}</div>
      {props.foot ? <div class="step-foot">{props.foot}</div> : null}
    </main>
  );
}

/** One thing to know, in the middle of the screen: "Closed", "The code is right". */
export function Status(props: {
  icon?: IconName;
  avatar?: string;
  tone?: 'good' | 'bad';
  title: string;
  children?: ComponentChildren;
}) {
  const title = useFocusTitle(props.title);
  return (
    <main class="notice">
      {props.icon ? (
        <span class={`notice-icon ${props.tone ?? 'good'}`} aria-hidden="true">
          <Icon name={props.icon} size={40} />
        </span>
      ) : null}
      {props.avatar ? (
        <span class="avatar big" aria-hidden="true">
          {props.avatar}
        </span>
      ) : null}
      <h1 ref={title} tabIndex={-1}>
        {props.title}
      </h1>
      {props.children}
    </main>
  );
}

export function Dots() {
  return (
    <span class="wait-dots" aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

/** Dots and round number keys; a real keyboard works too. `length` null: 4 to 6 numbers. */
export function PinPad(props: {
  length: number | null;
  value: string;
  onInput: (v: string) => void;
  onEnter?: () => void;
  shown?: boolean;
  disabled?: boolean;
}) {
  const max = props.length ?? 6;
  const { value } = props;
  const type = (d: string) => {
    if (!props.disabled && value.length < max) props.onInput(value + d);
  };
  const erase = () => {
    if (!props.disabled) props.onInput(value.slice(0, -1));
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (/^\d$/.test(e.key)) type(e.key);
      else if (e.key === 'Backspace') erase();
      // Enter on a focused button presses that button.
      else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) props.onEnter?.();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  const dots = props.length ?? Math.max(4, value.length);
  return (
    <div class="pinpad">
      <p class="visually-hidden" role="status">
        {t('pin.typed', { n: value.length, total: max })}
      </p>
      <div class="pin-dots" aria-hidden="true">
        {Array.from({ length: dots }, (_, i) => (
          <span class={i < value.length ? 'on' : undefined}>
            {props.shown && i < value.length ? value[i] : null}
          </span>
        ))}
      </div>
      <div class="pin-keys">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <button type="button" disabled={props.disabled} onClick={() => type(d)}>
            {d}
          </button>
        ))}
        <span />
        <button type="button" disabled={props.disabled} onClick={() => type('0')}>
          0
        </button>
        <button
          type="button"
          class="erase"
          disabled={props.disabled}
          onClick={erase}
          aria-label={t('pin.erase')}
        >
          <Icon name="erase" size={26} />
        </button>
      </div>
    </div>
  );
}

/** Choosing a PIN. The Doctor types it twice (`twice`); a crew member once. */
export function ChoosePin(props: {
  length: number;
  twice?: boolean;
  title: string;
  sub: string;
  art?: ComponentChildren;
  progress?: { at: number; of: number };
  back?: (() => void) | undefined;
  busy: boolean;
  error: string | null;
  onDone: (pin: string) => void;
}) {
  const [first, setFirst] = useState<string | null>(null);
  const [pin, setPin] = useState('');
  const [shown, setShown] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const again = first !== null;

  function next() {
    if (props.busy) return;
    if (pin.length !== props.length)
      return setProblem(t(props.length === 4 ? 'error.fourDigits' : 'error.doctorPinFormat'));
    if (isTrivialPin(pin)) {
      setPin('');
      return setProblem(t('error.pinTrivial'));
    }
    if (props.twice && !again) {
      setFirst(pin);
      return setPin('');
    }
    if (again && pin !== first) {
      setFirst(null);
      setPin('');
      return setProblem(t('error.pinMismatch'));
    }
    props.onDone(pin);
  }

  const goBack = again
    ? () => {
        setFirst(null);
        setPin('');
        setProblem(null);
      }
    : props.back;
  const error = problem ?? props.error;
  return (
    <Step
      title={again ? t('pin.again') : props.title}
      sub={again ? t('pin.againBody') : props.sub}
      art={again ? null : props.art}
      {...(props.progress ? { progress: props.progress } : {})}
      back={goBack}
      foot={
        <button type="button" class="primary" disabled={props.busy} onClick={next}>
          {props.busy ? t('common.loading') : t('common.next')}
        </button>
      }
    >
      <PinPad
        length={props.length}
        value={pin}
        shown={shown}
        disabled={props.busy}
        onEnter={next}
        onInput={(v) => {
          setProblem(null);
          setPin(v);
        }}
      />
      <button type="button" class="link" aria-pressed={shown} onClick={() => setShown(!shown)}>
        {t(shown ? 'pin.hide' : 'pin.show')}
      </button>
      {error ? (
        <p class="banner error" role="alert">
          {error}
        </p>
      ) : null}
    </Step>
  );
}

/** "Open with your finger?" The caller shows it only on phones that can. */
export function FingerStep(props: { progress?: { at: number; of: number }; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function use() {
    setBusy(true);
    const ok = await session.turnOnFingerprint();
    setBusy(false);
    if (ok) props.onDone();
    else setFailed(true);
  }
  return (
    <Step
      title={t('finger.title')}
      sub={t('finger.body')}
      {...(props.progress ? { progress: props.progress } : {})}
      foot={
        <>
          <button type="button" class="primary" disabled={busy} onClick={() => void use()}>
            {t('finger.use')}
          </button>
          <button type="button" class="link" disabled={busy} onClick={props.onDone}>
            {t('finger.later')}
          </button>
        </>
      }
    >
      <span class="finger-mark" aria-hidden="true">
        <Icon name="finger" size={72} />
      </span>
      {failed ? (
        <p class="banner warn" role="alert">
          {t('finger.failed')}
        </p>
      ) : null}
    </Step>
  );
}

/** The strip of paper with the Doctor's code on it. */
export function PaperStrip(props: { code: string }) {
  return (
    <p class="paper-code" aria-label={t('paper.label')} role="group">
      {formatRecoveryCode(props.code)}
    </p>
  );
}

/** Six boxes in two threes over one real field, so typing, pasting and the phone's keyboard work. */
export function CodeBoxes(props: { value: string; wrong: boolean; onInput: (v: string) => void }) {
  const id = useId();
  const ref = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => ref.current?.focus({ preventScroll: true }), []);
  return (
    <div class={`code-boxes${props.wrong ? ' wrong' : ''}`}>
      <label class="visually-hidden" for={id}>
        {t('door.codeLabel')}
      </label>
      <input
        id={id}
        ref={ref}
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]*"
        maxLength={7}
        value={props.value}
        aria-invalid={props.wrong || undefined}
        onInput={(e) => {
          const v = e.currentTarget.value.replace(/\D/g, '').slice(0, 6);
          e.currentTarget.value = v;
          props.onInput(v);
        }}
      />
      <CodeDigits code={props.value} />
    </div>
  );
}

export function CodeDigits(props: { code: string }) {
  return (
    <span class="code-digits" aria-hidden="true">
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <span class={i === props.code.length ? 'here' : undefined}>{props.code[i] ?? ''}</span>
      ))}
    </span>
  );
}
