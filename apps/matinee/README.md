# Matinee

A neighborhood microcinema at 16 Bell Street. Local development and disposable tests only. All films, artwork, people and screenings are fictional.

## Run from this directory

Requires the checkout's BauplanUI gem and the gems from `Gemfile.lock` (Rails 8.1). Install this app’s bundle first. With the gems cached, use `bundle install --local` for an offline setup. No asset pipeline or JS package installation is needed.

```sh
bundle install
bin/setup
bin/rails server -b 127.0.0.1 -p 3791
```

Open http://127.0.0.1:3791. Use invented details. Run setup again to reload local assets, recompile the theme from `config/theme.json`, migrate SQLite and add four days of screenings starting tomorrow (Eastern). Existing screenings and reservations stay put. Prices are whole dollars, fixed per screening. The SQLite files under `storage/` are separate for development and test. Boot discards inherited database URLs.

## Job and design plan

A visitor chooses a day and optionally a time window (`GET /?day=YYYY-MM-DD&period=early|late`), then a showtime, up to four seats, a name and email. No accounts; an opaque Rails session key owns every booking. My bookings shows only this browser's reservations. Nothing is paid or sent.

- GET a screening, then POST `booking[name]`, `booking[email]`, `booking[seats][]` for review. No autosave. Store a private draft, **not** a hold. Edit and resubmit with PATCH and the draft's lock version. Successful writes redirect with 303. Reload the review to see the same draft.
- POST Reserve only from a review. Recheck availability at the database. On conflict (409), identify lost seats, keep other choices and contact information, and offer the map again. Bad data (422) returns to the controls. Foreign drafts, bookings and cancellations are 404. GET cancellation review before DELETE releases all seats.
- Show a return to the program for empty results, full or closed screenings. Use ordinary links, browser loading / Turbo progress, native checkboxes and real form submissions. Without JS the review is the authoritative price. No offline save; a lost response requires checking My bookings. Keep focus visible, bring the error summary forward on rejected input. Wrap long names and email addresses.

Design target (0 fails, 1 workaround, 2 meets): speed (showtime → details → review → reserve), orientation (film/time/status), phone (first controls in 390×844, no overflow), recovery (inputs kept on rejection), keyboard (visible focus), touch (44px seats). A horizontal calendar and rows of film details would require sideways swiping on phones (2/2/1/2/1/1). Choose wrapping date/time links and illustrated film panels, then one map beside contact details that stack below on phones (target 2/2/2/2/2/2).

## How it works

The session cookie identifies a visitor, not a verified person. Another browser cannot view or cancel a booking, even with its URL. Clearing cookies loses access. Drafts are stored on review, not listed as reservations, and have no automatic cleanup. They are private but not encrypted at rest; do not use real contact details. If another tab changes a draft, the latest saved version wins; Matinee does not merge edits.

A single transaction sets `reserved_at` and inserts one admission per seat. A unique index on screening and seat decides concurrent attempts. On a collision, roll back the entire party, re-read availability and show the correction form. If the last seat goes during confirmation, offer the next available showing of the same film, when scheduled, carrying only the visitor’s own saved contact details. Cancellation removes both booking and admissions before showtime. Reservation and cancellation check showtime after acquiring SQLite’s writer lock. If the wait times out, the review stays open for a retry (503).

The only project renderer is `seat_map` in `config/initializers/ui.rb`. The center aisle, screen and seat shapes use `public/seats.css`, scoped to the renderer with public BauplanUI tokens. Native checkboxes work with Tab and Space. `public/seats.js` updates the live seat list and price; it neither holds nor submits anything. The program and receipts use the three local, original SVG prints in `public/prints/`.

## Verification

After setup, with the repository's existing `playwright-core` and Chrome at `/usr/bin/google-chrome`:

```sh
bundle exec bauplan-ui doctor
bundle exec bauplan-ui -r config/initializers/ui.rb example seat_map
bin/rails test
bin/browser
```

Rails tests migrate the separate test database and roll back their changes. Lock tests use a second SQLite writer and remove their own fixtures instead. The browser runner starts its own loopback Puma on an assigned port, freezes time at March 10, 2030, seeds a unique disposable SQLite file, and removes it after shutdown. It verifies a delayed confirmation conflict, a separate pair of parallel reservations (one 303, one 409), privacy, validation, editing, reloads, cancellation and keyboard-only booking without JS. It prints a unique evidence path under the repository’s `build/291-matinee/`.

Built demo, self-assessed against the six targets: 2/2/2/2/2/2 for the tested journey. See `program.png`, `filtered-open.png`, `seats-focus.png`, `contact-error.png`, `seat-conflict.png`, `phone-seat.png` and `phone-review-long.png`. Both desktop and emulated 390×844 touch use light and dark screenshots. Coverage is local Chrome, not a physical phone, screen reader test, production login or load test.
