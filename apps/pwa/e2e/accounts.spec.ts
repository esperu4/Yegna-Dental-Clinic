import { type Page, expect, test } from '@playwright/test';

const SETUP_CODE = 'e2e-setup-code-0123456789abcdef0123456789';

async function english(page: Page, path = '/') {
  await page.goto(path);
  await page.getByRole('button', { name: 'English' }).click();
}

test('Doctor sets up from the link, invites Staff; Staff joins; Doctor revokes the phone', async ({
  browser,
}) => {
  // Doctor's phone opens the setup link: name and a 6-digit PIN, nothing else.
  const doctor = await (await browser.newContext()).newPage();
  await english(doctor, `/#/setup/${SETUP_CODE}`);
  await expect(doctor.getByRole('heading', { name: 'Set up Yegna Dental Clinic' })).toBeVisible();
  // The code is taken out of the address bar at once.
  await expect.poll(() => doctor.url()).not.toContain(SETUP_CODE);
  await expect(doctor.getByLabel('Setup code')).toHaveCount(0);
  await doctor.getByLabel('Your name').fill('Dr. Selam');
  await doctor.getByLabel('PIN (6 digits)').fill('2580');
  await doctor.getByLabel('Repeat PIN').fill('2580');
  await doctor.getByRole('button', { name: 'Start' }).click();
  await expect(doctor.getByText('The Doctor’s PIN must be 6 digits.')).toBeVisible();
  await doctor.getByLabel('PIN (6 digits)').fill('258014');
  await doctor.getByLabel('Repeat PIN').fill('258014');
  await doctor.getByRole('button', { name: 'Start' }).click();

  // The short setup (PRD §8 item 2). Hours are already standard; close Saturdays here.
  await expect(doctor.getByRole('heading', { name: 'Set up your clinic' })).toBeVisible();
  await doctor.getByRole('button', { name: 'Change the hours' }).click();
  const saturday = doctor.getByRole('group', { name: 'Saturday' }).first();
  await saturday.getByRole('button', { name: 'Closed' }).click();
  await doctor.getByRole('button', { name: 'Save' }).click();
  await expect(doctor.getByText('Saved.')).toBeVisible();
  await doctor.getByRole('button', { name: 'Next' }).click();

  // Procedures: one tap for a common one (named in both languages), or one's own.
  await doctor.getByRole('button', { name: '+ Cleaning' }).click();
  const cleaning = doctor.getByRole('listitem').filter({ hasText: 'Cleaning' });
  await expect(cleaning.getByText('CL', { exact: true })).toBeVisible();
  await expect(doctor.getByRole('button', { name: '+ Cleaning' })).toHaveCount(0);
  await doctor.getByRole('button', { name: '+ Add procedure' }).click();
  await doctor.getByLabel('Name in English').fill('Implant check');
  await doctor.getByLabel('Name in Amharic').fill('የተተከለ ጥርስ ክትትል');
  await doctor.getByLabel('Code (1–3 letters)').fill('cl');
  await doctor.getByRole('button', { name: 'Save' }).click();
  await expect(doctor.getByText('Another procedure already has this code.')).toBeVisible();
  await doctor.getByLabel('Code (1–3 letters)').fill('IM');
  await doctor.getByLabel('Usual length').selectOption('45');
  await doctor.getByRole('button', { name: 'Save' }).click();
  await expect(
    doctor.getByRole('listitem').filter({ hasText: 'Implant check' }).getByText('45 min'),
  ).toBeVisible();
  // Telegram (later), notifications, the team, then today.
  await doctor.getByRole('button', { name: 'Next' }).click();
  await doctor.getByRole('button', { name: 'Next' }).click();
  await doctor.getByRole('button', { name: 'Next' }).click();
  await doctor.getByRole('button', { name: 'Go to today' }).click();
  await expect(doctor.getByRole('heading', { name: 'Today' })).toBeVisible();

  // Add a Staff member by name: the app shows their invite link (and QR code).
  await doctor.getByRole('button', { name: 'Settings' }).click();
  await doctor.getByRole('button', { name: /Staff accounts/ }).click();
  await doctor.getByLabel('Staff name').fill('Hana');
  await doctor.getByRole('button', { name: 'Add Staff' }).click();
  await expect(doctor.getByRole('heading', { name: 'Invite Hana' })).toBeVisible();
  await expect(doctor.locator('.invite-qr svg')).toBeVisible();
  const link = await doctor.locator('.invite-url').inputValue();
  expect(link).toMatch(/#\/join\/[0-9a-f]{64}$/);

  // Hana's phone opens the link and chooses her own PIN.
  const staff = await (await browser.newContext()).newPage();
  await staff.goto(link);
  await staff.getByRole('button', { name: 'English' }).click();
  await expect(staff.getByRole('heading', { name: 'Welcome, Hana' })).toBeVisible();
  await staff.getByLabel('PIN (6 digits)').fill('123456');
  await staff.getByLabel('Repeat PIN').fill('123456');
  await staff.getByRole('button', { name: 'Start' }).click();
  await expect(staff.getByText(/too easy to guess/)).toBeVisible();
  await staff.getByLabel('PIN (6 digits)').fill('473196');
  await staff.getByLabel('Repeat PIN').fill('473196');
  await staff.getByRole('button', { name: 'Start' }).click();
  // Hana's account is in Amharic (the default), so the app switches to her language.
  await expect(staff.getByRole('heading', { name: 'ዛሬ' })).toBeVisible();
  await staff.getByRole('button', { name: 'ማስተካከያ' }).click();
  await expect(staff.getByRole('button', { name: /የሠራተኞች መለያዎች/ })).toHaveCount(0);

  // The link works once.
  const other = await (await browser.newContext()).newPage();
  await english(other, link.slice(link.indexOf('/#')));
  await expect(other.getByText('This link has expired or was already used.', { exact: false })).toBeVisible();

  // Doctor revokes the Staff phone.
  await doctor.goBack();
  await doctor.getByRole('button', { name: /Phones/ }).click();
  const row = doctor.getByRole('listitem').filter({ hasText: 'Hana ·' });
  doctor.once('dialog', (d) => d.accept());
  await row.getByRole('button', { name: 'Sign out this phone' }).click();
  await expect(row.getByText('Signed out')).toBeVisible();

  // The Staff phone is wiped at its next request (Hana is in Settings, in Amharic: "Gregorian"),
  // then shows who can sign in.
  await staff.getByRole('button', { name: 'ግሪጎሪያን', exact: true }).click();
  await expect(staff.getByText('ሐኪሟ ይህን ስልክ አስወጥተዋል። መረጃው ተሰርዟል።')).toBeVisible();
  await staff.reload();
  await expect(staff.getByRole('button', { name: /Hana/ })).toBeVisible();

  // A second Doctor phone: tap the name, type the PIN; the procedures and hours are there.
  const tablet = await (await browser.newContext()).newPage();
  await english(tablet);
  await tablet.getByRole('button', { name: /Dr\. Selam/ }).click();
  await tablet.getByLabel('PIN for Dr. Selam').fill('258014');
  await tablet.getByRole('button', { name: 'Sign in' }).click();
  await tablet.getByRole('button', { name: 'Settings' }).click();
  await tablet.getByRole('button', { name: /Procedures/ }).click();
  await expect(tablet.getByRole('listitem').filter({ hasText: 'Cleaning' })).toBeVisible();
  await expect(tablet.getByRole('listitem').filter({ hasText: 'Implant check' })).toBeVisible();
  await tablet.goBack();
  await tablet.getByRole('button', { name: /Clinic hours/ }).click();
  const tabletSaturday = tablet.getByRole('group', { name: 'Saturday' }).first();
  await expect(tabletSaturday.getByRole('button', { name: 'Closed' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('the app is in Amharic by default', async ({ page }) => {
  await page.goto('/');
  await expect(
    page.getByText('ማን ይግባ?').or(page.getByText('ይህ ክሊኒክ ገና አልተዘጋጀም', { exact: false })),
  ).toBeVisible();
});
