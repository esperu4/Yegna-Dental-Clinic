/**
 * What the home pages show for a given state: one plain function, used at build time for the first
 * picture (render.ts) and in the browser after every tap (scripts/story.ts).
 */
import type { Copy, Treatment } from './copy.en';

export type Values = Record<string, unknown>;

export interface State {
  /** How far along the opening walk, whether they are walking, and whether it goes on by itself. */
  at: number;
  walking: boolean;
  tour: boolean;
  /** The treatment, its step, and whether it is playing. */
  tr: number;
  step: number;
  playing: boolean;
  /** For my child: which age. */
  age: number;
  large: boolean;
  copied: boolean;
  /** Now in Addis Ababa: weekday (0 is Sunday) and minutes since midnight. */
  now: { day: number; m: number } | null;
}
export const START: State = {
  at: 0,
  walking: false,
  tour: false,
  tr: 0,
  step: 0,
  playing: false,
  age: 2,
  large: false,
  copied: false,
  now: null,
};

/** The words one page needs, in its language. */
export interface PageData {
  kid: boolean;
  journey: Copy['journey']['me'];
  treats: readonly Treatment[];
  ages: Copy['ages'];
  city: readonly string[];
  open: Copy['open'];
  play: string;
  pause: string;
  again: string;
  copy: string;
  copied: string;
  driverText: string;
}

const GREEN = '#0e5c3b';
const INK = '#0f2219';
const SIGNAL = '#5fc48f';
const WHITE = '#ffffff';
const MINT = '#dcefe3';
const HAIR = '#c9dfd1';
const SOFT = '#3d5447';

/** `treatment ids`, in the order they are shown. */
export const TREATS = {
  me: ['cleaning', 'filling', 'rootcanal', 'extraction'],
  kid: ['kfirst', 'kfill', 'kout'],
} as const;
/** Everyday scenes that begin and end each story. */
export const LIFE = {
  me: ['bleed', 'bleed2', 'cold', 'cold2', 'night', 'night2', 'chew', 'chew2'],
  kid: ['kid1', 'count', 'kid1b', 'sweet', 'sweet2', 'wob', 'wob2'],
} as const;
export const MAX_STEPS = 7;

/** The picture of a tooth, cut open: what is where. Anything left out keeps its place in `REST`. */
type Rig = Partial<Record<keyof typeof REST, string | number>>;
const REST = {
  cam: 'none',
  nerve: SIGNAL,
  nerveDo: '',
  vein: 0.8,
  tooth: 1,
  pulp: 1,
  hole: 'scale(0)',
  open: 'scaleY(0)',
  decay: 'scale(0)',
  f1: 'translateY(-150px)',
  white: 0,
  seal: 'scaleY(0)',
  socket: 0,
  clot: 'scaleY(0)',
  lift: 'none',
  rock: '',
  tar: 0,
  tart: 'none',
  blood: 0,
  numb: 0,
  lab: 0,
  shine: 0,
  bud: 'none',
  spot: 'scale(0)',
  needle: 'translate(170px,-170px) scale(0)',
  drill: 'translate(240px,-160px) scale(0)',
  file: 'translateY(-300px) scale(0)',
  light: 'translateY(-180px) scale(0)',
  scaler: 'translate(-180px,-120px) scale(0)',
  polish: 'translate(-180px,-120px) scale(0)',
  pad: 'translateY(-300px) scale(0)',
};
const zoom = (x: number, y: number, s: number) => `translate(${320 - s * x}px,${280 - s * y}px) scale(${s})`;
const top = zoom(320, 190, 1.4);
const side = zoom(400, 320, 1.35);
const deep = zoom(320, 330, 1.12);
const left = zoom(250, 300, 1.35);
const ON = 'none';
const decay: Rig = { decay: ON };
const deepDecay: Rig = { decay: 'translateY(42px) scale(1.9,2)', nerve: INK, vein: 0 };

