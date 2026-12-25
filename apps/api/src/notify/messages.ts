/**
 * Team bot messages (PRD §13), in the recipient's language and calendar (PRD §3, §6). Patient
 * names appear only in the messages themselves, never in logs; phones and notes are never sent.
 * Amharic wording awaits a native speaker's review, like the PWA's.
 */
import {
  formatEthiopianDate,
  formatEtTime,
  formatIsoDate,
  formatLocalTime,
  parseIsoDate,
  toEthiopian,
  utcToLocal,
} from '@yegna/time';
import type { MessageButton, OutgoingMessage } from './notifier.ts';

export interface Recipient {
  /** The team member, when known (to pick a booking's creator). */
  userId?: string;
  chatId: string;
  role: 'doctor' | 'staff';
  locale: 'am' | 'en';
  calendar: 'ethiopian' | 'gregorian';
}

/** A booking as a message line needs it. */
export interface BookingLine {
  id: string;
  /** Approve buttons carry it: a booking changed since the message is not approved from it. */
  version: number;
  patientName: string;
  startAt: number;
  procedureCode: string | null;
}

/** Lines listed in one message (keeps it well under Telegram's 4,096 characters). */
export const MAX_LINES = 20;
/** At most this many bookings get their own Approve button in a digest. */
export const DIGEST_BUTTONS = 8;

/** Callback data of an Approve button: the booking and the version that was shown. */
export const approveData = (b: Pick<BookingLine, 'id' | 'version'>) => `approve:${b.id}:${b.version}`;
/** Callback data of "Approve listed": the digest, so only what it listed is approved. */
export const approveAllData = (digestKey: string) => `all:${digestKey}`;

const dateOf = (r: Recipient, localDate: string) =>
  r.calendar === 'ethiopian'
    ? formatEthiopianDate(toEthiopian(parseIsoDate(localDate)), r.locale)
    : formatIsoDate(parseIsoDate(localDate));

const timeOf = (r: Recipient, minutes: number) =>
  r.calendar === 'ethiopian' ? formatEtTime(minutes, r.locale) : formatLocalTime(minutes);

/** "<date> 3:00 morning · Abebe (CU)" */
function line(r: Recipient, b: BookingLine, withDate: boolean): string {
  const { date, minutes } = utcToLocal(b.startAt);
  const when = withDate ? `${dateOf(r, date)} ${timeOf(r, minutes)}` : timeOf(r, minutes);
  return `${when} · ${b.patientName}${b.procedureCode ? ` (${b.procedureCode})` : ''}`;
}

/** At most `n` characters, never splitting an emoji (a cut surrogate pair makes Telegram refuse). */
const cut = (s: string, n: number) => Array.from(s).slice(0, n).join('');

const say = (r: Recipient, am: string, en: string) => (r.locale === 'am' ? am : en);

/** Bullet lines, at most `MAX_LINES`, then "…and N more". */
function bullets(r: Recipient, items: string[]): string[] {
  const shown = items.slice(0, MAX_LINES).map((t) => `• ${t}`);
  const more = items.length - shown.length;
  return more > 0 ? [...shown, say(r, `…እና ሌሎች ${more}`, `…and ${more} more`)] : shown;
}

const openApp = (r: Recipient, url: string, am: string, en: string): MessageButton => ({
  text: say(r, am, en),
  url,
});

/**
 * The approval digest (Doctor). `pending` is everything waiting; the first `MAX_LINES` are listed,
 * and "Approve listed" (keyed by `digestKey`) approves only those, and only if unchanged since.
 */
export function approvalDigest(r: Recipient, pending: BookingLine[], digestKey: string): OutgoingMessage {
  const n = pending.length;
  const listed = Math.min(n, MAX_LINES);
  return {
    text: [
      say(r, `${n} ቀጠሮዎች ማጽደቅ ይጠብቃሉ:`, `${n} bookings waiting for approval:`),
      ...bullets(
        r,
        pending.map((b) => line(r, b, true)),
      ),
    ].join('\n'),
    buttons: [
      [
        {
          text: say(r, `የተዘረዘሩትን አጽድቅ (${listed})`, `Approve listed (${listed})`),
          data: approveAllData(digestKey),
        },
      ],
      ...pending
        .slice(0, DIGEST_BUTTONS)
        .map((b) => [{ text: cut(`✓ ${line(r, b, true)}`, 60), data: approveData(b) }]),
    ],
  };
}

