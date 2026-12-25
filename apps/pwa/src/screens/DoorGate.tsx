/**
 * What the Doctor must answer or know (ADR 0014), over whatever is on screen: "Is this Hana?", a
 * stranger's wrong codes, the paper code still to be written. The screen below keeps its state, so a
 * half-typed booking is still there afterwards.
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { Door } from '@yegna/shared/client';
import { PinPad, Status, Step } from '../components/door.tsx';
import { ShownError, useAction } from '../components/ui.tsx';
import { t } from '../i18n/index.ts';
import { ApiError } from '../lib/api.ts';
import { doorWatch } from '../lib/door.ts';
import { formatInstant, initialOf } from '../lib/format.ts';
import { session } from '../lib/session.ts';
import { PaperCodeStep } from './Intro.tsx';

/** Older questions say when the code was used. */
const JUST_NOW_MS = 2 * 60_000;
const SETTLE_MS = 700;

export function DoorGate(props: { children: ComponentChildren }) {
  const waiting = doorWatch.waiting.value;
  const stranger = doorWatch.stranger.value;
  const [paperOpen, setPaperOpen] = useState(false);
  const paper = paperOpen || doorWatch.paperNeeded.value;
  const top = waiting ? (
    <IsThis key={waiting.id} request={waiting} />
  ) : stranger ? (
    <Stranger stranger={stranger} />
  ) : paper ? (
    <PaperNeeded onOpen={() => setPaperOpen(true)} onDone={() => setPaperOpen(false)} />
  ) : null;
  return (
    <>
      <div inert={top ? true : undefined}>{props.children}</div>
      {top ? (
        <div class="door-gate" role="dialog" aria-modal="true">
          {top}
        </div>
      ) : null}
    </>
  );
}

function IsThis(props: { request: Door['waiting'][number] }) {
  const { id, name, device, usedAt } = props.request;
  const { busy, error, run } = useAction();
  const [over, setOver] = useState(false);
  // It appears under a finger that was busy with something else: that tap must not say yes.
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(true), SETTLE_MS);
    return () => clearTimeout(timer);
  }, []);
  const answer = (yes: boolean) =>
    void run(async () => {
      try {
        await doorWatch.answer(props.request, yes);
      } catch (err) {
        if (!(err instanceof ApiError && err.code === 'join_ended')) throw err;
        setOver(true);
        throw new ShownError(t(yes ? 'ask.ended' : 'ask.tooLate'));
      }
    });
  return (
    <Status avatar={initialOf(name)} title={t('ask.title', { name })}>
      <p>
        {Date.now() - usedAt < JUST_NOW_MS
          ? t('ask.body', { name, device: t(`device.${device}`) })
          : t('ask.bodyAt', { name, device: t(`device.${device}`), when: formatInstant(usedAt) })}
      </p>
      {error ? (
        <p class="banner error" role="alert">
          {error}
        </p>
      ) : null}
      {over ? (
        <button type="button" class="primary" onClick={() => doorWatch.forget(id)}>
          {t('common.close')}
        </button>
      ) : (
        <>
          <button type="button" class="primary" disabled={busy || !settled} onClick={() => answer(true)}>
            {t('ask.yes', { name })}
          </button>
          <button type="button" class="link" disabled={busy || !settled} onClick={() => answer(false)}>
            {t('ask.no')}
          </button>
        </>
      )}
    </Status>
  );
}

function Stranger(props: { stranger: NonNullable<Door['stranger']> }) {
  const { at, kind } = props.stranger;
  return (
    <Status icon="shield" title={t('stranger.title')}>
      <p>{t(kind === 'phone' ? 'stranger.body' : 'stranger.bodyMany')}</p>
      <button type="button" class="primary" onClick={() => void doorWatch.strangerSeen(at)}>
        {t('stranger.good')}
      </button>
      <p class="muted small">{t('stranger.telegram')}</p>
    </Status>
  );
}

/** A Doctor from before paper codes, or one who closed the app before writing it down. */
function PaperNeeded(props: { onOpen: () => void; onDone: () => void }) {
  const [pin, setPin] = useState<string | null>(null);
  if (pin) return <PaperCodeStep pin={pin} kind="again" onDone={props.onDone} />;
  return (
    <AskPin
      title={t('paper.title')}
      sub={`${t('paper.body')} ${t('paper.pinFirst')}`}
      later={() => void doorWatch.paperLater().then(props.onDone)}
      onRight={(right) => {
        props.onOpen();
        setPin(right);
      }}
    />
  );
}

/** The Doctor's own PIN, checked on the phone (with its five-try pause) before anything is made. */
export function AskPin(props: {
  title: string;
  sub: string;
  later: () => void;
  onRight: (pin: string) => void;
}) {
  const [pin, setPin] = useState('');
  const { busy, error, setError, run } = useAction();
  const length = session.pinLength.value;
  const check = (value: string) =>
    void run(async () => {
      const res = await session.checkPin(value);
      if (res.ok) return props.onRight(value);
      setPin('');
      throw new ShownError(
        res.reason === 'locked'
          ? t('error.locked', { minutes: Math.ceil(res.retryAfterMs / 60_000) })
          : t('error.wrongPin'),
      );
    });
  return (
    <Step
      title={props.title}
      sub={props.sub}
      foot={
        <button type="button" class="link" disabled={busy} onClick={props.later}>
          {t('paper.later')}
        </button>
      }
    >
      <PinPad
        length={length}
        value={pin}
        disabled={busy}
        onInput={(v) => {
          setError(null);
          setPin(v);
          if (v.length === (length ?? 6)) check(v);
        }}
      />
      {error ? (
        <p class="banner error" role="alert">
          {error}
        </p>
      ) : null}
    </Step>
  );
}
