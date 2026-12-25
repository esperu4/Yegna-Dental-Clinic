/**
 * Joining with a code and the Doctor's yes, and the Doctor's paper code (ADR 0014): the database
 * side, shared by the public routes (routes/join.ts) and the Doctor's (routes/admin.ts).
 */
import { and, eq, gt, isNull, or, sql } from 'drizzle-orm';
import { authAttempts, devices, joins, recoveryCodes, users } from '@yegna/db';
import {
  type EnrolResponse,
  JOIN_CODE_TTL_MS,
  type JoinCode,
  RECOVERY_ALPHABET,
  RECOVERY_CODE_LENGTH,
  uuidv7,
} from '@yegna/shared';
import { auditInsert } from './audit.ts';
import { hashPin, sha256Hex, verifyPin } from './crypto.ts';
import { CURRENT_VERSION, type Db, bumpVersion, isUniqueViolation } from './db.ts';

/** How long a phone waits for the Doctor's answer, and then for its PIN. */
export const REQUEST_TTL_MS = 60 * 60_000;
/** Wrong join codes, from everywhere together, that cancel every open code. */
export const WRONG_CODES_CANCEL_ALL = 10;
/** A phone that lost the last answer may ask again with the same secret for this long. */
export const RESUME_MS = 15 * 60_000;

/** Counts wrong join codes from everywhere. Never locks anything (`locked_until` stays empty). */
const ALL_KEY = 'door:join-all';
/** Rate-limit keys of people outside. Their lockouts are what the Doctor is told about. */
export const DOOR_PREFIX = 'door:';

/** A random number below `max`, every value equally likely. */
function randomBelow(max: number): number {
  const limit = Math.floor(0x1_0000_0000 / max) * max;
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf);
  while (buf[0]! >= limit);
  return buf[0]! % max;
}

const newJoinCode = () => String(randomBelow(1_000_000)).padStart(6, '0');
export const newRecoveryCode = () =>
  Array.from(
    { length: RECOVERY_CODE_LENGTH },
    () => RECOVERY_ALPHABET[randomBelow(RECOVERY_ALPHABET.length)],
  ).join('');

export const joinCodeHash = (code: string) => sha256Hex(`join:${code}`);
export const joinSecretHash = (secret: string) => sha256Hex(`join-secret:${secret}`);

/**
 * The device token for a phone's own secret. Derived, not random, so a phone that lost the answer
 * can ask again; it is worth nothing until a device row holds its hash.
 */
export async function deviceTokenFor(secret: string): Promise<{ token: string; tokenHash: string }> {
  const token = await sha256Hex(`device:${secret}`);
  return { token, tokenHash: await sha256Hex(token) };
}

/** Codes nobody has used and that are still alive. */
const openCodes = (now: number) => and(isNull(joins.secretHash), gt(joins.expiresAt, now));

/** A new code for `userId`, replacing whatever that person had open. */
export async function createJoinCode(db: Db, userId: string, now: number): Promise<JoinCode> {
  // The count of wrong codes starts afresh when no code was open: earlier guesses hit nothing.
  const someOpen = await db.select({ id: joins.id }).from(joins).where(openCodes(now)).limit(1).get();
  if (!someOpen) await db.delete(authAttempts).where(eq(authAttempts.key, ALL_KEY));
  for (let i = 0; ; i++) {
    const code = newJoinCode();
    const row = { id: uuidv7(now), userId, expiresAt: now + JOIN_CODE_TTL_MS, createdAt: now };
    try {
      await db.batch([
        db.delete(joins).where(or(eq(joins.userId, userId), sql`${joins.expiresAt} <= ${now}`)),
        db.insert(joins).values({ ...row, codeHash: await joinCodeHash(code) }),
      ]);
      return { id: row.id, code, expiresAt: row.expiresAt };
    } catch (err) {
      // The same 6 numbers are already open for someone else: draw again.
      if (i >= 4 || !isUniqueViolation(err)) throw err;
    }
  }
}

