# Studio membership: acceptance criteria

One screen for a small design studio: my preferences, and who is on the team.

## Profile and notifications
- Name saves on blur, time zone saves on change. Status reads Saving, Saved or Not saved, and is announced.
- An invalid name is kept in the field with its reason; correcting it recovers without a reload.
- A network failure says so and offers the ordinary save button as the retry.
- Without JavaScript the same form submits with one primary button and redirects with a confirmation.
- Notification detail appears only when its switch is on. Hidden values are not submitted or overwritten.
  Without JavaScript the detail stays reachable.

## Team
- Every member shows name, email, role and state from the database. Long names and emails wrap.
- Change role and remove are separate native forms. Remove asks for confirmation.
- The server enforces permissions: only owners manage the team, the signed-in owner cannot be removed or
  demoted, and the studio always keeps an owner. Hiding a control is never the only guard.
- Refused and successful actions both say what happened.

## Quality
- One primary action per region. No custom CSS, classes or inline styles.
- Works at desktop and 390px touch widths, light and dark, keyboard only. No overflow, duplicate IDs or
  axe violations.
