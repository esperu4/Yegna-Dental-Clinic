/** Pages, their addresses in both languages, and the site's own short texts (PRD §15). */
export const LOCALES = ['am', 'en'] as const;
export type Locale = (typeof LOCALES)[number];

/** `home` is "For me"; `child` is "For my child" (owner, 2026-12-23). */
export const PAGES = ['home', 'child', 'services', 'contact', 'faq'] as const;
export type Page = (typeof PAGES)[number];

/** Amharic at `/`, English at `/en/`; every address ends with a slash. */
export function pathOf(locale: Locale, page: Page): string {
  const base = locale === 'am' ? '/' : '/en/';
  return page === 'home' ? base : `${base}${page}/`;
}

export const NAV: Record<Page, Record<Locale, string>> = {
  home: { am: 'ለእኔ', en: 'For me' },
  child: { am: 'ለልጄ', en: 'For my child' },
  services: { am: 'ሕክምናዎች', en: 'Treatments' },
  contact: { am: 'አድራሻ', en: 'Find us' },
  faq: { am: 'ጥያቄዎች', en: 'Questions' },
};

export const TEXT = {
  callLong: { am: 'ለቀጠሮ ይደውሉ', en: 'Call to book' },
  telegram: { am: 'በቴሌግራም ማስታወሻ ያግኙ', en: 'Get reminders on Telegram' },
  otherLanguage: { am: 'English', en: 'አማርኛ' },
  skip: { am: 'ወደ ይዘቱ ይዝለሉ', en: 'Skip to content' },
  mainNav: { am: 'ዋና ማውጫ', en: 'Main' },
  footNav: { am: 'ሁሉም ገጾች', en: 'All pages' },
  hold: { am: 'ሥዕሎቹን አቁም', en: 'Pause the pictures' },
  noPrices: {
    am: 'ዋጋ ያልዘረዘርነው የእያንዳንዱ ሰው ሕክምና ስለሚለያይ ነው።',
    en: "We do not list prices because every person's treatment is different.",
  },
  more: { am: 'ሌላ ሕክምና?', en: 'Something else?' },
  moreAbout: {
    am: 'እዚህ ያልተዘረዘረ ሕክምና ይፈልጋሉ? ሲደውሉ የሚያስፈልግዎን ይንገሩን።',
    en: 'Need something not listed here? Tell us what you need when you call.',
  },
  watch: { am: 'እንዴት እንደሚሄድ ይመልከቱ', en: 'Watch how it goes' },
  stillAsk: { am: 'ጥያቄዎ እዚህ የለም?', en: 'Is your question not here?' },
  general: {
    am: 'ይህ ድረ ገጽ አጠቃላይ መረጃ ይሰጣል፤ በሐኪም የሚደረግን ምርመራ አይተካም።',
    en: 'This website gives general information and does not replace an examination by a dentist.',
  },
  notFound: { am: 'ገጹ አልተገኘም', en: 'Page not found' },
  backHome: { am: 'ወደ መነሻ ገጽ', en: 'Back to the home page' },
} satisfies Record<string, Record<Locale, string>>;

/** FAQ groups, in page order (`group` in src/content/{am,en}/faq.md). */
export const FAQ_GROUPS = ['booking', 'costs', 'treatment', 'reminders', 'visit'] as const;
export type FaqGroup = (typeof FAQ_GROUPS)[number];
export const FAQ_GROUP_NAMES: Record<FaqGroup, Record<Locale, string>> = {
  booking: { am: 'ቀጠሮ', en: 'Booking' },
  costs: { am: 'ዋጋ', en: 'Costs' },
  treatment: { am: 'ሕክምና', en: 'Treatment' },
  reminders: { am: 'ማስታወሻና ግላዊነት', en: 'Reminders and privacy' },
  visit: { am: 'ጉብኝት', en: 'Your visit' },
};
