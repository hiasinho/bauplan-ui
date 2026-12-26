# Glass pavilion · site inspection

One workshop inspector can release the glazed sill for installation or hold it for a trade to repair. Use `bundle exec ruby test/readiness/server.rb inspections` and open `/`. The record lives only for this process.

- Open **Inspection** with the keyboard. Space checks a walk-through item without closing the menu. These checks are temporary. Choose **Edit inspection**, then Escape: focus should return to **Inspection**.
- Choose **Hold for repair**, write a note and save without a trade. Expect a 422 with the note intact and the saved decision unchanged. Assign Glazing, save and reload to verify the card.
- On a narrow touch screen, release the sill. The trade should disappear. The last repair assignment remains on file for the next hold.
- Without scripts, **Edit inspection** opens `/?edit=1`. All fields are visible. A hold still needs a trade; a release ignores any submitted trade. Only **Save inspection** writes the decision (`PATCH /inspection`).

Run `node test/readiness/inspections.cjs` for the whole sequence and inspect `build/readiness/inspections-*.png`.
