/**
 * Sign-in alerts to the Doctor (privacy review 2026-12-10, ADR 0005 amendment): a new phone signed
 * in, an invite redeemed, a lockout after wrong PINs; once per event, Doctors only.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type EnrolResponse, uuidv7 } from '@yegna/shared';
import { SECURITY_LOOKBACK_MS } from '../src/jobs/team.ts';
import { alertSecurityNow } from '../src/jobs/dispatch.ts';
import type { Notifier, OutgoingMessage } from '../src/notify/notifier.ts';
import { type Call, addStaff, caller, createTestEnv, resetDb, setupDoctor } from './helpers.ts';

let env: Env;
let dispose: () => Promise<void>;
let call: Call;
let doctor: EnrolResponse;

const DOCTOR_CHAT = '2001';
const STAFF_CHAT = '2002';

class FakeTelegram implements Notifier {
  sent: { chatId: string; message: OutgoingMessage }[] = [];
  async send(chatId: string, message: OutgoingMessage) {
    this.sent.push({ chatId, message });
  }
}

const link = (userId: string, chat: string) =>
  env.DB.prepare("UPDATE users SET telegram_chat_id = ?, locale = 'en', calendar = 'gregorian' WHERE id = ?")
    .bind(chat, userId)
    .run();

beforeAll(async () => {
  ({ env, dispose } = await createTestEnv());
  call = caller(env);
});
afterAll(() => dispose());
beforeEach(async () => {
  await resetDb(env);
  doctor = await setupDoctor(call);
  await link(doctor.user.id, DOCTOR_CHAT);
});

describe('security alerts', () => {
  it('tells the Doctor once when a phone signs in to an account', async () => {
    const staffId = await addStaff(call, doctor.token, 'Hana', '473196');
    await link(staffId, STAFF_CHAT);
    const res = await call('POST', '/enrol', {
      body: { name: 'Hana', pin: '473196', deviceLabel: 'Front desk' },
    });
    expect(res.status).toBe(201);

    const bot = new FakeTelegram();
    await alertSecurityNow(env, Date.now(), bot);
    expect(bot.sent).toHaveLength(1);
    expect(bot.sent[0]!.chatId).toBe(DOCTOR_CHAT);
    expect(bot.sent[0]!.message.text).toMatch(/^🔐 New phone signed in: Hana · Front desk/);
    expect(bot.sent[0]!.message.buttons?.[0]?.[0]).toMatchObject({
      url: expect.stringMatching(/#\/devices$/),
    });

    // Running again (the hourly job, or another event) sends nothing twice; Staff get nothing.
    await alertSecurityNow(env, Date.now(), bot);
    expect(bot.sent).toHaveLength(1);
  });

  it('covers phones joined from an invite link', async () => {
    const created = await call('POST', '/admin/users', {
      token: doctor.token,
      body: { id: uuidv7(), name: 'Abel' },
    });
    const token = (created.json.invite as { token: string }).token;
    await call('POST', '/join', { body: { token, pin: '581937', deviceLabel: 'Abel · Android' } });

    const bot = new FakeTelegram();
    await alertSecurityNow(env, Date.now(), bot);
    expect(bot.sent.map((s) => s.message.text)).toEqual([
      expect.stringMatching(/^🔐 New phone signed in: Abel · Android \(/),
    ]);
  });

  it('sends one alert for a lockout after five wrong PINs', async () => {
    for (let i = 0; i < 5; i++) {
      await call('POST', '/enrol', { body: { name: 'Dr. Selam', pin: `11122${i}`, deviceLabel: 'x' } });
    }
    const bot = new FakeTelegram();
    await alertSecurityNow(env, Date.now(), bot);
    expect(bot.sent).toHaveLength(1);
    expect(bot.sent[0]!.message.text).toMatch(/^🔒 Several wrong PINs were tried/);
  });

  it('ignores events older than the look-back, and does nothing without a linked Doctor', async () => {
    await addStaff(call, doctor.token, 'Hana', '473196');
    await call('POST', '/enrol', { body: { name: 'Hana', pin: '473196', deviceLabel: 'Front desk' } });
    const bot = new FakeTelegram();
    await alertSecurityNow(env, Date.now() + SECURITY_LOOKBACK_MS + 60_000, bot);
    expect(bot.sent).toHaveLength(0);

    await env.DB.prepare('UPDATE users SET telegram_chat_id = NULL').run();
    await alertSecurityNow(env, Date.now(), bot);
    expect(bot.sent).toHaveLength(0);
  });
});
