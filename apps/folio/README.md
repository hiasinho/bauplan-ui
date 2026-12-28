# Folio

Estimates for a print shop. A clerk prices a job line by line, reads it back as the client will, and sends it for approval. A shop manager approves or declines. Built with Rails 8.1 and BauplanUI from this checkout.

Local demo only. People, clients and jobs are invented and there are no passwords, so the app refuses to boot outside development and test.

## Run

```sh
bundle install            # install Folio’s bundle from this directory
bin/setup                 # assets, theme, database, seeds; safe to run again
bin/rails server          # http://127.0.0.1:3792, or set PORT
bin/rails test            # models, permissions, conflicts, complete HTML
bin/browser               # real Chrome; screenshots go to tmp/screenshots
```

`bin/browser` uses `playwright-core` from the repository root and `/usr/bin/google-chrome`. Each run starts its own server on a free loopback port with a new database under `tmp/browser`, and removes both. `DATABASE_URL` and `*_DATABASE_URL` are ignored; the databases are fixed files in `storage/`.

## The job

| Person | Can |
| --- | --- |
| Ines Varga, Tomas Reyes (clerks) | Prepare, send and bring back their own estimates |
| Odile Brandt (manager) | Approve, or decline with a note |

Everyone can read every estimate. Status goes draft → awaiting decision → approved or declined. A clerk can bring back a sent or declined estimate. An approved estimate and its lines are read-only.

**Money.** Quantities have up to 2 decimals and unit prices up to 4. Each line is rounded half up to a whole cent, then tax is worked out on the subtotal and rounded once. Totals sent by a browser are ignored. `0,085` is refused, not read as 85.

**Worksheets.** Editing happens in a worksheet that stores exactly what was typed, valid or not. Review, Back to edit, reload and leaving keep it. Filing writes the estimate.

## Who wins when two people, or two tabs, write

- Every worksheet write names the `edition` it was based on. It is checked and increased under a row lock. This covers background saves, all buttons, filing and discarding.
- Sending files only the edition shown on the review page. Otherwise it answers 409 and shows the latest version.
- An editor that fell behind gets 409 with its text intact and two choices: open the other version, or replace that exact version. A finished worksheet answers 410, also with the text.
- Decisions and "Bring back" name the estimate's `revision`. A stale one is refused, says what happened, and keeps the manager's note.
- The script sends one write at a time. After a refused or failed save, links, Back and reload ask before leaving.

## Custom code

- `config/theme.json`: compiled by `bin/setup` to `public/bauplan-ui/theme.css`.
- `config/initializers/ui.rb` and `folio.css`: two components, the press sheet with crop marks and the line ledger. The ledger exists because `table` has no column widths, so descriptions ended up narrower than quantities. Both hold built-in nodes only.
- `folio.js`: background saving, live server totals and the leave guard. It loads before Turbo so that its Back guard runs first.

Without JavaScript every task works through buttons. There is no background saving, live total or leave warning, and Discard does not ask first.

## Known gaps

- Clients are seeded. There is no screen to add one.
- The list shows the newest 50 matches and has no further pages.
- No PDF, email or client-facing page.
- Checked in Chrome only, and not with a screen reader.
