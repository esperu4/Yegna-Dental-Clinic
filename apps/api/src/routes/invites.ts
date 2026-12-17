/**
 * Easier sign-in (owner's decision, 2026-12-10): invite links instead of PINs handed over by the
 * Doctor, a name list on the sign-in screen, and English-to-Amharic suggestions for names the Doctor
 * types. Enrolment by name + PIN (auth.ts) stays as it was.
 *
 * - POST /admin/users/:id/invite (Doctor): a one-time link for a person to choose their own PIN on
 *   a phone (a new Staff member, a new phone, a forgotten PIN). Valid 7 days; a newer invite
 *   replaces older ones. Only the token's hash is stored.
 * - POST /join/info: whose invite this is (name, role), before the PIN is chosen.
 * - POST /join: choose the PIN and sign this phone in. The invite is used up atomically.
 * - GET /names: the active people who can sign in, names only, for the sign-in list.
 * - POST /translate (signed-in): an Amharic suggestion via Workers AI, or null; always editable.
 */
import { and, asc, eq, gt, isNotNull, isNull, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { devices, invites, users } from '@yegna/db';
import {
  type EnrolResponse,
  type Invite,
  type JoinInfo,
  type SessionUser,
  joinInfoRequest,
  joinRequest,
  translateRequest,
  uuidv7,
} from '@yegna/shared';
import { alertSecurityNow } from '../jobs/dispatch.ts';
import { auditInsert, auditLockout } from '../lib/audit.ts';
import { hashPin, newDeviceToken, sha256Hex } from '../lib/crypto.ts';
import { CURRENT_VERSION, type Db, bumpVersion } from '../lib/db.ts';
import { type AppEnv, fail, parseBody } from '../lib/http.ts';
import { attemptSucceeded, clearAttempts, ipKeyFor, takeAttempt } from '../lib/rateLimit.ts';
import { requireDevice, requireDoctor } from '../lib/session.ts';
import { enrolKeyForName } from './auth.ts';

/** A Staff invite lasts 2 days; a Doctor's (a new phone, a forgotten PIN) only 30 minutes. */
export const INVITE_TTL_MS = { staff: 48 * 60 * 60 * 1000, doctor: 30 * 60 * 1000 } as const;
/** Failed invite opens per network, counted apart from sign-in so they can't lock it. */
const JOIN_IP_MAX = 30;

export const inviteRoutes = new Hono<AppEnv>();

/** A new invite for `userId`; the person's older invites stop working. */
export async function createInvite(
  db: Db,
  userId: string,
  role: keyof typeof INVITE_TTL_MS,
  now: number,
): Promise<Invite> {
  const { token, tokenHash } = await newDeviceToken();
  const expiresAt = now + INVITE_TTL_MS[role];
  await db.batch([
    db.delete(invites).where(eq(invites.userId, userId)),
    db.insert(invites).values({ tokenHash, userId, expiresAt, createdAt: now }),
  ]);
  return { token, expiresAt };
}

/** The live (not disabled, not deleted) user an invite points at, if it is still valid. */
async function inviteUser(db: Db, token: string, now: number) {
  return db
    .select({
      id: users.id,
      name: users.name,
      role: users.role,
      locale: users.locale,
      calendar: users.calendar,
      hadPin: sql<number>`${users.pinHash} IS NOT NULL`,
    })
    .from(invites)
    .innerJoin(users, eq(users.id, invites.userId))
    .where(
      and(
        eq(invites.tokenHash, await sha256Hex(token)),
        gt(invites.expiresAt, now),
        isNull(users.disabledAt),
        isNull(users.deletedAt),
      ),
    )
    .get();
}

inviteRoutes.post('/admin/users/:id/invite', requireDevice, requireDoctor, async (c) => {
  const db = c.get('db');
  const session = c.get('session');
  const id = c.req.param('id');
  const target = await db
    .select({ id: users.id, role: users.role })
    .from(users)
    .where(and(eq(users.id, id), isNull(users.disabledAt), isNull(users.deletedAt)))
    .get();
  if (!target) return fail(c, 404, 'not_found');
  const now = Date.now();
  const invite = await createInvite(db, id, target.role, now);
  await auditInsert(db, session, 'users', id, 'invite', null, now);
  return c.json(invite satisfies Invite, 201);
});

inviteRoutes.post('/join/info', async (c) => {
  const body = await parseBody(c, joinInfoRequest);
  if (!body) return fail(c, 400, 'bad_request');
  const user = await inviteUser(c.get('db'), body.token, Date.now());
  if (!user) return fail(c, 401, 'invite_invalid');
  return c.json({ name: user.name, role: user.role } satisfies JoinInfo);
});

inviteRoutes.post('/join', async (c) => {
  const body = await parseBody(c, joinRequest);
  if (!body) return fail(c, 400, 'bad_request');
  const db = c.get('db');
  const now = Date.now();
  // Tokens are 256-bit, so guessing is hopeless; the per-network limit still caps the traffic.
  const ip = `join:${await ipKeyFor(c.req.header('CF-Connecting-IP'))}`;
  const attempt = await takeAttempt(db, [{ key: ip, max: JOIN_IP_MAX }], now);
  if (!attempt.ok) return fail(c, 429, 'locked', { retryAfterMs: attempt.retryAfterMs });
  if (attempt.lockedNow.length) {
    await auditLockout(db, attempt.lockedNow, now);
    c.executionCtx.waitUntil(alertSecurityNow(c.env));
  }

  const found = await inviteUser(db, body.token, now);
  if (!found) return fail(c, 401, 'invite_invalid');
  // Use the invite up first: of two phones opening the same link at once, only one gets in.
  const used = await db
    .delete(invites)
    .where(eq(invites.tokenHash, await sha256Hex(body.token)))
    .returning({ userId: invites.userId });
  if (used[0]?.userId !== found.id) return fail(c, 401, 'invite_invalid');

  const pin = await hashPin(body.pin);
  const deviceId = uuidv7(now);
  const { token, tokenHash } = await newDeviceToken();
  const user: SessionUser = {
    id: found.id,
    name: found.name,
    role: found.role,
    locale: found.locale,
    calendar: found.calendar,
  };
  // A person who already had a PIN is replacing it (a new phone, a forgotten PIN): their other
  // phones are signed out, as when a PIN is changed, since one of them may be the lost one.
  await db.batch([
    bumpVersion(db),
    db
      .update(users)
      .set({
        pinHash: pin.hash,
        pinSalt: pin.salt,
        version: CURRENT_VERSION,
        updatedAt: now,
        updatedBy: user.id,
      })
      .where(eq(users.id, user.id)),
    db
      .update(devices)
      .set({ revokedAt: now })
      .where(and(eq(devices.userId, user.id), isNull(devices.revokedAt), sql`${found.hadPin} = 1`)),
    db
      .insert(devices)
      .values({ id: deviceId, userId: user.id, tokenHash, label: body.deviceLabel, createdAt: now }),
    auditInsert(db, { deviceId, user }, 'devices', deviceId, 'join', { pin: 'set' }, now),
  ]);
  // A fresh PIN from the Doctor's invite lifts any lockout on this name.
  await clearAttempts(db, [await enrolKeyForName(user.name)]);
  await attemptSucceeded(db, [], [ip], attempt.ticket);
  // Tell the Doctor a phone just signed in (privacy review 2026-12-10).
  c.executionCtx.waitUntil(alertSecurityNow(c.env));
  return c.json({ token, deviceId, user } satisfies EnrolResponse, 201);
});

inviteRoutes.get('/names', async (c) => {
  const rows = await c
    .get('db')
    .select({ name: users.name })
    .from(users)
    .where(and(isNull(users.disabledAt), isNull(users.deletedAt), isNotNull(users.pinHash)))
    .orderBy(asc(users.name))
    .all();
  return c.json(rows.map((r) => r.name));
});

// Doctor only (procedure and holiday names): Staff never type there, and it caps who spends the
// Workers AI allowance. Patient text is never sent.
inviteRoutes.post('/translate', requireDevice, requireDoctor, async (c) => {
  const body = await parseBody(c, translateRequest);
  if (!body) return fail(c, 400, 'bad_request');
  if (!c.env.AI) return c.json({ text: null });
  try {
    const out = (await c.env.AI.run('@cf/meta/m2m100-1.2b', {
      text: body.text,
      source_lang: 'en',
      target_lang: 'am',
    })) as { translated_text?: string };
    return c.json({ text: out.translated_text?.trim() || null });
  } catch (err) {
    console.error('translate_failed', err instanceof Error ? err.name : 'unknown');
    return c.json({ text: null });
  }
});
