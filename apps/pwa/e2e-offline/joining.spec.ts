/**
 * Joining the clinic (ADR 0014) in Amharic with the installed app (its service worker), all six
 * stories with two phones at once; and opening it in the morning with no internet at all.
 */
import { expect, test } from '@playwright/test';
import { DOCTOR, SETUP_CODE, keepPaper } from '../e2e/helpers.ts';
import {
  doctorComesBack,
  doctorSignsUp,
  getCodeFor,
  joins,
  look,
  newPhone,
  opensEveryMorning,
  removesPerson,
  say,
} from '../e2e/stories.ts';

test('the six stories of joining, in Amharic, mornings without internet', async ({ browser }) => {
  test.setTimeout(240_000);
  const am = (key: Parameters<typeof say>[1], params = {}) => say('am', key, params);
  const doctorsPhone = await newPhone(browser, { reader: true });
  const doctor = doctorsPhone.page;
  const paper = await doctorSignsUp(doctor, 'am', { code: SETUP_CODE, ...DOCTOR, reader: true });
  keepPaper(paper);
  await doctor.getByRole('button', { name: am('wizard.skip') }).click();
  await expect(doctor.getByRole('heading', { name: am('crew.title') })).toBeVisible();
  await look(doctor, 'am', 'crew-empty');

  const hana = await newPhone(browser, { reader: true });
  const code = await getCodeFor(doctor, 'am', 'ሐና');
  await joins(doctor, hana.page, 'am', { name: 'ሐና', code, pin: '4731', reader: true });

  for (const [phone, who] of [
    [hana, { name: 'ሐና', pin: '4731' }],
    [doctorsPhone, DOCTOR],
  ] as const) {
    await phone.page.goto('/');
    await phone.page.waitForFunction(() => navigator.serviceWorker.controller !== null, undefined, {
      timeout: 30_000,
    });
    await phone.context.setOffline(true);
    await opensEveryMorning(phone, 'am', who);
    await phone.context.setOffline(false);
  }

  await removesPerson(doctor, hana.page, 'am', 'ሐና');
  // A stranger tries: stranger.spec.ts, last, because it closes this network for a while.

  const newDoctor = await newPhone(browser);
  keepPaper(await doctorComesBack(newDoctor.page, 'am', { paper, pin: DOCTOR.pin }));
  await doctor.reload();
  await expect(doctor.getByRole('heading', { name: am('door.outTitle') })).toBeVisible();
});
