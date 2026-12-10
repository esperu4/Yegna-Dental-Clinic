/**
 * The clinic's public details: one source for the patient bot (PRD §14) and the website (§15), so
 * the name, address and phone (NAP) are written the same everywhere, as the Google Business
 * Profile needs.
 *
 * Confirmed by the clinic on 2026-12-09 (phones, address and map pin, hours, legal name, services
 * wording, pricing). The production deploy refuses to run while `CLINIC_DETAILS_CONFIRMED` is false.
 */
export const CLINIC_DETAILS_CONFIRMED = true;

type Text = { am: string; en: string };

/** The website animates each service by its `id` (apps/web ServiceExplorer). */
export type ServiceId =
  | 'checkup'
  | 'cleaning'
  | 'fillings'
  | 'extraction'
  | 'rootcanal'
  | 'crowns'
  | 'braces'
  | 'whitening'
  | 'implants'
  | 'dentures'
  | 'kids'
  | 'gums';

export interface ClinicService {
  id: ServiceId;
  name: Text;
  about: Text;
}

export const CLINIC = {
  name: { am: 'የኛ የጥርስ ክሊኒክ', en: 'Yegna Dental Clinic' } satisfies Text,
  legalName: 'Yegna Medium Dental Clinic',
  address: {
    am: 'እቴጌ መነን አዳሪ ትምህርት ቤት ፊት ለፊት፣ በዳሸን ባንክ ግቢ ውስጥ፣ አዲስ አበባ',
    en: 'In front of Etege Menen Boarding School, in the Dashen Bank compound, Addis Ababa',
  } satisfies Text,
  /** For "Open in Google Maps" and the bot's location pin. */
  geo: { latitude: 9.050897, longitude: 38.759606 },
  /**
   * The Yegna Dental patient bot's @username (PRD §14, §22 #8), or null until it exists in
   * BotFather: the website then hides its Telegram links rather than point at nobody.
   */
  patientBot: null as string | null,
  /** E.164; the first is the main line (tap-to-call): the one ending 4822 (owner, 2026-12-10). */
  phones: ['+251910554822', '+251911230703'],
  /** Opening hours as published (JSON-LD, website); the bot shows the live weekly hours. */
  openingHours: { days: ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'], opens: '09:00', closes: '18:00' },
  /**
   * Services shown on the website and in the patient bot. The first four are the tooth diagram's
   * callouts (in this order). Extended on the owner's request, 2026-12-10: confirm each is offered.
   */
  services: [
    {
      id: 'checkup',
      name: { am: 'ምርመራ', en: 'Check-up' },
      about: {
        am: 'የጥርስና የድድ ሙሉ ምርመራ፣ ከግልጽ ምክር ጋር።',
        en: 'A full look at your teeth and gums, with clear advice.',
      },
    },
    {
      id: 'cleaning',
      name: { am: 'የጥርስ ማጽዳት', en: 'Cleaning' },
      about: {
        am: 'ድድን ጤናማ ለማድረግ ቆሻሻና ግትር ክምችትን ማስወገድ።',
        en: 'Removing plaque and tartar to keep gums healthy and breath fresh.',
      },
    },
    {
      id: 'fillings',
      name: { am: 'መሙላት', en: 'Fillings' },
      about: {
        am: 'የተቦረቦረ ጥርስን መጠገን፣ እንዲጠነክርና ሕመሙ እንዲቆም።',
        en: 'Repairing decay so the tooth is strong and comfortable again.',
      },
    },
    {
      id: 'extraction',
      name: { am: 'መንቀል', en: 'Extractions' },
      about: { am: 'ሊድን የማይችልን ጥርስ በጥንቃቄ መንቀል።', en: 'Gently removing a tooth that cannot be saved.' },
    },
    {
      id: 'rootcanal',
      name: { am: 'የጥርስ ስር ሕክምና', en: 'Root canal' },
      about: {
        am: 'ጥርሱን ከመንቀል ለማዳን የውስጡን ክፍል ማከም።',
        en: 'Treating the inside of a tooth to save it from extraction.',
      },
    },
    {
      id: 'crowns',
      name: { am: 'ዘውድና ድልድይ', en: 'Crowns and bridges' },
      about: {
        am: 'የተሰበረ ወይም የጎደለ ጥርስን የሚመልሱ ሽፋንና ድልድይ።',
        en: 'Caps and bridges that restore broken or missing teeth.',
      },
    },
    {
      id: 'braces',
      name: { am: 'የጥርስ ማስተካከያ (ብሬስ)', en: 'Braces' },
      about: {
        am: 'ጥርስን ቀስ በቀስ ማስተካከልና አነካከስን ማሳመር።',
        en: 'Straightening teeth and correcting the bite over time.',
      },
    },
    {
      id: 'whitening',
      name: { am: 'ጥርስ ማንጣት', en: 'Whitening' },
      about: {
        am: 'የጥርስዎን የተፈጥሮ ቀለም በደህንነት ማድመቅ።',
        en: 'Brightening the natural colour of your teeth, safely.',
      },
    },
    {
      id: 'implants',
      name: { am: 'የጥርስ ተከላ', en: 'Implants' },
      about: { am: 'ለጎደለ ጥርስ የሚተከል ቋሚ ስርና ጥርስ።', en: 'A fixed root and tooth to replace a missing one.' },
    },
    {
      id: 'dentures',
      name: { am: 'ሰው ሠራሽ ጥርስ', en: 'Dentures' },
      about: {
        am: 'ፈገግታንና ማኘክን የሚመልስ ተነቃይ ጥርስ።',
        en: 'Removable teeth that restore your smile and chewing.',
      },
    },
    {
      id: 'kids',
      name: { am: 'የልጆች የጥርስ ሕክምና', en: "Children's dentistry" },
      about: {
        am: 'ለልጆች ጥርስ ለስላሳ እንክብካቤ፣ ጥሩ ልማድም ከልጅነት።',
        en: 'Gentle care for young teeth, and good habits early.',
      },
    },
    {
      id: 'gums',
      name: { am: 'የድድ ሕክምና', en: 'Gum care' },
      about: {
        am: 'የሚደማ ወይም የሚያም ድድን ማከምና ጤናማ ማቆየት።',
        en: 'Treating bleeding or sore gums and keeping them healthy.',
      },
    },
  ] satisfies ClinicService[],
} as const;

/** `https://www.google.com/maps/search/?api=1&query=<lat>,<lng>` (no embedded map, PRD §15). */
export function mapsUrl(geo: { latitude: number; longitude: number } = CLINIC.geo): string {
  return `https://www.google.com/maps/search/?api=1&query=${geo.latitude},${geo.longitude}`;
}

/** Directions to the clinic: on a phone this opens the Maps app straight into navigation. */
export function directionsUrl(geo: { latitude: number; longitude: number } = CLINIC.geo): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${geo.latitude},${geo.longitude}`;
}

/** The patient bot's t.me link, or null while the bot does not exist yet. */
export const telegramUrl = (username: string | null = CLINIC.patientBot): string | null =>
  username ? `https://t.me/${username}` : null;

/** `+251 91 123 0703` style, for display. */
export function displayPhone(e164: string): string {
  const m = /^\+251(\d{2})(\d{3})(\d{4})$/.exec(e164);
  return m ? `+251 ${m[1]} ${m[2]} ${m[3]}` : e164;
}
