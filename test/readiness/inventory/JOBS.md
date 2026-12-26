# Material store: acceptance criteria

A stock controller at an architecture workshop keeps one screen open all day, on a desk or walking the racks with a phone.

## Jobs

1. **Find an item.** Search by name, SKU or supplier and narrow by location. Views, filters and order live in the URL, so a reload, a saved edit or a bulk action returns to the same list. An empty result says so and offers a way out.
2. **Spot trouble.** Free stock is on hand minus reserved. Items out of stock or at their reorder threshold are labeled in words, not by color alone.
3. **Correct a record.** The item name opens a sheet without losing the list. A rejected save (422) keeps every typed value and points at the field. A save updates the row, closes the sheet, confirms, and returns focus to that row.
4. **Set a reorder threshold.** Threshold and quantity apply only while automatic reorder is on. Turning it off keeps the stored values.
5. **Ask for a count.** Select rows, then request or clear a count for all of them.

## Conditions

- A live refresh caused by someone else's change updates the list. It does not discard an open draft or the current selection, and does not reopen a closed sheet.
- Row identity follows the record when the order changes.
- Without JavaScript: filter, open, edit, correct an error and save. Bulk selection needs JavaScript.
- On a phone the bulk actions stay in view down to the last selected row.
- Everything works by keyboard and by touch at 390 px, with long names, in light and dark.
- One primary action per region: Apply (filters), Request count (selection), Save changes (sheet).
- Core nodes and Rails helpers only. No custom CSS, classes or library selectors.

## Capacity summary

`capacity_summary` returns nodes placed between the page header and the filters; it covers the chosen location or all locations regardless of search terms. Count in pallet spaces: `Location#capacity` in total, `Location#stored` occupied by items and `Location#held` reserved for inbound deliveries. The rest is free.
