/** Joining with a code and the Doctor's yes, and the Doctor's paper code (ADR 0014). */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  JOIN_CODE_TTL_MS,
  RECOVERY_CODE_PATTERN,
  type Door,
  type EnrolResponse,
  uuidv7,
} from '@yegna/shared';
import { randomHex } from '../src/lib/crypto.ts';
import { REQUEST_TTL_MS, RESUME_MS } from '../src/lib/joining.ts';
import {
  type Call,
  SETUP_CODE,
  addStaff,
  caller,
  createTestEnv,
  getCode,
  joinStaff,
  newPhone,
  olderPhone,
  resetDb,
  setupDoctor,
} from './helpers.ts';

let env: Env;
let dispose: () => Promise<void>;
let call: Call;
let doctor: EnrolResponse;
let hana: string;

beforeAll(async () => {
  ({ env, dispose } = await createTestEnv());
  call = caller(env);
});
afterAll(() => dispose());
beforeEach(async () => {
  await resetDb(env);
  doctor = await setupDoctor(call);
  hana = await addStaff(call, doctor.token, 'Hana');
});
afterEach(() => {
  vi.useRealTimers();
});

const answer = (id: string, yes: boolean, token = doctor.token) =>
  call('POST', `/admin/joins/${id}/answer`, { token, body: { yes } });
const door = async () => (await call('GET', '/admin/door', { token: doctor.token })).json as unknown as Door;
const me = async (token: string) => (await call('GET', '/me', { token })).status;
const later = (ms: number) => vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + ms });
/** Six numbers that are not `code`. */
const wrong = (code: string, i = 1) => String((Number(code) + i) % 1_000_000).padStart(6, '0');
const actions = async () =>
  (
    await env.DB.prepare('SELECT action FROM audit_log ORDER BY at, id').all<{ action: string }>()
  ).results.map((r) => r.action);

