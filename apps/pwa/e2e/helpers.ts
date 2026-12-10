/** Shared steps for the PWA end-to-end specs (one fresh local API + D1 per run). */
import { type Browser, type Page, expect } from '@playwright/test';

export const SETUP_CODE = 'e2e-setup-code-0123456789abcdef0123456789';
export const DOCTOR = { name: 'Dr. Selam', pin: '258014' };

/** Signs the Doctor in on a fresh phone: sets the clinic up from the setup link if no one has, else
 * taps the Doctor's name and types the PIN. (`label` is kept for callers; phones are named
 * automatically now.) */
export async function doctorPhone(page: Page, _label = 'Test phone') {
  const { needed } = (await (await page.request.get('http://localhost:8787/setup')).json()) as {
    needed: boolean;
  };
  if (needed) {
    await page.goto(`/#/setup/${SETUP_CODE}`);
    await page.getByRole('button', { name: 'English' }).click();
    await page.getByLabel('Your name').fill(DOCTOR.name);
    await page.getByLabel('PIN (6 digits)').fill(DOCTOR.pin);
    await page.getByLabel('Repeat PIN').fill(DOCTOR.pin);
    await page.getByRole('button', { name: 'Start' }).click();
    await page.getByRole('button', { name: 'Skip for now' }).click();
  } else {
    await page.goto('/');
    await page.getByRole('button', { name: 'English' }).click();
    await page.getByRole('button', { name: DOCTOR.name }).click();
    await page.getByLabel(`PIN for ${DOCTOR.name}`).fill(DOCTOR.pin);
    await page.getByRole('button', { name: 'Sign in' }).click();
  }
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible();
}

/**
 * A Staff phone for a new Staff account the Doctor adds from `doctor`'s Settings: the Doctor gets
 * an invite link, the new phone opens it and chooses `pin`. `prepare` runs on the new page before
 * it opens the app (e.g. to set its clock).
 */
export async function staffPhone(
  browser: Browser,
  doctor: Page,
  name: string,
  pin: string,
  prepare?: (page: Page) => Promise<void>,
): Promise<Page> {
  await doctor.getByRole('button', { name: 'Settings' }).click();
  await doctor.getByRole('button', { name: /Staff accounts/ }).click();
  await doctor.getByLabel('Staff name').fill(name);
  await doctor.getByRole('button', { name: 'Add Staff' }).click();
  await expect(doctor.getByRole('heading', { name: `Invite ${name}` })).toBeVisible();
  const link = await doctor.locator('.invite-url').inputValue();
  await doctor.goBack();
  await doctor.goBack();

  const staff = await (await browser.newContext()).newPage();
  await prepare?.(staff);
  await staff.goto(link.slice(link.indexOf('/#')));
  await staff.getByRole('button', { name: 'English' }).click();
  await staff.getByLabel('PIN (6 digits)').fill(pin);
  await staff.getByLabel('Repeat PIN').fill(pin);
  await staff.getByRole('button', { name: 'Start' }).click();
  // New Staff accounts start in Amharic (PRD §3); switch this phone to English from the header.
  await expect(staff.getByRole('heading', { name: 'ዛሬ' })).toBeVisible();
  await staff.getByRole('button', { name: 'ቋንቋ ቀይር (አማርኛ / እንግሊዝኛ)' }).click();
  await expect(staff.getByRole('heading', { name: 'Today' })).toBeVisible();
  return staff;
}

/**
 * Moves the Today view to the `nth` (1-based) day from tomorrow that the clinic is open. Specs use
 * different days so the Doctor's day rules and blocks in one spec don't affect another.
 */
export async function openDay(page: Page, nth: number) {
  let found = 0;
  const shownDay = page.locator('.day-picker > span[data-date]').first();
  for (let i = 0; i < 21; i++) {
    const before = await shownDay.getAttribute('data-date');
    await page.getByRole('button', { name: 'Next day' }).click();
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
