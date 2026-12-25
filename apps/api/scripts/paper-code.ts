/**
 * `pnpm --filter @yegna/api paper-code --to <local|staging|production>`: a new paper code for a
 * Doctor who lost both the phone and the paper (ADR 0014, docs/runbooks/unlock-enrolment.md).
 *
 * Needs the clinic's Cloudflare login, so nobody outside can run it. It prints the code once; only
 * its hash goes to the database, and the older code stops working. It also lifts the paper code's
 * lockouts. Give the code to the Doctor in person or by a call, never in a message.
 */
import { parseArgs } from 'node:util';
import { newRecoveryCode } from '../src/lib/joining.ts';
import { hashPin } from '../src/lib/crypto.ts';
import { formatRecoveryCode } from '../../../packages/shared/src/rules.ts';
import { uuidv7 } from '../../../packages/shared/src/ids.ts';
import { TARGETS, type Target, query, wrangler } from './d1.ts';

const { values } = parseArgs({ options: { to: { type: 'string' } } });
const target = values.to as Target;
if (!TARGETS.includes(target)) throw new Error('usage: pnpm paper-code --to <local|staging|production>');

const doctors = query<{ id: string }>(
  target,
  "SELECT id FROM users WHERE role = 'doctor' AND disabled_at IS NULL AND deleted_at IS NULL",
);
if (doctors.length !== 1) throw new Error(`expected one Doctor, found ${doctors.length}`);
const code = newRecoveryCode();
const { hash, salt } = await hashPin(code);
wrangler(target, [
  '--yes',
  '--command',
  `INSERT OR REPLACE INTO recovery_codes (user_id, code_hash, code_salt, created_at) VALUES ('${doctors[0]!.id}', '${hash}', '${salt}', ${Date.now()}); INSERT INTO audit_log (id, entity, entity_id, action, at) VALUES ('${uuidv7()}', 'users', '${doctors[0]!.id}', 'paper_code_by_hand', ${Date.now()}); DELETE FROM auth_attempts WHERE key >= 'door:recover' AND key < 'door:recover;'`,
]);
console.log(`New paper code (${target}), shown once:\n\n  ${formatRecoveryCode(code)}\n`);
console.log('On the new phone: "I am the Doctor, I have a paper code".');
