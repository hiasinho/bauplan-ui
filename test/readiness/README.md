# Local Rails workflows

These are development fixtures, not templates for deployment. Each process boots Rails 8.1 and Puma on a random loopback port, creates a temporary SQLite database, seeds invented records and serves local assets. Closing it discards the records. The membership fixture uses a cookie in place of sign-in. Do not expose these servers on a network.

From the repository root, install the development dependencies with `bundle install` and `npm install --ignore-scripts`. Run one command at a time, open the printed URL, then press Enter in the terminal to stop it. Add `?theme=dark` to the root URL for dark mode.

```sh
bundle exec ruby test/readiness/server.rb membership
bundle exec ruby test/readiness/server.rb inventory
bundle exec ruby test/readiness/server.rb inspections
bundle exec ruby test/readiness/server.rb drawings
```

- [Plan review workbench](workbench.cjs). Run `bundle exec ruby test/readiness/server.rb workbench`. Follow the status links, open a plan, post a short comment and correct the rejection. Set `X-West-Studio-Reviewer: noor@fernhill.example` for the lead's independent acceptance form.
- [Visit reports](commissions.cjs). Run `bundle exec ruby test/readiness/server.rb commissions`. Edit the note, date, score and areas. Add a follow-up, reload, then cancel. Check all four edits. Start again, choose Urgent and assign Noor. In a separate session with the fixture header `X-West-Studio-Role: dispatcher`, remove Noor at `/dispatch`. Confirm twice and follow the focused error link. Choose Priya and check that both records appear after reload. Try Routine without JavaScript or access instructions.
- [Site issues](issues.cjs). Run `bundle exec ruby test/readiness/server.rb issues`. Search by name or email and filter by priority. Change the note, priority and areas. Review, go back, then confirm. In a second session resolve the next issue before confirming in the first. Check that the editor skips it. If both people resolve the same issue, compare both notes and check the queue after reload.
- [Site briefs](briefs.cjs). Run `bundle exec ruby test/readiness/server.rb briefs`. Edit Garden court pavilion. Tab through Time zone and Notes. Change the notes, open Add site contact with Enter and immediately Tab into Contact name. Try an invalid email, then create the contact. Confirm the new selection and unsaved notes. Save with the other brief’s name to see a validation error, then correct it. Check the list before reloading and reopen the saved brief. Without JavaScript, open the contact page separately.
- [Drawing desk](review.cjs). Run `bundle exec ruby test/readiness/server.rb review`. Choose Changes requested, open A-502 and edit its reviewer. Clear the name, try a save, then correct it and check the updated result. Open Settings, change the reviewer name without saving it, and submit an invalid Studio email. Check that the reviewer draft survives the other form’s response. Try a direct editor URL and the archive confirmation without JavaScript.
- [Live drawing review](live/README.md). Run `node test/readiness/live/check.cjs` to check two independent sessions editing the same record over Action Cable.
- [Drawing register](drawings.cjs). Switch between English and German. Check the word order, follow the reviewer link and archive a drawing from the menu. Without JavaScript, use the confirmation page and its native form.
- [Glass pavilion](inspections.cjs). Open Inspection, try the temporary checks and edit the inspection. Hold the sill for repair without assigning a trade, recover from the error and save. Release it and check that the server ignores the inactive trade even without JavaScript. The card renders an authorized Ruby object with a project component; the actions use a project icon.
- [Studio settings](membership/JOBS.md). Change your name and tab out, change time zone, or turn off email. Clear your name to see a failed save, then correct it. Manage a teammate and check the seat count after removal. With scripts disabled, submit preferences explicitly.
- [Material store](inventory/JOBS.md). Filter by location, check the storage summary, select stock and request a count. Edit AD-0616 and set On hand to 1, below the reserved quantity. Correct the rejection and check the updated row. Without scripts, use the item link and save on the edit page. Bulk selection requires JavaScript.

## What to inspect

```sh
npm run readiness
SHOTS=1 node test/modules/adaptive_rails.cjs
```

Set `CHROME` if Chrome is not at `/usr/bin/google-chrome`. Inspect the screenshots under `build/readiness/` and `build/14-rails/`. The readiness command also exercises a small [form submission fixture](native_actions.cjs). Its deliberately missing and incorrect tokens must yield 422. The adaptive tests exercise the [Turbo draft policy](../../README.md#turbo-drafts). The inventory test uses a second page and sends a Turbo refresh message locally, not through an external broadcast service.

The screens use library layouts and controls. The application owns the save and refresh behavior. Only the [capacity meter](ui.rb) ships [specialized styles](ui.css) for its own markup. Compare its two consumers, [seats](seats.rb) and [space](space.rb). Discover it without opening its implementation:

```sh
bin/bauplan-ui -r test/readiness/ui.rb list --details
bin/bauplan-ui -r test/readiness/ui.rb contract capacity_meter --compact
bin/bauplan-ui -r test/readiness/ui.rb example capacity_meter
```

## What the experiments established

- Studio settings exposed a truncation problem. Wrapping text nodes keep each name and email readable at 320 and 390 px. The browser test checks the actual text boxes. After a successful save, check both the input and the name in the team list.
- The material store exposed three table problems. Long titles crowded the numbers, bulk controls scrolled out of reach, and a targeted Turbo morph hid the footer. The browser test checks the rightmost cell, the last selected row and an actual morphing replacement. Open `inventory-capacity.png` and `inventory-phone-last.png` to inspect the results.
- The first handoff (pallet spaces) included source access. Only the second handoff (seats) demonstrated discovery from documentation, the CLI and examples alone. Both use the same registered renderer, including its text legend and over-capacity state.

## Limits

The team fixture checks the acting owner on each request but does not serialize simultaneous changes by two owners. The inventory fixture models a single operator role. Two people saving the same item get last-write-wins behavior. A direct edit URL can remain in the address bar when the sheet closes; Cancel returns to the list. Without JavaScript, the list still shows selection boxes but has no bulk actions. The fixtures do not implement persistent drafts or a production sign-in system.

These workflows test composition, error recovery and handoff. They do not compare authoring speed or establish accessibility on physical devices. Inspect keyboard and touch behavior separately. The no-script checks exercise submissions and geometry; axe runs on script-enabled pages.
