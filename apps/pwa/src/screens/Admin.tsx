/** Doctor-only: Staff accounts and Phones (PRD §9: users, devices, revoke). */
import { useEffect, useState } from 'preact/hooks';
import { type DeviceInfo, type Invite, uuidv7 } from '@yegna/shared/client';
import { Field, Screen, errorText, useAction } from '../components/ui.tsx';
import { t } from '../i18n/index.ts';
import { formatInstant } from '../lib/format.ts';
import { back } from '../lib/router.ts';
import { session } from '../lib/session.ts';

interface UserRow {
  id: string;
  name: string;
  role: 'doctor' | 'staff';
  disabledAt: number | null;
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

/** The link a person opens to choose their own PIN (Welcome → JoinForm). */
function inviteUrl(token: string): string {
  return `${location.origin}${location.pathname}#/join/${token}`;
}

/**
 * A fresh invite: QR code to scan from the Doctor's screen, or the link sent by Telegram, the
 * phone's share sheet, or copied. The QR library loads only here.
 */
function InviteCard(props: { name: string; token: string; doctor: boolean; onClose: () => void }) {
  const url = inviteUrl(props.token);
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    void import('uqr').then(({ renderSVG }) => setQr(renderSVG(url, { border: 2 })));
  }, [url]);
  const canShare = typeof navigator !== 'undefined' && 'share' in navigator;
  return (
    <section class="invite-card" aria-label={t('invite.title', { name: props.name })}>
      <h2>{t('invite.title', { name: props.name })}</h2>
      <p class="muted">{props.doctor ? t('invite.doctorBody') : t('invite.body', { name: props.name })}</p>
      {qr ? <div class="invite-qr" dangerouslySetInnerHTML={{ __html: qr }} /> : null}
      {/* A Doctor's link opens the Doctor's account: scanned from this screen only, never sent. */}
      {props.doctor ? null : (
        <div class="actions">
          {canShare ? (
            <button
              type="button"
              class="primary"
              onClick={() => void navigator.share({ title: t('app.name'), url }).catch(() => undefined)}
            >
              {t('invite.share')}
            </button>
          ) : null}
          <a
            class="button"
            href={`https://t.me/share/url?url=${encodeURIComponent(url)}`}
            target="_blank"
            rel="noopener"
          >
            {t('invite.telegram')}
          </a>
          <button
            type="button"
            onClick={() =>
              void navigator.clipboard?.writeText(url).then(
                () => setCopied(true),
                () => undefined,
              )
            }
          >
            {copied ? t('invite.copied') : t('invite.copy')}
          </button>
        </div>
      )}
      {props.doctor ? null : <input class="invite-url" readOnly value={url} aria-label={t('invite.copy')} />}
      <button type="button" class="link" onClick={props.onClose}>
        {t('common.close')}
      </button>
    </section>
  );
}

export function Users() {
  const { items, error: loadError, reload } = useList<UserRow>('/admin/users');
  const [name, setName] = useState('');
  const [invite, setInvite] = useState<{ name: string; token: string; doctor: boolean } | null>(null);
  const { busy, error, setError, run } = useAction();

  function add(e: Event) {
    e.preventDefault();
    if (!name.trim()) return setError(t('error.required'));
    void run(async () => {
      const res = await session.authed<{ invite?: Invite }>('/admin/users', {
        body: { id: uuidv7(), name },
      });
      if (res.invite) setInvite({ name: name.trim(), token: res.invite.token, doctor: false });
      setName('');
      await reload();
    });
  }

  function patch(id: string, body: object) {
    void run(async () => {
      await session.authed(`/admin/users/${id}`, { method: 'PATCH', body });
      await reload();
    });
  }

  function unlinkTelegram(u: UserRow) {
    if (!confirm(t('users.unlinkTelegram.confirm', { name: u.name }))) return;
    void run(async () => {
      await session.authed(`/admin/users/${u.id}/telegram/unlink`, { method: 'POST' });
      await reload();
    });
  }

  /** A new phone or a forgotten PIN: a fresh link, where they choose a new PIN. */
  function reinvite(u: UserRow) {
    void run(async () => {
      const res = await session.authed<Invite>(`/admin/users/${u.id}/invite`, { method: 'POST' });
      setInvite({ name: u.name, token: res.token, doctor: u.role === 'doctor' });
    });
  }

  return (
    <Screen title={t('settings.users')} back={back}>
      {invite ? <InviteCard {...invite} onClose={() => setInvite(null)} /> : null}
      <form onSubmit={add} class="stack card">
        <h2 class="step-title">{t('invite.addStaff')}</h2>
        <p class="muted small">{t('invite.nameOnly')}</p>
        <Field label={t('users.field.name')} value={name} onInput={(e) => setName(e.currentTarget.value)} />
        <button type="submit" class="primary" disabled={busy}>
          {t('users.add')}
        </button>
      </form>
      {error || loadError ? <p class="banner error">{error ?? loadError}</p> : null}
      <ul class="list">
        {(items ?? []).map((u) => (
          <li key={u.id}>
            <div>
              <strong>{u.name}</strong>
              <span class="muted">
                {' '}
                · {t(u.role === 'doctor' ? 'users.role.doctor' : 'users.role.staff')}
                {u.disabledAt ? ` · ${t('users.disabled')}` : ''}
                {u.telegramLinked ? ` · ${t('users.telegramLinked')}` : ''}
              </span>
            </div>
            {u.telegramLinked && u.id !== session.current.value?.user.id ? (
              <div class="actions">
                <button type="button" disabled={busy} onClick={() => unlinkTelegram(u)}>
                  {t('users.unlinkTelegram')}
                </button>
              </div>
            ) : null}
            {u.disabledAt ? null : (
              <div class="actions">
                <button type="button" disabled={busy} onClick={() => reinvite(u)}>
                  {t('invite.newPhone')}
                </button>
                {u.role === 'staff' ? (
                  <button type="button" disabled={busy} onClick={() => patch(u.id, { disabled: true })}>
                    {t('users.disable')}
                  </button>
                ) : null}
              </div>
            )}
            {u.disabledAt && u.role === 'staff' ? (
              <div class="actions">
                <button type="button" disabled={busy} onClick={() => patch(u.id, { disabled: false })}>
                  {t('users.enable')}
                </button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </Screen>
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
