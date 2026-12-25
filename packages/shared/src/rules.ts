/** Account rules shared by the API and the PWA. No dependencies, so the PWA bundle stays small. */

export const PIN_PATTERN = /^\d{4,6}$/;

/**
 * The Doctor's PIN has 6 digits: the account has full rights, and the PIN also guards the paper code
 * (docs/adr/0005, 0014).
 */
export const DOCTOR_PIN_LENGTH = 6;

/** The crew choose 4 numbers: a PIN opens only the phone it was made on (ADR 0014). */
export const CREW_PIN_LENGTH = 4;

/** A join code: 6 numbers, for one person, once, within 10 minutes (ADR 0014). */
export const JOIN_CODE_PATTERN = /^\d{6}$/;
export const JOIN_CODE_TTL_MS = 10 * 60_000;

/** The kinds of phone a new phone can say it is; the Doctor's question names it. */
export const DEVICE_KINDS = ['Android', 'iPhone', 'iPad', 'Windows', 'Mac', 'Phone'] as const;
export type DeviceKind = (typeof DEVICE_KINDS)[number];

/** Letters and numbers nobody mixes up on paper: no 0 O 1 I L. */
export const RECOVERY_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const RECOVERY_CODE_LENGTH = 12;
export const RECOVERY_CODE_PATTERN = new RegExp(`^[${RECOVERY_ALPHABET}]{${RECOVERY_CODE_LENGTH}}$`);

/** What the Doctor types from the paper, without spaces or dashes, in capitals. */
export function normalizeRecoveryCode(typed: string): string {
  return typed.toUpperCase().replace(/[^0-9A-Z]/g, '');
}

/** `7K4M2XHP9RTC` ⇒ `7K4M 2XHP 9RTC`. */
export function formatRecoveryCode(code: string): string {
  return code.replace(/(.{4})(?=.)/g, '$1 ');
}

/**
 * PINs anyone would try first: one repeated digit, or a straight run up or down
 * (1234, 98765, 7890…). Refused when a PIN is chosen; still accepted at sign-in.
 */
export function isTrivialPin(pin: string): boolean {
  const d = [...pin].map(Number);
  const steps = new Set(d.slice(1).map((x, i) => (x - d[i]! + 10) % 10));
  return steps.size === 1 && [0, 1, 9].includes([...steps][0]!);
}

/** Names are matched trimmed, case-insensitive, with runs of spaces collapsed (Ge'ez has no case). */
export function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}
