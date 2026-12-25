/**
 * The six stories of joining the clinic (ADR 0014), step by step on real phones' screens. Run in
 * English by accounts.spec.ts and in Amharic by e2e-offline/joining.spec.ts, each on its own fresh
 * database. With SCREENS_OUT=<dir> every step is also saved as a picture, light and dark.
 */
import { join, resolve } from 'node:path';
import { type Browser, type Page, expect } from '@playwright/test';
import { type MessageKey, am, en } from '../src/i18n/messages.ts';

export type Lang = 'am' | 'en';
const OUT = process.env.SCREENS_OUT ? resolve(process.env.SCREENS_OUT) : undefined;

/** The app's own sentence for `key`, so the tests read exactly what a person reads. */
export function say(lang: Lang, key: MessageKey, params: Record<string, string | number> = {}): string {
  return (lang === 'am' ? am : en)[key].replace(/\{(\w+)\}/g, (_, k: string) => String(params[k]));
}

/** A phone that can't read fingers, whatever the computer running the tests has built in. */
export const withoutReader = (page: Page) =>
  page.addInitScript(() => {
    PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable = () => Promise.resolve(false);
  });

/** A new phone, 360 px wide, with or without a fingerprint reader. */
export async function newPhone(browser: Browser, options: { reader?: boolean } = {}) {
  const context = await browser.newContext({ viewport: { width: 360, height: 740 } });
  const page = await context.newPage();
  if (options.reader) {
    const cdp = await context.newCDPSession(page);
    await cdp.send('WebAuthn.enable');
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
      options: {
        protocol: 'ctap2',
        transport: 'internal',
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    });
    return {
      page,
      context,
      /** Whether the reader recognises the finger from now on. */
      recognise: (isUserVerified: boolean) =>
        cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified }),
    };
  }
  await withoutReader(page);
  return { page, context, recognise: () => Promise.resolve() };
}

let shots = 0;
/** Nothing may be wider than the screen; and a picture for the person reviewing. */
export async function look(page: Page, lang: Lang, name: string) {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
    `${name} is wider than the screen`,
  ).toBeLessThanOrEqual(0);
  if (!OUT) return;
  const n = String(++shots).padStart(2, '0');
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    // Colours fade over; the picture is of the finished screen.
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(OUT, `join-${lang}-${n}-${name}-${colorScheme}.png`) });
  }
  await page.emulateMedia({ colorScheme: 'light' });
}

export async function useLanguage(page: Page, lang: Lang) {
  if (lang === 'en') await page.getByRole('button', { name: 'English' }).click();
}

export async function typePin(page: Page, pin: string) {
  for (const d of pin) await page.getByRole('button', { name: d, exact: true }).click();
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true });

/** The paper code on screen, as written down. */
async function readPaper(page: Page): Promise<string> {
  const text = (await page.locator('p.paper-code').innerText()).trim();
  expect(text).toMatch(/^[0-9A-Z]{4} [0-9A-Z]{4} [0-9A-Z]{4}$/);
  return text;
}

/** The Doctor opens the setup link: name, PIN twice, finger, paper. Ends at "Set up your clinic". */
export async function doctorSignsUp(
  page: Page,
  lang: Lang,
  setup: { code: string; name: string; pin: string; reader: boolean },
): Promise<string> {
  const s = (key: MessageKey, params = {}) => say(lang, key, params);
  await page.goto(`/#/setup/${setup.code}`);
  await useLanguage(page, lang);
  await expect(heading(page, s('doctor.welcome'))).toBeVisible();
  // The code is taken out of the address bar at once.
  await expect.poll(() => page.url()).not.toContain(setup.code);
  await look(page, lang, 'doctor-welcome');
  await button(page, s('common.start')).click();
  await page.getByLabel(s('field.name')).fill(setup.name);
  await look(page, lang, 'doctor-name');
  await button(page, s('common.next')).click();
  // Too easy to guess, then two that differ, then right.
  await typePin(page, '123456');
  await button(page, s('common.next')).click();
  await expect(page.getByText(s('error.pinTrivial'))).toBeVisible();
  await typePin(page, setup.pin);
  await look(page, lang, 'doctor-pin');
  await button(page, s('common.next')).click();
  await expect(heading(page, s('pin.again'))).toBeVisible();
  await typePin(page, '908172');
  await button(page, s('common.next')).click();
  await expect(page.getByText(s('error.pinMismatch'))).toBeVisible();
  for (let i = 0; i < 2; i++) {
    await typePin(page, setup.pin);
    await button(page, s('common.next')).click();
  }
  if (setup.reader) {
    await expect(heading(page, s('finger.title'))).toBeVisible();
    await look(page, lang, 'finger');
    await button(page, s('finger.use')).click();
  }
  await expect(heading(page, s('paper.title'))).toBeVisible();
  const paper = await readPaper(page);
  await look(page, lang, 'paper');
  await button(page, s('paper.written')).click();
  await expect(heading(page, s('wizard.title'))).toBeVisible();
  return paper;
}

