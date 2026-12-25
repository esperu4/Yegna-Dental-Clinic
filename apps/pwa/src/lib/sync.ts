/**
 * Device sync (PRD §7.2–7.4). Every write goes to the working copy and the outbox at once, so the
 * UI never waits for the network; `syncNow` then sends the outbox and pulls changes.
 *
 * M1 runs this while the app is open and online (after each write, every 30 s, on `online` and
 * when the app becomes visible). The service worker, Background Sync and the status pill are M2.
 */
import { signal } from '@preact/signals';
import {
  MAX_OPS_PER_SYNC,
  type OpKind,
  PULL_ENTITIES,
  type PullEntity,
  type Role,
  type SyncOp,
  type SyncResponse,
  type WriteEntity,
  bookingWindowStart,
  rowKey,
  uuidv7,
} from '@yegna/shared/client';
import { ApiError } from './api.ts';
import { type Notice, type OutboxEntry, type YegnaDb, db as defaultDb } from './db.ts';
import { applyLocally } from './localOps.ts';
import { showSyncNotification } from './syncNotification.ts';
import { SummaryBuilder, type SyncSummary, somethingHappened } from './syncStatus.ts';
import { type Session, session as defaultSession } from './session.ts';

/**
 * The server sent an entity this app version cannot store: the app must update (reopen) before
 * it can sync again. Nothing is lost meanwhile: the response is not applied and the cursor stays.
 */
export class UpdateNeededError extends Error {
  override name = 'UpdateNeededError';
}

/** One change for `writeMany`. */
export interface WriteChange {
  entity: WriteEntity;
  kind: OpKind;
  fields: Record<string, unknown>;
  entityId?: string;
}

export const AUTO_SYNC_EVERY_MS = 30_000;
/** Upper bound on request rounds in one `syncNow` (outbox pages + pull pages). */
const MAX_ROUNDS = 50;
const CURSOR_KEY = 'syncCursor';
/** Highest cursor this device has reached (the cursor itself may step back to pull a row again). */
const SEEN_KEY = 'syncSeenUpTo';
/** Set once the first full pull has finished (until then the server applies the booking window). */
const FILLED_KEY = 'syncFilled';
/** Until this time the device only pulls: the server held its ops back (daily budget). */
const HOLD_OPS_KEY = 'syncHoldOpsUntil';
/** When this device last finished a sync (survives reopening the app). */
const LAST_SYNC_KEY = 'syncLastAt';
/** Notices older than this are dropped, so entered patient details don't linger (PRD §18). */
export const NOTICE_TTL_MS = 30 * 86_400_000;

export type SyncState = 'idle' | 'syncing' | 'offline' | 'error';

/** Background Sync tag: the service worker sends the outbox when the phone is online (PRD §7.2). */
export const OUTBOX_SYNC_TAG = 'outbox';
const SYNC_CHANNEL = 'yegna-sync';
/** Periodic Background Sync tag (PRD §7.3: about every 12 h, where the browser grants it). */
export const PERIODIC_SYNC_TAG = 'yegna-sync';
export const PERIODIC_SYNC_MS = 12 * 60 * 60_000;

/**
 * Runs `fn` while holding the device-wide sync lock, so the open app and the service worker never
 * sync at the same time (two runs could send the same ops twice; the server would answer the
 * second from stored results, but the cursor and notices are clearer with one run at a time).
 */
async function oneAtATime(fn: () => Promise<void>): Promise<void> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  if (!locks) return fn();
  await locks.request('yegna-sync', fn);
}

/**
 * Asks the browser to wake the service worker and sync once the phone is online, even if the app
 * is closed by then (PRD §7.2 step 3, §7.3). Best effort: not every browser has Background Sync.
 */
export function requestBackgroundSync(): void {
  // Only from a page the service worker controls (inside the service worker this is a no-op).
  if (typeof navigator === 'undefined' || !navigator.serviceWorker?.controller) return;
  void navigator.serviceWorker.ready
    .then((registration) =>
      (
        registration as ServiceWorkerRegistration & { sync?: { register(tag: string): Promise<void> } }
      ).sync?.register(OUTBOX_SYNC_TAG),
    )
    .catch(() => undefined);
}

type AnyRow = Record<string, unknown>;

/** The session that asked is no longer the one on this phone. */
class SignedOutError extends Error {}

