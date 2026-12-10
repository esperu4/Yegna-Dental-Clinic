/** Request/response shapes for accounts and devices (PRD §8 item 1, §9, §18). */
import { z } from 'zod';
import type { ROLES } from './enums.ts';
import { CALENDARS, LOCALES } from './enums.ts';
import { isUuidv7 } from './ids.ts';
import { DOCTOR_PIN_LENGTH, PIN_PATTERN, isTrivialPin } from './rules.ts';

export const pinSchema = z.string().regex(PIN_PATTERN, 'pin_format');

/** A PIN being set (setup, new staff, PIN reset): right format and not trivial. */
export const newPinSchema = pinSchema.refine((p) => !isTrivialPin(p), 'pin_trivial');

export const doctorPinSchema = newPinSchema.refine(
  (p) => p.length === DOCTOR_PIN_LENGTH,
  'pin_doctor_length',
);
export const uuidv7Schema = z.string().refine(isUuidv7, 'uuidv7');
const nameSchema = z.string().trim().min(1).max(80);
const deviceLabelSchema = z.string().trim().min(1).max(60);

export const setupRequest = z.object({
  code: z.string().min(1).max(200),
  userId: uuidv7Schema,
  name: nameSchema,
  pin: doctorPinSchema,
  deviceLabel: deviceLabelSchema,
  locale: z.enum(LOCALES).default('am'),
  calendar: z.enum(CALENDARS).default('ethiopian'),
});
export type SetupRequest = z.infer<typeof setupRequest>;

export const enrolRequest = z.object({
  name: nameSchema,
  pin: pinSchema,
  deviceLabel: deviceLabelSchema,
});
export type EnrolRequest = z.infer<typeof enrolRequest>;

/**
 * A new Staff account. Without a PIN the Doctor gets an invite link instead, and the Staff member
 * chooses their own PIN when they open it (POST /join).
 */
export const createUserRequest = z.object({
  id: uuidv7Schema,
  name: nameSchema,
  pin: newPinSchema.optional(),
});
export type CreateUserRequest = z.infer<typeof createUserRequest>;

export const updateUserRequest = z
  .object({
    name: nameSchema.optional(),
    pin: newPinSchema.optional(),
    disabled: z.boolean().optional(),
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

/** An invite token from a link (`#/join/<token>`): 32 random bytes, base64url. */
const inviteTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{32,64}$/);

/** Who an invite is for, before the PIN is chosen. */
export const joinInfoRequest = z.object({ token: inviteTokenSchema });
export type JoinInfoRequest = z.infer<typeof joinInfoRequest>;
export interface JoinInfo {
  name: string;
  role: (typeof ROLES)[number];
}

/**
 * Opening an invite: choose a PIN and sign this phone in. Six digits for everyone who joins this
 * way, since the sign-in screen lists names (privacy review 2026-12-10, ADR 0005).
 */
export const joinRequest = z.object({
  token: inviteTokenSchema,
  pin: doctorPinSchema,
  deviceLabel: deviceLabelSchema,
});
export type JoinRequest = z.infer<typeof joinRequest>;

/** A one-time invite link's token and when it stops working (ms). */
export interface Invite {
  token: string;
  expiresAt: number;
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
  /** An invite link that was already used, replaced by a newer one, or is past its 7 days. */
  | 'invite_invalid'
  /** App upload of an import: the uploader must have linked Telegram (the photo is kept there). */
  | 'telegram_not_linked'
  | 'too_large';
