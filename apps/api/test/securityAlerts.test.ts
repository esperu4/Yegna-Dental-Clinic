/**
 * Alerts about the door to the Doctor (ADR 0014): a right code waiting for a yes, wrong codes, the
 * paper code used, wrong PINs; once per event, Doctors only.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type EnrolResponse } from '@yegna/shared';
import { SECURITY_LOOKBACK_MS } from '../src/jobs/team.ts';
import { alertSecurityNow } from '../src/jobs/dispatch.ts';
import type { Notifier, OutgoingMessage } from '../src/notify/notifier.ts';
import {
  type Call,
  caller,
  countingD1,
  createTestEnv,
  joinStaff,
  newPhone,
  resetDb,
  setupDoctor,
} from './helpers.ts';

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
  const texts = (bot: FakeTelegram) => bot.sent.map((x) => x.message.text);

  it('asks the Doctor once when a right code is used, and tells nobody else', async () => {
    const hana = await joinStaff(call, doctor.token, 'Hana');
    await link(hana.user.id, STAFF_CHAT);
    const bot = new FakeTelegram();
    await alertSecurityNow(env, Date.now(), bot);
    await alertSecurityNow(env, Date.now(), bot);
    expect(bot.sent.map((x) => x.chatId)).toEqual([DOCTOR_CHAT]);
    expect(texts(bot)[0]).toMatch(/^👋 Is this Hana\? Hana’s code was just used/);
    expect(bot.sent[0]!.message.buttons?.[0]?.[0]).toMatchObject({
      url: expect.stringMatching(/#\/users$/),
    });
  });

  it('does not ask about a phone that has been waiting for long', async () => {
    await joinStaff(call, doctor.token, 'Hana');
    const bot = new FakeTelegram();
    await alertSecurityNow(env, Date.now() + 11 * 60_000, bot);
    expect(bot.sent).toHaveLength(0);
  });

  it('tells of five wrong codes once, though the phone and its network both close', async () => {
    const phone = newPhone(call);
    for (let i = 0; i < 5; i++) await phone.use(String(100_000 + i));
    const bot = new FakeTelegram();
    await alertSecurityNow(env, Date.now(), bot);
    expect(texts(bot)).toEqual([expect.stringMatching(/^🔒 Someone tried to get in/)]);
  });

  it('tells when the paper code is used, though it signs the old phone out', async () => {
    const paper = await call('POST', '/admin/paper-code', { token: doctor.token, body: { pin: '258014' } });
    await newPhone(call).recover(paper.json.code as string);
    const bot = new FakeTelegram();
    await alertSecurityNow(env, Date.now(), bot);
    expect(texts(bot)).toEqual([expect.stringMatching(/^🔐 Your paper code was used on a new phone/)]);
  });

  it('tells of five wrong PINs on a phone that is in', async () => {
    for (let i = 0; i < 5; i++) {
      await call('POST', '/me/pin', { token: doctor.token, body: { currentPin: '000000', pin: '582914' } });
    }
    const bot = new FakeTelegram();
    await alertSecurityNow(env, Date.now(), bot);
    expect(texts(bot)).toEqual([expect.stringMatching(/^🔒 Several wrong PINs were tried on a phone/)]);
  });

  it('a flood of wrong codes never hides a used paper code, nor eats the hour’s budget', async () => {
    const at = Date.now();
    await env.DB.batch(
      Array.from({ length: 60 }, (_, i) =>
        env.DB.prepare(
          "INSERT INTO audit_log (id, entity, entity_id, action, at) VALUES (?, 'auth', ?, 'lockout', ?)",
        ).bind(`flood-${i}`, `door:join:ip:${i}`, at - i * 5 * 60_000),
      ),
    );
    const paper = await call('POST', '/admin/paper-code', { token: doctor.token, body: { pin: '258014' } });
    await newPhone(call).recover(paper.json.code as string);
    const bot = new FakeTelegram();
    await alertSecurityNow(env, Date.now(), bot);
    expect(texts(bot)[0]).toMatch(/^🔐 Your paper code was used/);
    expect(bot.sent.length).toBeLessThanOrEqual(8); // five hours of flood: one message an hour
    const counter = countingD1(env.DB);
    await alertSecurityNow({ ...env, DB: counter.db }, Date.now(), bot);
    expect(counter.queries()).toBeLessThanOrEqual(3);
  });

  it('ignores events older than the look-back, and does nothing without a linked Doctor', async () => {
    const phone = newPhone(call);
    for (let i = 0; i < 5; i++) await phone.use(String(100_000 + i));
    const bot = new FakeTelegram();
    await alertSecurityNow(env, Date.now() + SECURITY_LOOKBACK_MS + 60_000, bot);
    expect(bot.sent).toHaveLength(0);
    await env.DB.prepare('UPDATE users SET telegram_chat_id = NULL').run();
    await alertSecurityNow(env, Date.now(), bot);
    expect(bot.sent).toHaveLength(0);
  });
});
