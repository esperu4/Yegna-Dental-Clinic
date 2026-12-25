/**
 * Coming in from outside (ADR 0014). None of these routes tells a stranger anything: every code that
 * does not work gets the same answer, and a right one gets only "wait".
 *
 * - POST /join/code: a new phone uses the Doctor's 6 numbers, and then waits.
 * - POST /join/status: has the Doctor answered? Only the waiting phone's secret can ask.
 * - POST /join/finish: after the Doctor's yes, choose a PIN; this phone is in.
 * - POST /recover/check and /recover: the Doctor's paper code on a new phone.
 */
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { type Context, Hono } from 'hono';
import { joins, users } from '@yegna/db';
import {
  type EnrolResponse,
  type JoinStatus,
  joinCodeRequest,
  joinFinishRequest,
  joinStatusRequest,
  recoverCheckRequest,
  recoverRequest,
  uuidv7,
} from '@yegna/shared';
import { alertSecurityNow } from '../jobs/dispatch.ts';
import { auditDoor, auditLockout } from '../lib/audit.ts';
import { hashPin, sha256Hex } from '../lib/crypto.ts';
import { CURRENT_VERSION, type Db, isUniqueViolation, withVersion } from '../lib/db.ts';
import { type AppEnv, fail, inBackground, parseBody } from '../lib/http.ts';
import {
  DOOR_PREFIX,
  REQUEST_TTL_MS,
  WRONG_CODES_CANCEL_ALL,
  cancelOpenCodes,
  countGuess,
  deviceTokenFor,
  findRecoveryCode,
  joinCodeHash,
  joinSecretHash,
  resumeDevice,
  uncountGuess,
} from '../lib/joining.ts';
import { type AttemptKey, LIMITS, attemptSucceeded, ipKeyFor, takeAttempt } from '../lib/rateLimit.ts';

export const joinRoutes = new Hono<AppEnv>();

const networkKey = async (c: Context<AppEnv>, door: 'join' | 'recover') =>
  `${DOOR_PREFIX}${door}:${await ipKeyFor(c.req.header('CF-Connecting-IP'))}`;

/** A code that did not work: how many tries are left, or that the door is now closed. */
async function wrongCode(
  c: Context<AppEnv>,
  attempt: { lockedNow: string[]; left: number; lockedForMs: number },
  now: number,
) {
  if (!attempt.lockedNow.length) return fail(c, 401, 'code_invalid', { triesLeft: attempt.left });
  // One event, however many counters closed: the Doctor is told once.
  await auditLockout(c.get('db'), attempt.lockedNow.slice(0, 1), now);
  inBackground(c, alertSecurityNow(c.env));
  return fail(c, 429, 'locked', { retryAfterMs: attempt.lockedForMs });
}

joinRoutes.post('/join/code', async (c) => {
  const body = await parseBody(c, joinCodeRequest);
  if (!body) return fail(c, 400, 'bad_request');
  const db = c.get('db');
  const now = Date.now();
  const codeHash = await joinCodeHash(body.code);
  const secretHash = await joinSecretHash(body.secret);

  // This phone's own code already worked, and the answer got lost on the way.
  const mine = await db
    .select({ id: joins.id })
    .from(joins)
    .where(and(eq(joins.secretHash, secretHash), eq(joins.codeHash, codeHash), gt(joins.expiresAt, now)))
    .get();
  if (mine) return c.json({ ok: true });

  const phone = `${DOOR_PREFIX}join:phone:${await sha256Hex(body.phoneId)}`;
  const network = await networkKey(c, 'join');
  const keys: AttemptKey[] = [
    { key: network, max: LIMITS.join },
    { key: phone, max: LIMITS.join },
  ];
  const attempt = await takeAttempt(db, keys, now);
  if (!attempt.ok) return fail(c, 429, 'locked', { retryAfterMs: attempt.retryAfterMs });

  // Counted before the code is looked at, so guesses sent at the same moment get no extra tries.
  const total = await countGuess(db, now);
  const used =
    total > WRONG_CODES_CANCEL_ALL
      ? []
      : await db
          .update(joins)
          .set({ secretHash, device: body.device, usedAt: now, expiresAt: now + REQUEST_TTL_MS })
          // One statement: of two phones with the same code, only one finds it still unused.
          .where(and(eq(joins.codeHash, codeHash), isNull(joins.secretHash), gt(joins.expiresAt, now)))
          .returning({ id: joins.id, userId: joins.userId })
          // A secret that belongs to another request (the app makes a new one each time).
          .catch(noRowIfUnique);
  if (used[0]) {
    await attemptSucceeded(db, [phone], [network], attempt.ticket);
    await uncountGuess(db);
    await auditDoor(db, 'join_ask', used[0].userId, { join: used[0].id, device: body.device }, now);
    inBackground(c, alertSecurityNow(c.env));
    return c.json({ ok: true });
  }
  if (total >= WRONG_CODES_CANCEL_ALL && (await cancelOpenCodes(db, now)) > 0) {
    await auditDoor(db, 'codes_cancelled', 'all', null, now);
  }
  return wrongCode(c, attempt, now);
});

