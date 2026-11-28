# Open product decisions

Two questions from the November 26 review are still open. The code ships with today's behaviour but is built so either can change without a rewrite.

## 1. Unregistered crew policy

**Today:** when a credited person isn't on FilmHouse, the uploader types their name and the credit shows as **Unregistered crew** (plain text, no link). Uploads are never blocked, including for the required Director, Cinematographer and Editor.

**How it's kept flexible:**
- `credits.status` is free text, not a database enum. Current values (see `CREDIT_STATUS` in `src/constants.js`):
  - `unregistered`: a plain name
  - `pending`: a tagged member who hasn't answered yet
  - `confirmed`
  - `declined`

  New states (`invited`, `claimed`, …) can be added without a migration.
- Credits are saved with `saveCredits()` in `src/lib/credits.js`. It keeps each credit row and its status when a film is edited, so a later claim or invite flow can rely on stable credit ids.
- `credits.added_by` records who created each credit, so invites can be sent on the uploader's behalf.

**Options under discussion:**

| Option | What it would take |
| --- | --- |
| Invite links | Add `credits.invite_email` and a token table. Email the person a link; on sign-up, set `user_id` and `status = 'pending'` (or `'confirmed'`). |
| Claim on sign-up | After sign-up, match `unregistered` credits by name and email, and offer "Is this you?" using the existing notifications and `/credits/:id/respond`. |
| Stricter rules | Make `parseCredits()` reject unregistered names for required roles. It's one check, kept separate on purpose. |

## 2. "Inquire" button on film pages

**Today:** off. Behind the `FEATURE_FILM_INQUIRE=1` environment flag (`config.features.filmInquire`).

**How it's ready:**
- Direct messages take an optional context: `messages.context_type` (`'post'` or `'film'`) and `context_id`.
- `/messages/:username?film=<id>` opens a conversation with that film attached and a pre-filled opening line, which shows as a "Film" chip in the thread. Bulletins use the same mechanism with `?post=<id>`.
- With the flag on, film pages show **Inquire** next to "Report this film", opening a DM to the uploader with the film attached. A test covers both the on and off states.

To ship it, set `FEATURE_FILM_INQUIRE=1` on Render. No code change is needed.