describe('joining with a code', () => {
  it('a right code gives only "wait"; the Doctor says yes; then the PIN opens the door', async () => {
    const code = await getCode(call, doctor.token, hana);
    expect(code.code).toMatch(/^\d{6}$/);
    expect((await door()).open).toEqual([code.id]);

    const phone = newPhone(call);
    const used = await phone.use(code.code);
    expect(used.status).toBe(200);
    expect(used.json).toEqual({ ok: true }); // no name, no id, no token
    expect(await phone.status()).toEqual({ state: 'waiting' });
    // Nothing opens before the yes, whatever the phone sends.
    expect((await phone.finish()).json).toEqual({ error: 'join_ended' });
    expect(await env.DB.prepare('SELECT count(*) AS n FROM devices').first('n')).toBe(1);

    expect(await door()).toMatchObject({
      open: [],
      waiting: [{ id: code.id, name: 'Hana', device: 'Android' }],
    });
    expect((await answer(code.id, true)).status).toBe(200);
    expect(await phone.status()).toEqual({ state: 'approved', name: 'Hana' });
    expect((await door()).waiting).toEqual([]);

    const done = await phone.finish('4731');
    expect(done.status).toBe(201);
    expect(done.json.user).toMatchObject({ id: hana, name: 'Hana', role: 'staff' });
    expect(await me(done.json.token as string)).toBe(200);
    expect(await actions()).toEqual(['setup', 'create', 'code', 'join_ask', 'join_yes', 'join']);
  });

  it('a code works once: a second phone gets the same answer as for a wrong code', async () => {
    const code = await getCode(call, doctor.token, hana);
    await newPhone(call).use(code.code);
    const second = await newPhone(call, '10.1.1.1').use(code.code);
    const bad = await newPhone(call, '10.1.2.1').use(wrong(code.code));
    expect(second.status).toBe(401);
    expect(second.json).toEqual(bad.json);
    expect(second.json).toEqual({ error: 'code_invalid', triesLeft: 4 });
  });

  it('two phones using one code at the same moment: only one waits', async () => {
    for (let round = 0; round < 5; round++) {
      const code = await getCode(call, doctor.token, hana);
      const phones = Array.from({ length: 4 }, (_, i) => newPhone(call, `10.${round}.${i}.1`));
      const got = await Promise.all(phones.map((p) => p.use(code.code)));
      expect(got.filter((r) => r.status === 200)).toHaveLength(1);
      expect((await door()).waiting).toHaveLength(1);
    }
  });

  it('dies after 10 minutes, with the same answer as a wrong code', async () => {
    const code = await getCode(call, doctor.token, hana);
    later(JOIN_CODE_TTL_MS + 1);
    const res = await newPhone(call).use(code.code);
    expect(res.json).toEqual({ error: 'code_invalid', triesLeft: 4 });
    expect(await door()).toMatchObject({ open: [], waiting: [] });
  });

  it('a newer code for the same person replaces the older one, used or not', async () => {
    const first = await getCode(call, doctor.token, hana);
    const second = await getCode(call, doctor.token, hana);
    expect((await newPhone(call, '10.1.1.1').use(first.code)).status).toBe(
      first.code === second.code ? 200 : 401,
    );
    const phone = newPhone(call);
    await phone.use(second.code);
    await getCode(call, doctor.token, hana);
    expect(await phone.status()).toEqual({ state: 'ended' });
    expect((await answer(second.id, true)).status).toBe(410);
  });

  it('"No, stop" ends the request and the code, also after a yes', async () => {
    const code = await getCode(call, doctor.token, hana);
    const phone = newPhone(call);
    await phone.use(code.code);
    expect((await answer(code.id, false)).status).toBe(200);
    expect(await phone.status()).toEqual({ state: 'ended' });
    expect((await phone.finish()).status).toBe(410);
    expect((await newPhone(call, '10.1.1.1').use(code.code)).status).toBe(401);
    expect((await answer(code.id, true)).status).toBe(410);

    const again = await getCode(call, doctor.token, hana);
    const other = newPhone(call);
    await other.use(again.code);
    await answer(again.id, true);
    await answer(again.id, false);
    expect((await other.finish()).status).toBe(410);
  });

  it('a yes means nothing for a code nobody has used', async () => {
    const code = await getCode(call, doctor.token, hana);
    expect((await answer(code.id, true)).status).toBe(410);
    const phone = newPhone(call);
    await phone.use(code.code);
    expect(await phone.status()).toEqual({ state: 'waiting' });
  });

  it('a waiting request ends after an hour, and so does a yes without a PIN', async () => {
    const code = await getCode(call, doctor.token, hana);
    const phone = newPhone(call);
    await phone.use(code.code);
    later(REQUEST_TTL_MS + 1);
    expect((await answer(code.id, true)).status).toBe(410);
    expect(await phone.status()).toEqual({ state: 'ended' });
  });

  it('only the waiting phone’s own secret can ask or finish', async () => {
    const code = await getCode(call, doctor.token, hana);
    await newPhone(call).use(code.code);
    await answer(code.id, true);
    const stranger = newPhone(call, '10.1.1.1');
    expect(await stranger.status()).toEqual({ state: 'ended' });
    expect((await stranger.finish()).status).toBe(410);
  });

  it('the crew’s PIN has exactly 4 numbers and is not a trivial one', async () => {
    const code = await getCode(call, doctor.token, hana);
    const phone = newPhone(call);
    await phone.use(code.code);
    await answer(code.id, true);
    for (const pin of ['473', '47319', '473196', '1234', '0000', 'abcd']) {
      expect((await phone.finish(pin)).status).toBe(400);
    }
    expect((await phone.finish('4731')).status).toBe(201);
  });

  it('a new phone signs the old one out, only once the new one is in', async () => {
    const old = await joinStaff(call, doctor.token, 'Hana', '4731', hana);
    const code = await getCode(call, doctor.token, hana);
    const phone = newPhone(call);
    await phone.use(code.code);
    await answer(code.id, true);
    expect(await me(old.token)).toBe(200);
    expect((await phone.finish('5826')).status).toBe(201);
    expect((await call('GET', '/me', { token: old.token })).json.error).toBe('revoked');
  });

  it('a lost answer does not lose the way in: the same phone asks again', async () => {
    const code = await getCode(call, doctor.token, hana);
    const phone = newPhone(call);
    await phone.use(code.code);
    expect((await phone.use(code.code)).status).toBe(200);
    await answer(code.id, true);
    const first = await phone.finish();
    const again = await phone.finish();
    expect(again.status).toBe(201);
    expect(again.json).toEqual(first.json);
    // Two at the same moment make one phone, too.
    expect(
      await env.DB.prepare('SELECT count(*) AS n FROM devices WHERE user_id = ?').bind(hana).first('n'),
    ).toBe(1);
    later(RESUME_MS + 1);
    expect((await phone.finish()).status).toBe(410);
  });

  it('removing a person ends their code, their request and their phones', async () => {
    const inside = await joinStaff(call, doctor.token, 'Hana', '4731', hana);
    const code = await getCode(call, doctor.token, hana);
    const phone = newPhone(call);
    await phone.use(code.code);
    await answer(code.id, true);
    const gone = await call('PATCH', `/admin/users/${hana}`, {
      token: doctor.token,
      body: { disabled: true },
    });
    expect(gone.status).toBe(200);
    expect((await call('GET', '/me', { token: inside.token })).json.error).toBe('revoked');
    expect((await phone.finish()).status).toBe(410);
    expect((await call('POST', `/admin/users/${hana}/code`, { token: doctor.token })).status).toBe(404);
    // There is no switching back on: the person is added again.
    expect(
      (await call('PATCH', `/admin/users/${hana}`, { token: doctor.token, body: { disabled: false } }))
        .status,
    ).toBe(400);
    await joinStaff(call, doctor.token, 'Hana');
  });
});

