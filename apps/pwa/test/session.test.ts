import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { YegnaDb } from '../src/lib/db.ts';
import { INACTIVITY_LOCK_MS, LOCAL_LOCKOUT_MS, createSession } from '../src/lib/session.ts';
import { locale } from '../src/i18n/index.ts';

const user = {
  id: 'u1',
  name: 'Hana',
  role: 'staff' as const,
  locale: 'en' as const,
  calendar: 'gregorian' as const,
};
const enrolled = { token: 'a'.repeat(64), deviceId: 'd1', user };

function fakeFetch(handler: (path: string, init: RequestInit) => { status: number; body: unknown }) {
  return (async (url: string, init: RequestInit) => {
    const { status, body } = handler(new URL(url).pathname, init);
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  }) as unknown as typeof fetch;
}

/** A crew member's way in: the Doctor's code, then (once let in) a PIN. */
async function joinPhone(s: ReturnType<typeof createSession>, pin = '4731') {
  await s.useCode('482915', 'Android');
  await s.finishJoin(pin);
}

let clock = 1_800_000_000_000;
let n = 0;
type Handler = (path: string, init: RequestInit) => { status: number; body: unknown };
const make = (handler: Handler = () => ({ status: 201, body: enrolled })) =>
  createSession({ db: new YegnaDb(`test-${n++}`), fetchImpl: fakeFetch(handler), now: () => clock });

beforeEach(() => {
  clock = 1_800_000_000_000;
});

