# Yegna Dental Clinic / የኛ የጥርስ ክሊኒክ

Offline-first scheduling PWA, Telegram bots and public website for Yegna Dental Clinic, Addis Ababa.

- **Spec:** [`PRD.md`](PRD.md) is the single source of truth for v1. Milestones are in §20.
- **Stack:** TypeScript · Preact + Vite + Dexie · Cloudflare Workers + Hono · D1 + Drizzle · grammY · Astro · Vitest + Playwright · pnpm workspaces.
- **Working with Claude Code:** see [`CLAUDE.md`](CLAUDE.md) and `.claude/`.
- **Launching:** [`docs/runbooks/production.md`](docs/runbooks/production.md), after [`docs/testing/test-day.md`](docs/testing/test-day.md).

## Status (2026-12-23)

M0–M7 are built. What is left is clinic setup and checks on real phones, then the M8 pilot.

| Milestone            | State                                                                      |
| -------------------- | -------------------------------------------------------------------------- |
| M0 Foundations       | Signed off (2026-11-09)                                                    |
| M1 App core          | Built                                                                      |
| M2 Offline and sync  | Built; airplane-mode check on a real Android phone still owed              |
| M3 Approvals, bot    | Built; the Doctor has to link Telegram                                     |
| M4 Paper and imports | Sheets built; photo reading is not accurate enough to use (`docs/milestones/M4.md`) |
| M5 Patient bot       | Built; connect it in production, then show it on the website               |
| M6 Backups           | Built; needs the clinic's Google account and backup key                    |
| M7 Website           | Built; content, design approval and domain open                            |
| M8 Pilot             | Not started                                                                |