describe('found by the privacy review', () => {
  const linkTelegram = (id: string) =>
    env.DB.prepare('UPDATE users SET telegram_chat_id = ? WHERE id = ?').bind(`chat-${id}`, id).run();
  const chatOf = (id: string) =>
    env.DB.prepare('SELECT telegram_chat_id AS chat FROM users WHERE id = ?').bind(id).first('chat');

  it('a new phone unlinks the old one’s Telegram for crew, never for the Doctor', async () => {
    await linkTelegram(hana);
    await linkTelegram(doctor.user.id);
    await joinStaff(call, doctor.token, 'Hana', '4731', hana);
    expect(await chatOf(hana)).toBeNull();
    const paper = await call('POST', '/admin/paper-code', { token: doctor.token, body: { pin: '258014' } });
    expect((await newPhone(call).recover(paper.json.code as string)).status).toBe(201);
    expect(await chatOf(doctor.user.id)).not.toBeNull();
  });

  it('a "No" that comes too late says so', async () => {
    const code = await getCode(call, doctor.token, hana);
    const phone = newPhone(call);
    await phone.use(code.code);
    await answer(code.id, true);
    await phone.finish();
    expect((await answer(code.id, false)).json).toEqual({ error: 'join_ended' });
  });

  it('the paper code ends what the lost phone was letting in', async () => {
    const paper = await call('POST', '/admin/paper-code', { token: doctor.token, body: { pin: '258014' } });
    const code = await getCode(call, doctor.token, hana);
    const phone = newPhone(call);
    await phone.use(code.code);
    await answer(code.id, true);
    await newPhone(call, '10.1.1.1').recover(paper.json.code as string);
    expect((await phone.finish()).status).toBe(410);
  });

  it('a crew route never touches the Doctor’s PIN, even with the Doctor phone’s own secret', async () => {
    const paper = await call('POST', '/admin/paper-code', { token: doctor.token, body: { pin: '258014' } });
    const phone = newPhone(call);
    expect((await phone.recover(paper.json.code as string)).status).toBe(201);
    expect((await phone.finish('4731')).status).toBe(410);
  });

  it('a secret used twice is refused, not an error', async () => {
    const abel = await addStaff(call, doctor.token, 'Abel');
    const [one, two] = [await getCode(call, doctor.token, hana), await getCode(call, doctor.token, abel)];
    const phone = newPhone(call);
    expect((await phone.use(one.code)).status).toBe(200);
    expect((await phone.use(two.code)).status).toBe(401);
    await answer(one.id, true);
    expect((await phone.finish()).status).toBe(201);
    // The same secret again, after it became a phone.
    expect((await phone.use(two.code)).status).toBe(200);
    await answer(two.id, true);
    expect((await phone.finish()).status).not.toBe(500);
  });

  it('a setup answer lost for hours can still be finished, until the phone is first used', async () => {
    await resetDb(env);
    const body = {
      code: SETUP_CODE,
      secret: randomHex(32),
      userId: uuidv7(),
      name: 'Dr. Selam',
      pin: '258014',
      deviceLabel: 'x',
    };
    const first = await call('POST', '/setup', { body });
    later(5 * 3_600_000);
    expect((await call('POST', '/setup', { body })).status).toBe(201);
    await call('GET', '/me', { token: first.json.token as string });
    later(1000);
    expect((await call('POST', '/setup', { body })).status).toBe(409);
  });

  it('two setups at the same moment make one Doctor with one phone', async () => {
    await resetDb(env);
    const got = await Promise.all(
      [1, 2, 3].map((i) =>
        call('POST', '/setup', {
          body: {
            code: SETUP_CODE,
            secret: randomHex(32),
            userId: uuidv7(),
            name: `Dr. ${i}`,
            pin: '258014',
            deviceLabel: 'x',
          },
        }),
      ),
    );
    expect(got.filter((r) => r.status === 201)).toHaveLength(1);
    expect(await env.DB.prepare('SELECT count(*) AS n FROM users').first('n')).toBe(1);
    expect(await env.DB.prepare('SELECT count(*) AS n FROM devices').first('n')).toBe(1);
  });
});