/** Each step's picture: the name of an everyday scene, or a state of the cut-open tooth. */
const SCENES: Record<string, readonly (string | Rig)[]> = {
  cleaning: [
    'bleed',
    { tar: 1, blood: 1, lab: 1 },
    { tar: 1, tart: 'scale(0)', blood: 1, scaler: ON, cam: left },
    { polish: ON, cam: left },
    'bleed2',
  ],
  filling: [
    'cold',
    { ...decay, lab: 1 },
    { ...decay, numb: 1, needle: ON, cam: side },
    { hole: ON, drill: ON, numb: 1, cam: top },
    { hole: ON, f1: ON, light: ON, cam: top },
    'cold2',
  ],
  rootcanal: [
    'night',
    { decay: 'translateY(38px) scale(1.2,1.7)', nerve: INK, vein: 0, nerveDo: 'pulse', lab: 1 },
    { hole: ON, open: ON, nerve: INK, vein: 0, numb: 1, drill: ON, cam: top },
    { hole: ON, open: ON, nerve: GREEN, vein: 0, numb: 1, file: ON, cam: deep },
    { nerve: GREEN, vein: 0, seal: ON, hole: ON, f1: ON, white: 1, shine: 1 },
    'night2',
  ],
  extraction: [
    'chew',
    { ...deepDecay, lab: 1 },
    { ...deepDecay, numb: 1, needle: ON, cam: side },
    { ...deepDecay, numb: 1, rock: 'rock', blood: 1, socket: 1, cam: deep },
    { ...deepDecay, lift: 'translateY(-300px) rotate(8deg)', socket: 1, clot: ON, blood: 1 },
    { lift: 'translateY(-900px)', socket: 1, clot: ON, pad: ON, spot: ON, cam: zoom(320, 330, 1.25) },
    'chew2',
  ],
  kfirst: ['kid1', 'count', 'kid1b'],
  kfill: [
    'sweet',
    { ...decay, lab: 1 },
    { ...decay, numb: 1, needle: ON, cam: side },
    { hole: ON, drill: ON, numb: 1, cam: top },
    { hole: ON, f1: ON, white: 1, light: ON, cam: top },
    'sweet2',
  ],
  kout: [
    'wob',
    { numb: 1, needle: ON, bud: 'translateY(-16px)', cam: side },
    {
      lift: 'translateY(-300px) rotate(8deg)',
      socket: 1,
      clot: ON,
      blood: 1,
      bud: 'translateY(-16px)',
    },
    {
      lift: 'translateY(-900px)',
      socket: 1,
      clot: ON,
      pad: ON,
      spot: ON,
      bud: 'translateY(-16px)',
      cam: zoom(320, 320, 1.2),
    },
    'wob2',
  ],
};

/** Typical teeth at each age: places that have a tooth, and which of them are adult teeth. */
const TEETH: { n: string; U: number[]; ur?: number[]; L: number[]; aU: number[]; aL: number[] }[] = [
  { n: '1', U: [1, 2], L: [1], aU: [], aL: [] },
  { n: '3', U: [1, 2, 3, 4, 5], L: [1, 2, 3, 4, 5], aU: [], aL: [] },
  {
    n: '7',
    U: [1, 3, 4, 5, 6],
    ur: [1, 2, 3, 4, 5, 6],
    L: [1, 2, 3, 4, 5, 6],
    aU: [1, 6],
    aL: [1, 6],
  },
  { n: '10', U: [1, 2, 3, 4, 5, 6], L: [1, 2, 3, 4, 5, 6], aU: [1, 2, 6], aL: [1, 2, 3, 6] },
  {
    n: '13',
    U: [1, 2, 3, 4, 5, 6, 7],
    L: [1, 2, 3, 4, 5, 6, 7],
    aU: [1, 2, 3, 4, 5, 6, 7],
    aL: [1, 2, 3, 4, 5, 6, 7],
  },
];

function mouth(age: number) {
  const y = TEETH[age]!;
  const teeth = [];
  let baby = 0;
  let adult = 0;
  for (const upper of [true, false]) {
    for (let i = 0; i < 14; i++) {
      const right = i > 6;
      const n = right ? i - 6 : 7 - i;
      const here = (upper ? (right && y.ur ? y.ur : y.U) : y.L).includes(n);
      const grown = here && (upper ? y.aU : y.aL).includes(n);
      if (grown) adult++;
      else if (here) baby++;
      const w = grown ? 24 : 17;
      const h = grown ? 27 : 20;
      teeth.push({
        x: 15 + i * 30 - w / 2,
        y: upper ? 28 - h : 34,
        w,
        h,
        fill: here ? (grown ? SIGNAL : WHITE) : SOFT,
        o: here ? 1 : 0.45,
      });
    }
  }
  return { teeth, baby, adult };
}

const flags = (ids: readonly string[], on: string | undefined) =>
  Object.fromEntries(ids.map((id) => [id, id === on]));

