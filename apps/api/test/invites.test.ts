import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { uuidv7 } from '@yegna/shared';
import { INVITE_TTL_MS } from '../src/routes/invites.ts';
import { type Call, addStaff, caller, createTestEnv, resetDb, setupDoctor } from './helpers.ts';

let env: Env;
let dispose: () => Promise<void>;
let call: Call;

beforeAll(async () => {
  ({ env, dispose } = await createTestEnv());
  call = caller(env);
});
afterAll(() => dispose());
beforeEach(() => resetDb(env));

async function inviteStaff(doctorToken: string, name = 'Hana') {
  const res = await call('POST', '/admin/users', { token: doctorToken, body: { id: uuidv7(), name } });
  expect(res.status).toBe(201);
  const invite = res.json.invite as { token: string; expiresAt: number };
  expect(invite.token).toMatch(/^[0-9a-f]{64}$/);
  return { id: res.json.id as string, token: invite.token };
}

const join = (token: string, pin = '473196') =>
  call('POST', '/join', { body: { token, pin, deviceLabel: 'Hana phone' } });

describe('invite links', () => {
  it('a Staff member added without a PIN joins from the link with their own PIN, once', async () => {
    const doctor = await setupDoctor(call);
    const { token } = await inviteStaff(doctor.token);

    // Before choosing a PIN, they cannot sign in by name, and are not offered in the name list.
    expect((await call('GET', '/names')).json).toEqual(['Dr. Selam']);
    expect((await call('POST', '/join/info', { body: { token } })).json).toEqual({
      name: 'Hana',
      role: 'staff',
    });

    const res = await join(token);
    expect(res.status).toBe(201);
    expect(res.json.user).toMatchObject({ name: 'Hana', role: 'staff' });
    expect((await call('GET', '/me', { token: res.json.token as string })).status).toBe(200);

    // The same link does not work twice; the chosen PIN signs in on another phone.
    expect((await join(token)).json.error).toBe('invite_invalid');
    const enrol = await call('POST', '/enrol', { body: { name: 'hana', pin: '473196', deviceLabel: 'x' } });
    expect(enrol.status).toBe(201);
    expect((await call('GET', '/names')).json).toEqual(['Dr. Selam', 'Hana']);
  });

  it('a newer invite replaces the older one, and a Staff invite expires after 2 days', async () => {
    const doctor = await setupDoctor(call);
    const { id, token: first } = await inviteStaff(doctor.token);
    const again = await call('POST', `/admin/users/${id}/invite`, { token: doctor.token });
    expect(again.status).toBe(201);
    expect((await join(first)).json.error).toBe('invite_invalid');

    vi.useFakeTimers({ now: Date.now() + INVITE_TTL_MS.staff + 1000, toFake: ['Date'] });
    try {
      expect((await join(again.json.token as string)).json.error).toBe('invite_invalid');
    } finally {
      vi.useRealTimers();
    }
  });

  it('only the Doctor can make invites; a disabled person cannot join', async () => {
    const doctor = await setupDoctor(call);
    const staffId = await addStaff(call, doctor.token, 'Hana', '4731');
    const staff = await call('POST', '/enrol', { body: { name: 'Hana', pin: '4731', deviceLabel: 'x' } });
    expect(
      (await call('POST', `/admin/users/${staffId}/invite`, { token: staff.json.token as string })).status,
    ).toBe(403);

    const { id, token } = await inviteStaff(doctor.token, 'Abel');
    await call('PATCH', `/admin/users/${id}`, { token: doctor.token, body: { disabled: true } });
    expect((await join(token)).json.error).toBe('invite_invalid');
  });

  it('every PIN chosen from an invite has 6 digits', async () => {
    const doctor = await setupDoctor(call);
    const { token } = await inviteStaff(doctor.token);
    expect((await join(token, '4731')).json.error).toBe('bad_request');
    expect((await join(token, '473196')).status).toBe(201);
  });

  it('a new-phone invite signs out the old phones; disabling voids open invites', async () => {
    const doctor = await setupDoctor(call);
    const { id, token } = await inviteStaff(doctor.token);
    const first = await join(token);
    const again = await call('POST', `/admin/users/${id}/invite`, { token: doctor.token });
    expect((await join(again.json.token as string, '581937')).status).toBe(201);
    expect((await call('GET', '/me', { token: first.json.token as string })).status).toBe(401);

    const open = await call('POST', `/admin/users/${id}/invite`, { token: doctor.token });
    await call('PATCH', `/admin/users/${id}`, { token: doctor.token, body: { disabled: true } });
    await call('PATCH', `/admin/users/${id}`, { token: doctor.token, body: { disabled: false } });
    expect((await join(open.json.token as string)).json.error).toBe('invite_invalid');
  });

  it("a Doctor's invite (new phone, forgotten PIN) lasts 30 minutes", async () => {
    const doctor = await setupDoctor(call);
    const res = await call('POST', `/admin/users/${doctor.user.id}/invite`, { token: doctor.token });
    const token = res.json.token as string;
    expect(res.json.expiresAt as number).toBeLessThanOrEqual(Date.now() + 30 * 60 * 1000);
    const ok = await join(token, '613947');
    expect(ok.status).toBe(201);
    expect(ok.json.user).toMatchObject({ role: 'doctor' });
  });

  it('rejects malformed and unknown tokens', async () => {
    await setupDoctor(call);
    expect((await call('POST', '/join/info', { body: { token: 'short' } })).status).toBe(400);
    expect((await call('POST', '/join/info', { body: { token: 'a'.repeat(64) } })).json.error).toBe(
      'invite_invalid',
    );
  });
});

describe('translate', () => {
  it('is for the Doctor only, and gives null when no AI is bound (local)', async () => {
    const doctor = await setupDoctor(call);
    expect((await call('POST', '/translate', { body: { text: 'Root canal' } })).status).toBe(401);
    await addStaff(call, doctor.token, 'Hana', '4731');
    const staff = await call('POST', '/enrol', { body: { name: 'Hana', pin: '4731', deviceLabel: 'x' } });
    expect(
      (await call('POST', '/translate', { token: staff.json.token as string, body: { text: 'Root canal' } }))
        .status,
    ).toBe(403);
    const res = await call('POST', '/translate', { token: doctor.token, body: { text: 'Root canal' } });
    expect(res.status).toBe(200);
    expect(res.json).toEqual({ text: null });
  });
});