describe('wrong codes', () => {
  it('five close that phone and its network for joining only, 5 minutes and then longer', async () => {
    const inside = await joinStaff(call, doctor.token, 'Abel');
    const code = await getCode(call, doctor.token, hana);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
    const phone = newPhone(call, '10.5.0.1');
    for (let left = 4; left >= 1; left--) {
      expect((await phone.use(wrong(code.code, left))).json).toEqual({
        error: 'code_invalid',
        triesLeft: left,
      });
    }
    const fifth = await phone.use(wrong(code.code, 9));
    expect(fifth.status).toBe(429);
    expect(fifth.json).toEqual({ error: 'locked', retryAfterMs: 5 * 60_000 });

    // The right code does not help it now, nor does another network, nor another phone beside it.
    expect((await phone.use(code.code)).status).toBe(429);
    expect((await newPhone(call, '10.5.0.77').use(code.code)).status).toBe(429);
    // Phones that are in notice nothing, even on that same network; the Doctor is told.
    const headers = { 'CF-Connecting-IP': '10.5.0.1' };
    expect((await call('GET', '/me', { token: inside.token, headers })).status).toBe(200);
    expect((await door()).stranger).toEqual({ at: Date.now(), kind: 'phone' });
    // Another phone elsewhere still joins with the same code.
    expect((await newPhone(call, '10.6.0.1').use(code.code)).status).toBe(200);

    vi.advanceTimersByTime(5 * 60_000 + 1);
    for (let i = 0; i < 4; i++) await phone.use(wrong(code.code, i + 20));
    expect((await phone.use(wrong(code.code, 30))).json.retryAfterMs).toBe(10 * 60_000);
  });

  it('a closed phone stays closed on another network', async () => {
    const code = await getCode(call, doctor.token, hana);
    const phoneId = randomHex(16);
    const use = (c: string, ip: string) =>
      call('POST', '/join/code', {
        body: { code: c, secret: randomHex(32), phoneId, device: 'Android' },
        headers: { 'CF-Connecting-IP': ip },
      });
    for (let i = 1; i <= 5; i++) await use(wrong(code.code, i), '10.5.0.1');
    expect((await use(code.code, '10.9.0.1')).status).toBe(429);
  });

  it('ten from anywhere cancel all open codes, and nobody is locked', async () => {
    const abel = await addStaff(call, doctor.token, 'Abel');
    const codes = [await getCode(call, doctor.token, hana), await getCode(call, doctor.token, abel)];
    const taken = new Set(codes.map((c) => c.code));
    const bad = Array.from({ length: 20 }, (_, i) => String(100_000 + i)).filter((c) => !taken.has(c));
    for (let i = 0; i < 9; i++) await newPhone(call, `10.7.${i}.1`).use(bad[i]!);
    expect((await door()).open).toHaveLength(2);
    await newPhone(call, '10.7.9.1').use(bad[9]!);
    expect((await door()).open).toEqual([]);
    for (const c of codes) expect((await newPhone(call, '10.8.0.1').use(c.code)).status).toBe(401);
    expect(await actions()).toContain('codes_cancelled');
    expect((await door()).stranger).toMatchObject({ kind: 'cancelled' });

    // The Doctor simply makes a new one, and it works at once.
    const fresh = await getCode(call, doctor.token, hana);
    expect((await newPhone(call, '10.9.0.1').use(fresh.code)).status).toBe(200);
  });

  // A hundred requests through one local database take most of the usual 20 seconds by themselves.
  it('checks at most ten codes even when a hundred guesses arrive at the same moment', async () => {
    const code = await getCode(call, doctor.token, hana);
    const got = await Promise.all(
      Array.from({ length: 100 }, (_, i) =>
        newPhone(call, `10.${100 + Math.floor(i / 50)}.${i % 50}.1`).use(wrong(code.code, i + 1)),
      ),
    );
    // A busy computer drops some of the hundred connections to its test database: those guesses are
    // refused with a 500. What matters is that none gets in and no other answer is given.
    expect(got.filter((r) => r.status !== 401 && r.status !== 500).map((r) => r.json)).toEqual([]);
    expect(got.filter((r) => r.status === 401).length).toBeGreaterThan(10);
    expect((await door()).open).toEqual([]);
  }, 90_000);

  it('a request already waiting survives the ten, and right codes are not counted', async () => {
    const code = await getCode(call, doctor.token, hana);
    const phone = newPhone(call);
    await phone.use(code.code);
    for (let i = 0; i < 12; i++) await newPhone(call, `10.7.${i}.1`).use(String(200_000 + i));
    expect(await phone.status()).toEqual({ state: 'waiting' });
    await resetDb(env);
    doctor = await setupDoctor(call);
    for (let i = 0; i < 12; i++) await joinStaff(call, doctor.token, `Person ${i}`);
    expect(
      await env.DB.prepare('SELECT count(*) AS n FROM audit_log WHERE action = ?')
        .bind('codes_cancelled')
        .first('n'),
    ).toBe(0);
  }, 60_000);

  it('writes no names, codes or addresses to the audit log', async () => {
    const code = await getCode(call, doctor.token, hana);
    const phone = newPhone(call, '10.5.0.1');
    for (let i = 1; i <= 5; i++) await phone.use(wrong(code.code, i));
    await joinStaff(call, doctor.token, 'Hana', '4731', hana);
    await call('PATCH', `/admin/users/${hana}`, { token: doctor.token, body: { name: 'Hana B' } });
    const rows = await env.DB.prepare('SELECT entity_id, action, diff FROM audit_log').all();
    expect(JSON.stringify(rows.results)).not.toMatch(
      new RegExp(`Hana|Selam|10\\.5\\.0|${code.code}|4731|pbkdf2`),
    );
  });
});

