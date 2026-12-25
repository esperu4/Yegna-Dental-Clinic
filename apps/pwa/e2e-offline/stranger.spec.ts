/** A stranger tries to get in (ADR 0014), in Amharic. Runs last, as in e2e/stranger.spec.ts. */
import { test } from '@playwright/test';
import { doctorPhone } from '../e2e/helpers.ts';
import { getCodeFor, joins, newPhone, strangerTries } from '../e2e/stories.ts';

test('five wrong codes close the phone and tell the Doctor, in Amharic', async ({ browser }) => {
  const doctor = (await newPhone(browser)).page;
  await doctorPhone(doctor, 'x', 'am');
  await doctor.goto('/#/users');
  const code = await getCodeFor(doctor, 'am', 'ሊያ');
  const liya = await newPhone(browser);
  await joins(doctor, liya.page, 'am', { name: 'ሊያ', code, pin: '4731', reader: false });
  await strangerTries(doctor, (await newPhone(browser)).page, 'am', code);
});
