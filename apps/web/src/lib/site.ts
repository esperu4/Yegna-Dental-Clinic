/** Pages, their addresses in both languages, and the site's own short texts (PRD §15). */
export const LOCALES = ['am', 'en'] as const;
export type Locale = (typeof LOCALES)[number];

export const PAGES = ['home', 'services', 'contact', 'faq'] as const;
export type Page = (typeof PAGES)[number];

/** Amharic at `/`, English at `/en/`; every address ends with a slash. */
export function pathOf(locale: Locale, page: Page): string {
  const base = locale === 'am' ? '/' : '/en/';
  return page === 'home' ? base : `${base}${page}/`;
}

export const NAV: Record<Page, Record<Locale, string>> = {
  home: { am: 'መነሻ', en: 'Home' },
  services: { am: 'አገልግሎቶች', en: 'Services' },
  contact: { am: 'አድራሻ', en: 'Contact' },
  faq: { am: 'ጥያቄዎች', en: 'FAQ' },
};

export const TEXT = {
  callLong: { am: 'ለቀጠሮ ይደውሉ', en: 'Call to book' },
  telegram: { am: 'በቴሌግራም ማስታወሻ ያግኙ', en: 'Get reminders on Telegram' },
  maps: { am: 'በGoogle Maps ይክፈቱ', en: 'Open in Google Maps' },
  hours: { am: 'የስራ ሰዓት', en: 'Opening hours' },
  days: { am: 'ከሰኞ እስከ ቅዳሜ', en: 'Monday to Saturday' },
  address: { am: 'አድራሻ', en: 'Address' },
  phone: { am: 'ስልክ', en: 'Phone' },
  otherLanguage: { am: 'English', en: 'አማርኛ' },
  skip: { am: 'ወደ ይዘቱ ይዝለሉ', en: 'Skip to content' },
  mainNav: { am: 'ዋና ማውጫ', en: 'Main' },
  noPrices: {
    am: 'ቋሚ ዋጋ የለም፤ ከምክክር በኋላ ፍትሐዊ የዋጋ ግምት እንሰጥዎታለን።',
    en: 'No fixed prices: you get a fair quote after a consultation.',
  },
  ourServices: { am: 'አገልግሎቶቻችን', en: 'Our services' },
  more: { am: 'ሌሎችም ብዙ', en: 'And much more' },
  moreAbout: {
    am: 'ማለት ይቻላል ማንኛውንም የጥርስ ችግር እናክማለን፤ ሲደውሉ የሚያስፈልግዎን ይንገሩን።',
    en: 'We treat almost any dental problem. Tell us what you need when you call.',
  },
  visit: { am: 'ጉብኝት', en: 'Visiting us' },
  clock: { am: 'በ24 ሰዓት:', en: '24-hour clock:' },
  byPhone: { am: 'ቀጠሮ በስልክ ብቻ ይያዛል።', en: 'Bookings are by phone only.' },
  notFound: { am: 'ገጹ አልተገኘም', en: 'Page not found' },
  backHome: { am: 'ወደ መነሻ ገጽ', en: 'Back to the home page' },
} satisfies Record<string, Record<Locale, string>>;