describe('device session', () => {
  it('starts signed out, joins, and applies the user’s language', async () => {
    const s = make();
    await s.init();
    expect(s.status.value).toBe('signedOut');
    await joinPhone(s);
    expect(s.status.value).toBe('ready');
    expect(s.current.value?.deviceId).toBe('d1');
    expect(locale.value).toBe('en');
  });

  it('survives a restart, and locks after 24 h without use', async () => {
    const dbName = new YegnaDb(`restart-${n++}`);
    const fetchImpl = fakeFetch(() => ({ status: 201, body: enrolled }));
    const a = createSession({ db: dbName, fetchImpl, now: () => clock });
    await joinPhone(a);

    clock += INACTIVITY_LOCK_MS - 1000;
    const b = createSession({ db: dbName, fetchImpl, now: () => clock });
    await b.init();
    expect(b.status.value).toBe('ready');

    clock += INACTIVITY_LOCK_MS + 1;
    const c = createSession({ db: dbName, fetchImpl, now: () => clock });
    await c.init();
    expect(c.status.value).toBe('locked');
    expect(await c.unlock('4731')).toEqual({ ok: true });
    expect(c.status.value).toBe('ready');
  });

  // Each wrong PIN runs the deliberately slow PIN hash: allow for a loaded machine.
  it('unlocks offline with the PIN; five wrong PINs lock for five minutes', async () => {
    const s = make();
    await joinPhone(s);
    s.status.value = 'locked';
    for (let left = 4; left >= 1; left--)
      expect(await s.unlock('0000')).toEqual({ ok: false, reason: 'wrong', left });
    expect(await s.unlock('0000')).toMatchObject({ ok: false, reason: 'locked' });
    expect(await s.unlock('4731')).toMatchObject({ ok: false, reason: 'locked' });
    clock += LOCAL_LOCKOUT_MS + 1;
    expect(await s.unlock('4731')).toEqual({ ok: true });
  }, 20_000);

  it('checkIdle locks a running app that has been idle for 24 h', async () => {
    const s = make();
    await joinPhone(s);
    clock += INACTIVITY_LOCK_MS + 1;
    await s.checkIdle();
    expect(s.status.value).toBe('locked');
  });

  it('wipes the device when the server says revoked', async () => {
    const s = make((path) =>
      path.startsWith('/join/')
        ? { status: 201, body: enrolled }
        : { status: 401, body: { error: 'revoked' } },
    );
    await joinPhone(s);
    await expect(s.authed('/me')).rejects.toMatchObject({ code: 'revoked' });
    expect(s.status.value).toBe('signedOut');
    expect(s.notice.value).toBe('revoked');
    await s.init();
    expect(s.status.value).toBe('signedOut');
    // Still said after the app was closed and opened, until the person has read it.
    expect(s.notice.value).toBe('revoked');
    await s.noticeSeen();
    await s.init();
    expect(s.notice.value).toBeNull();
  });

  it('a tap on the lock screen never opens it, also after a restart', async () => {
    const db = new YegnaDb(`tap-${n++}`);
    const fetchImpl = fakeFetch(() => ({ status: 201, body: enrolled }));
    const a = createSession({ db, fetchImpl, now: () => clock });
    await joinPhone(a);
    clock += INACTIVITY_LOCK_MS + 1;
    // Left open on the screen all night: the first tap locks it.
    await a.touch();
    expect(a.status.value).toBe('locked');
    await a.touch();
    await a.touch(true);
    const b = createSession({ db, fetchImpl, now: () => clock });
    await b.init();
    expect(b.status.value).toBe('locked');
    // Nor does turning the phone's clock back.
    clock -= 3 * INACTIVITY_LOCK_MS;
    await b.init();
    expect(b.status.value).toBe('locked');
  });

  it('when the answer to a PIN change is lost, either PIN opens the phone and the change can be repeated', async () => {
    let answer: 'lost' | 'refused' | 'ok' = 'lost';
    const s = make((path) => {
      if (path !== '/me/pin') return { status: 201, body: enrolled };
      if (answer === 'lost') throw new TypeError('network');
      return answer === 'ok'
        ? { status: 200, body: { ok: true } }
        : { status: 403, body: { error: 'invalid_credentials' } };
    });
    await joinPhone(s, '4731');
    await expect(s.changePin('4731', '8264')).rejects.toMatchObject({ code: 'offline' });
    expect(await s.checkPin('4731')).toEqual({ ok: true });
    expect(await s.checkPin('8264')).toEqual({ ok: true });
    answer = 'ok';
    expect(await s.changePin('4731', '8264')).toEqual({ ok: true });
    expect((await s.checkPin('4731')).ok).toBe(false);
    answer = 'refused';
    await expect(s.changePin('8264', '9152')).rejects.toMatchObject({ code: 'invalid_credentials' });
    expect((await s.checkPin('9152')).ok).toBe(false);
    expect(await s.checkPin('8264')).toEqual({ ok: true });
  }, 60_000);

  it('a paper code whose answer was lost is remembered, whatever is tried in between', async () => {
    const db = new YegnaDb(`lost-paper-${n++}`);
    const secrets: string[] = [];
    let lost = true;
    const fetchImpl = fakeFetch((path, init) => {
      if (path === '/recover') {
        secrets.push((JSON.parse(init.body as string) as { secret: string }).secret);
        if (lost) throw new TypeError('network');
      }
      return { status: 201, body: enrolled };
    });
    const a = createSession({ db, fetchImpl, now: () => clock });
    await expect(a.recover('ABCDEFGHJKMN', '258014', 'Android')).rejects.toMatchObject({ code: 'offline' });
    await a.useCode('482915', 'Android');
    await a.forgetJoin();
    lost = false;
    const b = createSession({ db, fetchImpl, now: () => clock });
    expect(await b.recoverUnanswered()).toBe(true);
    await b.recover('ABCDEFGHJKMN', '258014', 'Android');
    expect(secrets[1]).toBe(secrets[0]);
    expect(await b.recoverUnanswered()).toBe(false);
  });

  it('one phone, one person: a second window never replaces who is in', async () => {
    const db = new YegnaDb(`windows-${n++}`);
    const as = (id: string) =>
      createSession({
        db,
        now: () => clock,
        fetchImpl: fakeFetch(() => ({ status: 201, body: { ...enrolled, user: { ...user, id } } })),
      });
    const [a, b] = [as('u1'), as('u2')];
    await a.init();
    await b.init();
    await b.useCode('482915', 'Android');
    await joinPhone(a);
    await expect.poll(() => b.status.value).toBe('ready');
    await b.finishJoin('4731');
    expect(b.current.value?.user.id).toBe('u1');
  });

  it('signing out tells the server and erases the phone, online or not', async () => {
    const asked: string[] = [];
    const s = make((path) => {
      asked.push(path);
      if (path === '/me/sign-out') throw new TypeError('network');
      return { status: 201, body: enrolled };
    });
    await joinPhone(s);
    await s.signOut();
    expect(asked).toContain('/me/sign-out');
    expect(s.status.value).toBe('signedOut');
    await s.init();
    expect(s.status.value).toBe('signedOut');
  });

  it('two requests refused at the same moment still say why', async () => {
    const s = make((path) =>
      path.startsWith('/join/')
        ? { status: 201, body: enrolled }
        : { status: 401, body: { error: 'revoked' } },
    );
    await joinPhone(s);
    await Promise.allSettled([s.authed('/me'), s.authed('/admin/door'), s.authed('/me')]);
    expect(s.notice.value).toBe('revoked');
  });

  it('never lets a refused older token wipe a newer enrolment (page and service worker)', async () => {
    const db = new YegnaDb(`stale-${n++}`);
    let token = 'a'.repeat(64);
    const fetchImpl = fakeFetch((path, init) => {
      if (path.startsWith('/join/')) return { status: 201, body: { ...enrolled, token } };
      const sent = (init.headers as Record<string, string>).Authorization;
      return sent === `Bearer ${'a'.repeat(64)}`
        ? { status: 401, body: { error: 'revoked' } }
        : { status: 200, body: {} };
    });
    const old = createSession({ db, fetchImpl, now: () => clock });
    await joinPhone(old);
    // The device is enrolled again (new token) while `old` still holds the first session.
    token = 'b'.repeat(64);
    const fresh = createSession({ db, fetchImpl, now: () => clock });
    await joinPhone(fresh);
    await expect(old.authed('/me')).rejects.toMatchObject({ code: 'revoked' });
    expect(await db.getMeta('session')).toMatchObject({ token: 'b'.repeat(64) });
  });

  it('a wipe in one context signs the others out (service worker → page)', async () => {
    const db = new YegnaDb(`broadcast-${n++}`);
    const fetchImpl = fakeFetch(() => ({ status: 201, body: enrolled }));
    const page = createSession({ db, fetchImpl, now: () => clock });
    await joinPhone(page);
    const worker = createSession({ db, fetchImpl, now: () => clock });
    await worker.init({ use: false });
    await worker.wipe('revoked');
    await expect.poll(() => page.status.value).toBe('signedOut');
    expect(page.notice.value).toBe('revoked');
  });

  it('a service-worker read does not count as use (the 24 h lock still comes)', async () => {
    const db = new YegnaDb(`nouse-${n++}`);
    const fetchImpl = fakeFetch(() => ({ status: 201, body: enrolled }));
    const page = createSession({ db, fetchImpl, now: () => clock });
    await joinPhone(page);
    const before = await db.getMeta('lastActiveAt');
    clock += 60 * 60_000;
    await createSession({ db, fetchImpl, now: () => clock }).init({ use: false });
    expect(await db.getMeta('lastActiveAt')).toBe(before);
  });

  it('reports a network failure as offline', async () => {
    const s = createSession({
      db: new YegnaDb(`offline-${n++}`),
      fetchImpl: (async () => {
        throw new TypeError('Failed to fetch');
      }) as unknown as typeof fetch,
      now: () => clock,
    });
    await expect(joinPhone(s)).rejects.toMatchObject({
      code: 'offline',
    });
    expect(s.status.value).not.toBe('ready');
  });
});

