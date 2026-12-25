/** Puts a home page together: the templates, the drawings and one language's words. */
import { CLINIC, type ServiceId, directionsUrl, displayPhone } from '@yegna/shared';
import { type Locale, pathOf } from '../lib/site';
import { am } from './copy.am';
import { en } from './copy.en';
import drawings from './drawings.txt?raw';
import find from './find.html?raw';
import page from './page.html?raw';
import { Renderer } from './render';
import rig from './rig.html?raw';
import { LIFE, type PageData, START, TREATS, view } from './view';

const COPY = { am, en };
const files = new Map(
  drawings
    .split(/^=== /m)
    .slice(1)
    .map((part) => {
      const end = part.indexOf('\n');
      return [part.slice(0, end).trim(), part.slice(end + 1).trim()] as const;
    }),
);
const art = (name: string) => {
  const svg = files.get(name);
  if (!svg) throw new Error(`No drawing called ${name}`);
  return svg;
};

const shown = (path: string, name: string) => `<div class="show" data-if="{{ ${path} }}">${art(name)}</div>`;
/** Pictures of the four questions people ask first. */
const ASKED = {
  me: ['pain', 'price', 'first', 'ache'],
  kid: ['fear', 'lap', 'brushing', 'ready'],
};
/** A scene that fills its frame from edge to edge. */
const filled = (path: string, name: string) =>
  `<div class="show fill" data-if="{{ ${path} }}">${art(name).replace('class="art"', 'class="art" preserveAspectRatio="xMidYMax slice"')}</div>`;

/** The address a driver needs: the clinic's own, without the city. */
const driverText = CLINIC.address.am.replace(/፣ አዲስ አበባ$/, '');

export type Part = 'me' | 'kid' | 'find';

/** The template with its drawings in place, and what fills it. */
export function compose(locale: Locale, part: Part, heading: string) {
  const copy = COPY[locale];
  const who = part === 'kid' ? 'kid' : 'me';
  const data: PageData = {
    kid: who === 'kid',
    journey: part === 'find' ? [] : copy.journey[who],
    treats: TREATS[who].map((id) => copy.treats[id]!),
    ages: copy.ages,
    city: copy.city,
    open: copy.open,
    play: copy.ui.play!,
    pause: copy.ui.pause!,
    again: copy.ui.again!,
    copy: copy.ui.copy!,
    copied: copy.ui.copied!,
    driverText,
  };
  const [tel1, tel2] = CLINIC.phones;
  const texts = {
    ...copy.ui,
    ...Object.fromEntries(
      copy.asks[who].flatMap(([, q, a], i) => [
        [`q${i}`, q],
        [`a${i}`, a],
      ]),
    ),
    sign: CLINIC.name[locale],
    heading,
    tel1,
    tel2,
    phone1: displayPhone(tel1),
    phone2: displayPhone(tel2),
    mapUrl: directionsUrl(),
    driverText,
    otherPath: pathOf(locale, who === 'kid' ? 'home' : 'child'),
    servicesPath: pathOf(locale, 'services'),
    faqPath: pathOf(locale, 'faq'),
  };

  // On its own page, the map's heading is the page's heading, and the rest move up one.
  let source: string =
    part === 'find' ? find.replace(/<(\/?)h2/g, '<$1h1').replace(/<(\/?)h3/g, '<$1h2') : page + find;
  if (part !== 'find') {
    const pictures: Record<string, string> = {
      DEFS: art('defs'),
      JOURNEY: art(who === 'kid' ? 'journey-kid' : 'journey'),
      ...Object.fromEntries(
        ASKED[who].map((id, i) => [
          `ASK${'ABCD'[i]}`,
          art(id).replace('class="art"', 'preserveAspectRatio="xMidYMid slice"'),
        ]),
      ),
      LIFE: LIFE[who].map((id) => filled(`life.${id}`, id)).join('\n'),
      GROW: [0, 1, 2, 3, 4].map((i) => shown(`grown.g${i}`, `g${i}`)).join('\n'),
      // Stories that never look inside a tooth need no worried face beside it.
      FACES: TREATS[who]
        .filter((id) => id !== 'kfirst')
        .map((id) => `<g data-if="{{ face.${id} }}">${art(`face-${id}`)}</g>`)
        .join('\n'),
      RIG: rig,
    };
    source = source.replace(/@([A-Z]+)@/g, (_, name: string) => pictures[name] ?? '');
  }
  const other = who === 'kid' ? 'ME' : 'KID';
  source = source
    .replace(new RegExp(`<!--${other}-->[\\s\\S]*?<!--/${other}-->`, 'g'), '')
    .replace(/<!--\/?(?:ME|KID)-->/g, '');

  return { source, texts, data };
}

export function story(locale: Locale, part: Part, heading: string): { html: string; json: string } {
  const { source, texts, data } = compose(locale, part, heading);
  const renderer = new Renderer(view(START, data), texts);
  const html = renderer.render(source);
  // `<` is escaped so no text can end the script element.
  const json = JSON.stringify({ data, templates: renderer.templates }).replaceAll('<', '\\u003c');
  return { html, json };
}

/** The Treatments page: a small loop per treatment, and once per page what they share. */
export const cardArt = (id: ServiceId): string => art(`card-${id}`);
const hidden = (defs: string) =>
  `<svg width="0" height="0" aria-hidden="true" style="position: absolute"><defs>${art('defs')}<clipPath id="half"><rect x="24" y="0" width="90" height="600"></rect></clipPath>${defs}</defs></svg>`;
const sharedDefs = hidden('');
export const cardDefs = hidden(art('card-defs'));
/** The picture beside the heading of Treatments and Questions. */
export const leadArt = (page: 'services' | 'faq'): string =>
  (page === 'faq' ? sharedDefs : '') +
  art(page === 'faq' ? 'first' : 'bleed2').replace('class="art"', 'preserveAspectRatio="xMidYMid slice"');