export function unapprovedAlert(r: Recipient, b: BookingLine): OutgoingMessage {
  return {
    text: say(
      r,
      `⏳ ገና ያልጸደቀ ቀጠሮ (ከ24 ሰዓት በታች): ${line(r, b, true)}`,
      `⏳ Not approved yet, less than 24 h away: ${line(r, b, true)}`,
    ),
    ...(r.role === 'doctor'
      ? { buttons: [[{ text: say(r, 'አጽድቅ', 'Approve'), data: approveData(b) }]] }
      : {}),
  };
}

/** A booking lost a clash (PRD §7.5, §13): to its creator and the Doctor. */
export function clashAlert(r: Recipient, b: BookingLine, pwaUrl: string): OutgoingMessage {
  return {
    text: say(
      r,
      `⚠️ ግጭት፦ ${line(r, b, true)} — ሌላ ቀጠሮ ይህን ሰዓት ቀድሞ ይዟል። ወደ ክፍት ጊዜ ይቀይሩት።`,
      `⚠️ Clash: ${line(r, b, true)} — another booking took this time first. Move it to a free time.`,
    ),
    buttons: [[openApp(r, pwaUrl, 'መተግበሪያውን ክፈት', 'Open the app')]],
  };
}

/** A patient tapped "Need to reschedule" or "Cancel" in the patient bot (PRD §13, §14): call them. */
export function patientRequestAlert(
  r: Recipient,
  b: BookingLine,
  kind: 'reschedule' | 'cancel',
  pwaUrl: string,
): OutgoingMessage {
  return {
    text:
      kind === 'reschedule'
        ? say(
            r,
            `🔁 ታካሚው ቀኑን መቀየር ይፈልጋል፦ ${line(r, b, true)} — እባክዎ ይደውሉለት።`,
            `🔁 Patient asks to reschedule: ${line(r, b, true)} — please call them.`,
          )
        : say(
            r,
            `❌ ታካሚው መሰረዝ ይፈልጋል፦ ${line(r, b, true)} — እባክዎ ይደውሉለት።`,
            `❌ Patient asks to cancel: ${line(r, b, true)} — please call them.`,
          ),
    buttons: [[openApp(r, `${pwaUrl}/#/calls`, 'የስልክ ዝርዝር ክፈት', 'Open call list')]],
  };
}

/** The nightly backup failed (PRD §17): to the Doctor, once a day; it is retried each hour. */
export function backupFailed(r: Recipient): OutgoingMessage {
  return {
    text: say(
      r,
      '⚠️ የዛሬው ምትኬ (backup) ወደ Google Drive አልተላከም። በየሰዓቱ እንደገና ይሞከራል። ካልተሳካ የቴክኒክ ባለሙያውን ያነጋግሩ።',
      '⚠️ Tonight’s backup to Google Drive failed. It is retried every hour. If this keeps happening, contact your technical person.',
    ),
  };
}

const USAGE_NAMES = {
  workerRequests: { am: 'የመተግበሪያው ጥያቄዎች (requests)', en: 'app requests' },
  d1RowsRead: { am: 'የተነበቡ የመረጃ ቋት ረድፎች', en: 'database rows read' },
  d1RowsWritten: { am: 'የተጻፉ የመረጃ ቋት ረድፎች', en: 'database rows written' },
  d1StorageBytes: { am: 'የመረጃ ቋቱ መጠን', en: 'database size' },
} as const;

/**
 * Free-tier usage is high (PRD §19): to the Doctor, once per metric and level a day. Numbers only.
 * Daily limits reset at 00:00 UTC (03:00 in Addis Ababa); the database size does not reset.
 */
export function usageAlert(
  r: Recipient,
  metric: keyof typeof USAGE_NAMES,
  percent: number,
  limit: number,
): OutgoingMessage {
  const name = USAGE_NAMES[metric][r.locale];
  const shown =
    metric === 'd1StorageBytes'
      ? `${Math.round(limit / (1024 * 1024))} MB`
      : new Intl.NumberFormat('en-US').format(limit);
  const daily = metric !== 'd1StorageBytes';
  return {
    text: daily
      ? say(
          r,
          `⚠️ የነጻው አገልግሎት ገደብ፦ ዛሬ ${name} ${percent}% ደርሷል (ገደቡ ${shown} በቀን)። 100% ከደረሰ መተግበሪያው እስከ ሌሊቱ 9:00 (03:00) ድረስ መረጃ መቀበል ያቆማል። የቴክኒክ ባለሙያውን ያሳውቁ።`,
          `⚠️ Free plan limit: today's ${name} reached ${percent}% (limit ${shown} a day). At 100% the app stops saving until 03:00. Tell your technical person.`,
        )
      : say(
          r,
          `⚠️ የነጻው አገልግሎት ገደብ፦ ${name} ${percent}% ደርሷል (ገደቡ ${shown})። የቴክኒክ ባለሙያውን ያሳውቁ።`,
          `⚠️ Free plan limit: the ${name} reached ${percent}% (limit ${shown}). Tell your technical person.`,
        ),
  };
}

