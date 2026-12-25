import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { uuidv7 } from '@yegna/shared';
import { randomHex } from '../src/lib/crypto.ts';
import { admin } from '../src/routes/admin.ts';
import {
  type Call,
  PWA_ORIGIN,
  SETUP_CODE,
  addStaff,
  joinStaff,
  olderPhone,
  caller,
  createTestEnv,
  resetDb,
  setupDoctor,
} from './helpers.ts';

let env: Env;
let dispose: () => Promise<void>;
let call: Call;

beforeAll(async () => {
  ({ env, dispose } = await createTestEnv());
  call = caller(env);
});
afterAll(() => dispose());
beforeEach(() => resetDb(env));
afterEach(() => {
  vi.useRealTimers();
});

const setupBody = (over: Record<string, unknown> = {}) => ({
  code: SETUP_CODE,
  secret: randomHex(32),
  userId: uuidv7(),
  name: 'Dr. Selam',
  pin: '258014',
  deviceLabel: 'Doctor phone',
  ...over,
});
const count = async (sql: string) => (await env.DB.prepare(sql).first<{ n: number }>())!.n;

describe('first-doctor setup', () => {
  it('reports that setup is needed, then creates the doctor once', async () => {
    expect((await call('GET', '/setup')).json).toEqual({ needed: true });
    const res = await call('POST', '/setup', { body: setupBody() });
    expect(res.status).toBe(201);
    expect(res.json.user).toMatchObject({
      name: 'Dr. Selam',
      role: 'doctor',
      locale: 'am',
      calendar: 'ethiopian',
    });
    expect(res.json.token).toMatch(/^[0-9a-f]{64}$/);
    expect((await call('GET', '/setup')).json).toEqual({ needed: false });
    expect((await call('POST', '/setup', { body: setupBody() })).json.error).toBe('already_set_up');
  });

  it('is disabled without a SETUP_CODE secret, or with one shorter than 32 characters', async () => {
    const { SETUP_CODE: _omit, ...noCode } = env;
    expect((await caller(noCode as Env)('POST', '/setup', { body: setupBody() })).status).toBe(503);
    const short = caller({ ...env, SETUP_CODE: 'short' });
    expect((await short('POST', '/setup', { body: setupBody({ code: 'short' }) })).status).toBe(503);
  });

  it('stays closed while any user row exists, even with no live doctor', async () => {
    const doctor = await setupDoctor(call);
    await env.DB.prepare('UPDATE users SET deleted_at = 1 WHERE id = ?').bind(doctor.user.id).run();
    expect((await call('GET', '/setup')).json).toEqual({ needed: false });
    expect((await call('POST', '/setup', { body: setupBody() })).json.error).toBe('already_set_up');
  });

  it('rejects a wrong code and locks after five tries', async () => {
    for (let i = 0; i < 5; i++) {
      expect((await call('POST', '/setup', { body: setupBody({ code: 'wrong' }) })).status).toBe(401);
    }
    const locked = await call('POST', '/setup', { body: setupBody() });
    expect(locked.status).toBe(429);
    expect(locked.json.retryAfterMs).toBeGreaterThan(0);
  });

  it('rejects malformed input and trivial PINs without echoing them', async () => {
    for (const bad of [
      { pin: '12' },
      { pin: '1234567' },
      { pin: 'abcd' },
      { pin: '1234' },
      { pin: '0000' },
      { pin: '987654' },
      { pin: '2580' }, // the Doctor's PIN must be 6 digits
      { userId: 'not-a-uuid' },
      { name: '' },
    ]) {
      const res = await call('POST', '/setup', { body: setupBody(bad) });
      expect(res.status).toBe(400);
      expect(res.json).toEqual({ error: 'bad_request' });
    }
  });

  it('never stores the token or PIN in clear', async () => {
    const res = await setupDoctor(call);
    const device = await env.DB.prepare('SELECT token_hash FROM devices').first<{ token_hash: string }>();
    expect(device!.token_hash).not.toBe(res.token);
    const user = await env.DB.prepare('SELECT pin_hash FROM users').first<{ pin_hash: string }>();
    expect(user!.pin_hash).toMatch(/^pbkdf2-sha256\$\d+\$[0-9a-f]{64}$/);
    expect(JSON.stringify(res)).not.toContain('pbkdf2');
  });
});