/** Counts one try among all join codes, before the code is looked at. Returns the total. */
export async function countGuess(db: Db, now: number): Promise<number> {
  const row = await db.get<{ failures: number }>(sql`
    INSERT INTO auth_attempts (key, failures, locks, updated_at) VALUES (${ALL_KEY}, 1, 0, ${now})
    ON CONFLICT(key) DO UPDATE SET failures = failures + 1, updated_at = ${now}
    RETURNING failures`);
  return row.failures;
}

/** The try was right: it does not count as a wrong one. */
export async function uncountGuess(db: Db): Promise<void> {
  await db
    .update(authAttempts)
    .set({ failures: sql`max(${authAttempts.failures} - 1, 0)` })
    .where(eq(authAttempts.key, ALL_KEY));
}

/** Too many wrong codes: every open code dies (requests already waiting stay). Returns how many. */
export async function cancelOpenCodes(db: Db, now: number): Promise<number> {
  const [gone] = await db.batch([
    db.delete(joins).where(openCodes(now)).returning({ id: joins.id }),
    db.delete(authAttempts).where(eq(authAttempts.key, ALL_KEY)),
  ]);
  return gone.length;
}

/**
 * The answer a phone lost: its secret already became a device. The PIN typed now replaces the one
 * sent then, in case it differs.
 *
 * Crew have a quarter of an hour (the Doctor can give a new code). The Doctor has until the phone is
 * first used: after setup or the paper code nobody else could let them in.
 */
export async function resumeDevice(
  db: Db,
  role: 'doctor' | 'staff',
  secret: string,
  pin: string,
  now: number,
): Promise<EnrolResponse | null> {
  const { token, tokenHash } = await deviceTokenFor(secret);
  const recent = gt(devices.createdAt, now - RESUME_MS);
  const row = await db
    .select({ device: devices, user: users })
    .from(devices)
    .innerJoin(users, eq(users.id, devices.userId))
    .where(
      and(
        eq(devices.tokenHash, tokenHash),
        eq(users.role, role),
        role === 'doctor' ? or(recent, isNull(devices.lastSeenAt)) : recent,
        isNull(devices.revokedAt),
        isNull(users.disabledAt),
        isNull(users.deletedAt),
      ),
    )
    .get();
  if (!row) return null;
  const { user, device } = row;
  if (!user.pinHash || !user.pinSalt || !(await verifyPin(pin, user.pinHash, user.pinSalt))) {
    const { hash, salt } = await hashPin(pin);
    await db.batch([
      bumpVersion(db),
      db
        .update(users)
        .set({ pinHash: hash, pinSalt: salt, version: CURRENT_VERSION, updatedAt: now, updatedBy: user.id })
        .where(eq(users.id, user.id)),
      auditInsert(db, { deviceId: device.id, user }, 'users', user.id, 'pin_change', { pin: 'changed' }, now),
    ]);
  }
  return {
    token,
    deviceId: device.id,
    user: { id: user.id, name: user.name, role: user.role, locale: user.locale, calendar: user.calendar },
  };
}

/** A new paper code for the Doctor; the older one stops working. Shown once, stored as a hash. */
export async function createRecoveryCode(db: Db, userId: string, now: number): Promise<string> {
  const code = newRecoveryCode();
  const { hash, salt } = await hashPin(code);
  const values = { codeHash: hash, codeSalt: salt, createdAt: now, writtenAt: null };
  await db
    .insert(recoveryCodes)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: recoveryCodes.userId, set: values });
  return code;
}

/** The Doctor whose paper code this is. Takes the same time whether or not there is one. */
export async function findRecoveryCode(db: Db, code: string) {
  const row = await db
    .select({ codeHash: recoveryCodes.codeHash, codeSalt: recoveryCodes.codeSalt, user: users })
    .from(recoveryCodes)
    .innerJoin(users, eq(users.id, recoveryCodes.userId))
    .where(and(eq(users.role, 'doctor'), isNull(users.disabledAt), isNull(users.deletedAt)))
    .get();
  if (!row) {
    await hashPin(code);
    return null;
  }
  return (await verifyPin(code, row.codeHash, row.codeSalt)) ? row : null;
}