/** Caption of the weekly CSV files (Sunday, PRD §17.3). */
export function weeklyCsvCaption(r: Recipient, localDate: string): string {
  return say(
    r,
    `📊 ሳምንታዊ ዝርዝር (${dateOf(r, localDate)}): ታካሚዎች እና የ8 ሳምንት ቀጠሮዎች ወደኋላና ወደፊት።`,
    `📊 Weekly export (${dateOf(r, localDate)}): patients, and bookings 8 weeks back and ahead.`,
  );
}

export function tomorrowSummary(
  r: Recipient,
  localDate: string,
  bookings: BookingLine[],
  pwaUrl: string,
): OutgoingMessage {
  const head =
    bookings.length === 0
      ? say(r, `ነገ (${dateOf(r, localDate)}) ቀጠሮ የለም።`, `Tomorrow (${dateOf(r, localDate)}): no bookings.`)
      : say(
          r,
          `ነገ (${dateOf(r, localDate)}): ${bookings.length} ቀጠሮዎች፤ የመጀመሪያው ${line(r, bookings[0]!, false)}`,
          `Tomorrow (${dateOf(r, localDate)}): ${bookings.length} bookings; first ${line(r, bookings[0]!, false)}`,
        );
  return {
    text: [
      head,
      ...bullets(
        r,
        bookings.map((b) => line(r, b, false)),
      ),
    ].join('\n'),
    buttons: [[openApp(r, pwaUrl, 'ቀኑን ክፈት', 'Open day')]],
  };
}

export function callListMessage(
  r: Recipient,
  items: {
    booking: BookingLine;
    noTelegram: boolean;
    unapproved: boolean;
    reschedule?: boolean;
    cancel?: boolean;
  }[],
  pwaUrl: string,
): OutgoingMessage {
  const lines = items.map(
    ({ booking, noTelegram, unapproved, reschedule, cancel }) =>
      `${noTelegram ? '📵 ' : ''}${unapproved ? '⏳ ' : ''}${reschedule ? '🔁 ' : ''}${cancel ? '❌ ' : ''}${line(r, booking, true)}`,
  );
  return {
    text: [
      say(r, `📞 የስልክ ዝርዝር: ${items.length}`, `📞 Call list: ${items.length}`),
      ...bullets(r, lines),
    ].join('\n'),
    buttons: [[openApp(r, `${pwaUrl}/#/calls`, 'የስልክ ዝርዝር ክፈት', 'Open call list')]],
  };
}

export function movableHolidayReminder(r: Recipient, pwaUrl: string): OutgoingMessage {
  return {
    text: say(
      r,
      'ተንቀሳቃሽ በዓላትን (ፋሲካ፣ ስቅለት፣ ዒድ አል-ፈጥር፣ ዒድ አል-አድሐ፣ መውሊድ) ለዚህ ዓመት ያስገቡ።',
      "Add this year's movable holidays (Fasika, Siklet, Eid al-Fitr, Eid al-Adha, Mawlid).",
    ),
    buttons: [[openApp(r, `${pwaUrl}/#/holidays`, 'በዓላት', 'Holidays')]],
  };
}

/** Imports (PRD §12, §13 "Import read / failed"). Counts only: the rows are reviewed in the app. */
export const importReading = (r: Recipient) => say(r, 'ደርሷል፤ እያነበብኩ ነው…', 'Got it, reading…');
export const importSendAsPhoto = (r: Recipient) =>
  say(
    r,
    'ይህን ፋይል ማንበብ አልችልም። እባክዎ እንደ ፎቶ ይላኩት (JPEG/PNG፣ ከ5 ሜባ በታች)።',
    'I can’t read this file. Please send it as a photo (JPEG/PNG, under 5 MB).',
  );
export const importLimit = (r: Recipient) =>
  say(
    r,
    'ለዛሬ የሚፈቀደው የወረቀት ብዛት ደርሷል። ነገ እንደገና ይሞክሩ ወይም መግቢያዎቹን በመተግበሪያው ያስገቡ።',
    'Today’s limit of sheets is reached. Try again tomorrow, or enter the rows in the app.',
  );

