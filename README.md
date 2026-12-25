# Yegna Dental Clinic / የኛ የጥርስ ክሊኒክ

Offline-first scheduling app for the clinic's staff, Telegram bots and the public website of Yegna Dental Clinic, Addis Ababa.

## Try it: nothing to install

|           | Live                                      | Test copy (try anything here)                     |
| --------- | ----------------------------------------- | ------------------------------------------------- |
| Website   | <https://yegna-web.yegna-api.workers.dev> | <https://yegna-web-staging.yegna-api.workers.dev> |
| Staff app | <https://yegna-pwa.yegna-api.workers.dev> | <https://yegna-pwa-staging.yegna-api.workers.dev> |

The staff app is closed to strangers. To come in on a new computer or phone:

1. On the Doctor's phone: **Settings → Your crew → Add a person** → a name → **Get a code**.
2. On the new device: open the staff app and type the 6 numbers. They work once, for 10 minutes.
3. The Doctor's phone asks "Is this …?" → **Yes**. Then choose a PIN of 4 numbers.

The Doctor on a new phone uses **I am the Doctor, I have a paper code**. If someone cannot get in: [`docs/runbooks/unlock-enrolment.md`](docs/runbooks/unlock-enrolment.md).

## Run it on your own computer

A private copy with its own empty database. Nothing you do in it reaches the live clinic, and no Cloudflare or Telegram account is needed.

**Install first:** [Git](https://git-scm.com) and [Node.js 24](https://nodejs.org), then `npm install -g pnpm`.

**Once:**

```sh
git clone https://github.com/esperu4/Yegna-Dental-Clinic.git
cd Yegna-Dental-Clinic
pnpm install
node -e "require('fs').writeFileSync('apps/api/.dev.vars','SETUP_CODE=only-for-my-own-computer-0123456789')"
pnpm --filter @yegna/api db:migrate:local
```

**Each time**, in three terminals:

```sh
pnpm --filter @yegna/api dev   # the server
pnpm --filter @yegna/pwa dev   # the staff app: http://localhost:5173
pnpm --filter @yegna/web dev   # the website: http://localhost:4321
```

The first time, open <http://localhost:5173/#/setup/only-for-my-own-computer-0123456789> and sign up as the Doctor. To start again from nothing, stop the server, delete `apps/api/.wrangler` and run the `db:migrate:local` line again. Use made-up patients only.

## Status (2026-12-25)

M0–M7 are built and live. The website and the staff app were redesigned, and people now join with a code and the Doctor's yes ([ADR 0014](docs/adr/0014-joining-with-a-code-and-the-doctors-yes.md)).

Still to do before real patients:

- **Backups:** the clinic's Google account and backup key ([`backups.md`](docs/runbooks/backups.md)).
- **Telegram:** the Doctor links Telegram, then connects the patient bot; after that the website can show it.
- **Checks by people:** the dentist reads the treatment texts, a native speaker reads the Amharic ([list](docs/design/amharic-to-check.md)), and the app is tried on real phones ([test day](docs/testing/test-day.md)).
- **Photos of paper sheets:** reading them is not accurate enough to use yet ([M4](docs/milestones/M4.md)).
- **M8 pilot:** not started.

## For developers

- **Spec:** [`PRD.md`](PRD.md) is the single source of truth for v1. Milestones are in §20.
- **Stack:** TypeScript · Preact + Vite + Dexie · Cloudflare Workers + Hono · D1 + Drizzle · grammY · Astro · Vitest + Playwright · pnpm workspaces.
- **Checks:** `pnpm lint` · `pnpm format:check` · `pnpm typecheck` · `pnpm test` · `pnpm build`; browser tests: `pnpm --filter @yegna/pwa e2e` (first `pnpm --filter @yegna/pwa exec playwright install chromium`).
- **Releasing:** a push to `main` that passes every check updates the test copy. The live one is released by hand: GitHub → Actions → **Deploy production** → type `deploy` ([`production.md`](docs/runbooks/production.md)).
- **Working with Claude Code:** [`CLAUDE.md`](CLAUDE.md) and `.claude/`.
