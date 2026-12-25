/**
 * Doctor-only: the crew, their codes, phones and the paper code (PRD §9, ADR 0014).
 * Mounted at `/admin`; every route here is behind one doctor-only guard.
 */
import { and, asc, desc, eq, gt, gte, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { auditLog, devices, joins, recoveryCodes, telegramLinkCodes, users } from '@yegna/db';
import {
  type DeviceInfo,
  type DeviceKind,
  type Door,
  type JoinCode,
  createUserRequest,
  joinAnswerRequest,
  normalizeName,
  paperCodeRequest,
  updateUserRequest,
} from '@yegna/shared';
import { auditInsert } from '../lib/audit.ts';
import { CURRENT_VERSION, type Db, bumpVersion, isUniqueViolation } from '../lib/db.ts';
import { type AppEnv, fail, parseBody } from '../lib/http.ts';
import { DOOR_PREFIX, REQUEST_TTL_MS, createJoinCode, createRecoveryCode } from '../lib/joining.ts';
import { checkOwnPin } from '../lib/ownPin.ts';
import { requireDevice, requireDoctor } from '../lib/session.ts';

export const admin = new Hono<AppEnv>();
admin.use('*', requireDevice, requireDoctor);

/** "Is this Hana?" must point at one person, so active names are unique. */
async function nameTaken(db: Db, name: string, exceptId?: string): Promise<boolean> {
  const active = await db
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(and(isNull(users.disabledAt), isNull(users.deletedAt)))
    .all();
  return active.some((u) => u.id !== exceptId && normalizeName(u.name) === normalizeName(name));
}

admin.get('/users', async (c) => {
  const rows = await c
    .get('db')
    .select({
      id: users.id,
      name: users.name,
      role: users.role,
      disabledAt: users.disabledAt,
      // When they last joined on a phone that is still in; null for someone who has not joined yet.
      joinedAt: sql<
        number | null
      >`(SELECT max(created_at) FROM devices WHERE user_id = users.id AND revoked_at IS NULL)`,
      // Whether Telegram is linked, never the chat id itself.
      telegramLinked: sql<number>`${users.telegramChatId} IS NOT NULL`,
    })
    .from(users)
    .where(isNull(users.deletedAt))
    .all();
  return c.json(rows.map((r) => ({ ...r, telegramLinked: Boolean(r.telegramLinked) })));
});

/**
 * Unlinks a team member's Telegram (e.g. they changed phone number or left the clinic chat), and
 * voids their unused link codes. The member can link again from their own Settings.
 */
admin.post('/users/:id/telegram/unlink', async (c) => {
  const db = c.get('db');
  const session = c.get('session');
  const id = c.req.param('id');
  const target = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.id, id), isNull(users.deletedAt)))
    .get();
  if (!target) return fail(c, 404, 'not_found');
  const now = Date.now();
  await db.batch([
    db.update(users).set({ telegramChatId: null }).where(eq(users.id, id)),
    db.delete(telegramLinkCodes).where(eq(telegramLinkCodes.userId, id)),
    auditInsert(db, session, 'users', id, 'telegram_unlink', null, now),
  ]);
  return c.json({ id, telegramLinked: false });
});

admin.post('/users', async (c) => {
  const body = await parseBody(c, createUserRequest);
  if (!body) return fail(c, 400, 'bad_request');
  const db = c.get('db');
  const session = c.get('session');
  const created = { id: body.id, name: body.name, role: 'staff', disabledAt: null };
  if (await nameTaken(db, body.name, body.id)) return fail(c, 409, 'name_taken');
  const now = Date.now();
  try {
    await db.batch([
      bumpVersion(db),
      db.insert(users).values({
        id: body.id,
        name: body.name,
        role: 'staff',
        version: CURRENT_VERSION,
        updatedAt: now,
        updatedBy: session.user.id,
      }),
      auditInsert(db, session, 'users', body.id, 'create', { role: 'staff' }, now),
    ]);
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    // The same person sent again because the first answer got lost.
    const same = await db.select().from(users).where(eq(users.id, body.id)).get();
    if (same?.name === body.name && same.role === 'staff' && !same.disabledAt) return c.json(created, 201);
    return fail(c, 409, 'conflict');
  }
  return c.json(created, 201);
});

