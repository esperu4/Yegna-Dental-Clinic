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

export interface ClinicService {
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
  /** E.164; the first is the main line (tap-to-call). */
  phones: ['+251911230703', '+251910554822'],
  /** Opening hours as published (JSON-LD, website); the bot shows the live weekly hours. */
  openingHours: { days: ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'], opens: '09:00', closes: '18:00' },
  services: [
    {
      name: { am: 'ምርመራ', en: 'Check-up' },
      about: { am: 'የጥርስና የድድ ምርመራ፣ ምክር።', en: 'Teeth and gum examination and advice.' },
    },
    {
      name: { am: 'ማጽዳት', en: 'Cleaning' },
      about: { am: 'የጥርስ ማጽዳትና የድድ እንክብካቤ።', en: 'Professional cleaning and gum care.' },
    },
    {
      name: { am: 'መሙላት', en: 'Fillings' },
      about: { am: 'የተቦረቦረ ጥርስ መሙላት።', en: 'Fillings for decayed teeth.' },
    },
    {
      name: { am: 'መንቀል', en: 'Extractions' },
      about: { am: 'ጥርስ መንቀል።', en: 'Tooth extraction.' },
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
