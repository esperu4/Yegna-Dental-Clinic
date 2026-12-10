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
  directions: { am: 'አቅጣጫ ያግኙ', en: 'Get directions' },
  copyAddress: { am: 'አድራሻውን ቅዳ', en: 'Copy address' },
  copied: { am: 'ተቀድቷል ✓', en: 'Copied ✓' },
  findUs: { am: 'እንዴት ያገኙናል', en: 'How to find us' },
  findSteps: {
    am: 'እቴጌ መነን አዳሪ ትምህርት ቤትን ይፈልጉ።|ከትምህርት ቤቱ ፊት ለፊት የዳሸን ባንክ ግቢ አለ።|የኛ የጥርስ ክሊኒክ በዚያው ግቢ ውስጥ ነው።',
    en: 'Look for Etege Menen Boarding School.|In front of the school is the Dashen Bank compound.|Yegna Dental Clinic is inside that compound.',
  },
  hoursLine: { am: 'ከሰኞ እስከ ቅዳሜ', en: 'Monday to Saturday' },
  picker: { am: 'ምን አጋጥሞዎታል?', en: 'What brings you in?' },
  pickerSub: {
    am: 'ሲደውሉ ምን እንደሚነግሩን ለማየት አንዱን ይምረጡ።',
    en: 'Choose one to see what to tell us when you call.',
  },
  steps: { am: 'ጉብኝትዎ እንዴት ይሄዳል', en: 'How a visit works' },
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
  more: { am: 'ሌሎች ሕክምናዎች', en: 'Other treatments' },
  moreAbout: {
    am: 'እዚህ ያልተዘረዘረ ሕክምና ይፈልጋሉ? ሲደውሉ የሚያስፈልግዎን ይንገሩን።',
    en: 'Need something not listed here? Tell us what you need when you call.',
  },
  visit: { am: 'ጉብኝት', en: 'Visiting us' },
  clock: { am: 'በ24 ሰዓት:', en: '24-hour clock:' },
  byPhone: { am: 'ቀጠሮ በስልክ ብቻ ይያዛል።', en: 'Bookings are by phone only.' },
  explore: { am: 'የምንሰጣቸው ሕክምናዎች', en: 'What we treat' },
  exploreSub: {
    am: 'አንድ ሕክምና ይንኩ፤ ምን እንደሚደረግ ይመልከቱ።',
    en: 'Tap a treatment to see what happens.',
  },
  tools: { am: 'መሣሪያ ይሞክሩ', en: 'Try a tool' },
  allServices: { am: 'ሁሉንም አገልግሎቶች ይመልከቱ', en: 'See every service' },
  faqMore: { am: 'ሌሎች ጥያቄዎች', en: 'More questions' },
  notFound: { am: 'ገጹ አልተገኘም', en: 'Page not found' },
  backHome: { am: 'ወደ መነሻ ገጽ', en: 'Back to the home page' },
} satisfies Record<string, Record<Locale, string>>;

/** "What brings you in?" (home): a reason, then what to tell the clinic when calling. */
export const NEEDS: { label: Record<Locale, string>; text: Record<Locale, string> }[] = [
  {
    label: { am: 'የጥርስ ሕመም', en: 'Toothache' },
    text: {
      am: 'ዛሬውኑ ይደውሉልን። የትኛው ጥርስ እንደሚያምዎትና ከመቼ ጀምሮ እንደሆነ ይንገሩን፤ በቅርብ ያለውን ክፍት ሰዓት እንፈልግልዎታለን።',
      en: 'Call us today. Tell us which tooth hurts and since when, and we will find the earliest free time.',
    },
  },
  {
    label: { am: 'የድድ መድማት ወይም ሕመም', en: 'Bleeding or sore gums' },
    text: {
      am: 'ድድዎ ለምን ያህል ጊዜ ሲደማ ወይም ሲያም እንደቆየ ይንገሩን። ከመረመርን በኋላ ከማንኛውም ሕክምና በፊት አማራጮቹን እናስረዳዎታለን።',
      en: 'Tell us how long your gums have been bleeding or sore. We examine them and explain the options before any treatment.',
    },
  },
  {
    label: { am: 'የተሰበረ ወይም የተሸረፈ ጥርስ', en: 'Broken or chipped tooth' },
    text: {
      am: 'በተቻለ ፍጥነት ይደውሉና መቼ እንደተከሰተ ይንገሩን። የተሰበረ ቁራጭ ካለ ይዘውት ይምጡ።',
      en: 'Call as soon as you can and tell us when it happened. If a piece broke off, keep it and bring it with you.',
    },
  },
  {
    label: { am: 'ምርመራ ወይም ማጽዳት', en: 'Check-up or cleaning' },
    text: {
      am: 'ምንም ባያምዎትም ለሁሉም ጥሩ ልማድ ነው። ይደውሉና የሚመችዎትን ቀንና ሰዓት ይምረጡ።',
      en: 'A good habit for everyone, even when nothing hurts. Call and pick a day and time that suits you.',
    },
  },
  {
    label: { am: 'ሌላ', en: 'Something else' },
    text: {
      am: 'ሲደውሉ የሚያስፈልግዎን ይንገሩን፤ እንዴት እንደምንረዳዎ እናስረዳዎታለን።',
      en: 'Tell us what you need when you call, and we will explain how we can help.',
    },
  },
];

