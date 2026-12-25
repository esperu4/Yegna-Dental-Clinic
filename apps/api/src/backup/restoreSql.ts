/**
 * Turns a backup into SQL that replaces a database's contents (PRD §17 restore), after checking it
 * against the schema the target runs: every table in the backup must exist there, with no column
 * the target does not know. Pure, so it is tested against a real local D1 and used by
 * `scripts/restore.ts`.
 */
import type { BackupData } from './format.ts';

export interface TargetSchema {
  /** Table name → its columns, as in the target database (`PRAGMA table_info`). */
  [table: string]: string[];
}

/** Children before parents, so deletes respect foreign keys (inserts go the other way). */
const DELETE_FIRST = [
  'audit_log',
  'import_rows',
  'patient_requests',
  'notification_log',
  'bookings',
  'imports',
  'devices',
  'telegram_link_codes',
  'joins',
  'recovery_codes',
  'sync_ops',
];
const INSERT_FIRST = [
  'sync_seq',
  'users',
  'settings',
  'procedures',
  'patients',
  'devices',
  'bookings',
  'imports',
  'import_rows',
  'patient_requests',
];

/** Tables of older backups that no longer exist, and what replaced them: neither stops a restore. */
const RETIRED = new Set(['invites']);
const NEWER = new Set(['joins', 'recovery_codes']);

export interface Validation {
  ok: boolean;
  problems: string[];
  counts: Record<string, number>;
}

export function validateBackup(data: BackupData, schema: TargetSchema): Validation {
  const problems: string[] = [];
  const counts: Record<string, number> = {};
  for (const [table, rows] of Object.entries(data.tables)) {
    if (RETIRED.has(table) && !schema[table]) continue;
    counts[table] = rows.length;
    const columns = schema[table];
    if (!columns) {
      problems.push(`table ${table} is not in the target database`);
      continue;
    }
    const known = new Set(columns);
    const unknown = new Set<string>();
    for (const row of rows) for (const c of Object.keys(row)) if (!known.has(c)) unknown.add(c);
    if (unknown.size) problems.push(`table ${table}: unknown columns ${[...unknown].join(', ')}`);
  }
  for (const table of Object.keys(schema)) {
    if (!(table in data.tables) && !NEWER.has(table))
      problems.push(`table ${table} is missing from the backup`);
  }
  return { ok: problems.length === 0, problems, counts };
}

const order = (tables: string[], first: string[]) =>
  [...tables].sort((a, b) => {
    const ia = first.indexOf(a);
    const ib = first.indexOf(b);
    return (ia === -1 ? first.length : ia) - (ib === -1 ? first.length : ib) || a.localeCompare(b);
  });

function literal(value: unknown): string {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('non-finite number in backup');
    return String(value);
  }
  if (typeof value === 'boolean') return value ? '1' : '0';
  return `'${String(value).replaceAll("'", "''")}'`;
}

const ident = (name: string) => {
  if (!/^[a-z_][a-z0-9_]*$/i.test(name)) throw new Error(`bad identifier ${name}`);
  return `"${name}"`;
};

/**
 * Statements that empty every backed-up table and load the backup's rows (one INSERT per row).
 * Run them in one transaction (`wrangler d1 execute --file` does).
 */
export function restoreStatements(data: BackupData): string[] {
  const tables = Object.keys(data.tables).filter((t) => !RETIRED.has(t));
  const statements = ['PRAGMA defer_foreign_keys = ON'];
  // Reverse insert order empties children first; tables not listed come last.
  const deletes = [...new Set([...order(tables, DELETE_FIRST)])];
  // Rows that point at `users` go even when an older backup does not know their table.
  for (const t of NEWER) if (!tables.includes(t)) statements.push(`DELETE FROM ${ident(t)}`);
  for (const t of deletes) statements.push(`DELETE FROM ${ident(t)}`);
  for (const t of order(tables, INSERT_FIRST)) {
    for (const row of data.tables[t]!) {
      const columns = Object.keys(row);
      if (columns.length === 0) continue;
      statements.push(
        `INSERT INTO ${ident(t)} (${columns.map(ident).join(', ')}) VALUES (${columns.map((c) => literal(row[c])).join(', ')})`,
      );
    }
  }
  return statements;
}

export interface ChatLink {
  id: string;
  telegram_chat_id: string;
}
export interface PatientChat extends ChatLink {
  telegram_linked_at: number | null;
  telegram_locale: string | null;
}

/** What the target database knew before it was replaced, to keep after the restore. */
export interface Keep {
  /** Devices revoked in the target (a lost phone must stay locked out). */
  revokedDevices: { id: string; revokedAt: number }[];
  /** Patients deleted in the target: erased again (ADR 0007). */
  erasedPatients: string[];
  /** People removed in the target: they stay out, whatever the backup says. */
  removedUsers: { id: string; disabledAt: number }[];
  /**
   * Who is linked to which Telegram chat in the target. A chat unlinked since the backup (a lost
   * phone, a patient who left the bot) must not get names again: null only for a new database.
   */
  chats: { users: ChatLink[]; patients: PatientChat[] } | null;
  /**
   * The paper codes in the target. The paper at home is newer than the backup, and a code already
   * used must not come back to life: null only for a target that never had anyone (a new database).
   */
  recoveryCodes: Record<string, unknown>[] | null;
}

