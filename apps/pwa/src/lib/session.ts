/**
 * Device session (PRD §8 item 1, §7.9):
 * - join (a code, the Doctor's yes, a PIN), set up or come back with the paper code, all online
 *   (ADR 0014); then the device token stays on the device;
 * - lock after 24 h without use; open with the fingerprint or the PIN, checked on the device, so it
 *   works offline; five wrong PINs ⇒ five-minute local lockout;
 * - `401 revoked` from the server ⇒ wipe everything and return to the code screen.
 */
import { signal } from '@preact/signals';
import {
  DOCTOR_PIN_LENGTH,
  type DeviceKind,
  type EnrolResponse,
  type JoinStatus,
  type SessionUser,
  type SetupRequest,
  uuidv7,
} from '@yegna/shared/client';
import { calendarPref, locale } from '../i18n/index.ts';
import { ApiError, type ApiOptions, api } from './api.ts';
import { type YegnaDb, db as defaultDb } from './db.ts';
import { type FingerprintKey, askFingerprint, createFingerprint } from './fingerprint.ts';
import { type PinVerifier, checkVerifier, makeVerifier } from './pin.ts';

export const INACTIVITY_LOCK_MS = 24 * 60 * 60_000;
export const LOCAL_MAX_FAILURES = 5;
export const LOCAL_LOCKOUT_MS = 5 * 60_000;
/** Don't write "last active" more often than this. */
const TOUCH_EVERY_MS = 60_000;

export interface StoredSession {
  token: string;
  deviceId: string;
  user: SessionUser;
}

/** A phone on its way in. Kept on the device, so closing the app does not lose the place. */
interface Pending {
  kind: 'setup' | 'join' | 'recover';
  secret: string;
  /** The setup link's own user id: asked again with the same one if the answer got lost. */
  userId?: string;
}

/** The last screens after coming in: fingerprint, paper code, "You are in". */
export type Intro = { kind: Pending['kind']; pin: string };

const randomHex = (n: number) =>
  Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, '0')).join('');

interface LocalLock {
  failures: number;
  lockedUntil: number | null;
}

export type AuthStatus = 'loading' | 'signedOut' | 'locked' | 'ready';

export type UnlockResult =
  | { ok: true }
  | { ok: false; reason: 'wrong'; left: number }
  | { ok: false; reason: 'locked'; retryAfterMs: number };

/** An unanswered way in keeps its secret until it is over, whatever else is tried in between. */
const PENDING = { join: 'pending', setup: 'pendingSetup', recover: 'pendingRecover' } as const;
const PENDING_KEYS = Object.values(PENDING);
/** Phones correct their clocks by a little all the time. */
const CLOCK_SLACK_MS = 60 * 60_000;