describe('changing my own PIN', () => {
  it('checks the current PIN on the phone, then updates the server and this phone', async () => {
    const calls: { path: string; method: string | undefined; body: unknown }[] = [];
    const s = make((path, init) => {
      calls.push({ path, method: init.method, body: init.body ? JSON.parse(String(init.body)) : null });
      return path.startsWith('/join/') ? { status: 201, body: enrolled } : { status: 200, body: {} };
    });
    await joinPhone(s);
    expect(await s.changePin('0000', '5829')).toEqual({ ok: false, reason: 'wrong', left: 4 });
    expect(calls.filter((c) => c.path === '/me/pin')).toHaveLength(0);
    expect(await s.changePin('4731', '5829')).toEqual({ ok: true });
    expect(calls.at(-1)).toEqual({
      path: '/me/pin',
      method: 'POST',
      body: { currentPin: '4731', pin: '5829' },
    });
    s.status.value = 'locked';
    expect(await s.unlock('4731')).toMatchObject({ ok: false, reason: 'wrong' });
    expect(await s.unlock('5829')).toEqual({ ok: true });
  });
});

describe('joining (ADR 0014)', () => {
  function server() {
    const seen: { path: string; body: Record<string, string> }[] = [];
    const net = { offline: false };
    const fetchImpl = (async (url: string, init: RequestInit) => {
      const path = new URL(url).pathname;
      seen.push({ path, body: JSON.parse(String(init.body)) as Record<string, string> });
      if (net.offline) throw new TypeError('Failed to fetch');
      const body = path === '/join/status' ? { state: 'waiting' } : enrolled;
      return new Response(JSON.stringify(body), { status: 201 });
    }) as unknown as typeof fetch;
    return { seen, net, fetchImpl };
  }

  it('sends the same secret again when the answer got lost, and a new one with a new code', async () => {
    const { seen, net, fetchImpl } = server();
    const s = createSession({ db: new YegnaDb(`join-${n++}`), fetchImpl, now: () => clock });
    net.offline = true;
    await expect(s.useCode('482915', 'Android')).rejects.toMatchObject({ code: 'offline' });
    net.offline = false;
    await s.useCode('482915', 'Android');
    await s.useCode('111222', 'Android');
    const [lost, again, other] = seen.map((r) => r.body);
    expect(again!.secret).toBe(lost!.secret);
    expect(other!.secret).not.toBe(lost!.secret);
    // The same phone each time, so five wrong codes are counted together.
    expect(other!.phoneId).toBe(lost!.phoneId);
  });

  it('keeps waiting for the Doctor after the app was closed', async () => {
    const { fetchImpl } = server();
    const db = new YegnaDb(`join-${n++}`);
    await createSession({ db, fetchImpl, now: () => clock }).useCode('482915', 'Android');
    const reopened = createSession({ db, fetchImpl, now: () => clock });
    await reopened.init();
    expect(reopened.pendingJoin.value).toBe(true);
    expect(await reopened.joinStatus()).toEqual({ state: 'waiting' });
    await reopened.finishJoin('4731');
    expect(reopened.status.value).toBe('ready');
    expect(await db.getMeta('pending')).toBeUndefined();
    expect(reopened.pinLength.value).toBe(4);
  });

  it('sets up with the same secret and id when the first answer got lost', async () => {
    const { seen, net, fetchImpl } = server();
    const s = createSession({ db: new YegnaDb(`join-${n++}`), fetchImpl, now: () => clock });
    const input = { code: 'c', name: 'Dr. Selam', pin: '258014', deviceLabel: 'x' } as const;
    net.offline = true;
    await expect(s.setup({ ...input, locale: 'am', calendar: 'ethiopian' })).rejects.toThrow();
    net.offline = false;
    await s.setup({ ...input, locale: 'am', calendar: 'ethiopian' });
    expect(seen[1]!.body).toEqual(seen[0]!.body);
    expect(s.pinLength.value).toBe(6);
  });

  it('a person from before the change still opens the app with their longer PIN', async () => {
    const { fetchImpl } = server();
    const db = new YegnaDb(`join-${n++}`);
    await joinPhone(createSession({ db, fetchImpl, now: () => clock }), '473190');
    const { length: _, ...older } = (await db.getMeta<{ length?: number }>('pinVerifier'))!;
    await db.setMeta('pinVerifier', older);
    clock += INACTIVITY_LOCK_MS + 1;
    const s = createSession({ db, fetchImpl, now: () => clock });
    await s.init();
    expect(s.status.value).toBe('locked');
    expect(s.pinLength.value).toBeNull();
    expect(await s.unlock('473190')).toEqual({ ok: true });
  });

  it('forgets the fingerprint when the phone is signed out', async () => {
    const { fetchImpl } = server();
    const db = new YegnaDb(`join-${n++}`);
    const s = createSession({ db, fetchImpl, now: () => clock });
    await joinPhone(s);
    await db.setMeta('fingerprint', { id: 'x', publicKey: 'y', alg: -7, host: 'localhost' });
    await s.wipe('revoked');
    expect(await db.getMeta('fingerprint')).toBeUndefined();
    expect(s.fingerprint.value).toBeNull();
  });
});
