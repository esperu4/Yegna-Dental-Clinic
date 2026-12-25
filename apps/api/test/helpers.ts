import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getPlatformProxy } from 'wrangler';
import { type EnrolResponse, type JoinCode, uuidv7 } from '@yegna/shared';
import { app } from '../src/index.ts';
import { randomHex, sha256Hex } from '../src/lib/crypto.ts';
import { meterD1 } from '../src/lib/queryMeter.ts';

const MIGRATIONS = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'migrations');
export const SETUP_CODE = 'test-setup-code-0123456789abcdef0123';
export const PWA_ORIGIN = 'http://localhost:5173';

/** A fresh in-memory local D1 with all migrations applied, as the Worker sees it. */
export async function createTestEnv(overrides: Partial<Env> = {}) {
  const proxy = await getPlatformProxy<Env>({
    configPath: join(import.meta.dirname, '..', 'wrangler.jsonc'),
    persist: false,
  });
  const statements = readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .flatMap((f) => readFileSync(join(MIGRATIONS, f), 'utf8').split('--> statement-breakpoint'))
    .map((s) => s.trim())
    .filter(Boolean);
  await proxy.env.DB.batch(statements.map((s) => proxy.env.DB.prepare(s)));
  const env: Env = { ...proxy.env, SETUP_CODE, ...overrides };
  return { env, dispose: () => proxy.dispose() };
}

export type Call = (
  method: string,
  path: string,
  opts?: {
    body?: unknown;
    /** A raw body (e.g. an uploaded photo) instead of JSON. */
    raw?: { data: Uint8Array; type: string };
    token?: string;
    headers?: Record<string, string>;
  },
) => Promise<{ status: number; json: Record<string, unknown> & { error?: string }; headers: Headers }>;

/** Work routes hand to `waitUntil`; tests await it with `settle()`. */
const background: Promise<unknown>[] = [];
const executionCtx = {
  waitUntil: (work: Promise<unknown>) => void background.push(work),
  passThroughOnException: () => undefined,
  props: {},
} as unknown as ExecutionContext;

/** Waits for everything routes started in the background so far. */
export async function settle(): Promise<void> {
  while (background.length) await Promise.allSettled(background.splice(0));
}

export function caller(env: Env): Call {
  return async (method, path, opts = {}) => {
    const headers: Record<string, string> = { ...opts.headers };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    if (opts.raw) {
      headers['Content-Type'] = opts.raw.type;
      // Browsers declare the size of an uploaded body; a test can override it.
      headers['Content-Length'] ??= String(opts.raw.data.byteLength);
    }
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    const body = opts.raw ? opts.raw.data : opts.body !== undefined ? JSON.stringify(opts.body) : undefined;
    const res = await app.request(
      path,
      { method, headers, ...(body !== undefined ? { body } : {}) },
      env,
      executionCtx,
    );
    const type = res.headers.get('content-type') ?? '';
    const text = type.startsWith('image/') ? '' : await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : {}, headers: res.headers };
  };
}

export async function setupDoctor(call: Call, name = 'Dr. Selam', pin = '258014') {
  const res = await call('POST', '/setup', {
    body: {
      code: SETUP_CODE,
      secret: randomHex(32),
      userId: uuidv7(),
      name,
      pin,
      deviceLabel: 'Doctor phone',
    },
  });
  if (res.status !== 201) throw new Error(`setup failed: ${res.status} ${JSON.stringify(res.json)}`);
  return res.json as unknown as EnrolResponse;
}

/** A crew member who has not joined on any phone yet. */
export async function addStaff(call: Call, doctorToken: string, name: string) {
  const id = uuidv7();
  const res = await call('POST', '/admin/users', { token: doctorToken, body: { id, name } });
  if (res.status !== 201) throw new Error(`add staff failed: ${res.status}`);
  return id;
}

/** The Doctor gets a code for this person. */
export async function getCode(call: Call, doctorToken: string, userId: string) {
  const res = await call('POST', `/admin/users/${userId}/code`, { token: doctorToken });
  if (res.status !== 201) throw new Error(`code failed: ${res.status} ${JSON.stringify(res.json)}`);
  return res.json as unknown as JoinCode;
}

/** A phone that is not in: it has its own secret and id, and an address. */
export function newPhone(call: Call, ip = '10.20.30.40') {
  const secret = randomHex(32);
  const phoneId = randomHex(16);
  const headers = { 'CF-Connecting-IP': ip };
  const post = (path: string, body: object) => call('POST', path, { body, headers });
  return {
    secret,
    use: (code: string) => post('/join/code', { code, secret, phoneId, device: 'Android' }),
    status: async () => (await post('/join/status', { secret })).json,
    finish: (pin = '4731') => post('/join/finish', { secret, pin }),
    recover: (code: string, pin = '613947') => post('/recover', { code, secret, pin, device: 'iPhone' }),
    checkPaper: (code: string) => post('/recover/check', { code }),
  };
}

/** The whole way in: a code, the right numbers, the Doctor's yes, a PIN. */
export async function joinStaff(
  call: Call,
  doctorToken: string,
  name: string,
  pin = '4731',
  existingId?: string,
) {
  const code = await getCode(call, doctorToken, existingId ?? (await addStaff(call, doctorToken, name)));
  const phone = newPhone(call);
  await phone.use(code.code);
  await call('POST', `/admin/joins/${code.id}/answer`, { token: doctorToken, body: { yes: true } });
  const res = await phone.finish(pin);
  if (res.status !== 201) throw new Error(`join failed: ${res.status} ${JSON.stringify(res.json)}`);
  return res.json as unknown as EnrolResponse;
}

/** Empty every app table between tests (children before parents, for foreign keys). */
export async function resetDb(env: Env) {
  const tables = await env.DB.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'd1_%'",
  ).all<{ name: string }>();
  const order = [
    'audit_log',
    'import_rows',
    'patient_requests',
    'bookings',
    'imports',
    'devices',
    'telegram_link_codes',
    'joins',
    'recovery_codes',
  ];
  const names = tables.results
    .map((t) => t.name)
    .sort((a, b) => {
      const ia = order.indexOf(a);
      const ib = order.indexOf(b);
      return (ia === -1 ? order.length : ia) - (ib === -1 ? order.length : ib);
    });
  await env.DB.batch(names.map((n) => env.DB.prepare(`DELETE FROM ${n}`)));
}

/** Counts D1 queries made through `env.DB` (same counter as production, see queryMeter.ts). */
export function countingD1(d1: D1Database) {
  let meter = meterD1(d1);
  const db = new Proxy(d1, { get: (_t, prop) => Reflect.get(meter.d1, prop) as unknown });
  return { db, queries: () => meter.used(), reset: () => (meter = meterD1(d1)) };
}

/** A phone that signed in before ADR 0014 (a name and a PIN, a random token) and is still in. */
export async function olderPhone(env: Env, userId: string, label = 'Tablet') {
  const token = randomHex(32);
  const deviceId = uuidv7();
  await env.DB.prepare(
    'INSERT INTO devices (id, user_id, token_hash, label, created_at) VALUES (?, ?, ?, ?, ?)',
  )
    .bind(deviceId, userId, await sha256Hex(token), label, Date.now() - 86_400_000)
    .run();
  return { token, deviceId };
}
