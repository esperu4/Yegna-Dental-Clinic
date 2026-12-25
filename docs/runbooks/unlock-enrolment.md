# Runbook: someone cannot get in

ADR 0014. Phones that are already in keep working whatever happens here.

## A crew member

| What they see                        | What to do                                                                                                                      |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| New phone, lost phone, forgotten PIN | The Doctor: **Settings → Your crew** → the name → **New phone for …**. The person types the 6 numbers; the Doctor taps **Yes**. |
| "That code does not work"            | Codes work once, for 10 minutes, and a newer one replaces the older. Make a new one.                                            |
| "Closed. Too many wrong codes"       | That phone, or its Wi-Fi, had five wrong codes. Wait the minutes shown, or use mobile data instead of the Wi-Fi.                |
| "This code has ended"                | The Doctor tapped **No**, or nobody answered for an hour. Make a new code.                                                      |

## The Doctor lost the phone

1. Open the app on the new phone → **I am the Doctor, I have a paper code** → type the code from the paper.
2. Choose a new PIN. Write down the new paper code: the old one no longer works.
3. The old phone is signed out and erases itself when it next connects.

## The Doctor lost the phone **and** the paper

Only the person with the clinic's Cloudflare account can help. Be sure it really is the Doctor who
asks (see or call them): this code opens the whole clinic. Run in a real terminal, from the repo root,
logged in with Wrangler:

```sh
pnpm --filter @yegna/api paper-code --to production
```

It replaces the paper code and shows the new one once. Read it to the Doctor over the phone; do not
send it in a message. Then follow the steps above.

## Clearing the closed doors

If waiting is no option. Keys are hashes; nothing personal is shown. Replace `staging` as needed.

```sh
pnpm --filter @yegna/api exec wrangler d1 execute DB --remote --env staging \
  --command "SELECT key, failures, locks, locked_until FROM auth_attempts WHERE locked_until > unixepoch() * 1000"
pnpm --filter @yegna/api exec wrangler d1 execute DB --remote --env staging \
  --command "DELETE FROM auth_attempts"
```

If the doors close again within minutes, someone is guessing. They cannot get in without the Doctor's
yes, so nothing is urgent. `audit_log` rows with `action = 'lockout'` or `'codes_cancelled'` show when.