/** A clash with someone else's secret counts as "does not work"; any other error is an error. */
function noRowIfUnique(err: unknown): never[] {
  if (isUniqueViolation(err)) return [];
  throw err;
}

/** The request this secret belongs to, while it lives. */
function requestOf(db: Db, secretHash: string, now: number) {
  return db
    .select({ id: joins.id, approvedAt: joins.approvedAt, device: joins.device, user: users })
    .from(joins)
    .innerJoin(users, eq(users.id, joins.userId))
    .where(
      and(
        eq(joins.secretHash, secretHash),
        gt(joins.expiresAt, now),
        isNull(users.disabledAt),
        isNull(users.deletedAt),
      ),
    )
    .get();
}

joinRoutes.post('/join/status', async (c) => {
  const body = await parseBody(c, joinStatusRequest);
  if (!body) return fail(c, 400, 'bad_request');
  const request = await requestOf(c.get('db'), await joinSecretHash(body.secret), Date.now());
  const status: JoinStatus = !request
    ? { state: 'ended' }
    : request.approvedAt === null
      ? { state: 'waiting' }
      : { state: 'approved', name: request.user.name };
  return c.json(status);
});

joinRoutes.post('/join/finish', async (c) => {
  const body = await parseBody(c, joinFinishRequest);
  if (!body) return fail(c, 400, 'bad_request');
  const db = c.get('db');
  const now = Date.now();
  const secretHash = await joinSecretHash(body.secret);
  const request = await requestOf(db, secretHash, now);
  if (!request || request.approvedAt === null) {
    const again = await resumeDevice(db, 'staff', body.secret, body.pin, now);
    return again ? c.json(again, 201) : fail(c, 410, 'join_ended');
  }

  const { user } = request;
  const deviceId = uuidv7(now);
  const { tokenHash } = await deviceTokenFor(body.secret);
  await letIn(db, {
    // Checked again inside the transaction: the Doctor may say no, or remove them, this very moment.
    allowed: sql`EXISTS (SELECT 1 FROM joins WHERE id = ${request.id} AND secret_hash = ${secretHash} AND approved_at IS NOT NULL)`,
    useUp: sql`DELETE FROM joins WHERE id = ${request.id} AND secret_hash = ${secretHash}`,
    userId: user.id,
    pin: body.pin,
    deviceId,
    tokenHash,
    label: `${user.name} · ${request.device ?? 'Phone'}`.slice(0, 60),
    action: 'join',
    now,
  });
  const done = await resumeDevice(db, 'staff', body.secret, body.pin, now);
  return done ? c.json(done satisfies EnrolResponse, 201) : fail(c, 410, 'join_ended');
});

/**
 * One transaction: set the PIN, sign out the person's other phones, add this one, write the audit
 * row and use up the permission. Every statement holds only while `allowed` does.
 */