describe('sessions, permissions and revocation', () => {
  it('authenticates with the device token', async () => {
    const doctor = await setupDoctor(call);
    const me = await call('GET', '/me', { token: doctor.token });
    expect(me.status).toBe(200);
    expect(me.json).toMatchObject({ deviceId: doctor.deviceId, user: { role: 'doctor' } });
    expect((await call('GET', '/me')).status).toBe(401);
    expect((await call('GET', '/me', { token: 'f'.repeat(64) })).json.error).toBe('unauthorized');
    expect((await call('GET', '/me', { headers: { Authorization: 'Bearer short' } })).status).toBe(401);
  });

  it('lets a user change language and calendar, bumping the row version', async () => {
    const doctor = await setupDoctor(call);
    const before = await count('SELECT version AS n FROM users');
    const res = await call('PATCH', '/me', {
      token: doctor.token,
      body: { locale: 'en', calendar: 'gregorian' },
    });
    expect(res.json.user).toMatchObject({ locale: 'en', calendar: 'gregorian' });
    expect(await count('SELECT version AS n FROM users')).toBeGreaterThan(before);
    expect((await call('PATCH', '/me', { token: doctor.token, body: {} })).status).toBe(400);
  });

  it('keeps every /admin route doctor-only', async () => {
    const doctor = await setupDoctor(call);
    const staff = (await joinStaff(call, doctor.token, 'Hana')).token;
    const routes = admin.routes.filter((r) => r.method !== 'ALL');
    expect(routes.length).toBeGreaterThanOrEqual(11);
    for (const r of routes) {
      const path = `/admin${r.path.replace(':id', doctor.deviceId)}`;
      const body = r.method === 'GET' ? undefined : {};
      expect((await call(r.method, path, { token: staff, body })).status).toBe(403);
      expect((await call(r.method, path, { body })).status).toBe(401);
    }
  });

  it('requires unique active names; a removed person’s name is free again', async () => {
    const doctor = await setupDoctor(call);
    const oldHana = await addStaff(call, doctor.token, 'Hana');
    const abel = await addStaff(call, doctor.token, 'Abel');
    const dup = await call('POST', '/admin/users', {
      token: doctor.token,
      body: { id: uuidv7(), name: ' HANA ' },
    });
    expect(dup.json.error).toBe('name_taken');
    const rename = await call('PATCH', `/admin/users/${abel}`, {
      token: doctor.token,
      body: { name: 'hana' },
    });
    expect(rename.json.error).toBe('name_taken');
    await call('PATCH', `/admin/users/${oldHana}`, { token: doctor.token, body: { disabled: true } });
    await addStaff(call, doctor.token, 'Hana');
  });

  it('adding the same person twice (a lost answer) is one person; another name with that id is refused', async () => {
    const doctor = await setupDoctor(call);
    const id = await addStaff(call, doctor.token, 'Hana');
    const body = { id, name: 'Hana' };
    expect((await call('POST', '/admin/users', { token: doctor.token, body })).status).toBe(201);
    const other = await call('POST', '/admin/users', { token: doctor.token, body: { id, name: 'Other' } });
    expect(other.status).toBe(409);
    expect(other.json.error).toBe('conflict');
    expect(await count('SELECT count(*) AS n FROM users')).toBe(2);
  });

  it('lists devices and revokes one; the revoked device is told to wipe', async () => {
    const doctor = await setupDoctor(call);
    const staff = await joinStaff(call, doctor.token, 'Hana');
    const list = await call('GET', '/admin/devices', { token: doctor.token });
    expect((list.json as unknown as { label: string }[]).map((d) => d.label).sort()).toEqual([
      'Doctor phone',
      'Hana · Android',
    ]);
    const path = `/admin/devices/${staff.deviceId}/revoke`;
    expect((await call('POST', path, { token: doctor.token })).status).toBe(200);
    expect((await call('GET', '/me', { token: staff.token })).json.error).toBe('revoked');
    // Revoking again is harmless; revoking your own device is refused.
    expect((await call('POST', path, { token: doctor.token })).status).toBe(200);
    const own = await call('POST', `/admin/devices/${doctor.deviceId}/revoke`, { token: doctor.token });
    expect(own.status).toBe(400);
    expect((await call('POST', `/admin/devices/${uuidv7()}/revoke`, { token: doctor.token })).status).toBe(
      404,
    );
  });
});

