/**
 * A stranger tries to get in (ADR 0014). Runs last (specs run in name order): five wrong codes close
 * the door for this network, and every test phone is on the same one.
 */
import { test } from '@playwright/test';
import { doctorPhone } from './helpers.ts';
import { getCodeFor, joins, newPhone, strangerTries } from './stories.ts';

test('five wrong codes, a used one among them, close the phone and tell the Doctor', async ({ browser }) => {
  const doctor = (await newPhone(browser)).page;
  await doctorPhone(doctor);
  await doctor.goto('/#/users');
  const code = await getCodeFor(doctor, 'en', 'Liya');
  const liya = await newPhone(browser);
  await joins(doctor, liya.page, 'en', { name: 'Liya', code, pin: '4731', reader: false });
  await strangerTries(doctor, (await newPhone(browser)).page, 'en', code);
});
