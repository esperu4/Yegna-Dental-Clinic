/**
 * First-Doctor setup and the current user (PRD §8 item 1). Everyone else joins through
 * routes/join.ts (ADR 0014).
 * Setup needs the one-time SETUP_CODE secret (docs/adr/0005-first-doctor-setup-code.md).
 */
import { and, eq, isNull, ne, sql } from 'drizzle-orm';
import { type Context, Hono } from 'hono';
import { devices, users } from '@yegna/db';
import {
  type EnrolResponse,
  type SessionUser,
  changePinRequest,
  doctorPinSchema,
  setupRequest,
  updateMeRequest,
  uuidv7,
} from '@yegna/shared';
import { alertSecurityNow } from '../jobs/dispatch.ts';
import { auditInsert, auditLockout } from '../lib/audit.ts';
import { hashPin, safeEqual } from '../lib/crypto.ts';
import { CURRENT_VERSION, type Db, bumpVersion, withVersion } from '../lib/db.ts';
import { type AppEnv, fail, inBackground, parseBody } from '../lib/http.ts';
import { deviceTokenFor, resumeDevice } from '../lib/joining.ts';
import { checkOwnPin } from '../lib/ownPin.ts';
import { LIMITS, attemptSucceeded, ipKeyFor, takeAttempt } from '../lib/rateLimit.ts';
import { requireDevice } from '../lib/session.ts';

const SETUP_KEY = 'setup';
/** A setup code shorter than this is treated as not configured (e.g. `openssl rand -hex 16` gives 32). */
export const MIN_SETUP_CODE_LENGTH = 32;
export const auth = new Hono<AppEnv>();

/** Setup is possible only while the users table is completely empty (not merely "no live doctor"). */
async function anyUserExists(db: Db): Promise<boolean> {
  return Boolean(await db.select({ id: users.id }).from(users).limit(1).get());
}

async function ipKey(c: Context<AppEnv>): Promise<string> {
  return ipKeyFor(c.req.header('CF-Connecting-IP'));
}

auth.get('/setup', async (c) => c.json({ needed: !(await anyUserExists(c.get('db'))) }));

auth.post('/setup', async (c) => {
  const code = c.env.SETUP_CODE;
  if (!code || code.length < MIN_SETUP_CODE_LENGTH) return fail(c, 503, 'setup_disabled');
  const body = await parseBody(c, setupRequest);
  if (!body) return fail(c, 400, 'bad_request');
  const db = c.get('db');
  const now = Date.now();
  if (await anyUserExists(db)) {
    // The Doctor's own phone, asking again because the first answer got lost: without this the
    // door would be closed for good with the Doctor outside.
    const again = await resumeDevice(db, 'doctor', body.secret, body.pin, now);
    return again ? c.json(again, 201) : fail(c, 409, 'already_set_up');
  }

  const ip = await ipKey(c);
  const attempt = await takeAttempt(
    db,
    [
      { key: SETUP_KEY, max: LIMITS.setup },
      { key: ip, max: LIMITS.ip },
    ],
    now,
  );
  if (!attempt.ok) return fail(c, 429, 'locked', { retryAfterMs: attempt.retryAfterMs });
  if (attempt.lockedNow.length) {
    await auditLockout(db, attempt.lockedNow, now);
    inBackground(c, alertSecurityNow(c.env));
  }
  if (!safeEqual(body.code, code)) return fail(c, 401, 'invalid_credentials');

  const { hash, salt } = await hashPin(body.pin);
  const user: SessionUser = {
    id: body.userId,
    name: body.name,
    role: 'doctor',
    locale: body.locale,
    calendar: body.calendar,
  };
  const deviceId = uuidv7(now);
  const { token, tokenHash } = await deviceTokenFor(body.secret);
  // One transaction, so there is never a Doctor without a phone (nobody could let them in). The
  // first insert is conditional: if two setups race, only one Doctor is created, and the other's
  // statements find no user of theirs.
  const mine = sql`EXISTS (SELECT 1 FROM users WHERE id = ${user.id} AND pin_hash = ${hash})`;
  const [inserted] = await withVersion(
    db,
    sql`INSERT INTO users (id, name, role, pin_hash, pin_salt, locale, calendar, version, updated_at, updated_by)
        SELECT ${user.id}, ${body.name}, 'doctor', ${hash}, ${salt}, ${body.locale}, ${body.calendar},
               ${CURRENT_VERSION}, ${now}, ${user.id}
        WHERE NOT EXISTS (SELECT 1 FROM users)`,
    sql`INSERT INTO devices (id, user_id, token_hash, label, created_at)
        SELECT ${deviceId}, ${user.id}, ${tokenHash}, ${body.deviceLabel}, ${now} WHERE ${mine}`,
    sql`INSERT INTO audit_log (id, entity, entity_id, user_id, device_id, action, diff, at)
        SELECT ${uuidv7(now)}, 'users', ${user.id}, ${user.id}, ${deviceId}, 'setup', '{"role":"doctor"}', ${now}
        WHERE ${mine}`,
  );
  if (!inserted?.meta.changes) return fail(c, 409, 'already_set_up');
  await attemptSucceeded(db, [SETUP_KEY], [ip], attempt.ticket);
  return c.json({ token, deviceId, user } satisfies EnrolResponse, 201);
});

