/** Doctor-only: the crew (ADR 0014) and Phones (PRD §9: users, devices, revoke). */
import { useEffect, useRef, useState } from 'preact/hooks';
import { type DeviceInfo, JOIN_CODE_TTL_MS, type JoinCode, uuidv7 } from '@yegna/shared/client';
import { utcToLocal } from '@yegna/time';
import { CodeDigits, Dots, Step } from '../components/door.tsx';
import { Icon } from '../components/icons.tsx';
import { Field, Screen, errorText, useAction } from '../components/ui.tsx';
import { t } from '../i18n/index.ts';
import { doorWatch } from '../lib/door.ts';
import { formatDate, formatInstant, initialOf } from '../lib/format.ts';
import { back } from '../lib/router.ts';
import { session } from '../lib/session.ts';

interface Person {
  id: string;
  name: string;
  role: 'doctor' | 'staff';
  disabledAt: number | null;
  /** When they last joined on a phone that is still in; null before that. */
  joinedAt: number | null;
  telegramLinked: boolean;
}

function useList<T>(path: string) {
  const [items, setItems] = useState<T[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = () =>
    session
      .authed<T[]>(path)
      .then(setItems)
      .catch((e) => setError(errorText(e)));
  useEffect(() => {
    void reload();
  }, [path]);
  return { items, error, reload };
}

/** Joined this long ago is still "just now". */
const JUST_NOW_MS = 10 * 60_000;
const TOAST_MS = 6_000;

type View =
  { at: 'list' } | { at: 'add' } | { at: 'code'; person: { id: string; name: string }; code: JoinCode };

/** "Your crew" (ADR 0014): the Doctor alone adds, lets in and removes people. */
export function Crew() {
  const { items, error: loadError, reload } = useList<Person>('/admin/users');
  const [view, setView] = useState<View>({ at: 'list' });
  const [open, setOpen] = useState<Person | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const action = useAction();
  const answers = doorWatch.answered.value;

  // Someone was just let in: they choose a PIN now, and then count as joined.
  useEffect(() => {
    if (answers.length) void reload();
  }, [answers.length]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  const getCode = (person: { id: string; name: string }) =>
    action.run(async () => {
      const code = await session.authed<JoinCode>(`/admin/users/${person.id}/code`, { method: 'POST' });
      setOpen(null);
      setView({ at: 'code', person, code });
    });
  const toList = () => {
    action.setError(null);
    setView({ at: 'list' });
    void reload();
  };

  if (view.at === 'add')
    return (
      <AddPerson
        back={toList}
        busy={action.busy}
        error={action.error}
        setError={action.setError}
        onName={(person) =>
          void action.run(async () => {
            await session.authed('/admin/users', { body: person });
            const code = await session.authed<JoinCode>(`/admin/users/${person.id}/code`, { method: 'POST' });
            setView({ at: 'code', person, code });
          })
        }
      />
    );
  if (view.at === 'code')
    return (
      <CodeView
        key={view.code.id}
        name={view.person.name}
        code={view.code}
        busy={action.busy}
        error={action.error}
        onNew={() => void getCode(view.person)}
        back={toList}
      />
    );

  const people = (items ?? []).filter((u) => !u.disabledAt);
  const doctor = people.find((u) => u.role === 'doctor');
  const crew = people.filter((u) => u.role !== 'doctor');
  const letIn = new Set(answers.filter((x) => x.yes).map((x) => x.userId));
  const joined = (u: Person): string => {
    if (letIn.has(u.id) || (u.joinedAt && Date.now() - u.joinedAt < JUST_NOW_MS)) return t('crew.joinedNow');
    return u.joinedAt
      ? t('crew.joined', { date: formatDate(utcToLocal(u.joinedAt).date) })
      : t('crew.notJoined');
  };
  const error = action.error ?? loadError;
  return (
    <Screen title={t('crew.title')} back={back}>
      {error && !open ? (
        <p class="banner error" role="alert">
          {error}
        </p>
      ) : null}
      <ul class="crew">
        {doctor ? (
          <li class="crew-card">
            <Face name={doctor.name} />
            <span class="crew-who">
              <strong>{doctor.name}</strong>
              <span class="muted small">{t('crew.you')}</span>
            </span>
          </li>
        ) : null}
        {crew.map((u) => (
          <li key={u.id}>
            <button
              type="button"
              class="crew-card"
              onClick={() => {
                action.setError(null);
                setOpen(u);
              }}
            >
              <Face name={u.name} />
              <span class="crew-who">
                <strong>{u.name}</strong>
                <span class="muted small">{joined(u)}</span>
              </span>
              <Icon name={letIn.has(u.id) ? 'check' : 'forward'} size={letIn.has(u.id) ? 22 : 18} />
            </button>
          </li>
        ))}
      </ul>
      <p class="toast-place" role="status">
        {toast ? (
          <span class="toast">
            <Icon name="check" size={18} />
            {toast}
          </span>
        ) : null}
      </p>
      {items && !crew.length && !toast ? <p class="muted center crew-empty">{t('crew.empty')}</p> : null}
      <button
        type="button"
        class="primary crew-add"
        onClick={() => {
          action.setError(null);
          setToast(null);
          setView({ at: 'add' });
        }}
      >
        <Icon name="plus" />
        {t('crew.add')}
      </button>
      {open ? (
        <PersonSheet
          person={open}
          busy={action.busy}
          error={action.error}
          onClose={() => setOpen(null)}
          onCode={() => void getCode(open)}
          onUnlink={() =>
            void action.run(async () => {
              await session.authed(`/admin/users/${open.id}/telegram/unlink`, { method: 'POST' });
              setOpen(null);
              await reload();
            })
          }
          onRemove={() =>
            void action.run(async () => {
              await session.authed(`/admin/users/${open.id}`, { method: 'PATCH', body: { disabled: true } });
              setToast(t('crew.out', { name: open.name }));
              setOpen(null);
              await reload();
            })
          }
        />
      ) : null}
    </Screen>
  );
}

function Face(props: { name: string }) {
  return (
    <span class="avatar" aria-hidden="true">
      {initialOf(props.name)}
    </span>
  );
}

function AddPerson(props: {
  back: () => void;
  busy: boolean;
  error: string | null;
  setError: (e: string | null) => void;
  onName: (person: { id: string; name: string }) => void;
}) {
  const [name, setName] = useState('');
  // The same id if the answer got lost and the button is touched again: one person, not two.
  const [id] = useState(() => uuidv7());
  return (
    <Step
      title={t('crew.add')}
      back={props.back}
      foot={
        <button type="submit" form="add-person" class="primary" disabled={props.busy}>
          {props.busy ? t('common.loading') : t('crew.getCode')}
        </button>
      }
    >
      <form
        id="add-person"
        class="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return props.setError(t('error.required'));
          props.onName({ id, name: name.trim() });
        }}
      >
        <Field
          label={t('crew.theirName')}
          value={name}
          maxLength={80}
          autoComplete="off"
          autoFocus
          onInput={(e) => setName(e.currentTarget.value)}
        />
        {props.error ? (
          <p class="banner error" role="alert">
            {props.error}
          </p>
        ) : null}
        <ul class="can">
          <li>
            <Icon name="check" />
            {t('crew.can')}
          </li>
          <li class="muted">
            <Icon name="lock" />
            {t('crew.cannot')}
          </li>
        </ul>
      </form>
    </Step>
  );
}

