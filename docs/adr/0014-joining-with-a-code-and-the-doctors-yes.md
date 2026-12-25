# ADR 0014: Joining with a code and the Doctor's yes

Date: 2026-12-25 · Status: accepted (owner's decision) · Replaces the enrolment, invite-link and
name-list parts of [ADR 0005](0005-first-doctor-setup-code.md). The setup code, PIN hashing, device
tokens and counting rules of ADR 0005 stay.

## Context

Until now anyone with the app's address saw the names of the people who work at the clinic, and could
sign in on any phone with a name and a PIN. The owner wants: one Doctor; only the Doctor adds and
removes people; a stranger gets nothing, not even a name; and nobody needs to be taught.

## Decision

**Adding a person.** The Doctor types a name and gets a code of 6 numbers, also as a QR code
(`#/join/<code>`: after `#`, so never sent in an address, and removed from the address bar at once).

1. The code belongs to one person, works once, and dies after 10 minutes. A newer code for the same
   person replaces the older one (`joins` has one row per person).
2. The new phone sends the code with a random 256-bit secret it made itself. The right code gives the
   answer "wait" and nothing else. Only the secret's hash is stored.
3. The Doctor's app asks "Is this Hana?". Nothing opens before **Yes**. **No** deletes the request and
   the code.
4. After the yes, the phone chooses a PIN of 4 numbers and only then gets a device token. The
   person's older phones are signed out, and their Telegram is unlinked (the old phone may be lost, and
   team messages hold patients' names); they link it again from the new phone.

A request waits one hour for the Doctor's answer, and one hour after the yes for the PIN.

**The Doctor's way back in.** A paper code: 12 characters without look-alikes (31 letters and digits,
about 59 bits), shown once, stored as a salted hash, used once. It asks for a new PIN, signs out all
the Doctor's other phones, ends everything the lost phone was letting in, tells the Doctor on
Telegram, and a new paper code is made. Making a paper
code needs the Doctor's PIN. Until the Doctor taps "I wrote it down", the app keeps asking.

**A PIN opens only the phone it was made on.** There is no sign-in by name and PIN any more, so 4
numbers are enough for the crew. The Doctor's PIN stays at 6. PINs made before this change keep working.

**Fingerprint.** WebAuthn with the phone's own reader, user verification required. It opens the lock
screen on the phone, offline, and replaces nothing on the server: the server knows nothing of it. The
app itself checks the challenge, the origin, the address hash, the user-verified flag and the signature.
It is tied to the web address, so after a change of domain it is turned on again (the PIN opens
meanwhile).

**Weak internet.** The phone makes the secret, and the device token is derived from it on the server.
If the answer to the last step is lost, the phone asks again with the same secret and gets the same
answer (15 minutes). The same holds for the setup link and the paper code, there until the phone is
first used, because a lost answer would otherwise shut the Doctor out.

An unanswered way in keeps its secret whatever else is tried on that phone, and the paper code is then
not checked first (it may be used up already). A PIN change whose answer was lost leaves both PINs
opening that phone until the change is repeated.

**What one phone keeps.** One person per phone: a second window never replaces who is in. Signing out
erases the phone and tells the server when it can be reached; an answer that arrives later puts nothing
back. The Doctor is not offered to sign out without a paper code. A tap on the lock screen is not use, and
turning the phone's clock back locks the app. Turning it forward does skip the five-minute wait after
five wrong PINs: the phone has no clock that can be trusted offline. That needs the phone in hand, five
guesses at a time; the answer to a lost phone is to sign it out from another one.

**Counting wrong codes.** As in ADR 0005, a try is counted before the code is checked.

| What                                  | Limit | Then                                        |
| ------------------------------------- | ----- | ------------------------------------------- |
| One phone, and its network, joining   | 5     | closed for joining: 5, 10, 20, 40, 80 min   |
| All wrong join codes together         | 10    | all open codes are cancelled; nobody locked |
| Paper code, per network               | 5     | closed for the paper code only, same steps  |
| A signed-in person's own PIN (server) | 5     | that person's PIN changes wait              |

The Doctor hears of a used paper code first, then of a waiting phone, then of wrong codes, and of wrong
codes at most once an hour: a flood of guesses can't hide the message that matters.

Joining counters never touch phones that are already in. A wrong, used, expired or cancelled code gets
the same answer.

## Threats considered

- **Guessed code.** At most 10 guesses in a million before all open codes die, and a right guess still
  only makes the Doctor's phone ask a question.
- **Stolen code** (read over a shoulder, a forwarded picture). The thief can only ask. The Doctor sees
  "Is this Hana?" and Hana's own phone says the code does not work: the Doctor taps No. The risk left is
  a Doctor who taps Yes without looking, so the question names the kind of phone and stands alone.
- **Stolen phone.** It locks after 24 hours without use; the Doctor removes the person or signs the
  phone out, and it erases itself at its next connection. A PIN learned from it opens no other phone.
  The lock is a screen, not encryption: someone who can read the phone's storage is outside what a web
  app can stop.
- **Lost Doctor's phone.** The paper code. If the paper is lost too, the person with the Cloudflare
  account makes a new one (`docs/runbooks/unlock-enrolment.md`).
- **Stolen paper code.** It takes over the clinic, so it is kept at home, works once, and its use is
  announced on Telegram. Telegram stays linked on purpose, or the alert could not arrive.
- **A stranger blocking the clinic.** Ten wrong codes from two networks cancel open codes: the Doctor
  makes a new one. Wrong codes from the clinic's own Wi-Fi close joining there for some minutes: use
  mobile data. Work on phones already in never stops.
- **A second Doctor.** Setup works only while there are no users, codes can only be made for crew, and
  no route changes a role.

## Consequences

- `invites` is dropped (migration 0011); `joins` and `recovery_codes` are new (0012).
- The server answers an address it does not have with `update_required`. The current app shows "please
  update". A signed-out copy from before this change is replaced by the new service worker as soon as
  it is online.
- Restoring a backup signs every phone out: the Doctor returns with the paper code (the newest one is
  kept through a restore; a used one never comes back to life) and gives the crew new codes. People
  removed after the backup stay out, and Telegram chats are as they were before the restore, so one
  unlinked since (a lost phone, a patient who left the bot) gets no names again.
- Rejected: Google sign-in (everybody has an account, so it keeps nobody out, and it needs internet).
