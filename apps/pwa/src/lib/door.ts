/**
 * What the Doctor's app must ask or tell about the door (ADR 0014): "Is this Hana?", wrong codes from
 * outside, and a paper code still to be written. Asked when the app opens or comes back on screen and
 * once a minute while it is on screen; every 2.5 seconds only while a code is being shown. Never
 * while the app is hidden, so it stays far inside the free limits (PRD §19).
 */
import { computed, signal } from '@preact/signals';
import type { Door } from '@yegna/shared/client';
import { db } from './db.ts';
import { session } from './session.ts';

const SLOW_MS = 60_000;
const FAST_MS = 2_500;
/** "Later" on the paper code: asked again the next day. */
const PAPER_AGAIN_MS = 20 * 60 * 60_000;

const door = signal<Door | null>(null);
const strangerSeenAt = signal(0);
const paperAskedAt = signal(0);
/** Codes on screen right now (the crew screen shows one at a time). */
let watching = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let running = false;
let checks = 0;

const visible = () => typeof document === 'undefined' || document.visibilityState === 'visible';

function schedule() {
  clearTimeout(timer);
  if (running && visible()) timer = setTimeout(() => void check(), watching > 0 ? FAST_MS : SLOW_MS);
}

async function check(): Promise<void> {
  try {
    const asked = ++checks;
    const answer = await session.authed<Door>('/admin/door');
    // A slow older answer never replaces a newer one.
    if (asked === checks && running) {
      door.value = answer;
      await session.setPaperCode(answer.paperCode);
    }
  } catch {
    // Offline or a hiccup: asked again at the next turn.
  }
  schedule();
}

/** Runs while the Doctor's app is open and unlocked. Returns how to stop it. */
function start(): () => void {
  running = true;
  void (async () => {
    strangerSeenAt.value = (await db.getMeta<number>('strangerSeenAt')) ?? 0;
    paperAskedAt.value = (await db.getMeta<number>('paperAskedAt')) ?? 0;
    await check();
  })();
  const onVisible = () => {
    if (visible()) void check();
    else clearTimeout(timer);
  };
  const onOnline = () => void check();
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('online', onOnline);
  return () => {
    running = false;
    clearTimeout(timer);
    door.value = null;
    answered.value = [];
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('online', onOnline);
  };
}

/** While a code is on screen, "Is this Hana?" comes within about 3 seconds. */
function watchCode(): () => void {
  watching++;
  schedule();
  return () => {
    watching--;
    schedule();
  };
}

/** Answers given since the app opened, so the crew screen can say "Joined just now". */
const answered = signal<{ id: string; userId: string; yes: boolean }[]>([]);

async function answer(request: Door['waiting'][number], yes: boolean): Promise<void> {
  await session.authed(`/admin/joins/${request.id}/answer`, { body: { yes } });
  answered.value = [...answered.value, { id: request.id, userId: request.userId, yes }];
  forget(request.id);
}

/** Takes a question off the screen: answered, or no longer there to answer. */
function forget(id: string): void {
  if (door.value) door.value = { ...door.value, waiting: door.value.waiting.filter((w) => w.id !== id) };
  void check();
}

export const doorWatch = {
  door,
  start,
  check,
  watchCode,
  answer,
  answered,
  forget,
  waiting: computed(() => door.value?.waiting[0] ?? null),
  stranger: computed(() => {
    const s = door.value?.stranger;
    return s && s.at > strangerSeenAt.value ? s : null;
  }),
  paperNeeded: computed(
    () => door.value?.paperCode === false && Date.now() - paperAskedAt.value > PAPER_AGAIN_MS,
  ),
  async strangerSeen(at: number) {
    strangerSeenAt.value = at;
    await db.setMeta('strangerSeenAt', at);
  },
  async paperLater() {
    paperAskedAt.value = Date.now();
    await db.setMeta('paperAskedAt', paperAskedAt.value);
  },
  paperWritten() {
    if (door.value) door.value = { ...door.value, paperCode: true };
    void session.setPaperCode(true);
  },
};
