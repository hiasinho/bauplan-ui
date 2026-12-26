# Building Rails applications with BauplanUI

For agents writing a new application with BauplanUI 2.1.0 or later; parts marked 2.2, 2.3, 2.4 or 2.5 need that release or later. [Install the library](../README.md#rails) and the [agent skill](../README.md#agent-skill) first. Rewriting an existing screen comes [last](#rewriting-an-existing-screen).

BauplanUI renders and validates interface trees. Your application owns routes, permissions, persistence, autosave and the words on screen. A valid tree says nothing about whether someone can do their job with it.

Work in this order: discover, specify the job, set usability criteria, design, build, prove, hand off.

## 1. Discover the public surface

Ask the installed version what it has. Do not work from memory or library source.

```sh
bundle exec bauplan-ui list --details
bundle exec bauplan-ui contract NODE --compact   # one node at a time
bundle exec bauplan-ui example NODE
bundle exec bauplan-ui -r config/initializers/ui.rb contract review_card --compact
```

If a node or option in this guide is missing, your installed release does not have it. Use what the contract shows. A `-r` file must load without booting Rails; otherwise read `BauplanUI.contract` inside the app.

| Need | Use |
| --- | --- |
| Edit a record | `bauplan_ui_form(tree, model: record)`, controls bound with `attribute:` |
| Edit a record in ERB | `form_with model: record, builder: BauplanUI::FormBuilder` |
| A form inside a larger tree, such as filters | `{ui: :form, url:, method:, id:, children:}`, controls with `name:` |
| Fields that depend on one control | `{ui: :conditional, source:, checked:}` or `equals:` |
| Keep input during a background Turbo morph | `data: {preserve_draft: true}` on the Rails form |
| A pattern used twice | `BauplanUI.compose` with `description:` and `example:` |
| A project component with its own markup (2.4) | [Project component guide](COMPONENTS.md), `bauplan-ui tokens` and `preview` |
| A toggle or separate dialog from a menu (2.2) | Menu item `checked:` or `dialog:` |
| Confirm a menu choice first (2.3) | Menu item `dialog:` naming an [`alert_dialog`](../README.md#menu-confirmations) |
| A linked field hint or emphasis inside a link (2.5) | [Inline text](../README.md#inline-text); keep option hints and control labels plain |
| A link or emphasis inside a sentence (2.3) | [Inline text](../README.md#inline-text); translated sentences with `BauplanUI.inline` |
| Library strings in another language (2.3) | `bauplan_ui.` [I18n keys](../README.md#translations); English otherwise |
| A project glyph (2.2) | `BauplanUI.register_icon` |
| A renderer for an application object (2.2) | `register` with `{ruby: NamedClass}`; Ruby only, portable data first |

- **`form`:** `method` is required: `get`, `post`, `put`, `patch` or `delete`. It also takes `data` and `aria`. Never nest forms, or put a `form` node inside `bauplan_ui_form`. Rails rendering supplies CSRF; standalone output is illustration only. Put `formnovalidate: true` on a submit button that should skip browser validation. The server still validates.
- **`conditional`:** `source` is the rendered ID of one checkbox, switch, select, input or, from 2.2, radio group. Read it from the HTML rather than guessing. Inactive fields sit in a hidden, disabled fieldset, so they are not submitted. Without JavaScript they stay reachable and may arrive anyway. Enforce the rule on the server both ways. `legend:` is optional.

Use a recipe to combine built-ins and a registered leaf for something like a scaled diagram. Register each once at boot. Supply a description and a runnable example. From 2.5 use [custom openers](../README.md#custom-openers) for a marker or note that opens an overlay and [render_phlex](../README.md#phlex-components) for an existing Phlex component. For a custom overlay button, project icons and the Ruby-object boundary, see [project components](../AGENT.md#project-components). Style only elements the renderer owns. From 2.4, use `bundle exec bauplan-ui tokens` to choose public properties such as `var(--bpu-ink)` and `var(--bpu-space-md)` inside `.bpu`. Keep geometry in the app, derive local aliases from public tokens and never set `--bpu-*` yourself. Change the theme once, not on individual screens.

## 2. Specify the job

Write this before choosing components. Half a page is enough. Example for West studio:

**Job.** A studio member records a review of one room while looking at its plan, and can say a site visit is needed.

**Words.** Review (not ticket), room, summary, site visit, "Save review". Use them in routes, labels, errors and empty states.

**Routes.**

| Request | Result |
| --- | --- |
| `GET /projects/:project_id/reviews` | List, newest first |
| `GET /projects/:project_id/reviews/new` | Form |
| `POST /projects/:project_id/reviews` | 303 to list, or 422 form |
| `GET /reviews/:id/edit` | Form |
| `PATCH /reviews/:id` | 303 to list, 422 invalid, 409 stale |

**Permissions.** Checked on the server for every request; a hidden button is not a permission.

- Signed out: redirect to sign-in.
- Not a project member: 404.
- Member: list and create. Only the author edits; other members get 403.
- `room_id` must belong to the project.

**Autosave.** Edit screen, summary only, in the app's own Stimulus controller. Trigger: 2 seconds after the last input. One request at a time; pressing Save cancels the pending one. It sends `PATCH /reviews/:id` as JSON with the CSRF token, `review[summary]` and `review[lock_version]`. The reply returns the new `lock_version`, which the controller writes into the form. Status reads "Saving…", "Saved 14:02" or "Not saved. Your text is still here." New reviews do not autosave.

**Submitted by Save.** `authenticity_token`, `_method=patch` on edit, and:

```ruby
params.expect(review: [:room_id, :summary, :needs_visit, :visit_on, :lock_version]) # Rails 8
```

`needs_visit` is `"0"` or `"1"`. `visit_on` is absent when the condition is off with JavaScript, and may be present without it. The model clears `visit_on` unless `needs_visit`, and requires it when true.

**States and edges.**

| Case | Expected |
| --- | --- |
| No reviews | "No reviews for West studio yet" and one "New review" action |
| No rooms | Say a room is needed first and link to where it is added. No dead form |
| Invalid save | 422, summary linked to fields, every typed value kept |
| Stale save | 409, explain that someone saved first, keep the typed text |
| Network failure | Autosave status says not saved; Save still works |
| Session expired | Autosave reports failure and never claims "Saved" |
| Long room name, 2,000-character summary | Wraps; no horizontal page scroll |

**Without JavaScript.** Links navigate, Save posts, errors redisplay, the date field is reachable. There is no autosave and no draft keeping, so keep the explicit Save.

**Navigation and drafts.** The list links to new and edit. "Cancel" is an ordinary link to the list. The new form [protects unsaved input during background Turbo morphs](../README.md#turbo-drafts). That protection does not persist data across visits. State what must survive Back, Turbo navigation, reload and tab close, and what must be gone after a successful save or sign-out. Test each. If the draft policy does not cover one, say so or build it; do not assume it.

## 3. Set usability criteria, then score designs

Fix the criteria and pass marks before drawing anything. Score 0 (fails), 1 (hesitation or workaround) or 2 (meets). Every criterion must reach 2 to ship, unless the owner accepts a named gap.

| Criterion | Meets when |
| --- | --- |
| Speed | From the list, a review without a visit takes: New, room, summary, Save |
| Orientation | Project, task and save state are readable as text on every screen |
| Small screen | At 390×844, room and summary are visible without scrolling; no sideways page scroll |
| Recovery | No failure loses typed input |
| Keyboard | The job completes without a pointer, with visible focus |
| Touch | Targets are about 44 px in a coarse-pointer context |

Outline two layouts as short lists of regions in reading order. Score both on what an outline can show, pick one and note why. Score the built screen again from evidence, not intent.

## 4. Design with restraint

- One primary action per region, named for the result: "Save review".
- Order by the job: context, the fields in the order people think, then actions.
- Start with a single column at `width: :form`. Add an aside only for something read while typing.
- Use a card to group a decision, not to decorate. No metrics, icons or badges without a question they answer.
- Use `person` for a compact identity when truncation is acceptable. For a full address or legal name, compose `avatar` and wrapping `text`. Test with the longest real format.
- Use a visible link in a table cell when opening the record has to work without JavaScript. A clickable row alone depends on the enhancement script.
- Show help where mistakes happen. Delete text that repeats the label.

## 5. Build

```erb
<%= bauplan_ui_form({
  ui: :page, width: :form,
  header: [{ui: :page_header, title: "New review", description: @project.name}],
  main: [
    {ui: :error_summary},
    {ui: :native_select, attribute: :room_id, label: "Room", placeholder: "Choose a room",
     options: @project.rooms.map { |room| {value: room.id.to_s, label: room.name} }},
    {ui: :textarea, attribute: :summary, rows: 6},
    {ui: :switch, attribute: :needs_visit, label: "Needs a site visit"},
    {ui: :conditional, source: "review_needs_visit", checked: true, legend: "Site visit",
     children: [{ui: :input, attribute: :visit_on, type: :date, label: "Visit date"}]},
    {ui: :cluster, children: [
      {ui: :button, type: :submit, variant: :primary, label: "Save review"},
      {ui: :link, label: "Cancel", href: project_reviews_path(@project)}
    ]}
  ]
}, model: @review, url: project_reviews_path(@project), data: {preserve_draft: true}) %>
```

Collections are authorized before they reach the tree. Trees and method names never come from request params. Render inside `.bpu`, install the CSS and JavaScript, and include `csrf_meta_tags`.

On autosave, update just the status and other read-only views when possible. A Turbo Stream that replaces the form can overwrite input typed while the save was in flight. Test slow saves and out-of-order responses separately.

The edit view binds `lock_version` with `{ui: :hidden_field, attribute: :lock_version}` and gives its status line a Stimulus target and `aria: {live: "polite"}`.

## 6. Prove it

For project components (2.4), follow [the preview steps](COMPONENTS.md#4-preview-every-project-registration) first. Run `bundle exec bauplan-ui -r config/initializers/ui.rb preview` with project `--css` files and `--states` for open controls. Inspect the report and screenshots across themes, densities and input modes. The offline examples do not exercise app routes, permissions or persistence.

Run the app with disposable records, never real ones.

1. **Request tests:** each permission row, each status code, a foreign `room_id`, `visit_on` sent with `needs_visit=0`, and the exact permitted params.
2. **View or system tests:** bound forms render only with a real model, so test them in Rails, including invalid redisplay.
3. **Browser:** empty, filled, invalid, saving, failed and long-content states. Wide and 390×844, light and dark. Open the screenshots and look at them.
4. **Keyboard:** tab order, visible focus, the switch and conditional fields, focus on the error summary.
5. **Touch:** a coarse-pointer context, not just a narrow window.
6. **JavaScript off:** complete the job.
7. **Navigation:** Back, Turbo return, reload, and the draft rules above.

`bauplan-ui check --all` and `lint` help with resolved JSON trees. From 2.3, `lint` also flags an `equals:` that no option of its radio group or select has. They do not replace these steps. Automated checks do not replace a screen reader or a person doing the job.

## 7. Hand off

Leave a short note beside the feature: the job spec, final scores with screenshot paths, commands that rerun the tests, what was not tested and any known gaps.

Then try cold reuse. Give a fresh agent or colleague only the repository and that note, and ask for a small change such as adding "Follow-up owner". If they need your chat history, fix the note or the code.

## Rewriting an existing screen

Start from the job, not the old markup.

1. Record what the screen does today: routes, permissions, params, side effects, keyboard behaviour, no-JavaScript behaviour. Capture screenshots.
2. Write the job spec. Mark each old behaviour keep, change or drop, and get drops and changes approved.
3. Pin kept behaviour with tests before editing.
4. Build as above, preserving URLs and parameter names unless a change was approved.
5. Compare before and after against the same criteria. Looking newer is not a result.