async function letIn(
  db: Db,
  p: {
    allowed: ReturnType<typeof sql>;
    useUp: ReturnType<typeof sql>;
    userId: string;
    pin: string;
    deviceId: string;
    tokenHash: string;
    label: string;
    action: 'join' | 'recover';
    now: number;
  },
): Promise<void> {
  const { hash, salt } = await hashPin(p.pin);
  // A new phone may mean a lost one: a crew member's Telegram is unlinked too, so messages with
  // patient names stop reaching it; they link again from the new phone. The Doctor's stays, or the
  // alert that the paper code was used could not arrive.
  const chat = p.action === 'join' ? sql`NULL` : sql`telegram_chat_id`;
  await withVersion(
    db,
    sql`UPDATE users SET telegram_chat_id = ${chat}, pin_hash = ${hash}, pin_salt = ${salt}, version = ${CURRENT_VERSION},
          updated_at = ${p.now}, updated_by = ${p.userId} WHERE id = ${p.userId} AND ${p.allowed}`,
    sql`UPDATE devices SET revoked_at = ${p.now}
          WHERE user_id = ${p.userId} AND revoked_at IS NULL AND ${p.allowed}`,
    sql`DELETE FROM telegram_link_codes WHERE user_id = ${p.userId} AND ${p.allowed}`,
    // People the lost phone was letting in start again with the Doctor's new one.
    sql`DELETE FROM joins WHERE ${p.action} = 'recover' AND ${p.allowed}`,
    sql`INSERT INTO devices (id, user_id, token_hash, label, created_at)
          SELECT ${p.deviceId}, ${p.userId}, ${p.tokenHash}, ${p.label}, ${p.now} WHERE ${p.allowed}`,
    sql`INSERT INTO audit_log (id, entity, entity_id, user_id, device_id, action, diff, at)
          SELECT ${uuidv7(p.now)}, 'devices', ${p.deviceId}, ${p.userId}, ${p.deviceId}, ${p.action}, NULL, ${p.now}
          WHERE ${p.allowed}`,
    p.useUp,
  ).catch(noRowIfUnique);
}

/** Counts a try at the paper code. It has its own counter, so crew codes never close it. */
async function takeRecoverAttempt(c: Context<AppEnv>, now: number) {
  const network = await networkKey(c, 'recover');
  return { network, attempt: await takeAttempt(c.get('db'), [{ key: network, max: LIMITS.join }], now) };
}

joinRoutes.post('/recover/check', async (c) => {
  const now = Date.now();
  const { network, attempt } = await takeRecoverAttempt(c, now);
  if (!attempt.ok) return fail(c, 429, 'locked', { retryAfterMs: attempt.retryAfterMs });
  const body = await parseBody(c, recoverCheckRequest);
  const db = c.get('db');
  if (!body || !(await findRecoveryCode(db, body.code))) return wrongCode(c, attempt, now);
  await attemptSucceeded(db, [], [network], attempt.ticket);
  return c.json({ ok: true });
});

joinRoutes.post('/recover', async (c) => {
  const body = await parseBody(c, recoverRequest);
  if (!body) return fail(c, 400, 'bad_request');
  const db = c.get('db');
  const now = Date.now();
  // The answer got lost on the way: this phone is already in.
  const again = await resumeDevice(db, 'doctor', body.secret, body.pin, now);
  if (again) return c.json(again, 201);

  const { network, attempt } = await takeRecoverAttempt(c, now);
  if (!attempt.ok) return fail(c, 429, 'locked', { retryAfterMs: attempt.retryAfterMs });
  const found = await findRecoveryCode(db, body.code);
  if (!found) return wrongCode(c, attempt, now);

  const { user, codeHash } = found;
  const { tokenHash } = await deviceTokenFor(body.secret);
  await letIn(db, {
    allowed: sql`EXISTS (SELECT 1 FROM recovery_codes WHERE user_id = ${user.id} AND code_hash = ${codeHash})`,
    useUp: sql`DELETE FROM recovery_codes WHERE user_id = ${user.id} AND code_hash = ${codeHash}`,
    userId: user.id,
    pin: body.pin,
    deviceId: uuidv7(now),
    tokenHash,
    label: `${user.name} · ${body.device}`.slice(0, 60),
    action: 'recover',
    now,
  });
  const done = await resumeDevice(db, 'doctor', body.secret, body.pin, now);
  // Another phone used the same paper code a moment earlier.
  if (!done) return wrongCode(c, attempt, now);
  await attemptSucceeded(db, [], [network], attempt.ticket);
  inBackground(c, alertSecurityNow(c.env));
  return c.json(done satisfies EnrolResponse, 201);
});