export function createSync(
  deps: {
    db?: YegnaDb;
    session?: Session;
    now?: () => number;
    /** Called after a sync run in which something happened (PRD §7.7: the sync notification). */
    onSummary?: (summary: SyncSummary) => void;
  } = {},
) {
  const store = deps.db ?? defaultDb;
  const auth = deps.session ?? defaultSession;
  const now = deps.now ?? Date.now;

  const state = signal<SyncState>('idle');
  const lastSyncedAt = signal<number | null>(null);
  const lastError = signal<string | null>(null);
  /** When the device last went from online to offline; null while online (PRD §7.6). */
  const offlineSince = signal<number | null>(null);
  const pendingCount = signal(0);
  /** Until when the server holds this device's ops back (daily budget); null if not held. */
  const heldUntil = signal<number | null>(null);
  /** Refused ops and clashes, oldest first, until dismissed (stored, so they survive a reload). */
  const notices = signal<Notice[]>([]);

  let running: Promise<void> | null = null;
  let rerun = false;

  // The page and the service worker each run this engine on the same device store. When one
  // finishes a sync, the other refreshes what it shows (pill, waiting count, notices).
  const channel =
    typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(`${SYNC_CHANNEL}:${store.name}`);
  if (channel) {
    channel.onmessage = (event: MessageEvent<{ type?: string }>) => {
      if (event.data?.type !== 'synced') return;
      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        lastError.value = null;
        offlineSince.value = null;
        if (state.value !== 'syncing') state.value = 'idle';
      }
      void refresh();
    };
  }

  /** Everything `applyResponse` touches, so a response is applied all at once or not at all. */
  const responseTables = () => [
    store.meta,
    store.outbox,
    store.notices,
    ...PULL_ENTITIES.map((e) => store.entity(e)),
  ];

  async function refresh() {
    const storedLast = (await store.getMeta<number>(LAST_SYNC_KEY)) ?? null;
    if (storedLast !== null && (lastSyncedAt.value === null || storedLast > lastSyncedAt.value)) {
      lastSyncedAt.value = storedLast;
    }
    const held = (await store.getMeta<number>(HOLD_OPS_KEY)) ?? 0;
    heldUntil.value = held > now() ? held : null;
    await store.notices
      .where('at')
      .below(now() - NOTICE_TTL_MS)
      .delete();
    pendingCount.value = await store.outbox.count();
    notices.value = await store.notices.orderBy('at').toArray();
  }

  /**
   * Change one row: applied to the working copy and queued in the outbox in one transaction,
   * then sent in the background. Returns the op (its `entityId` is the new row's id on create).
   */
  async function write(
    entity: WriteEntity,
    kind: OpKind,
    fields: Record<string, unknown>,
    entityId?: string,
  ): Promise<SyncOp> {
    return (await writeMany([{ entity, kind, fields, ...(entityId ? { entityId } : {}) }]))[0]!;
  }

  /**
   * Several changes, all or none: one transaction for the working copy and the outbox, then one
   * sync (an imported sheet's patients and bookings, PRD §12). Ops keep the given order.
   */
  async function writeMany(changes: readonly WriteChange[]): Promise<SyncOp[]> {
    const signedIn = auth.current.value;
    if (!signedIn) throw new Error('not signed in');
    if (!changes.length) return [];
    const ops: SyncOp[] = changes.map((c) => ({
      opId: uuidv7(now()),
      entity: c.entity,
      entityId: c.entityId ?? uuidv7(now()),
      kind: c.kind,
      fields: c.fields,
      baseVersion: null,
      at: now(),
      userId: signedIn.user.id,
    }));
    const tables = [...new Set(ops.map((op) => store.entity(op.entity)))];
    await store.transaction('rw', [...tables, store.outbox], async () => {
      for (const op of ops) {
        const table = store.entity(op.entity);
        const row = await table.get(op.entityId);
        // Deleted on the server: there is nothing left to change (the UI never offers it).
        if (op.kind !== 'create' && row?.deletedAt != null) throw new Error('row deleted');
        // Version 0 = created here and not yet on the server: there is no base to compare with.
        op.baseVersion = op.kind === 'create' || !row?.version ? null : row.version;
        await table.put(applyLocally(row, op, signedIn.user.role) as never);
        await store.outbox.add({ op });
      }
    });
    await refresh();
    // Ask for a Background Sync now (PRD §7.2 step 3): if the app is closed or killed before its own
    // run finishes, the service worker sends the op. If the page sends it first, the service
    // worker finds the outbox empty and does nothing.
    requestBackgroundSync();
    void syncNow();
    return ops;
  }

  /** Send the outbox and pull changes. Concurrent calls share one run (and trigger one more). */
  function syncNow(): Promise<void> {
    if (running) {
      rerun = true;
      return running;
    }
    running = (async () => {
      try {
        do {
          rerun = false;
          await oneAtATime(runOnce);
        } while (rerun && state.value === 'idle');
      } finally {
        running = null;
      }
    })();
    return running;
  }

  async function runOnce(): Promise<void> {
    const signedIn = auth.current.value;
    if (!signedIn) return;
    state.value = 'syncing';
    const summary = new SummaryBuilder();
    const report = () => {
      // A notification problem must never turn a good sync into a failed one.
      try {
        if (somethingHappened(summary.summary)) deps.onSummary?.(summary.summary);
      } catch {
        /* ignore */
      }
    };
    try {
      for (let round = 0; round < MAX_ROUNDS; round++) {
        const holdOps = ((await store.getMeta<number>(HOLD_OPS_KEY)) ?? 0) > now();
        const entries = holdOps ? [] : await store.outbox.orderBy('seq').limit(MAX_OPS_PER_SYNC).toArray();
        const cursor = (await store.getMeta<number>(CURSOR_KEY)) ?? 0;
        const initial = !(await store.getMeta<boolean>(FILLED_KEY));
        // Signed out, or someone else came in, since this run began: these changes are not theirs.
        if (auth.current.value?.token !== signedIn.token) throw new SignedOutError();
        const res = await auth.authed<SyncResponse>('/sync', {
          body: { deviceId: signedIn.deviceId, cursor, initial, ops: entries.map((e) => e.op) },
        });
        const { newFromOthers, pullAgain } = await applyResponse(entries, res, signedIn, initial);
        summary.add({
          results: res.results,
          sent: new Map(entries.map((e) => [e.op.opId, { entity: e.op.entity, entityId: e.op.entityId }])),
          newFromOthers,
        });
        if (pullAgain) continue;
        if (!res.more && (holdOps || res.retryOpsAfterMs || (await store.outbox.count()) === 0)) break;
        // The server answered none of our ops this time (it ran out of budget): try again later.
        if (!res.more && entries.length > 0 && res.results.length === 0) break;
      }
      await pruneOldBookings();
      lastError.value = null;
      // The network may have dropped while the last response was arriving: then stay offline.
      const online = typeof navigator === 'undefined' || navigator.onLine !== false;
      state.value = online ? 'idle' : 'offline';
      if (online) offlineSince.value = null;
      lastSyncedAt.value = now();
      await store.setMeta(LAST_SYNC_KEY, lastSyncedAt.value);
      channel?.postMessage({ type: 'synced' });
      report();
    } catch (err) {
      const code =
        err instanceof ApiError
          ? err.code
          : err instanceof UpdateNeededError
            ? 'update_needed'
            : 'server_error';
      // A 401 has already wiped the device (session.authed); nothing is left to sync.
      if (err instanceof SignedOutError || (err instanceof ApiError && err.status === 401))
        state.value = 'idle';
      else state.value = code === 'offline' ? 'offline' : 'error';
      // Any answer from the server proves the phone was online.
      if (code === 'offline') offlineSince.value ??= now();
      else offlineSince.value = null;
      lastError.value = code === 'offline' || state.value === 'idle' ? null : code;
      // Earlier rounds of this run may have been applied already: still tell the user.
      report();
    }
  }

  /**
   * Applies one response in one transaction. Returns the bookings that are new on this device and
   * were made by someone else, by user id (for the notification; never during the first fill).
   */
  async function applyResponse(
    sent: OutboxEntry[],
    res: SyncResponse,
    { user, token }: { user: { id: string; role: Role }; token: string },
    initial: boolean,
  ): Promise<{ newFromOthers: Record<string, number>; pullAgain: boolean }> {
    const role = user.role;
    const newFromOthers: Record<string, number> = {};
    let pullFrom: number | null = null;
    await store.transaction('rw', responseTables(), async () => {
      // An answer that comes after a sign-out must not put the clinic's data back on this phone.
      const stored = await store.getMeta<{ token: string }>('session');
      if (stored?.token !== token) throw new SignedOutError();
      const sentById = new Map(sent.map((e) => [e.op.opId, e]));
      // Answered ops (applied, clash or refused) leave the outbox; unanswered ones stay for next time.
      const answered = res.results.flatMap((r) => sentById.get(r.opId) ?? []);
      await store.outbox.bulkDelete(answered.map((e) => e.seq!));
      const stillPending = await store.outbox.orderBy('seq').toArray();
      const pendingFor = (entity: PullEntity, key: string) =>
        stillPending.filter((e) => e.op.entity === entity && e.op.entityId === key);
      // Only for deciding whether a refused patient's local row may go: it stays while its own ops
      // or bookings pointing at it still wait (an imported sheet's batch can be split across
      // requests). Never used to replay ops onto rows.
      const patientStillWanted = (id: string) =>
        stillPending.some(
          (e) =>
            (e.op.entity === 'patients' && e.op.entityId === id) ||
            (e.op.entity === 'bookings' && e.op.fields.patientId === id),
        );
      const stillWanted = (entity: PullEntity, key: string) =>
        entity === 'patients' ? patientStillWanted(key) : pendingFor(entity, key).length > 0;
      const seenUpTo =
        (await store.getMeta<number>(SEEN_KEY)) ?? (await store.getMeta<number>(CURSOR_KEY)) ?? 0;
      const windowStart = bookingWindowStart(now());

      for (const result of res.results) {
        const op = sentById.get(result.opId)?.op;
        if (!op || result.outcome === 'applied') continue;
        // Kept with what was entered, so a refused booking can be made again (nothing lost silently).
        await store.notices.put({
          opId: op.opId,
          kind: result.outcome,
          entity: op.entity,
          entityId: op.entityId,
          ...(result.outcome === 'clash' ? { winner: result.winner } : { reason: result.reason }),
          // Patient details are not kept on a notice (the patient may be, or be about to be,
          // erased: ADR 0007); booking fields are, so a refused booking can be made again.
          fields: op.entity === 'patients' ? {} : op.fields,
          at: now(),
        });
        if (result.outcome !== 'rejected') continue;
        // A refused create has no server row: remove the optimistic one (unless more is queued for it).
        const hasServerRow = (res.changes[op.entity] ?? []).some((r) => rowKey(op.entity, r) === op.entityId);
        if (!hasServerRow && !stillWanted(op.entity, op.entityId)) {
          await store.entity(op.entity).delete(op.entityId);
        }
        // The last waiting booking of a patient whose create was refused in an earlier round: the
        // patient was kept for it; remove it now. Only on a recorded refusal: a version-0 row may
        // also be a create the server applied whose row arrives on a later pull page.
        const patientId = op.entity === 'bookings' ? op.fields.patientId : undefined;
        if (typeof patientId === 'string' && !patientStillWanted(patientId)) {
          const patient = await store.patients.get(patientId);
          const refused = await store.notices
            .filter((n) => n.kind === 'rejected' && n.entity === 'patients' && n.entityId === patientId)
            .count();
          if (patient?.version === 0 && refused > 0) await store.patients.delete(patientId);
        }
      }

      for (const entity of Object.keys(res.changes) as PullEntity[]) {
        // An entity this app does not know yet (a newer server): fail the whole response, so the
        // cursor stays before those rows and the updated app pulls them (nothing skipped).
        if (!(PULL_ENTITIES as readonly string[]).includes(entity)) throw new UpdateNeededError();
        const table = store.entity(entity);
        for (const serverRow of res.changes[entity] ?? []) {
          const key = rowKey(entity, serverRow);
          const local = (await table.get(key)) as AnyRow | undefined;
          // Never step back: a response that raced a newer one (the other engine on this phone) must
          // not overwrite a row the device already holds at a higher version. That holds for a row
          // with edits waiting too: it is a newer server row with those edits replayed on top.
          if (local && (local.version as number) > serverRow.version) continue;
          // A booking this device does not hold is only taken if it belongs in the window and is
          // newer than what the device has already pulled. Otherwise it was dropped on purpose
          // (left the window, PRD §7.1) and this copy is either old or a late, stale response:
          // storing it would bring back a booking at a time it no longer has.
          if (
            entity === 'bookings' &&
            !local &&
            pendingFor(entity, key).length === 0 &&
            (serverRow.version <= seenUpTo || (serverRow as { startAt: number }).startAt < windowStart)
          ) {
            continue;
          }
          // A tombstone is kept as is (key + version + deletedAt; screens skip it), so the version
          // check above still works for late responses. Pending edits are not replayed onto it:
          // the server refuses them and they come back as notices. Notices about the deleted row
          // are dropped, so its details don't linger on the device.
          if (serverRow.deletedAt !== null) {
            await table.put({ ...serverRow, provisional: false } as never);
            await store.notices
              .filter(
                (n) =>
                  (n.entity === entity && n.entityId === key) ||
                  // A deleted patient's booking notices may hold their booking's note (ADR 0007).
                  (entity === 'patients' && n.fields.patientId === key),
              )
              .delete();
            continue;
          }
          // A clash or needs-fixing notice goes away once its booking is fixed.
          const status = (serverRow as { status?: string }).status;
          if (entity === 'bookings' && status !== 'clash' && status !== 'needs_fixing') {
            await store.notices.filter((n) => n.entityId === key && n.kind !== 'rejected').delete();
          }
          const createdBy = (serverRow as { createdBy?: string }).createdBy;
          if (entity === 'bookings' && !local && !initial && createdBy && createdBy !== user.id) {
            newFromOthers[createdBy] = (newFromOthers[createdBy] ?? 0) + 1;
          }
          // Replay ops still waiting for the server, so a newer local edit is not overwritten.
          const row = pendingFor(entity, key).reduce<AnyRow>((r, e) => applyLocally(r, e.op, role), {
            ...serverRow,
            provisional: false,
          });
          await table.put(row as never);
        }
      }

      // An answered op whose row is still marked "not sent yet" with nothing left to send: another
      // engine pulled the row while the op was waiting (so it holds the op replayed locally), and
      // this answer came from the server's stored result without the row. The local copy is the
      // device's guess, not the server's row: pull that row again (from just below the op's
      // version) instead of trusting it.
      for (const result of res.results) {
        const op = sentById.get(result.opId)?.op;
        if (!op || result.outcome === 'rejected' || pendingFor(op.entity, op.entityId).length) continue;
        const local = (await store.entity(op.entity).get(op.entityId)) as AnyRow | undefined;
        if (local?.provisional && (local.version as number) >= result.version) {
          pullFrom = Math.min(pullFrom ?? Infinity, result.version - 1);
        }
      }

      const cursor = Math.max((await store.getMeta<number>(CURSOR_KEY)) ?? 0, res.newCursor);
      await store.setMeta(SEEN_KEY, Math.max(seenUpTo, cursor));
      await store.setMeta(CURSOR_KEY, pullFrom === null ? cursor : Math.min(cursor, pullFrom));
      if (initial && !res.more) await store.setMeta(FILLED_KEY, true);
      if (res.retryOpsAfterMs) await store.setMeta(HOLD_OPS_KEY, now() + res.retryOpsAfterMs);
    });
    await refresh();
    return { newFromOthers, pullAgain: pullFrom !== null };
  }

  /**
   * Drops bookings that have left the device's window (older than today − 30 days, PRD §7.1);
   * history loads on demand. A booking with a change still waiting to be sent is kept until the
   * server has answered it. A later change to a dropped booking brings it back for a while.
   */
  async function pruneOldBookings(): Promise<void> {
    const cutoff = bookingWindowStart(now());
    await store.transaction(
      'rw',
      [store.bookings, store.outbox, store.notices, store.patientRequests],
      async () => {
        const old = await store.bookings.where('startAt').below(cutoff).primaryKeys();
        if (old.length === 0) return;
        const pending = new Set(
          (await store.outbox.toArray()).filter((e) => e.op.entity === 'bookings').map((e) => e.op.entityId),
        );
        // A booking an open patient request points to stays: the call list shows it until handled.
        for (const r of await store.patientRequests.where('status').equals('open').toArray()) {
          if (r.deletedAt == null) pending.add(r.bookingId);
        }
        const dropped = new Set(old.filter((id) => !pending.has(id)));
        await store.bookings.bulkDelete([...dropped]);
        // Their clash or needs-fixing notices can no longer be acted on.
        await store.notices.filter((n) => n.entity === 'bookings' && dropped.has(n.entityId)).delete();
      },
    );
  }

  /** Keep syncing while the app is open: every 30 s, when back online and when shown (PRD §7.3). */
  function startAuto(
    target: Pick<Window, 'addEventListener' | 'removeEventListener'> & { document?: Document } = window,
  ) {
    const doc = target.document ?? document;
    const tick = () => {
      if (doc.visibilityState === 'visible') void syncNow();
    };
    const timer = setInterval(tick, AUTO_SYNC_EVERY_MS);
    // Going offline shows at once in the pill, before any sync fails (PRD §7.6).
    const wentOffline = () => {
      offlineSince.value ??= now();
      state.value = 'offline';
    };
    target.addEventListener('online', tick);
    target.addEventListener('offline', wentOffline);
    doc.addEventListener('visibilitychange', tick);
    void refresh();
    tick();
    return () => {
      clearInterval(timer);
      target.removeEventListener('online', tick);
      target.removeEventListener('offline', wentOffline);
      doc.removeEventListener('visibilitychange', tick);
    };
  }

  async function dismissNotice(opId: string) {
    await store.notices.delete(opId);
    await refresh();
  }

  return {
    state,
    lastSyncedAt,
    lastError,
    offlineSince,
    heldUntil,
    pendingCount,
    notices,
    write,
    writeMany,
    syncNow,
    startAuto,
    dismissNotice,
    refresh,
  };
}

export type Sync = ReturnType<typeof createSync>;
export const sync = createSync({ onSummary: (summary) => void showSyncNotification(summary) });