/** "How a visit works" (home): from the call to the fair quote. */
export const STEPS: {
  icon: 'call' | 'remind' | 'consult' | 'quote';
  title: Record<Locale, string>;
  text: Record<Locale, string>;
}[] = [
  {
    icon: 'call',
    title: { am: 'ይደውሉልን', en: 'Call us' },
    text: { am: 'የሚመችዎትን ቀንና ሰዓት ይምረጡ።', en: 'Choose a day and time that suits you.' },
  },
  {
    icon: 'remind',
    title: { am: 'ማረጋገጫና ማስታወሻ', en: 'Confirmation and reminder' },
    text: {
      am: 'በቴሌግራም ወይም በስልክ እናረጋግጣለን፤ ከቀጠሮው አንድ ቀን በፊትም እናስታውስዎታለን።',
      en: 'We confirm by Telegram or by phone, and remind you the day before.',
    },
  },
  {
    icon: 'consult',
    title: { am: 'ምክክር', en: 'Consultation' },
    text: {
      am: 'እንመረምራለን፣ ያገኘነውን እናስረዳለን፣ አማራጮቹንም አብረን እናያለን።',
      en: 'We examine, explain what we find and talk through the options with you.',
    },
  },
  {
    icon: 'quote',
    title: { am: 'ፍትሐዊ ዋጋ', en: 'A fair quote' },
    text: {
      am: 'ቋሚ ዋጋ የለም፤ በሕክምናው ከተስማማን በኋላ ፍትሐዊ የዋጋ ግምት ያገኛሉ።',
      en: 'No fixed prices: once we agree on the treatment, you get a fair price quote.',
    },
  },
];

/** Live status texts (src/scripts/live.ts fills them in; the page reads fine without it). */
export const LIVE = {
  open: { am: 'አሁን ክፍት ነው', en: 'Open now' },
  closed: { am: 'አሁን ዝግ ነው', en: 'Closed now' },
  closesAt: { am: '{t} ይዘጋል · ከ{d} በኋላ', en: 'Closes at {t} · in {d}' },
  opensAt: { am: '{when} {t} ይከፈታል', en: 'Opens {when} at {t}' },
  today: { am: 'ዛሬ', en: 'today' },
  tomorrow: { am: 'ነገ', en: 'tomorrow' },
  on: { am: '{day}', en: 'on {day}' },
  hours: { am: 'ሰዓት', en: 'h' },
  minutes: { am: 'ደቂቃ', en: 'min' },
  now: { am: 'አዲስ አበባ፦ {t} · {day}፣ {date}', en: 'In Addis Ababa: {t} · {day}, {date}' },
} satisfies Record<string, Record<Locale, string>>;

/** A heading's anchor as Astro writes it for Markdown headings (lower case, spaces to dashes). */
export const anchorOf = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s+/g, '-');

/** The hero's live line: a treatment word that changes, inside a fixed sentence. */
export const HERO_LINE: Record<Locale, { before: string; after: string; words: string[] }> = {
  en: {
    before: 'Expert care for ',
    after: '',
    words: ['check-ups', 'cleaning', 'fillings', 'braces', 'implants', 'whitening', 'children'],
  },
  am: {
    before: 'በሙያና በጥንቃቄ፦ ',
    after: '',
    words: ['ምርመራ', 'ማጽዳት', 'መሙላት', 'ብሬስ', 'ተከላ', 'ማንጣት', 'የልጆች ሕክምና'],
  },
};

/** The hero's dental tools: tapping one makes the tooth diagram react (src/scripts/live.ts). */
export const TOOLS: { id: 'mirror' | 'brush' | 'probe' | 'floss'; name: Record<Locale, string> }[] = [
  { id: 'mirror', name: { am: 'መስታወት', en: 'Mirror' } },
  { id: 'brush', name: { am: 'ብሩሽ', en: 'Brush' } },
  { id: 'probe', name: { am: 'መፈተሻ', en: 'Probe' } },
  { id: 'floss', name: { am: 'ክር', en: 'Floss' } },
];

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
