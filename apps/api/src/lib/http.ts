import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { z } from 'zod';
import type { ApiErrorCode, SessionUser } from '@yegna/shared';
import type { Db } from './db.ts';
import type { QueryMeter } from './queryMeter.ts';

export interface Session {
  user: SessionUser;
  deviceId: string;
}

export type AppEnv = {
  Bindings: Env;
  Variables: { db: Db; session: Session; meter: QueryMeter };
};

export function fail(c: Context, status: ContentfulStatusCode, error: ApiErrorCode, extra?: object) {
  return c.json({ error, ...extra }, status);
}

/** Parse a JSON body with a zod schema. Returns null on failure; never echoes the body back. */
export async function parseBody<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T> | null> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return null;
  }
  const result = schema.safeParse(raw);
  return result.success ? result.data : null;
}

/**
 * Work that may finish after the response (a Telegram alert). On Workers it goes to waitUntil;
 * where there is no execution context (the PWA's sync simulation calls the app directly) it runs
 * unawaited, and its failure is ignored.
 */
export function inBackground(c: Context, work: Promise<unknown>): void {
  try {
    c.executionCtx.waitUntil(work);
  } catch {
    void work.catch(() => undefined);
  }
}