/** The Doctor adds a person and reads out the code. Starts and ends on "Your crew". */
export async function getCodeFor(doctor: Page, lang: Lang, name: string): Promise<string> {
  const s = (key: MessageKey, params = {}) => say(lang, key, params);
  await button(doctor, s('crew.add')).click();
  await doctor.getByLabel(s('crew.theirName')).fill(name);
  await look(doctor, lang, 'crew-add');
  await button(doctor, s('crew.getCode')).click();
  return readCode(doctor, lang, name);
}

export async function readCode(doctor: Page, lang: Lang, name: string): Promise<string> {
  await expect(heading(doctor, say(lang, 'crew.codeTitle', { name }))).toBeVisible();
  await expect(doctor.locator('.code-qr svg')).toBeVisible();
  const code = (await doctor.locator('.code-big .code-digits').innerText()).replace(/\D/g, '');
  expect(code).toMatch(/^\d{6}$/);
  await look(doctor, lang, 'crew-code');
  return code;
}

/** Hana types the code, the Doctor says yes, Hana chooses a PIN and is in. */
export async function joins(
  doctor: Page,
  phone: Page,
  lang: Lang,
  who: { name: string; code: string; pin: string; reader: boolean },
) {
  const s = (key: MessageKey, params = {}) => say(lang, key, params);
  const { name } = who;
  await phone.goto('/');
  await useLanguage(phone, lang);
  await expect(heading(phone, s('door.codeTitle'))).toBeVisible();
  await look(phone, lang, 'code-empty');
  await phone.getByLabel(s('door.codeLabel')).pressSequentially(who.code);
  await look(phone, lang, 'code-typed');
  await button(phone, s('door.join')).click();
  await expect(heading(phone, s('door.rightTitle'))).toBeVisible();
  await look(phone, lang, 'code-right');
  // Within about three seconds the Doctor is asked. Until then the phone knows nothing, not even
  // whose code it was.
  await expect(heading(doctor, s('ask.title', { name }))).toBeVisible({ timeout: 5_000 });
  await expect(phone.getByText(name)).toHaveCount(0);
  await look(doctor, lang, 'is-this');
  await button(doctor, s('ask.yes', { name })).click();
  await expect(heading(doctor, s('crew.title'))).toBeVisible();
  await expect(doctor.getByRole('button', { name: new RegExp(name) })).toContainText(s('crew.joinedNow'));
  await look(doctor, lang, 'crew-joined');

  await expect(heading(phone, s('join.welcome', { name }))).toBeVisible();
  await typePin(phone, who.pin);
  await look(phone, lang, 'crew-pin');
  await button(phone, s('common.next')).click();
  if (who.reader) await button(phone, s('finger.use')).click();
  await expect(heading(phone, s('in.title', { name }))).toBeVisible();
  await look(phone, lang, 'you-are-in');
  await button(phone, s('in.show')).click();
  await expect(heading(phone, s('home.title'))).toBeVisible();
}

/** As if nobody touched the phone since yesterday: the app opens on the lock screen. */
export async function nextMorning(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((done, failed) => {
        const open = indexedDB.open('yegna');
        open.onerror = () => failed(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('meta', 'readwrite');
          const store = tx.objectStore('meta');
          const all = store.get('lastActiveAt');
          all.onsuccess = () => store.put({ ...all.result, value: Date.now() - 25 * 3_600_000 });
          tx.oncomplete = () => {
            open.result.close();
            done();
          };
          tx.onerror = () => failed(tx.error);
        };
      }),
  );
  await page.reload();
}

export async function opensEveryMorning(
  phone: Awaited<ReturnType<typeof newPhone>>,
  lang: Lang,
  who: { name: string; pin: string },
) {
  const { page } = phone;
  const s = (key: MessageKey, params = {}) => say(lang, key, params);
  await nextMorning(page);
  await expect(button(page, s('lock.touch'))).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(who.name);
  await look(page, lang, 'lock');
  // A finger the phone does not know opens nothing.
  await phone.recognise(false);
  await button(page, s('lock.touch')).click();
  await expect(page.getByText(s('finger.failed'))).toBeVisible();
  await phone.recognise(true);
  await button(page, s('lock.touch')).click();
  await expect(heading(page, s('home.title'))).toBeVisible();

  await nextMorning(page);
  await button(page, s('lock.usePin')).click();
  await typePin(page, who.pin.split('').reverse().join(''));
  await expect(page.getByText(s('error.wrongPin'))).toBeVisible();
  await look(page, lang, 'lock-pin');
  await typePin(page, who.pin);
  await expect(heading(page, s('home.title'))).toBeVisible();
}