export function createSession(deps: { db?: YegnaDb; fetchImpl?: typeof fetch; now?: () => number } = {}) {
  const store = deps.db ?? defaultDb;
  const now = deps.now ?? Date.now;
  const status = signal<AuthStatus>('loading');
  const current = signal<StoredSession | null>(null);
  /** Shown once on the first screen after a remote sign-out. */
  const notice = signal<'revoked' | null>(null);
  /** Set right after coming in; the app shows those last screens first. Never stored. */
  const intro = signal<Intro | null>(null);
  /** This phone's code was right and the Doctor has not answered, or said yes and the PIN is open. */
  const pendingJoin = signal(false);
  /** The key for opening with a finger on this address, when it is turned on. */
  const fingerprint = signal<FingerprintKey | null>(null);
  /** How many numbers this person's PIN has; null for a PIN made before that was kept. */
  const pinLength = signal<number | null>(null);
  const paperCode = signal(false);
  let lastTouch = 0;
  // A wipe in another context (the service worker after a 401) signs this one out too.
  // One channel per device store: the page and the service worker share the store 'yegna'.
  const channel =
    typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(`${SESSION_CHANNEL}:${store.name}`);
  if (channel) {
    channel.onmessage = (event: MessageEvent<SessionMessage>) => {
      if (event.data?.type === 'wiped' && current.value) signedOutHere(event.data.reason);
      // Someone came in through another window of this app: one phone, one person.
      if (event.data?.type === 'joined') void init({ use: false });
    };
  }

  function applyPrefs(user: SessionUser) {
    locale.value = user.locale;
    calendarPref.value = user.calendar;
  }

  /**
   * Loads the session stored on the device. The page counts this as use (it opened); the service
   * worker passes `{ use: false }` and re-reads before every run, so a background sync never keeps
   * the 24 h lock away (PRD §8) and never acts on a session the page has since replaced.
   */
  async function init({ use = true }: { use?: boolean } = {}): Promise<void> {
    const saved = await store.getMeta<StoredSession>('session');
    if (!saved) {
      current.value = null;
      notice.value = (await store.getMeta<'revoked'>('notice')) ?? null;
      pendingJoin.value = (await store.getMeta<Pending>(PENDING.join)) !== undefined;
      status.value = 'signedOut';
      return;
    }
    const key = await store.getMeta<FingerprintKey>('fingerprint');
    // Made on another address (the app moved): it can't be asked for here, so the PIN opens.
    fingerprint.value = key && typeof location !== 'undefined' && key.host === location.hostname ? key : null;
    await readPinLength(saved.user.role);
    paperCode.value = (await store.getMeta<boolean>('paperCode')) === true;
    current.value = saved;
    applyPrefs(saved.user);
    const lastActive = (await store.getMeta<number>('lastActiveAt')) ?? 0;
    status.value = isIdle(lastActive) ? 'locked' : 'ready';
    if (use && status.value === 'ready') await touch(true);
  }

  /** 24 h without use; or the phone's clock was turned back, which must not keep the app open. */
  const isIdle = (lastActive: number) =>
    now() - lastActive > INACTIVITY_LOCK_MS || lastActive - now() > CLOCK_SLACK_MS;

  /** While a PIN change has no answer, two PINs may be right: only an equal length can be shown. */
  async function readPinLength(role: SessionUser['role']): Promise<void> {
    const verifier = await store.getMeta<PinVerifier>('pinVerifier');
    const next = await store.getMeta<PinVerifier>('pinNext');
    const length = verifier?.length ?? (role === 'doctor' ? DOCTOR_PIN_LENGTH : null);
    pinLength.value = next && next.length !== length ? null : length;
  }

  /** Whether the Doctor has a paper code, as last heard: without one, signing out is for good. */
  async function setPaperCode(has: boolean): Promise<void> {
    if (paperCode.value === has || !current.value) return;
    paperCode.value = has;
    await store.setMeta('paperCode', has);
  }

  async function start(res: EnrolResponse, pin: string, kind: Pending['kind']): Promise<void> {
    const verifier = await makeVerifier(pin);
    let taken = false;
    await store.transaction('rw', store.tables, async () => {
      const there = await store.getMeta<StoredSession>('session');
      // Someone else came in through another window meanwhile: their unsent bookings are theirs.
      if ((taken = there !== undefined && there.user.id !== res.user.id)) return;
      // Nothing of an earlier person may stay behind, whatever a late answer wrote.
      if (!there) await clearAll();
      await store.setMeta('session', res satisfies StoredSession);
      await store.setMeta('pinVerifier', verifier);
      await store.setMeta('localLock', { failures: 0, lockedUntil: null } satisfies LocalLock);
      await store.setMeta('lastActiveAt', now());
      await store.meta.bulkDelete([...PENDING_KEYS, 'notice', 'pinNext']);
    });
    if (taken) return init();
    pinLength.value = pin.length;
    fingerprint.value = null;
    pendingJoin.value = false;
    intro.value = { kind, pin };
    current.value = res;
    applyPrefs(res.user);
    notice.value = null;
    status.value = 'ready';
    channel?.postMessage({ type: 'joined' } satisfies SessionMessage);
  }

  /** Everything except this phone's own number (it counts wrong codes, and names nobody). */
  async function clearAll(): Promise<void> {
    const phoneId = await store.getMeta<string>('phoneId');
    await Promise.all(store.tables.map((t) => t.clear()));
    if (phoneId) await store.setMeta('phoneId', phoneId);
  }

  const call = <T>(path: string, opts: ApiOptions = {}) =>
    api<T>(path, { ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}), ...opts });

  /** The secret for this way in: the same one again after a lost answer, otherwise a new one. */
  async function pendingFor(kind: Pending['kind'], fresh = false): Promise<Pending> {
    const saved = await store.getMeta<Pending>(PENDING[kind]);
    if (saved && !fresh) return saved;
    const made: Pending = { kind, secret: randomHex(32), ...(kind === 'setup' ? { userId: uuidv7() } : {}) };
    await store.setMeta(PENDING[kind], made);
    return made;
  }

  /** Whether a setup was sent from this phone and its answer never came. */
  const setupUnanswered = async () => (await store.getMeta<Pending>(PENDING.setup)) !== undefined;
  /** The same for the paper code: it may be used up already, so checking it first would refuse it. */
  const recoverUnanswered = async () => (await store.getMeta<Pending>(PENDING.recover)) !== undefined;

  async function setup(input: Omit<SetupRequest, 'userId' | 'secret'>): Promise<void> {
    const { secret, userId } = await pendingFor('setup');
    const res = await call<EnrolResponse>('/setup', { body: { ...input, secret, userId } });
    await start(res, input.pin, 'setup');
  }

  /** Sends the Doctor's 6 numbers. After this the phone only waits. */
  let lastCode: string | null = null;
  async function useCode(code: string, device: DeviceKind): Promise<void> {
    let phoneId = await store.getMeta<string>('phoneId');
    if (!phoneId) await store.setMeta('phoneId', (phoneId = randomHex(16)));
    const { secret } = await pendingFor('join', lastCode !== code);
    lastCode = code;
    try {
      await call('/join/code', { body: { code, secret, phoneId, device } });
      pendingJoin.value = true;
    } catch (err) {
      // No answer: the code may have been taken, so the same secret is sent with it again.
      if (!(err instanceof ApiError && err.code === 'offline')) lastCode = null;
      throw err;
    }
  }

  async function joinStatus(): Promise<JoinStatus> {
    const saved = await store.getMeta<Pending>(PENDING.join);
    if (!saved) return { state: 'ended' };
    return call<JoinStatus>('/join/status', { body: { secret: saved.secret } });
  }

  /** The Doctor said yes: with a PIN chosen, this phone is in. */
  async function finishJoin(pin: string): Promise<void> {
    const { secret } = await pendingFor('join');
    await start(await call<EnrolResponse>('/join/finish', { body: { secret, pin } }), pin, 'join');
  }

  /** The request is over, or the person has a new code: back to the code screen. */
  async function forgetJoin(): Promise<void> {
    lastCode = null;
    await store.meta.delete(PENDING.join);
    pendingJoin.value = false;
  }

  const checkPaperCode = (code: string) => call('/recover/check', { body: { code } });

  /** The Doctor on a new phone, with the paper code and a new PIN. */
  async function recover(code: string, pin: string, device: DeviceKind): Promise<void> {
    const { secret } = await pendingFor('recover');
    await start(
      await call<EnrolResponse>('/recover', { body: { code, secret, pin, device } }),
      pin,
      'recover',
    );
  }

  async function opened(): Promise<void> {
    await store.setMeta('localLock', { failures: 0, lockedUntil: null } satisfies LocalLock);
    status.value = 'ready';
    await touch(true);
  }

  async function turnOnFingerprint(): Promise<boolean> {
    if (!current.value) return false;
    const key = await createFingerprint(current.value.user.name);
    if (!key) return false;
    await store.setMeta('fingerprint', key);
    fingerprint.value = key;
    return true;
  }

  async function turnOffFingerprint(): Promise<void> {
    await store.meta.delete('fingerprint');
    fingerprint.value = null;
  }

  /** Opens the lock screen with a finger. Needs no network. */
  async function unlockWithFingerprint(): Promise<boolean> {
    if (!fingerprint.value || !(await askFingerprint(fingerprint.value))) return false;
    await opened();
    return true;
  }

  /** This person's PIN, checked on the device (offline too); five wrong ones pause it. */
  async function checkPin(pin: string): Promise<UnlockResult> {
    const lock = (await store.getMeta<LocalLock>('localLock')) ?? { failures: 0, lockedUntil: null };
    const t = now();
    if (lock.lockedUntil && lock.lockedUntil > t)
      return { ok: false, reason: 'locked', retryAfterMs: lock.lockedUntil - t };
    const verifier = await store.getMeta<PinVerifier>('pinVerifier');
    const next = await store.getMeta<PinVerifier>('pinNext');
    if (
      (verifier && (await checkVerifier(pin, verifier))) ||
      (next !== undefined && (await checkVerifier(pin, next)))
    ) {
      await store.setMeta('localLock', { failures: 0, lockedUntil: null } satisfies LocalLock);
      return { ok: true };
    }
    const failures = (lock.lockedUntil && lock.lockedUntil <= t ? 0 : lock.failures) + 1;
    if (failures >= LOCAL_MAX_FAILURES) {
      await store.setMeta('localLock', {
        failures: 0,
        lockedUntil: t + LOCAL_LOCKOUT_MS,
      } satisfies LocalLock);
      return { ok: false, reason: 'locked', retryAfterMs: LOCAL_LOCKOUT_MS };
    }
    await store.setMeta('localLock', { failures, lockedUntil: null } satisfies LocalLock);
    return { ok: false, reason: 'wrong', left: LOCAL_MAX_FAILURES - failures };
  }

  async function unlock(pin: string): Promise<UnlockResult> {
    const res = await checkPin(pin);
    if (res.ok) await opened();
    return res;
  }

  /**
   * Change one's own PIN (online). Wrong current PINs count toward the same local lockout as the
   * lock screen; the server checks the current PIN too (and rate-limits it). On success the
   * server signs out this account's other phones, and this phone's unlock check is replaced.
   */
  async function changePin(currentPin: string, nextPin: string): Promise<UnlockResult> {
    const res = await checkPin(currentPin);
    if (!res.ok) return res;
    // Kept before asking: if the answer is lost, the server may have either PIN, so both open here.
    const next = await makeVerifier(nextPin);
    const before = await store.getMeta<PinVerifier>('pinNext');
    await store.setMeta('pinNext', next);
    try {
      await authed('/me/pin', { body: { currentPin, pin: nextPin } });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'offline') {
        if (current.value) await readPinLength(current.value.user.role);
      } else if (current.value) {
        // Refused: nothing changed on the server.
        if (before) await store.setMeta('pinNext', before);
        else await store.meta.delete('pinNext');
      }
      throw err;
    }
    await store.transaction('rw', store.meta, async () => {
      await store.setMeta('pinVerifier', next);
      await store.meta.delete('pinNext');
    });
    pinLength.value = nextPin.length;
    return res;
  }

  /** Record use. Call on interactions; writes at most once a minute. Never opens a locked app. */
  async function touch(force = false): Promise<void> {
    if (status.value !== 'ready') return;
    const t = now();
    if (!force && t - lastTouch < TOUCH_EVERY_MS) return;
    // Left open on a screen for a day: the first touch locks it instead of counting as use.
    if (!force) await checkIdle();
    if (status.value !== 'ready') return;
    lastTouch = t;
    await store.setMeta('lastActiveAt', t);
  }

  /** Lock if the device has been idle for 24 h (call when the app becomes visible). */
  async function checkIdle(): Promise<void> {
    if (status.value !== 'ready') return;
    const lastActive = (await store.getMeta<number>('lastActiveAt')) ?? 0;
    if (isIdle(lastActive) && status.value === 'ready') status.value = 'locked';
  }

  /** Remove everything this app keeps on the device, and tell other contexts (page ⇄ service worker). */
  async function wipe(reason: 'revoked' | null = null): Promise<void> {
    await store.transaction('rw', store.tables, async () => {
      await clearAll();
      // Told also when the app was closed as it happened (the service worker found out).
      if (reason) await store.setMeta('notice', reason);
    });
    signedOutHere(reason);
    channel?.postMessage({ type: 'wiped', reason } satisfies SessionMessage);
  }

  /** The person's own choice. The server is told when it can be reached; the phone does not wait. */
  async function signOut(): Promise<void> {
    const token = current.value?.token;
    if (token) void call('/me/sign-out', { method: 'POST', token }).catch(() => undefined);
    await wipe();
  }

  /** The person read why this phone was signed out. */
  async function noticeSeen(): Promise<void> {
    notice.value = null;
    await store.meta.delete('notice');
  }

  function signedOutHere(reason: 'revoked' | null) {
    current.value = null;
    intro.value = null;
    fingerprint.value = null;
    pinLength.value = null;
    pendingJoin.value = false;
    status.value = 'signedOut';
    notice.value = reason;
  }

  /**
   * Authenticated API call. A 401 wipes the device (PRD §7.9), but only if the token that was
   * refused is still the one stored: a page or service worker holding an older session must never
   * wipe a newer one.
   */
  async function authed<T>(path: string, opts: Omit<ApiOptions, 'token'> = {}): Promise<T> {
    const token = current.value?.token ?? null;
    try {
      return await call<T>(path, { ...opts, token });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        const stored = await store.getMeta<StoredSession>('session');
        if (stored && stored.token === token) await wipe(err.code === 'revoked' ? 'revoked' : null);
        // The service worker was told first, and has wiped the store already.
        else if (!stored && current.value) signedOutHere(err.code === 'revoked' ? 'revoked' : null);
      }
      throw err;
    }
  }

  async function updateUser(user: SessionUser): Promise<void> {
    if (!current.value) return;
    current.value = { ...current.value, user };
    applyPrefs(user);
    await store.setMeta('session', current.value);
  }

  return {
    status,
    current,
    notice,
    noticeSeen,
    init,
    intro,
    pendingJoin,
    fingerprint,
    pinLength,
    setup,
    setupUnanswered,
    recoverUnanswered,
    paperCode,
    setPaperCode,
    signOut,
    useCode,
    joinStatus,
    finishJoin,
    forgetJoin,
    checkPaperCode,
    recover,
    turnOnFingerprint,
    turnOffFingerprint,
    unlockWithFingerprint,
    checkPin,
    unlock,
    touch,
    checkIdle,
    wipe,
    authed,
    updateUser,
    changePin,
  };
}

export type Session = ReturnType<typeof createSession>;

const SESSION_CHANNEL = 'yegna-session';
type SessionMessage = { type: 'wiped'; reason: 'revoked' | null } | { type: 'joined' };
export const session = createSession();
