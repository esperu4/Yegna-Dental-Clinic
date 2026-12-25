/**
 * A signed-in person's own PIN, checked on the server. The counter is per person and only reachable
 * with their device token, so nobody outside can lock it.
 */
import { eq } from 'drizzle-orm';
import type { Context } from 'hono';
import { users } from '@yegna/db';
import { alertSecurityNow } from '../jobs/dispatch.ts';
import { auditLockout } from './audit.ts';
import { verifyPin } from './crypto.ts';
import { type AppEnv, fail, inBackground } from './http.ts';
import { LIMITS, attemptSucceeded, takeAttempt } from './rateLimit.ts';

/** Null when the PIN is right; otherwise the answer to send back. */
export async function checkOwnPin(
  c: Context<AppEnv>,
  pin: string,
  now: number,
  /** The PIN being changed to: right as well when an earlier change went through and its answer was lost. */
  next?: string,
): Promise<Response | null> {
  const db = c.get('db');
  const { user } = c.get('session');
  const key = `pin:${user.id}`;
  const attempt = await takeAttempt(db, [{ key, max: LIMITS.pin }], now);
  if (!attempt.ok) return fail(c, 429, 'locked', { retryAfterMs: attempt.retryAfterMs });
  const me = await db
    .select({ hash: users.pinHash, salt: users.pinSalt })
    .from(users)
    .where(eq(users.id, user.id))
    .get();
  if (
    me?.hash &&
    me.salt &&
    ((await verifyPin(pin, me.hash, me.salt)) ||
      (next !== undefined && (await verifyPin(next, me.hash, me.salt))))
  ) {
    await attemptSucceeded(db, [key], [], attempt.ticket);
    return null;
  }
  if (attempt.lockedNow.length) {
    await auditLockout(db, attempt.lockedNow, now);
    inBackground(c, alertSecurityNow(c.env));
  }
  // Not 401: the app erases a phone on that answer (its token was refused), and here only the PIN was.
  return fail(c, 403, 'invalid_credentials');
}