/** Rename a person, or remove them: their phones sign out and erase themselves, their codes die. */
admin.patch('/users/:id', async (c) => {
  const body = await parseBody(c, updateUserRequest);
  if (!body) return fail(c, 400, 'bad_request');
  const db = c.get('db');
  const session = c.get('session');
  const id = c.req.param('id');
  const target = await db
    .select()
    .from(users)
    .where(and(eq(users.id, id), isNull(users.deletedAt)))
    .get();
  if (!target) return fail(c, 404, 'not_found');
  if (body.disabled && target.role === 'doctor') return fail(c, 400, 'cannot_change_self');
  if (body.name && !target.disabledAt && !body.disabled && (await nameTaken(db, body.name, id))) {
    return fail(c, 409, 'name_taken');
  }

  const now = Date.now();
  const name = body.name ?? target.name;
  const disabledAt = target.disabledAt ?? (body.disabled ? now : null);
  await db.batch([
    bumpVersion(db),
    db
      .update(users)
      .set({
        name,
        disabledAt,
        // A removed person's Telegram is unlinked: no team messages reach them any more.
        ...(body.disabled ? { telegramChatId: null } : {}),
        version: CURRENT_VERSION,
        updatedAt: now,
        updatedBy: session.user.id,
      })
      .where(eq(users.id, id)),
    auditInsert(
      db,
      session,
      'users',
      id,
      body.disabled ? 'remove' : 'update',
      body.name ? { name: 'changed' } : null,
      now,
    ),
    ...(body.disabled
      ? [
          db.delete(joins).where(eq(joins.userId, id)),
          db.delete(telegramLinkCodes).where(eq(telegramLinkCodes.userId, id)),
          db
            .update(devices)
            .set({ revokedAt: now })
            .where(and(eq(devices.userId, id), isNull(devices.revokedAt))),
        ]
      : []),
  ]);
  return c.json({ id, name, role: target.role, disabledAt });
});

/** 6 numbers for one crew member: a new person, a new phone, a forgotten PIN. */
admin.post('/users/:id/code', async (c) => {
  const db = c.get('db');
  const id = c.req.param('id');
  const target = await db
    .select({ role: users.role })
    .from(users)
    .where(and(eq(users.id, id), isNull(users.disabledAt), isNull(users.deletedAt)))
    .get();
  if (!target) return fail(c, 404, 'not_found');
  // The Doctor's own way in on a new phone is the paper code, never a short one.
  if (target.role !== 'staff') return fail(c, 400, 'cannot_change_self');
  const now = Date.now();
  const code = await createJoinCode(db, id, now);
  await auditInsert(db, c.get('session'), 'joins', id, 'code', { join: code.id }, now);
  return c.json(code satisfies JoinCode, 201);
});

/** How far back a stranger's wrong codes are still told in the app. */
const STRANGER_LOOKBACK_MS = 7 * 86_400_000;

/** What the Doctor's app must ask or tell. Checked every 3 seconds while a code is on screen. */
admin.get('/door', async (c) => {
  const db = c.get('db');
  const now = Date.now();
  const [rows, stranger, paper] = await Promise.all([
    db
      .select({
        id: joins.id,
        userId: joins.userId,
        name: users.name,
        device: joins.device,
        usedAt: joins.usedAt,
        approvedAt: joins.approvedAt,
      })
      .from(joins)
      .innerJoin(users, eq(users.id, joins.userId))
      .where(gt(joins.expiresAt, now))
      .orderBy(asc(joins.usedAt))
      .all(),
    db
      .select({ at: auditLog.at, action: auditLog.action })
      .from(auditLog)
      .where(
        and(
          gt(auditLog.at, now - STRANGER_LOOKBACK_MS),
          or(
            and(
              eq(auditLog.entity, 'auth'),
              gte(auditLog.entityId, DOOR_PREFIX),
              lt(auditLog.entityId, 'door;'),
            ),
            and(eq(auditLog.entity, 'joins'), eq(auditLog.entityId, 'all')),
          ),
        ),
      )
      .orderBy(desc(auditLog.at))
      .limit(1)
      .get(),
    db
      .select({ writtenAt: recoveryCodes.writtenAt })
      .from(recoveryCodes)
      .where(eq(recoveryCodes.userId, c.get('session').user.id))
      .get(),
  ]);
  return c.json({
    open: rows.filter((r) => r.usedAt === null).map((r) => r.id),
    waiting: rows
      .filter((r) => r.usedAt !== null && r.approvedAt === null)
      .map((r) => ({
        id: r.id,
        userId: r.userId,
        name: r.name,
        device: (r.device ?? 'Phone') as DeviceKind,
        usedAt: r.usedAt!,
      })),
    stranger: stranger
      ? { at: stranger.at, kind: stranger.action === 'codes_cancelled' ? 'cancelled' : 'phone' }
      : null,
    paperCode: Boolean(paper?.writtenAt),
  } satisfies Door);
});

