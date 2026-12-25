/**
 * The home pages' one script (PRD §15: at most 15 KB gzipped). The page arrives complete; this
 * keeps the parts marked by `story/render.ts` up to date after a tap, plays the opening walk
 * and the treatment stories while they are on screen, and draws the 3D street. With "reduce motion" on,
 * nothing starts by itself.
 */
import type { Template } from '../story/render';
import { type PageData, START, type State, fillIn, view } from '../story/view';
import { startCity } from './city.js';
import { startFlit } from './flit.js';

const { data, templates } = JSON.parse(document.getElementById('story')!.textContent!) as {
  data: PageData;
  templates: Template[][];
};
let state: State = { ...START };
const still = matchMedia('(prefers-reduced-motion: reduce)');
const byId = (id: string) => document.getElementById(id);

/** What each marked element last showed, so only real changes touch the page. */
const parts = [...document.querySelectorAll<HTMLElement | SVGElement>('[data-t]')].map((el) => {
  const list = templates[Number(el.dataset.t)]!;
  const item = el.dataset.i ?? '';
  const values = view(state, data);
  return { el, list, item, shown: list.map(([, source]) => fillIn(source, values, item)) };
});

function set(change: Partial<State>) {
  state = { ...state, ...change };
  const values = view(state, data);
  for (const { el, list, item, shown } of parts) {
    list.forEach(([target, source], i) => {
      const value = fillIn(source, values, item);
      if (value === shown[i]) return;
      shown[i] = value;
      if (target === 'if') el.toggleAttribute('data-off', value !== 'true');
      else if (target === 'text') el.textContent = value;
      else if (target === 'value') (el as HTMLInputElement).value = value;
      else el.setAttribute(target, value);
    });
  }
  city?.redraw();
}

/* The treatment stories: a step every few seconds. */
const STEP_MS = 4800;
let timer = 0;
const halt = () => clearTimeout(timer);
function run(tr: number, step: number) {
  halt();
  waiting?.disconnect();
  if (still.matches) return set({ tr, step, playing: false });
  set({ tr, step, playing: true });
  timer = window.setTimeout(() => {
    if (step + 1 < data.treats[tr]!.s.length) run(tr, step + 1);
    else set({ playing: false });
  }, STEP_MS);
}

/* The opening walk: they walk for as long as the street moves, then stand (or sit) a while. */
const WALK_MS = 2400;
let steps = 0;
let next = 0;
let strolled = false;
function walkTo(at: number) {
  clearTimeout(steps);
  set({ at, walking: !still.matches });
  steps = window.setTimeout(() => set({ walking: false }), WALK_MS);
}
function tour(on: boolean) {
  clearInterval(next);
  set({ tour: on });
  if (on) next = window.setInterval(() => walkTo((state.at + 1) % data.journey.length), 6800);
}

/** Brings a picture into view after a tap that changes it. */
function reveal(id: string) {
  const el = byId(id);
  if (!el) return;
  const box = el.getBoundingClientRect();
  if (box.top > innerHeight * 0.6 || box.bottom < 120)
    el.scrollIntoView({ behavior: still.matches ? 'auto' : 'smooth', block: 'start' });
}

let opener: HTMLElement | null = null;
function showLarge(on: boolean) {
  if (on) opener = document.activeElement as HTMLElement | null;
  set({ large: on });
  if (on) document.querySelector<HTMLElement>('[role="dialog"] button')?.focus();
  else opener?.focus();
}

const actions: Record<string, (n: number) => void> = {
  at: (at) => {
    strolled = true;
    tour(false);
    walkTo(at);
  },
  tour: () => {
    strolled = state.tour;
    tour(!state.tour);
  },
  tr: (tr) => {
    run(tr, 0);
    reveal('stage');
  },
  step: (step) => {
    halt();
    waiting?.disconnect();
    set({ step, playing: false });
  },
  play: () => {
    if (state.playing) {
      halt();
      set({ playing: false });
    } else run(state.tr, state.step === data.treats[state.tr]!.s.length - 1 ? 0 : state.step);
  },
  age: (age) => set({ age }),
  large: (on) => showLarge(!!on),
  copy: () => {
    navigator.clipboard?.writeText(data.driverText).then(
      () => {
        set({ copied: true });
        setTimeout(() => set({ copied: false }), 1800);
      },
      // Copy refused: the address stays on the page to copy by hand.
      () => {},
    );
  },
};
document.addEventListener('click', (e) => {
  const what = (e.target as Element).closest<HTMLElement>('[data-do]')?.dataset.do;
  if (!what) return;
  const [name, n] = what.split(':');
  actions[name!]?.(Number(n));
});
document
  .querySelector<HTMLInputElement>('[data-in="age"]')
  ?.addEventListener('input', (e) => set({ age: Number((e.target as HTMLInputElement).value) }));
document.addEventListener('keydown', (e) => {
  if (!state.large) return;
  if (e.key === 'Escape') showLarge(false);
  // Two controls in the dialog: Tab goes round them.
  if (e.key === 'Tab') {
    const all = [...document.querySelectorAll<HTMLElement>('[role="dialog"] :is(button, a)')];
    e.preventDefault();
    all[(all.indexOf(document.activeElement as HTMLElement) + 1) % all.length]?.focus();
  }
});

const watch = (id: string, share: number, fn: (seen: boolean) => void) => {
  const el = byId(id);
  if (!el) return undefined;
  const io = new IntersectionObserver((es) => fn(es.at(-1)!.isIntersecting), { threshold: share });
  io.observe(el);
  return io;
};
let waiting: IntersectionObserver | undefined;
let city: ReturnType<typeof startCity> | undefined;

function start() {
  const tick = () => {
    // Addis Ababa is UTC+3 all year.
    const d = new Date(Date.now() + 3 * 3_600_000);
    set({ now: { day: d.getUTCDay(), m: d.getUTCHours() * 60 + d.getUTCMinutes() } });
  };
  tick();
  setInterval(tick, 30_000);
  if (!still.matches) {
    startFlit();
    waiting = watch('stage', 0.35, (seen) => {
      if (seen) run(state.tr, state.step);
    });
    if (data.journey.length)
      watch('top', 0.3, (seen) => {
        if (seen && !strolled) tour(true);
        else clearInterval(next);
      });
  }
  const canvas = byId('city') as HTMLCanvasElement | null;
  if (!canvas) return;
  // Built when someone comes near it: most of the work of a home page would be for a map nobody sees yet.
  const near = new IntersectionObserver(
    (es) => {
      if (!es.at(-1)!.isIntersecting) return;
      near.disconnect();
      city = startCity(canvas, {
        names: data.city,
        night: () => !!state.now && (state.now.m < 360 || state.now.m >= 1110),
        still: () => still.matches,
      });
    },
    { rootMargin: '500px' },
  );
  near.observe(byId('find') ?? canvas);
}
// After the page has loaded and the browser is idle, so nothing here delays the first picture.
const whenIdle = () =>
  'requestIdleCallback' in window ? requestIdleCallback(start, { timeout: 2000 }) : setTimeout(start, 200);
if (document.readyState === 'complete') whenIdle();
else addEventListener('load', whenIdle, { once: true });
