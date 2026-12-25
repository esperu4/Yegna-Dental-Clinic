/**
 * Screenshots of the main screens for design reviews (not a test of behaviour). Skipped unless
 * SCREENS_OUT is set:  SCREENS_OUT=<dir> pnpm --filter @yegna/pwa e2e screens
 * Uses made-up patients only. Light and dark, phone size.
 */
import { join, resolve } from 'node:path';
import { type Page, expect, test } from '@playwright/test';
import { doctorPhone, openDay } from './helpers.ts';

const OUT = process.env.SCREENS_OUT ? resolve(process.env.SCREENS_OUT) : undefined;

async function book(page: Page, phone: string, name: string) {
  await page.getByRole('button', { name: 'New booking' }).click();
  await page.getByLabel('Phone').fill(phone);
  await page.getByLabel('Patient name').fill(name);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.booking').filter({ hasText: name })).toHaveCount(1);
}

const ROUTES = [
  'home',
  'patients',
  'calls',
  'approvals',
  'settings',
  'imports',
  'print',
  'holidays',
  'hours',
  'procedures',
  'users',
  'devices',
  'wizard',
];

test('screens for design review', async ({ page }) => {
  test.skip(!OUT, 'set SCREENS_OUT to save screenshots');
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 360, height: 740 });
  const tooWide: string[] = [];
  const shot = async (name: string) => {
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      // Colours fade over: a picture taken at once shows neither mode.
      await page.waitForTimeout(450);
      await page.screenshot({ path: join(OUT!, `${name}-${scheme}.png`), fullPage: true });
    }
    await page.emulateMedia({ colorScheme: 'light' });
    const over = await page.evaluate(() => {
      const edges = [...document.querySelectorAll('.bar > *')].map(
        (e) => e.getBoundingClientRect().right + 8,
      );
      return Math.max(document.documentElement.scrollWidth, ...edges) - innerWidth;
    });
    if (over > 0) tooWide.push(`${name}: ${over}px`);
  };

  await page.goto('/');
  await shot('01-first-screen');
  // A real load for the setup link that follows (doctorPhone prepares the page before it).
  await page.goto('about:blank');
  await doctorPhone(page, 'Design review phone');
  await shot('02-en-today-empty');
  await openDay(page, 1);
  await book(page, '0911 22 33 44', 'Abebe Kebede');
  await book(page, '0922 33 44 55', 'ሐና ታደሰ');
  await book(page, '0933 44 55 66', 'Meseret Alemu');

  for (const lang of ['en', 'am'] as const) {
    const say = (en: string, am: string) => (lang === 'en' ? en : am);
    await page.goto('/');
    if (lang === 'am') {
      await page.getByRole('button', { name: 'Switch language' }).click();
      await expect(page.getByRole('button', { name: /ቋንቋ ቀይር/ })).toBeVisible();
    }
    const next = say('Next day', 'የሚቀጥለው ቀን');
    await openDay(page, 1, next);
    await shot(`${lang}-day`);
    await page.getByRole('button', { name: say('New booking', 'አዲስ ቀጠሮ') }).click();
    await page.getByLabel(say('Phone', 'ስልክ')).first().pressSequentially('0911', { delay: 30 });
    await shot(`${lang}-booking-sheet`);
    await page.reload();
    await openDay(page, 1, next);
    await page.locator('.booking').first().click();
    await shot(`${lang}-booking-details`);
    await page.reload();
    await page.getByRole('button', { name: say('Week', 'ሳምንት') }).click();
    await shot(`${lang}-week`);
    for (const route of ROUTES) {
      await page.goto(`/#/${route}`);
      await expect(page.locator('.loading')).toHaveCount(0);
      await page.waitForTimeout(200);
      await shot(`${lang}-${route}`);
    }
    await page.goto('/#/patients');
    await page.getByRole('button', { name: /Abebe Kebede/ }).click();
    await shot(`${lang}-patient-profile`);
  }
  expect(tooWide).toEqual([]);
});
