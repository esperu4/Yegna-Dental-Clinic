/** Joining the clinic (ADR 0014) in English, all six stories with two phones at once. */
import { expect, test } from '@playwright/test';
import { DOCTOR, SETUP_CODE, keepPaper } from './helpers.ts';
import {
  doctorComesBack,
  doctorSignsUp,
  getCodeFor,
  joins,
  look,
  newPhone,
  opensEveryMorning,
  readCode,
  removesPerson,
  typePin,
} from './stories.ts';

test('the six stories of joining, in English', async ({ browser }) => {
  test.setTimeout(240_000);
  const doctorsPhone = await newPhone(browser, { reader: true });
  const doctor = doctorsPhone.page;

  // 1. The Doctor signs up, sets the clinic up and lands on "Your crew".
  const paper = await doctorSignsUp(doctor, 'en', { code: SETUP_CODE, ...DOCTOR, reader: true });
  keepPaper(paper);
  // Hours are already standard; close Saturdays here.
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
  // Telegram (later), notifications, then the crew.
  await doctor.getByRole('button', { name: 'Next' }).click();
  await doctor.getByRole('button', { name: 'Next' }).click();
  await doctor.getByRole('button', { name: 'Finish' }).click();
  await expect(doctor.getByRole('heading', { name: 'Your crew' })).toBeVisible();
  await expect(doctor.getByText('The Doctor. That is you.')).toBeVisible();
  await look(doctor, 'en', 'crew-empty');

  // The setup link is closed for good: nobody else becomes the Doctor.
  const second = await newPhone(browser);
  await second.page.goto(`/#/setup/${SETUP_CODE}`);
  await expect(second.page.getByRole('heading', { name: 'ተዘግቷል' })).toBeVisible();
  await second.page.getByRole('button', { name: 'English' }).click();
  await expect(second.page.getByText('This clinic already has its Doctor.', { exact: false })).toBeVisible();

  // 2. Adding a person.
  const hana = await newPhone(browser, { reader: true });
  const code = await getCodeFor(doctor, 'en', 'Hana');
  await joins(doctor, hana.page, 'en', { name: 'Hana', code, pin: '4731', reader: true });
  // The crew has no crew screen, no button and no way to it.
  await hana.page.goto('/#/settings');
  await expect(hana.page.getByRole('button', { name: 'Your crew' })).toHaveCount(0);
  await expect(hana.page.getByRole('button', { name: 'Make a new paper code' })).toHaveCount(0);
  await hana.page.goto('/#/users');
  await expect(hana.page.getByRole('heading', { name: 'Your crew' })).toHaveCount(0);

  // "No, stop" ends it, and the phone learns no name.
  await doctor.goto('/#/users');
  const abel = await getCodeFor(doctor, 'en', 'Abel');
  await second.page.goto('/');
  await second.page.getByRole('button', { name: 'English' }).click();
  await second.page.getByLabel('Code, 6 numbers').pressSequentially(abel);
  await second.page.getByRole('button', { name: 'Join' }).click();
  await doctor.getByRole('button', { name: 'No, stop' }).click();
  await expect(second.page.getByRole('heading', { name: 'This code has ended' })).toBeVisible();
  await expect(second.page.getByText('Abel')).toHaveCount(0);
  await look(second.page, 'en', 'ended');
  await expect(doctor.getByRole('button', { name: /Abel/ })).toContainText('Not joined yet');

  // The app was closed when the code was used: the question waits for the Doctor.
  await doctor.getByRole('button', { name: /Abel/ }).click();
  await doctor.getByRole('button', { name: 'Get a code' }).click();
  const later = await readCode(doctor, 'en', 'Abel');
  await doctor.goto('about:blank');
  await second.page.getByRole('button', { name: 'I have a new code' }).click();
  await second.page.getByLabel('Code, 6 numbers').pressSequentially(later);
  await second.page.getByRole('button', { name: 'Join' }).click();
  await expect(second.page.getByRole('heading', { name: 'The code is right' })).toBeVisible();
  // That phone may close the app too, and still be waiting afterwards.
  await second.page.reload();
  await expect(second.page.getByRole('heading', { name: 'ኮዱ ትክክል ነው' })).toBeVisible();
  await doctor.goto('/');
  await doctor.getByRole('button', { name: 'Yes, let Abel in' }).click();
  await expect(second.page.getByRole('heading', { name: 'እንኳን ደህና መጡ፣ Abel' })).toBeVisible();

  // 3. Every morning, by finger and by PIN.
  await hana.page.goto('/');
  await opensEveryMorning(hana, 'en', { name: 'Hana', pin: '4731' });
  await opensEveryMorning(doctorsPhone, 'en', DOCTOR);

  // Hana gets a new phone: the old one is signed out once the new one is in.
  await doctor.goto('/#/users');
  await doctor.getByRole('button', { name: /Hana/ }).click();
  await doctor.getByRole('button', { name: 'New phone for Hana' }).click();
  const again = await readCode(doctor, 'en', 'Hana');
  const hanaNew = await newPhone(browser);
  await joins(doctor, hanaNew.page, 'en', { name: 'Hana', code: again, pin: '5829', reader: false });
  await hana.page.reload();
  await expect(hana.page.getByRole('heading', { name: 'You are signed out' })).toBeVisible();

  // 4. Removing a person.
  await removesPerson(doctor, hanaNew.page, 'en', 'Hana');

  // 5. A stranger tries: stranger.spec.ts, last, because it closes this network for a while.

  // A new paper code from Settings, behind the PIN; the old one stops working.
  await doctor.goto('/#/settings');
  await doctor.getByRole('button', { name: 'Make a new paper code' }).click();
  await typePin(doctor, DOCTOR.pin);
  const newer = (await doctor.locator('p.paper-code').innerText()).trim();
  await doctor.getByRole('button', { name: 'I wrote it down' }).click();
  expect(newer).not.toBe(paper);
  keepPaper(newer);

  // 6. The Doctor loses the phone.
  const newDoctor = await newPhone(browser);
  await newDoctor.page.goto('/');
  await newDoctor.page.getByRole('button', { name: 'English' }).click();
  await newDoctor.page.getByRole('button', { name: 'I am the Doctor, I have a paper code' }).click();
  await newDoctor.page.getByLabel('Paper code').fill(paper);
  await newDoctor.page.getByRole('button', { name: 'Open my clinic' }).click();
  await expect(
    newDoctor.page.getByText('That code does not work. Look at the paper once more.'),
  ).toBeVisible();
  const comesBack = await newPhone(browser);
  keepPaper(await doctorComesBack(comesBack.page, 'en', { paper: newer, pin: DOCTOR.pin }));
  await doctor.reload();
  await expect(doctor.getByRole('heading', { name: 'You are signed out' })).toBeVisible();

  // Everything of the clinic is there on the new phone.
  const tablet = comesBack.page;
  await tablet.goto('/#/procedures');
  await expect(tablet.getByRole('listitem').filter({ hasText: 'Cleaning' })).toBeVisible();
  await expect(tablet.getByRole('listitem').filter({ hasText: 'Implant check' })).toBeVisible();
  await tablet.goto('/#/hours');
  await expect(
    tablet.getByRole('group', { name: 'Saturday' }).first().getByRole('button', { name: 'Closed' }),
  ).toHaveAttribute('aria-pressed', 'true');

  // Signing out one phone from the Phones screen still works.
  await tablet.goto('/#/devices');
  await expect(tablet.getByText('This phone', { exact: false }).first()).toBeVisible();
});

test('a stranger sees no names, and the app is in Amharic by default', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'ኮድ አለዎት?' })).toBeVisible();
  await expect(page.getByText(/Selam|Abel|Hana/)).toHaveCount(0);
});
