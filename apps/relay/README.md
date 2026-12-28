# Relay · 103.7 FM

A local volunteer rota for an invented community radio station. See who is on air and what’s next for you; hand your shift to another volunteer without leaving the station uncovered.

## Run locally

From `apps/relay/` with the checkout’s Ruby:

```sh
bundle install
bin/setup           # installs BauplanUI assets and prepares/seeds local SQLite
bin/rails server -b 127.0.0.1 -p 3793
```

Open `http://127.0.0.1:3793`. Choose **Nina Santos**, then open **After the Market** → **Ask for cover**. Add a note and post the request. You can withdraw it while it’s open. To cover for someone else, use **Cover desk**, read their handover, then claim the shift. Switch between Nina, Omar Reed and Jules Park using the profile button in the header. The chooser is deliberately passwordless; this is not production authentication.

- **My week** shows the current presenter, your next shift, and your own assignments grouped by day.
- **On air** is the station’s broadcast rundown, with day navigation and a shareable `?date=YYYY-MM-DD` URL. Off-air duties still count against your availability.
- **Cover desk** is the exchange queue. Try **The Long Way Home** as Nina to see a conflict, **Lunch on the Dial** to see two back-to-back shifts work, or **Midnight Library** as both Nina and Jules to see a competing claim.

The fictional clock is fixed at Tuesday, Dec 29, 2026, 10:20 am Central. There is no live audio, polling, calendar integration or remote font. Running setup again leaves existing exchanges intact. Development and test use fixed files in `storage/`; Rails boot ignores inherited `DATABASE_URL` and `*_DATABASE_URL` settings. Keep the demo bound to loopback.

## What the server guarantees

| Action | Permission and outcome |
| --- | --- |
| Choose a profile | POST a known staff slug; replace the demo session. |
| Ask for cover | Only the current owner of a not-yet-started shift. Only `offer[note]` is accepted (required; up to 500 characters). POST success is 303; invalid notes are redisplayed on 422. A duplicate request is 409 with the attempted note retained. |
| Withdraw | Only the volunteer who posted the still-open request. The shift stays on their rota. |
| Claim | A different volunteer with no overlapping duty. A stale offer or overlap is 409; a self-claim is 403. The original host stays assigned until a successful claim. |
| Review a handover | All signed-in volunteers can see open requests. A closed handover is visible only to the person who posted it and, if claimed, the person who claimed that request. The handover shows who is on the rota now, even after another exchange. |

A claim changes the shift assignment and closes its exact offer atomically. Each exchange acquires the SQLite writer lock before checking state, including conflicts across different offers. A database index disallows two open offers for one shift. Busy lock timeout returns 503 without a partial exchange. All writes are CSRF-protected native forms; Turbo handles navigation and validation redisplay when available. No autosave: a failed validation keeps the note, but a note you haven’t posted doesn’t survive leaving the editor. If a shift is no longer yours, the editor is no longer accessible.

## Verify

```sh
bin/rails test
bin/browser
bundle exec bauplan-ui doctor
```

`bin/browser` uses the checkout’s `playwright-core` and `/usr/bin/google-chrome` on Linux. It starts and stops its own loopback Puma, opens one Chrome instance with independent staff contexts, and migrates/seeds a disposable SQLite under `tmp/`; it does not touch the development or test data. Screenshots and `journey.log` go to the printed `build/291-relay/browser-*` path. The race test holds both independent browser POSTs until they are ready, releases them together, expects one 303 and one 409, then reloads the rota and checks handover permissions.

The trial reviewed desktop light and a 390×844 coarse-pointer phone with `data-theme=dark`, including the long-title conflict, native disclosure opened by keyboard, unobstructed focus, focused 422 error summary, and saved results after reload. The same browser run also posts, claims and withdraws with JavaScript off. It does not cover assistive technology or other browser engines.

## UI authoring

Relay uses public BauplanUI nodes and Rails helpers. The shell serves all three routes; the week uses compact shift rows, while the broadcast rundown uses a chronological timeline. There is no application CSS beyond the compiled violet/warm theme, no custom renderer and no application JavaScript. `public/relay-signal.svg` is original static artwork. Recompile the theme after changing its JSON:

```sh
bundle exec bauplan-ui theme config/relay-theme.json > public/relay-theme.css
```