describe('CORS and configuration', () => {
  it('allows only the PWA origin', async () => {
    const ok = await call('OPTIONS', '/me', {
      headers: { Origin: PWA_ORIGIN, 'Access-Control-Request-Method': 'GET' },
    });
    expect(ok.headers.get('Access-Control-Allow-Origin')).toBe(PWA_ORIGIN);
    const other = await call('GET', '/health', { headers: { Origin: 'https://evil.example' } });
    expect(other.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('refuses to run a deployed environment that trusts localhost', async () => {
    const res = await caller({ ...env, ENVIRONMENT: 'staging' })('GET', '/health');
    expect(res.status).toBe(500);
  });
});

describe('signing out (POST /me/sign-out)', () => {
  it('ends this phone’s sign-in on the server, and only this phone’s', async () => {
    const doctor = await setupDoctor(call);
    const hana = await joinStaff(call, doctor.token, 'Hana');
    expect((await call('POST', '/me/sign-out')).status).toBe(401);
    expect((await call('POST', '/me/sign-out', { token: hana.token })).status).toBe(200);
    expect((await call('GET', '/me', { token: hana.token })).status).toBe(401);
    expect((await call('GET', '/me', { token: doctor.token })).status).toBe(200);
  });
});

describe('changing one’s own PIN (POST /me/pin)', () => {
  it('needs the current PIN, signs out the other phones, and the new PIN works', async () => {
    const doctor = await setupDoctor(call);
    const second = await olderPhone(env, doctor.user.id);
    const wrong = await call('POST', '/me/pin', {
      token: doctor.token,
      body: { currentPin: '000000', pin: '582914' },
    });
    // 403, not 401: the app erases a phone whose token is refused, and this was only a PIN.
    expect(wrong.status).toBe(403);
    const ok = await call('POST', '/me/pin', {
      token: doctor.token,
      body: { currentPin: '258014', pin: '582914' },
    });
    expect(ok.status).toBe(200);
    // The answer got lost: the same change once more is right, not a wrong try.
    const again = await call('POST', '/me/pin', {
      token: doctor.token,
      body: { currentPin: '258014', pin: '582914' },
    });
    expect(again.status).toBe(200);
    // The other phone is signed out; this one keeps working.
    expect((await call('GET', '/me', { token: second.token })).status).toBe(401);
    expect((await call('GET', '/me', { token: doctor.token })).status).toBe(200);
    const change = (currentPin: string) =>
      call('POST', '/me/pin', { token: doctor.token, body: { currentPin, pin: '613947' } });
    expect((await change('258014')).status).toBe(403);
    expect((await change('582914')).status).toBe(200);
  });

  it('keeps the Doctor’s PIN at 6 digits, refuses trivial PINs, and is rate-limited', async () => {
    const doctor = await setupDoctor(call);
    const short = await call('POST', '/me/pin', {
      token: doctor.token,
      body: { currentPin: '258014', pin: '5829' },
    });
    expect(short.status).toBe(400);
    const trivial = await call('POST', '/me/pin', {
      token: doctor.token,
      body: { currentPin: '258014', pin: '123456' },
    });
    expect(trivial.status).toBe(400);
    let last = 0;
    for (let i = 0; i < 12; i++) {
      last = (
        await call('POST', '/me/pin', { token: doctor.token, body: { currentPin: '000000', pin: '582914' } })
      ).status;
    }
    expect(last).toBe(429);
  });
});

describe('translate', () => {
  it('is for the Doctor only, and gives null when no AI is bound (local)', async () => {
    const doctor = await setupDoctor(call);
    const staff = await joinStaff(call, doctor.token, 'Hana');
    const body = { text: 'Root canal' };
    expect((await call('POST', '/translate', { body })).status).toBe(401);
    expect((await call('POST', '/translate', { token: staff.token, body })).status).toBe(403);
    const res = await call('POST', '/translate', { token: doctor.token, body });
    expect(res.status).toBe(200);
    expect(res.json).toEqual({ text: null });
  });
});