export function view(s: State, d: PageData): Values {
  const who_ = d.kid ? 'kid' : 'me';
  const ids = TREATS[who_];
  const id = ids[s.tr]!;
  const cur = d.treats[s.tr]!;
  const scene = SCENES[id]![s.step]!;
  const inside = typeof scene !== 'string';
  const { teeth, baby, adult } = mouth(s.age);
  const years = d.ages[s.age]!;
  const now = s.now;
  const isOpen = !!now && now.day > 0 && now.m >= 540 && now.m < 1080;
  const status = !now
    ? d.open.when
    : isOpen
      ? d.open.now
      : now.day > 0 && now.m < 540
        ? d.open.today
        : now.day === 6
          ? d.open.monday
          : d.open.tomorrow;
  const ended = s.step === cur.s.length - 1;

  return {
    // The opening walk. For me: street, clinic door, chair, home. For my child: home, door, chair, street.
    j: {
      x: -1280 * s.at,
      far: -450 * s.at,
      up: (d.kid ? s.at % 2 : s.at < 2) ? 1 : 0,
      sit: s.at === 2 ? 1 : 0,
      eat: s.at === 3 ? 1 : 0,
      walk: s.walking ? 'walking' : '',
      sky: s.at === (d.kid ? 0 : 3) ? '#fbe8cb' : '#d3ebde',
    },
    stops: d.journey.map(([name, t, text], i) => ({
      name,
      t,
      d: text,
      n: i + 1,
      on: i === s.at,
      look: i === s.at ? 'leg on' : 'leg',
      pick: `at:${i}`,
    })),
    tour: 'tour',
    tourLabel: s.tour ? d.pause : d.play,
    life: flags(LIFE[who_], inside ? undefined : scene),
    grown: Object.fromEntries(TEETH.map((_, i) => [`g${i}`, i === s.age])),
    face: flags(ids, id),
    r: {
      ...REST,
      ...(inside ? scene : {}),
      rig: d.kid ? 'translate(120px,68px) scale(.8)' : 'translate(70px,20px)',
    },
    tr: { t: cur.t, know: cur.know },
    treats: d.treats.map((t, i) => {
      const on = i === s.tr;
      return {
        t: t.t,
        feel: t.feel,
        on,
        bg: on ? GREEN : WHITE,
        fg: on ? WHITE : INK,
        sub: on ? MINT : SOFT,
        line: on ? GREEN : HAIR,
        pick: `tr:${i}`,
      };
    }),
    now: { inside, bg: inside ? GREEN : MINT },
    // Always MAX_STEPS rows, so a treatment with fewer steps hides the rest.
    steps: Array.from({ length: MAX_STEPS }, (_, i) => {
      const text = cur.s[i];
      return {
        here: !!text,
        n: i + 1,
        t: text?.[0] ?? '',
        do: text?.[1] ?? '',
        on: i === s.step,
        bg: i === s.step ? WHITE : 'transparent',
        seen: i <= s.step ? 1 : 0,
        bar: i === s.step && s.playing ? 'bar' : '',
        pick: `step:${i}`,
      };
    }),
    play: 'play',
    playLabel: s.playing ? d.pause : ended ? d.again : d.play,
    age: s.age,
    teeth,
    kid: { t: years.t, what: years.what, home: years.home, us: years.us, baby, adult },
    ages: d.ages.map((a, i) => {
      const on = i === s.age;
      return {
        n: TEETH[i]!.n,
        t: a.t,
        say: a.say,
        on,
        bg: on ? WHITE : 'transparent',
        fg: on ? GREEN : WHITE,
        pick: `age:${i}`,
      };
    }),
    open: { dot: isOpen ? SIGNAL : SOFT, t: status },
    large: s.large,
    big: 'large:1',
    small: 'large:0',
    copy: 'copy',
    copyLabel: s.copied ? d.copied : d.copy,
  };
}

/** The value at `a.b.0.c`. */
export const lookUp = (values: Values, path: string): unknown =>
  path.split('.').reduce<unknown>((v, key) => (v as Values | undefined)?.[key], values);

/** Fills `{{path}}` in a template; `@.` stands for the list item the element belongs to. */
export const fillIn = (source: string, values: Values, item: string): string =>
  source.replace(/\{\{([^}]+)\}\}/g, (_, path: string) =>
    String(lookUp(values, path.startsWith('@.') ? `${item}.${path.slice(2)}` : path) ?? ''),
  );