const list = (ids: string[]) => ids.map(literal).join(', ');

/**
 * Runs after the inserts, in the same file (privacy review M6):
 * - revocations and erasures made after the backup are applied again, so a restore never gives a
 *   lost phone its access back or brings an erased patient's details back;
 * - the Doctor's newest paper code keeps working (it is how the Doctor gets back in);
 * - unless `keepDevices`, every phone is signed out. Phones then wipe their working copy and join
 *   again, so none keeps rows newer than the restored ones (the sync cursors would otherwise skip them).
 */
export function afterRestoreStatements(keep: Keep, now: number, keepDevices = false): string[] {
  const out: string[] = [];
  for (const d of keep.revokedDevices) {
    out.push(`UPDATE "devices" SET "revoked_at" = ${literal(d.revokedAt)} WHERE "id" = ${literal(d.id)}`);
  }
  // Codes on their way in belong to the moment of the backup.
  out.push('DELETE FROM "joins"');
  if (keep.chats) {
    // All off first: a chat may have moved from one person to another.
    out.push(
      'UPDATE "users" SET "telegram_chat_id" = NULL',
      'UPDATE "patients" SET "telegram_chat_id" = NULL, "telegram_linked_at" = NULL, "telegram_locale" = NULL',
    );
    for (const u of keep.chats.users)
      out.push(
        `UPDATE "users" SET "telegram_chat_id" = ${literal(u.telegram_chat_id)} WHERE "id" = ${literal(u.id)}`,
      );
    for (const p of keep.chats.patients)
      out.push(
        `UPDATE "patients" SET "telegram_chat_id" = ${literal(p.telegram_chat_id)}, "telegram_linked_at" = ${literal(p.telegram_linked_at)}, "telegram_locale" = ${literal(p.telegram_locale)} WHERE "id" = ${literal(p.id)}`,
      );
  }
  for (const u of keep.removedUsers) {
    out.push(
      `UPDATE "users" SET "disabled_at" = ${literal(u.disabledAt)}, "telegram_chat_id" = NULL WHERE "id" = ${literal(u.id)}`,
      `UPDATE "devices" SET "revoked_at" = ${literal(u.disabledAt)} WHERE "user_id" = ${literal(u.id)} AND "revoked_at" IS NULL`,
    );
  }
  if (keep.recoveryCodes) out.push('DELETE FROM "recovery_codes"');
  for (const row of keep.recoveryCodes ?? []) {
    const columns = Object.keys(row);
    out.push(
      `INSERT OR REPLACE INTO "recovery_codes" (${columns.map(ident).join(', ')}) SELECT ${columns.map((c) => literal(row[c])).join(', ')} WHERE EXISTS (SELECT 1 FROM "users" WHERE "id" = ${literal(row.user_id)})`,
    );
  }
  if (!keepDevices) out.push(`UPDATE "devices" SET "revoked_at" = ${now} WHERE "revoked_at" IS NULL`);
  for (let i = 0; i < keep.erasedPatients.length; i += 50) {
    const ids = list(keep.erasedPatients.slice(i, i + 50));
    out.push(
      `UPDATE "patients" SET "name" = '', "phone_e164" = '', "note" = NULL, "telegram_chat_id" = NULL, "telegram_linked_at" = NULL, "telegram_locale" = NULL, "deleted_at" = coalesce("deleted_at", ${now}) WHERE "id" IN (${ids})`,
      `UPDATE "bookings" SET "note" = NULL, "cancel_reason" = NULL WHERE "patient_id" IN (${ids})`,
      `UPDATE "audit_log" SET "diff" = NULL WHERE "entity" = 'patients' AND "entity_id" IN (${ids})`,
      `UPDATE "audit_log" SET "diff" = json_remove("diff", '$.note', '$.cancelReason', '$.fields.note', '$.fields.cancelReason') WHERE "entity" = 'bookings' AND "diff" IS NOT NULL AND ("entity_id" IN (SELECT "id" FROM "bookings" WHERE "patient_id" IN (${ids})) OR json_extract("diff", '$.fields.patientId') IN (${ids}))`,
      `DELETE FROM "notification_log" WHERE "kind" IN ('patient_confirm', 'patient_reminder', 'patient_cancel') AND substr("booking_id", 1, 36) IN (SELECT "id" FROM "bookings" WHERE "patient_id" IN (${ids}))`,
      `UPDATE "patient_requests" SET "status" = 'handled' WHERE "status" = 'open' AND "patient_id" IN (${ids})`,
    );
  }
  return out;
}