/** "Is this Hana?" Yes lets that phone choose its PIN; no ends the request and the code. */
admin.post('/joins/:id/answer', async (c) => {
  const body = await parseBody(c, joinAnswerRequest);
  if (!body) return fail(c, 400, 'bad_request');
  const db = c.get('db');
  const id = c.req.param('id');
  const now = Date.now();
  if (body.yes) {
    const [yes] = await db
      .update(joins)
      .set({ approvedAt: now, expiresAt: now + REQUEST_TTL_MS })
      .where(and(eq(joins.id, id), isNotNull(joins.secretHash), gt(joins.expiresAt, now)))
      .returning({ userId: joins.userId });
    if (!yes) return fail(c, 410, 'join_ended');
    await auditInsert(db, c.get('session'), 'joins', yes.userId, 'join_yes', { join: id }, now);
  } else {
    const [no] = await db.delete(joins).where(eq(joins.id, id)).returning({ userId: joins.userId });
    // Too late: that phone is already in, or the request is gone. Never pretend it was stopped.
    if (!no) return fail(c, 410, 'join_ended');
    await auditInsert(db, c.get('session'), 'joins', no.userId, 'join_no', { join: id }, now);
  }
  return c.json({ ok: true });
});

/** A new paper code, shown once; the older one stops working. Needs the Doctor's PIN. */
admin.post('/paper-code', async (c) => {
  const body = await parseBody(c, paperCodeRequest);
  if (!body) return fail(c, 400, 'bad_request');
  const now = Date.now();
  const refused = await checkOwnPin(c, body.pin, now);
  if (refused) return refused;
  const db = c.get('db');
  const session = c.get('session');
  const code = await createRecoveryCode(db, session.user.id, now);
  await auditInsert(db, session, 'users', session.user.id, 'paper_code', null, now);
  return c.json({ code }, 201);
});

/** "I wrote it down." */
admin.post('/paper-code/written', async (c) => {
  await c
    .get('db')
    .update(recoveryCodes)
    .set({ writtenAt: Date.now() })
    .where(eq(recoveryCodes.userId, c.get('session').user.id));
  return c.json({ ok: true });
});

admin.get('/devices', async (c) => {
  const rows = await c
    .get('db')
    .select({
      id: devices.id,
      userId: devices.userId,
      userName: users.name,
      label: devices.label,
      createdAt: devices.createdAt,
      lastSeenAt: devices.lastSeenAt,
      revokedAt: devices.revokedAt,
    })
    .from(devices)
    .innerJoin(users, eq(users.id, devices.userId))
    .orderBy(desc(devices.createdAt))
    .all();
  return c.json(rows satisfies DeviceInfo[]);
});

admin.post('/devices/:id/revoke', async (c) => {
  const db = c.get('db');
  const session = c.get('session');
  const id = c.req.param('id');
  if (id === session.deviceId) return fail(c, 400, 'cannot_change_self');
  const device = await db.select().from(devices).where(eq(devices.id, id)).get();
  if (!device) return fail(c, 404, 'not_found');
  if (device.revokedAt) return c.json({ id, revokedAt: device.revokedAt });
  const now = Date.now();
  await db.batch([
    db.update(devices).set({ revokedAt: now }).where(eq(devices.id, id)),
    // A lost or stolen phone: its user's Telegram is unlinked too, so team messages (with patient
    // names) stop reaching that phone. They link again from a phone they still have.
    db.update(users).set({ telegramChatId: null }).where(eq(users.id, device.userId)),
    db.delete(telegramLinkCodes).where(eq(telegramLinkCodes.userId, device.userId)),
    auditInsert(db, session, 'devices', id, 'revoke', null, now),
  ]);
  return c.json({ id, revokedAt: now });
});
