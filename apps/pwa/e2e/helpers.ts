/** Shared steps for the PWA end-to-end specs (one fresh local API + D1 per run). */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Browser, type Page, expect } from '@playwright/test';
import {
  type Lang,
  doctorComesBack,
  doctorSignsUp,
  getCodeFor,
  say,
  typePin,
  withoutReader,
} from './stories.ts';

export const SETUP_CODE = 'e2e-setup-code-0123456789abcdef0123456789';
export const DOCTOR = { name: 'Dr. Selam', pin: '258014' };

/** The Doctor's "paper": wiped with the database at the start of a run (start-api.mjs). */
const PAPER = join(import.meta.dirname, '..', '.e2e-state', 'paper-code.txt');
export const keepPaper = (code: string) => writeFileSync(PAPER, code);
export const paper = () => readFileSync(PAPER, 'utf8');

/**
 * Signs the Doctor in on a fresh phone: from the setup link if no one has, else with the paper code
 * (which signs out the Doctor's phone of the spec before). (`label` is kept for callers.)
 */
export async function doctorPhone(page: Page, _label = 'Test phone', lang: Lang = 'en') {
  await withoutReader(page);
  if (existsSync(PAPER)) {
    keepPaper(await doctorComesBack(page, lang, { paper: paper(), pin: DOCTOR.pin }));
  } else {
    keepPaper(await doctorSignsUp(page, lang, { code: SETUP_CODE, ...DOCTOR, reader: false }));
    await page.goto('/#/');
  }
  await expect(page.getByRole('heading', { name: say(lang, 'home.title') })).toBeVisible();
}

/**
 * A crew member's phone: the Doctor adds `name` and says yes, the new phone types the code and
 * chooses `pin`. `prepare` runs on the new page before it opens the app (e.g. to set its clock).
 */
export async function staffPhone(
  browser: Browser,
  doctor: Page,
  name: string,
  pin: string,
  prepare?: (page: Page) => Promise<void>,
): Promise<Page> {
  await doctor.goto('/#/users');
  const code = await getCodeFor(doctor, 'en', name);

  const staff = await (await browser.newContext()).newPage();
  await withoutReader(staff);
  await prepare?.(staff);
  // As the QR code does it: the numbers come with the link and are sent at once.
  await staff.goto(`/#/join/${code}`);
  await staff.getByRole('button', { name: 'English' }).click();
  await doctor.getByRole('button', { name: `Yes, let ${name} in` }).click();
  await expect(staff.getByRole('heading', { name: `Welcome, ${name}` })).toBeVisible();
  await typePin(staff, pin);
  await staff.getByRole('button', { name: 'Next' }).click();
  await staff.getByRole('button', { name: 'Show me today' }).click();
  await expect(staff.getByRole('heading', { name: 'Today' })).toBeVisible();
  await doctor.goto('/#/');
  await expect(doctor.getByRole('heading', { name: 'Today' })).toBeVisible();
  return staff;
}

/**
 * Moves the Today view to the `nth` (1-based) day from tomorrow that the clinic is open. Specs use
 * different days so the Doctor's day rules and blocks in one spec don't affect another.
 */
export async function openDay(page: Page, nth: number, next = 'Next day') {
  let found = 0;
  const shownDay = page.locator('.day-picker > span[data-date]').first();
  for (let i = 0; i < 21; i++) {
    const before = await shownDay.getAttribute('data-date');
    await page.getByRole('button', { name: next }).click();
    // Decide only once the new day itself is drawn (its timeline or its closed notice): the
    // previous day's timeline stays on screen for a moment while the new day loads.
    await expect(shownDay).not.toHaveAttribute('data-date', before ?? '');
    const date = await shownDay.getAttribute('data-date');
    const drawn = page.locator(`[data-plan-date="${date}"]`);
    await expect(drawn).toBeVisible();
    if (await drawn.evaluate((el) => el.classList.contains('banner'))) continue;
    if (++found === nth) return;
  }
  throw new Error(`no ${nth}th open day within three weeks`);
}