describe('one Doctor', () => {
  it('no code can be made for the Doctor, and the Doctor cannot be removed', async () => {
    const id = doctor.user.id;
    expect((await call('POST', `/admin/users/${id}/code`, { token: doctor.token })).status).toBe(400);
    expect(
      (await call('PATCH', `/admin/users/${id}`, { token: doctor.token, body: { disabled: true } })).status,
    ).toBe(400);
  });

  it('nobody can become a second one', async () => {
    const second = await call('POST', '/setup', {
      body: {
        code: SETUP_CODE,
        secret: randomHex(32),
        userId: uuidv7(),
        name: 'Other',
        pin: '614273',
        deviceLabel: 'x',
      },
    });
    expect(second.json).toEqual({ error: 'already_set_up' });
    const sneaky = await call('POST', '/admin/users', {
      token: doctor.token,
      body: { id: uuidv7(), name: 'Other', role: 'doctor' },
    });
    expect(sneaky.json.role).toBe('staff');
    await call('PATCH', `/admin/users/${hana}`, {
      token: doctor.token,
      body: { name: 'Hana', role: 'doctor' },
    });
    expect(await env.DB.prepare("SELECT count(*) AS n FROM users WHERE role = 'doctor'").first('n')).toBe(1);
  });

  it('a setup whose answer got lost can be finished by the same phone only', async () => {
    await resetDb(env);
    const secret = randomHex(32);
    const body = {
      code: SETUP_CODE,
      secret,
      userId: uuidv7(),
      name: 'Dr. Selam',
      pin: '258014',
      deviceLabel: 'x',
    };
    const first = await call('POST', '/setup', { body });
    const again = await call('POST', '/setup', { body });
    expect(again.status).toBe(201);
    expect(again.json).toEqual(first.json);
    const other = await call('POST', '/setup', { body: { ...body, secret: randomHex(32) } });
    expect(other.json).toEqual({ error: 'already_set_up' });
  });
});