export async function removesPerson(doctor: Page, phone: Page, lang: Lang, name: string) {
  const s = (key: MessageKey, params = {}) => say(lang, key, params);
  await doctor.goto('/#/users');
  await doctor.getByRole('button', { name: new RegExp(name) }).click();
  await look(doctor, lang, 'crew-person');
  await button(doctor, s('crew.remove')).click();
  await expect(heading(doctor, s('crew.removeTitle', { name }))).toBeVisible();
  await look(doctor, lang, 'crew-remove');
  await button(doctor, s('crew.removeYes', { name })).click();
  await expect(doctor.getByText(s('crew.out', { name }))).toBeVisible();
  await expect(doctor.getByRole('button', { name: new RegExp(name) })).toHaveCount(0);
  await look(doctor, lang, 'crew-out');
  await phone.reload();
  await expect(heading(phone, s('door.outTitle'))).toBeVisible({ timeout: 15_000 });
  await look(phone, lang, 'signed-out');
  // Nothing about the clinic is left on that phone.
  expect(
    await phone.evaluate(
      () =>
        new Promise<number>((done) => {
          const open = indexedDB.open('yegna');
          open.onsuccess = () => {
            const names = ['patients', 'bookings', 'outbox'].filter((n) =>
              open.result.objectStoreNames.contains(n),
            );
            const tx = open.result.transaction(names);
            let total = 0;
            for (const n of names) {
              const count = tx.objectStore(n).count();
              count.onsuccess = () => (total += count.result);
            }
            tx.oncomplete = () => done(total);
          };
        }),
    ),
  ).toBe(0);
}

/** Five wrong codes from one phone (the first was right once, and is used up): it closes, and the Doctor hears of it. */
export async function strangerTries(doctor: Page, stranger: Page, lang: Lang, usedCode: string) {
  const s = (key: MessageKey, params = {}) => say(lang, key, params);
  await stranger.goto('/');
  await useLanguage(stranger, lang);
  for (let i = 1; i <= 5; i++) {
    await stranger.getByLabel(s('door.codeLabel')).fill('');
    await stranger
      .getByLabel(s('door.codeLabel'))
      .pressSequentially(i === 1 ? usedCode : String(735_200 + i));
    await button(stranger, s('door.join')).click();
    if (i < 4) await expect(stranger.getByText(s('door.wrong', { n: 5 - i }))).toBeVisible();
    if (i === 4) {
      await expect(stranger.getByText(s('door.wrongLast'))).toBeVisible();
      await look(stranger, lang, 'wrong-code');
    }
  }
  await expect(heading(stranger, s('door.closedTitle'))).toBeVisible();
  await look(stranger, lang, 'closed');
  await doctor.goto('/');
  await doctor.reload();
  await expect(heading(doctor, s('stranger.title'))).toBeVisible();
  await look(doctor, lang, 'stranger');
  await button(doctor, s('stranger.good')).click();
  await expect(heading(doctor, s('home.title'))).toBeVisible();
}

/** The Doctor on a new phone with the paper code. Returns the new paper code. */
export async function doctorComesBack(
  page: Page,
  lang: Lang,
  back: { paper: string; pin: string },
): Promise<string> {
  const s = (key: MessageKey, params = {}) => say(lang, key, params);
  await page.goto('/');
  // Chosen by hand in both languages: otherwise the account's own language comes with the sign-in.
  await page.getByRole('button', { name: 'English' }).click();
  if (lang === 'am') await page.getByRole('button', { name: 'አማርኛ' }).click();
  await button(page, s('door.paperLink')).click();
  await expect(heading(page, s('back.title'))).toBeVisible();
  // Small letters and no spaces are fine.
  await page.getByLabel(s('paper.label')).pressSequentially(back.paper.replace(/ /g, '').toLowerCase());
  await look(page, lang, 'back-paper');
  await button(page, s('back.open')).click();
  await expect(heading(page, s('pin.six'))).toBeVisible();
  await look(page, lang, 'back-pin');
  for (let i = 0; i < 2; i++) {
    await typePin(page, back.pin);
    await button(page, s('common.next')).click();
  }
  await expect(heading(page, s('back.doneTitle'))).toBeVisible();
  const paper = await readPaper(page);
  expect(paper).not.toBe(back.paper);
  await look(page, lang, 'back-done');
  await button(page, s('paper.written')).click();
  await expect(heading(page, s('home.title'))).toBeVisible();
  return paper;
}