/**
 * One person's code: the numbers, how much time is left, and the same as a QR code. "Is this Hana?"
 * comes over this screen (DoorGate) and leads back to the list. The QR library loads only here.
 */
function CodeView(props: {
  name: string;
  code: JoinCode;
  busy: boolean;
  error: string | null;
  onNew: () => void;
  back: () => void;
}) {
  const { name, code } = props;
  const [qr, setQr] = useState<string | null>(null);
  const [dead, setDead] = useState(false);
  const [listed, setListed] = useState(false);
  const door = doorWatch.door.value;
  const isOpen = door?.open.includes(code.id) ?? false;
  const isWaiting = door?.waiting.some((w) => w.id === code.id) ?? false;
  const answer = doorWatch.answered.value.find((x) => x.id === code.id);

  useEffect(() => {
    // After `#`, so the numbers never reach any server's address log.
    const url = `${location.origin}${location.pathname}#/join/${code.code}`;
    void import('uqr').then(({ renderSVG }) => setQr(renderSVG(url, { border: 2 })));
    void doorWatch.check();
    // Counted from now, not from the clock's time: many phones' clocks are wrong by more than that.
    const timer = setTimeout(() => setDead(true), JOIN_CODE_TTL_MS);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => (dead ? undefined : doorWatch.watchCode()), [dead]);
  useEffect(() => {
    if (answer) props.back();
    else if (isOpen || isWaiting) setListed(true);
    // Gone from the server's list without an answer: someone's wrong guesses cancelled it.
    else if (listed) setDead(true);
  }, [answer, isOpen, isWaiting]);

  return (
    <Step title={t('crew.codeTitle', { name })} back={props.back}>
      {dead ? (
        <>
          <p class="banner warn" role="status">
            {t('crew.codeDead')}
          </p>
          <button type="button" class="primary" disabled={props.busy} onClick={props.onNew}>
            {t('crew.newCode')}
          </button>
        </>
      ) : (
        <>
          <p class="code-big">
            <span class="visually-hidden">{code.code.split('').join(' ')}</span>
            <CodeDigits code={code.code} />
          </p>
          <span class="time-left" aria-hidden="true">
            <i style={{ animationDuration: `${JOIN_CODE_TTL_MS}ms` }} />
          </span>
          <p class="center muted">{t('crew.codeOnce')}</p>
          {qr ? <div class="code-qr" aria-hidden="true" dangerouslySetInnerHTML={{ __html: qr }} /> : null}
          <p class="center">{t('crew.codeHow', { name })}</p>
          <p class="waiting-for" role="status">
            <Dots />
            {t('crew.waitingFor', { name })}
          </p>
        </>
      )}
      {props.error ? (
        <p class="banner error" role="alert">
          {props.error}
        </p>
      ) : null}
    </Step>
  );
}

function PersonSheet(props: {
  person: Person;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onCode: () => void;
  onUnlink: () => void;
  onRemove: () => void;
}) {
  const { name, joinedAt, telegramLinked } = props.person;
  const [removing, setRemoving] = useState(false);
  const title = removing ? t('crew.removeTitle', { name }) : name;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), [removing]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && props.onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <div class="sheet-backdrop" onClick={(e) => e.target === e.currentTarget && props.onClose()}>
      <section class="sheet stack crew-sheet" role="dialog" aria-modal="true" aria-label={title}>
        <h2 class="step-title" ref={heading} tabIndex={-1}>
          {title}
        </h2>
        {removing ? (
          <>
            <p>{t('crew.removeBody', { name })}</p>
            <button type="button" class="danger-fill" disabled={props.busy} onClick={props.onRemove}>
              {t('crew.removeYes', { name })}
            </button>
            <button type="button" class="link" disabled={props.busy} onClick={props.onClose}>
              {t('crew.removeNo', { name })}
            </button>
          </>
        ) : (
          <>
            <button type="button" class="secondary" disabled={props.busy} onClick={props.onCode}>
              <Icon name="device" />
              {joinedAt ? t('crew.newPhone', { name }) : t('crew.getCode')}
            </button>
            {telegramLinked ? (
              <button
                type="button"
                disabled={props.busy}
                onClick={() => {
                  if (confirm(t('users.unlinkTelegram.confirm', { name }))) props.onUnlink();
                }}
              >
                {t('users.unlinkTelegram')}
              </button>
            ) : null}
            <button type="button" class="danger-fill" disabled={props.busy} onClick={() => setRemoving(true)}>
              <Icon name="exit" />
              {t('crew.remove')}
            </button>
            <button type="button" class="link" onClick={props.onClose}>
              {t('common.close')}
            </button>
          </>
        )}
        {props.error ? (
          <p class="banner error" role="alert">
            {props.error}
          </p>
        ) : null}
      </section>
    </div>
  );
}