auth.get('/me', requireDevice, (c) => c.json(c.get('session')));

auth.patch('/me', requireDevice, async (c) => {
  const body = await parseBody(c, updateMeRequest);
  if (!body) return fail(c, 400, 'bad_request');
  const db = c.get('db');
  const session = c.get('session');
  const now = Date.now();
  await db.batch([
    bumpVersion(db),
    db
      .update(users)
      .set({ ...body, version: CURRENT_VERSION, updatedAt: now, updatedBy: session.user.id })
      .where(eq(users.id, session.user.id)),
  ]);
  return c.json({ ...session, user: { ...session.user, ...body } });
});

/** Sign out of this phone. The phone has erased itself already; its token stops here too. */
auth.post('/me/sign-out', requireDevice, async (c) => {
  const db = c.get('db');
  const session = c.get('session');
  const now = Date.now();
  await db.batch([
    db.update(devices).set({ revokedAt: now }).where(eq(devices.id, session.deviceId)),
    auditInsert(db, session, 'devices', session.deviceId, 'sign_out', null, now),
  ]);
  return c.json({ ok: true });
});

/**
 * Change one's own PIN (Settings). The current PIN is checked on the server and counted against
 * a limit of its own, so a stolen device token alone cannot set a new PIN. On success every other phone of this account is signed out (it wipes itself), so an old
 * PIN that someone saw no longer opens any phone.
 */
auth.post('/me/pin', requireDevice, async (c) => {
  const body = await parseBody(c, changePinRequest);
  if (!body) return fail(c, 400, 'bad_request');
  const db = c.get('db');
  const session = c.get('session');
  const now = Date.now();
  if (session.user.role === 'doctor' && !doctorPinSchema.safeParse(body.pin).success) {
    return fail(c, 400, 'bad_request');
  }
  const refused = await checkOwnPin(c, body.currentPin, now, body.pin);
  if (refused) return refused;
  const pin = await hashPin(body.pin);
  await db.batch([
    bumpVersion(db),
    db
      .update(users)
      .set({
        pinHash: pin.hash,
        pinSalt: pin.salt,
        version: CURRENT_VERSION,
        updatedAt: now,
        updatedBy: session.user.id,
      })
      .where(eq(users.id, session.user.id)),
    db
      .update(devices)
      .set({ revokedAt: now })
      .where(
        and(eq(devices.userId, session.user.id), ne(devices.id, session.deviceId), isNull(devices.revokedAt)),
      ),
    auditInsert(db, session, 'users', session.user.id, 'pin_change', { pin: 'changed' }, now),
  ]);
  return c.json({ ok: true });
});