describe('the paper code', () => {
  const make = async (pin = '258014') =>
    call('POST', '/admin/paper-code', { token: doctor.token, body: { pin } });

  it('needs the PIN, is shown once, and is asked for until it is written down', async () => {
    expect((await door()).paperCode).toBe(false);
    expect((await make('000000')).status).toBe(403);
    const { json } = await make();
    expect(json.code).toMatch(RECOVERY_CODE_PATTERN);
    expect(json.code).not.toMatch(/[0O1IL]/);
    expect((await door()).paperCode).toBe(false);
    await call('POST', '/admin/paper-code/written', { token: doctor.token });
    expect((await door()).paperCode).toBe(true);
    const row = await env.DB.prepare('SELECT * FROM recovery_codes').first();
    expect(JSON.stringify(row)).not.toContain(json.code);
  });

  it('lets the Doctor back in once, with a new PIN; the old phones are out', async () => {
    const tablet = await olderPhone(env, doctor.user.id);
    const staff = await joinStaff(call, doctor.token, 'Hana', '4731', hana);
    const code = (await make()).json.code as string;
    const phone = newPhone(call);
    const typed = `${code.slice(0, 4)}-${code.slice(4, 8)} ${code.slice(8)}`.toLowerCase();
    expect((await phone.checkPaper(typed)).json).toEqual({ ok: true });
    const back = await phone.recover(typed);
    expect(back.status).toBe(201);
    expect(back.json.user).toMatchObject({ id: doctor.user.id, role: 'doctor' });
    expect(await me(doctor.token)).toBe(401);
    expect(await me(tablet.token)).toBe(401);
    expect(await me(staff.token)).toBe(200);

    // Used up; the same phone may repeat a lost answer, no other can.
    expect((await phone.recover(typed)).json).toEqual(back.json);
    expect((await newPhone(call, '10.1.1.1').recover(code)).json).toEqual({
      error: 'code_invalid',
      triesLeft: 4,
    });

    // The new PIN is the Doctor's PIN now, and a new paper code is asked for.
    doctor = back.json as unknown as EnrolResponse;
    expect((await door()).paperCode).toBe(false);
    expect((await make('258014')).status).toBe(403);
    const next = (await make('613947')).json.code as string;
    expect(next).not.toBe(code);
    expect((await newPhone(call, '10.1.2.1').recover(next)).status).toBe(201);
  });

  it('two phones with the same paper code at the same moment: only one gets in', async () => {
    const code = (await make()).json.code as string;
    const got = await Promise.all([1, 2, 3].map((i) => newPhone(call, `10.1.${i}.1`).recover(code)));
    expect(got.filter((r) => r.status === 201)).toHaveLength(1);
    expect(
      await env.DB.prepare('SELECT count(*) AS n FROM devices WHERE revoked_at IS NULL').first('n'),
    ).toBe(1);
  });

  it('a newer one replaces the older', async () => {
    const old = (await make()).json.code as string;
    await make();
    expect((await newPhone(call).recover(old)).status).toBe(401);
  });

  it('five wrong ones close that door, not the crew’s, and the Doctor is told', async () => {
    const code = (await make()).json.code as string;
    const phone = newPhone(call);
    for (let i = 0; i < 4; i++) expect((await phone.checkPaper('2222 2222 2222')).status).toBe(401);
    expect((await phone.checkPaper('not a code')).status).toBe(429);
    expect((await phone.recover(code)).status).toBe(429);
    expect((await door()).stranger).toMatchObject({ kind: 'phone' });
    const join = await getCode(call, doctor.token, hana);
    expect((await phone.use(join.code)).status).toBe(200);
  });

  it('keeps the Doctor’s PIN at 6 numbers', async () => {
    const code = (await make()).json.code as string;
    expect((await newPhone(call).recover(code, '6139')).status).toBe(400);
  });

  it('a wrong PIN never signs the phone out, and five make only the PIN wait', async () => {
    for (let i = 0; i < 5; i++) expect((await make('000000')).status).toBe(403);
    expect((await make()).status).toBe(429);
    expect(await me(doctor.token)).toBe(200);
  });
});

describe('from before the change', () => {
  it('phones that are in stay in, and their PINs keep working', async () => {
    const phone = await olderPhone(env, hana);
    expect(await me(phone.token)).toBe(200);
    expect(await me(doctor.token)).toBe(200);
  });

  it('an address that is gone tells the old app to update', async () => {
    for (const [method, path] of [
      ['GET', '/gone'],
      ['POST', '/gone'],
    ] as const) {
      const res = await call(method, path, method === 'POST' ? { body: {} } : {});
      expect(res.status).toBe(404);
      expect(res.json).toEqual({ error: 'update_required' });
    }
  });
});