export function Devices() {
  const { items, error: loadError, reload } = useList<DeviceInfo>('/admin/devices');
  const { busy, error, run } = useAction();
  const mine = session.current.value?.deviceId;

  function revoke(d: DeviceInfo) {
    if (!confirm(t('devices.revoke.confirm', { label: d.label }))) return;
    void run(async () => {
      await session.authed(`/admin/devices/${d.id}/revoke`, { method: 'POST' });
      await reload();
    });
  }

  return (
    <Screen title={t('settings.devices')} back={back}>
      {error || loadError ? <p class="banner error">{error ?? loadError}</p> : null}
      <ul class="list">
        {(items ?? []).map((d) => (
          <li key={d.id}>
            <div>
              <strong>{d.label}</strong>
              <span class="muted"> · {d.userName}</span>
              <div class="muted small">
                {d.id === mine
                  ? t('devices.thisPhone')
                  : d.revokedAt
                    ? t('devices.revoked')
                    : d.lastSeenAt
                      ? t('devices.lastSeen', { when: formatInstant(d.lastSeenAt) })
                      : t('devices.never')}
              </div>
            </div>
            {d.id !== mine && !d.revokedAt ? (
              <div class="actions">
                <button type="button" class="danger" disabled={busy} onClick={() => revoke(d)}>
                  {t('devices.revoke')}
                </button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </Screen>
  );
}