export function importRead(r: Recipient, read: number, unreadable: number, url: string): OutgoingMessage {
  const counts =
    unreadable === 0
      ? say(r, `${read} መግቢያዎች ተነበዋል።`, `${read} entries read.`)
      : say(
          r,
          `${read} መግቢያዎች ተነበዋል፤ ${unreadable} አልተነበቡም።`,
          `${read} entries read, ${unreadable} unreadable.`,
        );
  return { text: counts, buttons: [[openApp(r, url, 'በመተግበሪያው ይፈትሹ', 'Review in app')]] };
}

export function importFailed(r: Recipient, url: string): OutgoingMessage {
  return {
    text: say(
      r,
      'ይህን ወረቀት ማንበብ አልተቻለም። መግቢያዎቹን በመተግበሪያው ያስገቡ።',
      'Couldn’t read this sheet. Enter the rows in the app.',
    ),
    buttons: [[openApp(r, url, 'መተግበሪያውን ክፈት', 'Open the app')]],
  };
}

/**
 * PRD §12 step 7 (Doctor): rows skipped as duplicates, each with the booking already in the app,
 * e.g. "Abebe K. Thu 4:00 ET: already booked at 4:00 ET by Hana".
 */
export function skippedDuplicates(
  r: Recipient,
  items: { name: string; startAt: number; existingAt: number; existingBy: string | null }[],
): string {
  const lines = items.map((i) => {
    const when = `${dateOf(r, utcToLocal(i.startAt).date)} ${timeOf(r, utcToLocal(i.startAt).minutes)}`;
    const existing = timeOf(r, utcToLocal(i.existingAt).minutes);
    const by = i.existingBy ? say(r, ` (${i.existingBy})`, ` by ${i.existingBy}`) : '';
    return `${i.name} ${when}: ${say(r, `አስቀድሞ በ${existing} ተይዟል${by}`, `already booked at ${existing}${by}`)}`;
  });
  return [say(r, 'ከወረቀቱ የተዘለሉ (ተደጋጋሚ)፦', 'Skipped from the sheet (duplicates):'), ...bullets(r, lines)].join(
    '\n',
  );
}

/** `/today` or `/tomorrow` (PRD §13): a read-only text schedule. */
export function daySchedule(
  r: Recipient,
  which: 'today' | 'tomorrow',
  localDate: string,
  bookings: BookingLine[],
): string {
  const title =
    which === 'today'
      ? say(r, `ዛሬ (${dateOf(r, localDate)})`, `Today (${dateOf(r, localDate)})`)
      : say(r, `ነገ (${dateOf(r, localDate)})`, `Tomorrow (${dateOf(r, localDate)})`);
  if (bookings.length === 0) return `${title}: ${say(r, 'ቀጠሮ የለም።', 'no bookings.')}`;
  return [
    `${title}: ${bookings.length}`,
    ...bullets(
      r,
      bookings.map((b) => line(r, b, false)),
    ),
  ].join('\n');
}

/** Replies of the team bot. Before linking, the chat's language is unknown: both languages. */
export const botText = {
  linked: (r: Recipient, name: string) =>
    say(r, `✓ ${name}፣ ቴሌግራም ከየኛ ጋር ተገናኝቷል።`, `✓ ${name}, Telegram is now linked to Yegna.`),
  linkFailed:
    'ይህ የማገናኛ ኮድ ጊዜው አልፎበታል ወይም ጥቅም ላይ ውሏል። በመተግበሪያው ማስተካከያ አዲስ ይፍጠሩ።\n' +
    'This link code has expired or was already used. Create a new one in the app’s Settings.',
  notLinked: 'ይህ ቦት ለየኛ የጥርስ ክሊኒክ ሠራተኞች ብቻ ነው።\nThis bot is only for the Yegna Dental Clinic team.',
  help: (r: Recipient) => say(r, 'ትዕዛዞች: /today (ዛሬ) · /tomorrow (ነገ)', 'Commands: /today · /tomorrow'),
  /** "3 approved", plus how many were skipped because they changed (names are not repeated). */
  approved: (r: Recipient, done: number, skipped: number) =>
    skipped === 0
      ? say(r, `✓ ${done} ጸድቋል`, `✓ ${done} approved`)
      : say(
          r,
          `✓ ${done} ጸድቋል፤ ${skipped} ተቀይረዋል፦ መተግበሪያውን ይክፈቱ`,
          `✓ ${done} approved; ${skipped} changed since: open the app`,
        ),
  approvedMore: (r: Recipient, done: number) =>
    say(r, `✓ ${done} ጸድቋል፤ ለቀሪዎቹ እንደገና ይንኩ`, `✓ ${done} approved; tap again for the rest`),
  /** For anyone the bot does not serve: the same generic text, confirming nothing. */
  refused: 'ይህን ማድረግ አይቻልም።\nThis can’t be done.',
};

