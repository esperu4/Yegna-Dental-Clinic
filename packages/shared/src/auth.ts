/** Request/response shapes for accounts and devices (PRD §8 item 1, §9, §18). */
import { z } from 'zod';
import type { ROLES } from './enums.ts';
import { CALENDARS, LOCALES } from './enums.ts';
import { isUuidv7 } from './ids.ts';
import {
  CREW_PIN_LENGTH,
  DEVICE_KINDS,
  DOCTOR_PIN_LENGTH,
  type DeviceKind,
  JOIN_CODE_PATTERN,
  PIN_PATTERN,
  RECOVERY_CODE_PATTERN,
  isTrivialPin,
  normalizeRecoveryCode,
} from './rules.ts';

export const pinSchema = z.string().regex(PIN_PATTERN, 'pin_format');

/** A PIN being set (setup, joining, a PIN change): right format and not trivial. */
export const newPinSchema = pinSchema.refine((p) => !isTrivialPin(p), 'pin_trivial');

export const doctorPinSchema = newPinSchema.refine(
  (p) => p.length === DOCTOR_PIN_LENGTH,
  'pin_doctor_length',
);
export const uuidv7Schema = z.string().refine(isUuidv7, 'uuidv7');
const nameSchema = z.string().trim().min(1).max(80);
const deviceLabelSchema = z.string().trim().min(1).max(60);

/**
 * 32 random bytes the phone makes for itself. Its device token is derived from it on the server, so
 * a phone that lost an answer to a weak connection asks again and gets the same one (ADR 0014).
 */
const deviceSecretSchema = z.string().regex(/^[0-9a-f]{64}$/);

export const setupRequest = z.object({
  code: z.string().min(1).max(200),
  secret: deviceSecretSchema,
  userId: uuidv7Schema,
  name: nameSchema,
  pin: doctorPinSchema,
  deviceLabel: deviceLabelSchema,
  locale: z.enum(LOCALES).default('am'),
  calendar: z.enum(CALENDARS).default('ethiopian'),
});
export type SetupRequest = z.infer<typeof setupRequest>;

/** A new Staff account: a name only. They choose their own PIN when they join (ADR 0014). */
export const createUserRequest = z.object({ id: uuidv7Schema, name: nameSchema });
export type CreateUserRequest = z.infer<typeof createUserRequest>;

export const updateUserRequest = z
  .object({
    name: nameSchema.optional(),
    /** Removes the person from the clinic. There is no way back in but being added again. */
    disabled: z.literal(true).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'empty');
export type UpdateUserRequest = z.infer<typeof updateUserRequest>;

/** Changing one's own PIN: the current PIN is required (privacy review 2026-11-16). */
export const changePinRequest = z.object({ currentPin: pinSchema, pin: newPinSchema });
export type ChangePinRequest = z.infer<typeof changePinRequest>;

export const updateMeRequest = z
  .object({ locale: z.enum(LOCALES).optional(), calendar: z.enum(CALENDARS).optional() })
  .refine((v) => Object.keys(v).length > 0, 'empty');
export type UpdateMeRequest = z.infer<typeof updateMeRequest>;

const joinCodeSchema = z.string().regex(JOIN_CODE_PATTERN);
const recoveryCodeSchema = z
  .string()
  .max(40)
  .transform(normalizeRecoveryCode)
  .pipe(z.string().regex(RECOVERY_CODE_PATTERN));
const crewPinSchema = newPinSchema.refine((p) => p.length === CREW_PIN_LENGTH, 'pin_crew_length');

/** A new phone types (or scans) the Doctor's 6 numbers. */
export const joinCodeRequest = z.object({
  code: joinCodeSchema,
  secret: deviceSecretSchema,
  /** A random id the phone keeps, to count its wrong codes wherever it connects from. */
  phoneId: z.string().regex(/^[0-9a-f]{32}$/),
  device: z.enum(DEVICE_KINDS),
});
export type JoinCodeRequest = z.infer<typeof joinCodeRequest>;

/** Has the Doctor answered? The secret is in the body, never in an address. */
export const joinStatusRequest = z.object({ secret: deviceSecretSchema });
export type JoinStatus = { state: 'waiting' } | { state: 'approved'; name: string } | { state: 'ended' };

/** After the Doctor's yes: choose a PIN, and this phone is in. */
export const joinFinishRequest = z.object({ secret: deviceSecretSchema, pin: crewPinSchema });
export type JoinFinishRequest = z.infer<typeof joinFinishRequest>;

/** The Doctor's answer to "Is this Hana?". */
export const joinAnswerRequest = z.object({ yes: z.boolean() });

/** The Doctor's paper code, before the new PIN is chosen. */
export const recoverCheckRequest = z.object({ code: recoveryCodeSchema });
/** The paper code, used up: a new PIN on a new phone. */
export const recoverRequest = z.object({
  code: recoveryCodeSchema,
  secret: deviceSecretSchema,
  pin: doctorPinSchema,
  device: z.enum(DEVICE_KINDS),
});
export type RecoverRequest = z.infer<typeof recoverRequest>;

/** Making a new paper code needs the Doctor's PIN: an unlocked phone left on a desk is not enough. */
export const paperCodeRequest = z.object({ pin: pinSchema });

/** A code just made for a person. */
export interface JoinCode {
  id: string;
  code: string;
  expiresAt: number;
}

/** What the Doctor's app must ask or tell (GET /admin/door). */
export interface Door {
  /** Codes not used yet, by id. */
  open: string[];
  /** Phones whose code was right, waiting for the Doctor's yes. */
  waiting: { id: string; userId: string; name: string; device: DeviceKind; usedAt: number }[];
  /**
   * The last time (within a week) wrong codes closed a phone out, or ten from many places
   * cancelled the open codes.
   */
  stranger: { at: number; kind: 'phone' | 'cancelled' } | null;
  /** False until the Doctor wrote a paper code down. */
  paperCode: boolean;
}

/** English text the Doctor typed, to be shown in Amharic too (procedure and holiday names). */
export const translateRequest = z.object({ text: z.string().trim().min(1).max(120) });
export type TranslateRequest = z.infer<typeof translateRequest>;

export interface SessionUser {
  id: string;
  name: string;
  role: (typeof ROLES)[number];
  locale: (typeof LOCALES)[number];
  calendar: (typeof CALENDARS)[number];
}

export interface EnrolResponse {
  token: string;
  deviceId: string;
  user: SessionUser;
}

export interface DeviceInfo {
  id: string;
  userId: string;
  userName: string;
  label: string;
  createdAt: number;
  lastSeenAt: number | null;
  revokedAt: number | null;
}

/** Error codes returned as `{ error }`. The PWA maps each to a translated message. */
export type ApiErrorCode =
  | 'bad_request'
  | 'unauthorized'
  | 'revoked'
  | 'forbidden'
  | 'not_found'
  | 'invalid_credentials'
  | 'locked'
  | 'setup_disabled'
  | 'already_set_up'
  | 'name_taken'
  | 'cannot_change_self'
  | 'conflict'
  | 'not_configured'
  /** A join code or paper code that is wrong, used, expired or cancelled: never says which. */
  | 'code_invalid'
  /** The request to join is over: the Doctor said no, it expired, or a newer code replaced it. */
  | 'join_ended'
  /** The app asked for an address this server does not have: it is an old copy. */
  | 'update_required'
  /** App upload of an import: the uploader must have linked Telegram (the photo is kept there). */
  | 'telegram_not_linked'
  | 'too_large';