/** A sign-in event the Doctor should know about (privacy review 2026-12-10, ADR 0005). */
export interface SecurityEvent {
  /** Clinic local date (YYYY-MM-DD) and minutes since midnight of the event. */
  date: string;
  minutes: number;
}

/** A right code was just used: the Doctor's yes is asked in the app, never here (ADR 0014). */
export function joinAskAlert(
  r: Recipient,
  e: SecurityEvent & { name: string },
  pwaUrl: string,
): OutgoingMessage {
  return {
    text: say(
      r,
      `👋 ይህ ${cut(e.name, 40)} ነው? የ${cut(e.name, 40)} ኮድ አሁን በአንድ ስልክ ላይ ጥቅም ላይ ውሏል። እርስዎ በመተግበሪያው ውስጥ እስኪፈቅዱ ማንም አይገባም።`,
      `👋 Is this ${cut(e.name, 40)}? ${cut(e.name, 40)}’s code was just used on a phone. Nobody is in until you say yes in the app.`,
    ),
    buttons: [[openApp(r, `${pwaUrl}/#/users`, 'መተግበሪያውን ክፈት', 'Open the app')]],
  };
}

/** The paper code was used: the Doctor's other phones are out. */
export function paperCodeAlert(r: Recipient, e: SecurityEvent, pwaUrl: string): OutgoingMessage {
  const when = `${dateOf(r, e.date)} ${timeOf(r, e.minutes)}`;
  return {
    text: say(
      r,
      `🔐 የወረቀት ኮድዎ በአዲስ ስልክ ላይ ጥቅም ላይ ውሏል (${when})። የቀድሞ ስልክዎ ወጥቷል። እርስዎ ካልሆኑ መተግበሪያውን ለሚያስተዳድርልዎ ሰው አሁኑኑ ይደውሉ።`,
      `🔐 Your paper code was used on a new phone (${when}). Your old phone is signed out. If this wasn't you, call the person who looks after the app right away.`,
    ),
    buttons: [[openApp(r, `${pwaUrl}/#/devices`, 'ስልኮችን ክፈት', 'Open Phones')]],
  };
}

/** Five wrong codes from one phone outside, or ten from many places, which cancel the open codes. */
export function strangerAlert(r: Recipient, e: SecurityEvent, kind: 'phone' | 'cancelled'): OutgoingMessage {
  const when = `${dateOf(r, e.date)} ${timeOf(r, e.minutes)}`;
  return {
    text:
      kind === 'phone'
        ? say(
            r,
            `🔒 አንድ ሰው ለመግባት ሞክሯል (${when})። ከአንድ ስልክ አምስት የተሳሳቱ ኮዶች። ማንም አልገባም፤ በሩንም ዘግተንበታል።`,
            `🔒 Someone tried to get in (${when}). Five wrong codes from one phone. Nobody got in, and we closed the door on it.`,
          )
        : say(
            r,
            `🔒 አንድ ሰው ለመግባት ሞክሯል (${when})። አሥር የተሳሳቱ ኮዶች ገብተዋል። ማንም አልገባም። ክፍት የነበሩ ኮዶችን ሰርዘናል፤ ካስፈለገዎት አዲስ ይፍጠሩ።`,
            `🔒 Someone tried to get in (${when}). Ten wrong codes were typed. Nobody got in. We cancelled the open codes: make a new one if you need it.`,
          ),
  };
}

/** Several wrong PINs on a phone that is in: someone tried to change a PIN or make a paper code. */
export function lockoutAlert(r: Recipient, e: SecurityEvent, pwaUrl: string): OutgoingMessage {
  const when = `${dateOf(r, e.date)} ${timeOf(r, e.minutes)}`;
  return {
    text: say(
      r,
      `🔒 ገብቶ ባለ ስልክ ላይ ብዙ የተሳሳቱ ፒኖች ተሞክረዋል (${when})፤ ፒን መቀየር ለጥቂት ደቂቃዎች ታግዷል። ቡድንዎ ካልሆነ በማስተካከያ → ስልኮች ያንን ስልክ ያስወጡት።`,
      `🔒 Several wrong PINs were tried on a phone that is signed in (${when}), so changing a PIN is paused for a few minutes. If this wasn't your team, sign that phone out in Settings → Phones.`,
    ),
    buttons: [[openApp(r, `${pwaUrl}/#/devices`, 'ስልኮችን ክፈት', 'Open Phones')]],
  };
}
