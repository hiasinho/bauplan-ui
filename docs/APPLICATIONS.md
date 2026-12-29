# Building Rails applications with BauplanUI

For agents building a new Rails application. [Install the library](../README.md#rails) and the [agent skill](../README.md#agent-skill) first.

BauplanUI renders and validates interface trees. Your application owns routes, permissions, persistence, autosave and the words on screen. A valid tree says nothing about whether someone can do their job with it.

**Match the job, not an old interface.** Build complete tasks with interaction equivalence using native BauplanUI components before custom renderers, rather than reproducing legacy CSS or old chrome.

Work in this order: discover, specify the job, set usability criteria, design, build, prove, hand off.

## 1. Discover the public surface

Ask the installed version what it has. Do not work from memory or library source.

```sh
bundle exec bauplan-ui guide screens              # also: forms, overlays, actions, workflows
bundle exec bauplan-ui list --details --kind screen,layout,group
bundle exec bauplan-ui contract NODE --compact    # one node at a time
bundle exec bauplan-ui example NODE
```

The detailed list is one JSON object, not JSON Lines. Parse the whole output or grep for an entry by name. Stop as soon as you have a pattern and its contract. For a trusted project registration, put `-r config/initializers/ui.rb` before the command; that file must load without Rails. Otherwise read `BauplanUI.contract` in the booted app. Trust the installed contract over this guide.

| Need | Use |
| --- | --- |
| Edit a record | `bauplan_ui_form(tree, model: record)`, controls bound with `attribute:` |
| Edit a record in ERB | `form_with model: record, builder: BauplanUI::FormBuilder` (`f.input`, `f.textarea`, etc.) |
| Style ordinary Rails form helpers (`select_tag`/`options_for_select`, time zone aliases) | `<body class="bpu" data-bpu-fields>` once in layout, `data: {bpu_fields: true}` per form, or opt out with `data-bpu-fields="false"` |
| Put a nonmodal inspector next to the work | `dock`: typed `panel:`, typed `main:` or Rails block; panel becomes a disclosure above the work when narrow |
| Switch between bookmarkable views or filters | `segment_nav`: GET links; set `current: true` from the request. Use `tabs` for panels already on the page, `segments` for a field value |
| Switch workspace or add a row action in the sidebar | On `app_shell`/`sidebar`, put a menu in `switcher:` and a separate control in a top-level destination's `trailing:`. Keep essential actions on the page too; collapsed rails hide the controls |
| Open the same nonmodal panel from separate controls without JS | `popover_panel` with `id:`, `label:` and typed `children:` or Rails block; standalone `button` with `popover_target:` matching the panel ID |
| A form inside a larger tree, such as filters | `{ui: :form, url:, method:, id:, children:}`, controls with `name:` |
| Submit fields to a sibling form without nesting | `form: :id` on `input`, `textarea`, `native_select` or `button` |
| Attach Stimulus hooks to the native `<dialog>` | `dialog_data:` on `dialog`, `sheet`, `drawer` (`data:` stays on the wrapper) |
| Keep sheet actions clear while scrolling | Typed `footer:` on `sheet` (pins below a scrolling body automatically; scrolls with the sheet when tight) |
| Attach Stimulus/Turbo hooks to a bound `item`'s link or button | `primary_data:` on `item` with `href:` or `action:` (`data:` stays on the row root) |
| Tune local table search vs query the database | `data_table` column `searchable: false`, cell `search_text:` exact override; server GET `form` + `search: false` (or `table`) for full datasets |
| Fields that depend on one control | `{ui: :conditional, source:, checked:}` or `equals:` |
| Break one long form into steps | `form_steps` inside the form; `bundle exec bauplan-ui guide workflows` |
| Keep input during a background Turbo morph | `data: {preserve_draft: true}` on the Rails form |
| A reusable decision workflow or repeated pattern | A helper returning a tree, or `BauplanUI.compose` (see [`examples/decision_dialog.rb`](../examples/decision_dialog.rb)) instead of private markup |
| A project component with its own markup | [Project component guide](COMPONENTS.md), `bauplan-ui tokens` and `preview` |
| A menu choice with a specific job | GET `href:` + `current: true` for the current page; `checked:` for a toggle; `form:` to submit an external form by ID; `dialog:` to open a separate dialog (e.g. [`alert_dialog`](../README.md#menu-confirmations)) |
| A linked field hint or emphasis inside a link | [Inline text](../README.md#inline-text); keep option hints and control labels plain |
| A link or emphasis inside a sentence | [Inline text](../README.md#inline-text); translated sentences with `BauplanUI.inline` |
| Library strings in another language | `bauplan_ui.` [I18n keys](../README.md#translations); English otherwise |
| A project glyph | `BauplanUI.register_icon` |
| A renderer for an application object | `register` with `{ruby: NamedClass}`; Ruby only, portable data first |

- **`form`:** `method` is required: `get`, `post`, `put`, `patch` or `delete`. It also takes `data` and `aria`. Never nest forms, or put a `form` node inside `bauplan_ui_form`. Typed `input`, `textarea`, `native_select` and `button` accept `form: :id` to submit and validate with a sibling form instead of an enclosing one (file inputs need multipart on the owning form). Rails rendering supplies CSRF; standalone output is illustration only. Put `formnovalidate: true` on a submit button that should skip browser validation. The server still validates.
- **`conditional`:** `source` is the rendered ID of one checkbox, switch, select, input or radio group. Read it from the HTML rather than guessing. Inactive fields sit in a hidden, disabled fieldset, so they are not submitted. Without JavaScript they stay reachable and may arrive anyway. Enforce the rule on the server both ways. `legend:` is optional.

Use native components first, then compose built-ins without CSS. For a reusable decision workflow with its own form, start from [`examples/decision_dialog.rb`](../examples/decision_dialog.rb) rather than private markup. See the [project component guide](COMPONENTS.md) before adding a custom renderer or CSS.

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

**Choose one form or a draft handoff.** If the job ends in one submission, keep one Rails form and group long work with `form_steps`. If someone must leave the form (for example, to pick or create a contact), inventory every field, including uncommitted choices, notes and dates. Map what travels to the next route and what must return; ask before narrowing that scope. Persist permitted fields in a Rails draft tied to the authorized record and actor, separate from the final write. Make Cancel on the detour return to the editor with its edits restored. Reauthorize the draft and its choices on return and final save, and check the record's lock version; draft IDs and hidden fields are not permission. See the [commission workflow](https://github.com/hiasinho/bauplan-ui/blob/v2.10.0/test/readiness/commissions.rb) for a greenfield example.

**Return to the updated queue.** Revalidate affected rows from the server after saves or concurrent changes (409 or removed records); check each workflow using a shared controller. Specify where keyboard focus lands after a morph, save, overlay close or list change: the triggering edit link when it survives, otherwise the next logical row or heading. [Background Turbo draft protection](../README.md#turbo-drafts) is not a handoff between forms or routes.

## 3. Set usability criteria, then score designs

Fix the criteria and pass marks before drawing anything. Score 0 (fails), 1 (hesitation or workaround) or 2 (meets). Every criterion must reach 2 to ship, unless the owner accepts a named gap.

| Criterion | Meets when |
| --- | --- |
| Speed | From the list, a review without a visit takes: New, room, summary, Save |
| Orientation | Project, task and save state are readable as text on every screen |
| Small screen | At 390×844, room and summary are visible without scrolling; no sideways page scroll |
| Recovery | No failure loses typed input |
| Keyboard | The job completes without a pointer, with visible focus never covered by sticky bars, footers or overlays |
| Touch | Native mobile density in a coarse-pointer context (~44 px targets, readable spacing) |

Outline two layouts as short lists of regions in reading order. Score both on what an outline can show, pick one and note why. Score the built screen again from evidence, not intent.

## 4. Design with restraint

- **Match the job, not an old interface.** Deliver interaction equivalence (keyboard, submission, validation, recovery) with native components rather than reproducing legacy CSS, private markup or old chrome.
- One primary action per region, named for the result: "Save review".
- Order by the job: context, the fields in the order people think, then actions.
- Start with a single column at `width: :form`. Add an aside only for something read while typing.
- Use a card to group a decision, not to decorate. Buttons and disclosures can add `detail:` and a `badge: {label: "3"}` when useful. Keep `accordion` titles and `collapsible` labels link-free; put links and other controls in the body.
- Give an `empty` state the right heading level (`level: 2` for a section immediately under the page title; default is 3). For custom renderers use public status pairs such as `--bpu-status-warning` on `--bpu-status-warning-surface`, with a readable text label so color isn't the only cue.
- Use `data_table` local search only for loaded rows: mark non-searchable columns `searchable: false` and use per-cell `search_text:` when an exact string should override cell text and value (`""` excludes that cell). For shareable, paginated or database-wide search, query in Rails with a GET `form` and use `table` (or `search: false` on `data_table`).
- Use `person` with `label:` for the full name and `detail:` for the email address. Both wrap in narrow table cells. Check the longest address beside real actions.
- Use a visible link in a table cell when opening the record has to work without JavaScript. A clickable row alone depends on the enhancement script.
- Show help where mistakes happen. Delete text that repeats the label.

## 5. Build

### Put the shell in the Rails layout

Include `BauplanUI::Helper` in `ApplicationHelper`. Choose one asset setup:

**Propshaft:** add the gem's public assets in `config/initializers/assets.rb`:

```ruby
Rails.application.config.assets.paths << BauplanUI.asset_path
```

In the layout head, load the library before app assets (including any theme override):

```erb
<%= stylesheet_link_tag "bauplan-ui/bauplan-ui" %>
<%= stylesheet_link_tag :app %>
<%= javascript_include_tag "bauplan-ui/bauplan-ui", defer: true %>
```

Add `javascript_include_tag "bauplan-ui/theme", defer: true` only for browser theme generation. Skip `bauplan-ui install` with Propshaft.

**Static files:** run `bundle exec bauplan-ui install` and load `/bauplan-ui/bauplan-ui.css` and deferred `/bauplan-ui/bauplan-ui.js`. Load `/bauplan-ui/theme.js` only for browser theme generation. `bundle exec bauplan-ui doctor [DIRECTORY]` checks installer output bytes only, not Rails assets or the browser.

Put this in `app/views/layouts/application.html.erb`, on `<body class="bpu" data-bpu-fields>`. Include `csrf_meta_tags` in the head.

```html+erb
<%= bauplan_ui ui: :app_shell, brand: {title: "West studio", href: "/"},
      label: "Studio navigation", groups: [{links: [{label: "Projects", href: "/projects"}]}] do %>
  <%= yield %>
<% end %>
```

Opting in once with `<body class="bpu" data-bpu-fields>` styles ordinary Rails form helpers (`form_with`, `text_field`, `select_tag`/`options_for_select`, checkboxes, submit buttons) without changing labels, error rendering or submitted values. You can instead opt in per form with `data: {bpu_fields: true}`, or opt a subtree out with `data-bpu-fields="false"`. Do **not** set `BauplanUI::FormBuilder` as Rails' global default form builder; pass `builder: BauplanUI::FormBuilder` per form when you want bound BauplanUI helpers.

The shell already owns the `<main>` landmark. Only `BauplanUI::Helper#bauplan_ui` takes a block, replacing the body slot in `RAILS_BODIES`: `main:` on `app_shell`, `page` and `dock`, and `children:` on `sidebar`, `card`, `stack` (without `dividers: true`), `cluster`, `grid`, `split`, `sheet`, `dialog` and `popover_panel`. Use a plain card without a primary action for an editor. Nested `bauplan_ui` blocks are accepted; never pass both the explicit slot and a block, render nonblank content, and never nest `<form>` elements. Other slots (`header:`, `aside:`, `actions:`, `trigger:`, `footer:`) stay typed nodes — e.g. a `sheet` or `dialog` `footer:` submit `button` with `form:` pointing to a Rails form inside the block. Use helpers that return node hashes for typed composition within a tree; a rendered fragment or arbitrary HTML string is not a node.

### Attach a nonmodal panel to separate controls

Use this for nearby information or controls, not for a modal edit or menu keyboard behavior. Keep the IDs stable and unique when the partial repeats:

```erb
<% notes_id = dom_id(@review, :notes_panel) %>
<%= bauplan_ui ui: :button, label: "Review notes", popover_target: notes_id %>
<%= bauplan_ui ui: :popover_panel, id: notes_id, label: "Review notes" do %>
  <%= render "reviews/notes", review: @review %>
  <%= bauplan_ui ui: :button, label: "Close notes", popover_target: notes_id, popover_action: :hide %>
<% end %>
```

The browser handles toggle, Escape and light dismiss without BauplanUI JS. For enhanced menu behavior (`dropdown_menu`, `context_menu`) or `popover`, `popover_data:` hooks the native panel, not its wrapper.

### Bind the review form to its model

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
}, model: @review, url: project_reviews_path(@project), id: "new_review_form", data: {preserve_draft: true}) %>
```

Collections are authorized before they reach the tree. A stale Rails-bound `native_select` value stays selected and submits unchanged; `unavailable_label:` (text) lets you name that state without looking up an unavailable record. Recheck the selection in Rails. Trees and method names never come from request params.

On model forms, prefer `bauplan_ui_form` (`attribute:`) or `form_with model: record, builder: BauplanUI::FormBuilder` (`f.input`, `f.textarea`, `f.switch`, `f.select`, `f.error_summary`) so Rails wires scoped names, IDs, labels, values and errors — do not hand-wire ordinary fields with raw Rails helpers. Reserve raw Rails helpers (styled via `data-bpu-fields`) for plain Rails needs such as `select_tag`/`options_for_select` with time zone alias values (where multiple labels map to one value, which typed `native_select` rejects). Give forms and referenced controls explicit stable IDs (and stable `scope:` values on refreshed fragments) whenever `form:`, `conditional`, `dialog:` or Turbo morphs target them.

On autosave, update just the status and other read-only views when possible. A Turbo Stream that replaces the form can overwrite input typed while the save was in flight. Test slow saves and out-of-order responses separately.

The edit view binds `lock_version` with `{ui: :hidden_field, attribute: :lock_version}` and gives its status line a Stimulus target and `aria: {live: "polite"}`.

### Divide one form into steps

Put `form_steps` inside the form that owns the fields. Give it a stable `id:`, at least two `steps:` with a `title:` and typed `children:`, and typed `actions:` with the real submit button. There is no ERB body, second form or draft storage. With JavaScript, the current step is shown with a localized count and the real actions appear on the last step. Next (or Enter from an eligible single-line field) validates that step; Back does not. Final submit uses the same named fields from every step, subject to normal form rules such as disabled conditionals. Without JavaScript all steps and final actions are reachable. Put the default submitter first in `actions:`. Click the real submit button to reveal earlier native validation errors. A silent `checkValidity()` does not switch steps, and calling `requestSubmit()` or `reportValidity()` directly cannot guarantee a hidden field is revealed. On invalid redisplay, the first field error determines which step opens. Keep validation and persistence in Rails. Use `guide workflows` and `example form_steps` to start; the example is a fragment to place inside the form.

### Keep independent saves independent

For example, on a review edit page with a comment form, put the two bound helpers side by side in ERB, not inside one another or a `form` node. Each tree uses `attribute:` and has its own model, URL and scope.

```erb
<%= bauplan_ui_form(review_editor_tree, model: @review, url: review_path(@review), scope: [:edit, @review]) %>
<%= bauplan_ui_form(comment_editor_tree, model: @comment, url: review_comments_path(@review), scope: [:comment, @review]) %>
```

`review_editor_tree` and `comment_editor_tree` are application helpers returning node hashes, for example a card with `{ui: :textarea, attribute: :body}` in the comment tree and its own submit button. `scope:` stabilizes BauplanUI-generated IDs; if two forms would generate identical Rails field IDs, give them different Rails `namespace:` values as well.

### Open a sheet from the server

Load Turbo and give the index an empty `<%= turbo_frame_tag "review_editor" %>` outside the list. Link to the authorized edit route with `{ui: :link, label: "Edit review", href: edit_review_path(review), frame: "review_editor"}`. Render the sheet only for a Turbo Frame request. Direct visits, including the same link without JavaScript, get an ordinary form and return link outside any frame:

```erb
<% fields = [{ui: :error_summary, focus: true}, {ui: :textarea, attribute: :summary}]
   save = {ui: :button, label: "Save review", type: :submit, variant: :primary}
   focus_options = {id: dom_id(@review, :edit_form), data: {focus_errors: true}} %>
<% if turbo_frame_request? %>
  <%= turbo_frame_tag "review_editor" do %>
    <%= bauplan_ui_form({
      ui: :sheet, title: "Edit review", open: true, children: fields,
      footer: [{ui: :button, label: "Cancel", close: true}, save]
    }, model: @review, url: review_path(@review), scope: [:review_editor, @review], **focus_options) %>
  <% end %>
<% else %>
  <%= bauplan_ui_form({
    ui: :page, width: :form, header: [{ui: :page_header, title: "Edit review"}],
    main: fields + [{ui: :cluster, children: [
      save, {ui: :link, label: "Cancel", href: project_reviews_path(@review.project)}
    ]}]
  }, model: @review, url: review_path(@review), **focus_options) %>
<% end %>
```

On invalid update, `render :edit, formats: [:html], status: 422` with the invalid model; the frame request keeps the sheet open. For an explicit Turbo save, a stable form ID and `data: {focus_errors: true}` work with `error_summary focus: true` to focus the summary on a 422 page or frame response, even when Enter submitted from a field. Do not opt autosave into this behavior; background work must not move focus. On frame success, return a Turbo Stream that morphs/revalidates the changed list row (`replace` with `method: :morph`, targeting `dom_id(review)`) and replaces the editor with a fresh empty frame. Give the opening link a stable record-specific ID. If the stream replaces the row, keep that ID and URL so focus can return. If the record leaves the queue, focus the next item or a visible status message yourself. A 303 inside the frame only updates that frame. For a non-frame save, use a 303 redirect to the list.

Keep sheet actions in the typed `footer:` slot: BauplanUI automatically keeps the footer pinned below a scrolling body when space allows, and falls back to scrolling the whole sheet in short viewports or when long footer labels wrap (no custom sticky CSS). To share one ERB form partial (`form_with model: @review, id: form_id, builder: BauplanUI::FormBuilder`) across both branches, pass a block to `bauplan_ui(ui: :sheet, ..., footer: ...)` (or `dialog`) and give the typed `footer:` submit button `form: form_id`, with `form_id = dom_id(@review, :sheet)`. On `dialog`, `sheet` and `drawer`, ordinary `data:` attaches to the outer wrapper; use `dialog_data:` for Stimulus hooks on the native `<dialog>` element. On a bound `item` (`href:` or `action:`), `data:` stays on the row root; use `primary_data:` to put `data-*` hooks on the primary link or button itself (even when trailing controls or a badge move it inside the row). See `bundle exec bauplan-ui guide overlays` and `guide actions` for runnable snippets.

Use one typed action per target: `href:` for navigation, `action: "controller#method"` for a Stimulus click, or local `href:` with `method:` for an enhanced mutation. Only a GET `button` or `link` can combine `href:` with a raw `data: {action: "click->preview#open"}` hook: retain the normal destination as a fallback and omit typed `action:` and any mutation binding. Use a native form when a save must work without JavaScript. An overridden button `accessible_label:` must include the visible label, detail and badge text; `described_by:` references separate supporting text.

## 6. Prove it

For project components, follow [the preview steps](COMPONENTS.md#4-preview-every-project-registration) first. Run `bundle exec bauplan-ui -r config/initializers/ui.rb preview` with project `--css` files and `--states` for open controls. Inspect the report and screenshots across themes, densities and input modes. The offline examples do not exercise app routes, permissions or persistence.

Run the app with disposable records, never real ones.

1. **Request tests:** each permission row, each status code (including 409/stale conflicts), a foreign `room_id`, `visit_on` sent with `needs_visit=0`, and the exact permitted params.
2. **Rendered HTML and system tests:** with Nokogiri in the test bundle, assert `BauplanUI.lint_html(response.body, document: true)` reports no errors on the complete Rails response. In system tests use Capybara `check` for checkboxes and switches and `choose` for radios by visible label, then verify complete tasks end-to-end: saved data, invalid redisplay, stale queue revalidation without reload, and direct edit/Cancel without a frame.
3. **Browser:** empty, filled, invalid, saving, failed and long-content states (including long `sheet` footer labels at 390×844). Wide and 390×844, light and dark. Open the screenshots and look at them.
4. **Keyboard:** tab order, visible focus, real focus occlusion checks (verify sticky headers, footers, bottom navigation and overlays do not cover `document.activeElement`, e.g. with `tools/focus.mjs` / `elementFromPoint`), focus restoration after Escape, save or row removal, the switch and conditional fields, and focus on the error summary.
5. **Touch:** a real coarse-pointer context (390×844 touch, not just a narrow window), checking native mobile density (~44 px targets and readable spacing without cramped overrides).
6. **JavaScript off:** complete the job.
7. **Workflows and drafts:** Press Enter in a field and click the intended submitter separately. Check Next/Back, invalid-field and summary-link navigation, step state after a morph, the exact final payload and a completed save. For route detours, check that Cancel restores every mapped edit, reload/Back does not lose a saved draft, and the final record and updated list are correct. Repeat on other forms that share the controller.
8. **Re-check tests against intended outcomes:** verify that tests prove the user outcome (record persisted, queue revalidated, agreed edits preserved, focus restored), not only passing assertions or matching old markup.

`bauplan-ui check --all` and `lint` help with resolved JSON trees. `lint` also flags an `equals:` that no option of its radio group or select has. They do not replace these steps. Automated checks do not replace a screen reader or a person doing the job.

## 7. Hand off

Leave a short note beside the feature: the job spec, final scores with screenshot paths, commands that rerun the tests, what was not tested and any known gaps.

Then try cold reuse. Give a fresh agent or colleague only the repository and that note, and ask for a small change such as adding "Follow-up owner". If they need your chat history, fix the note or the code.
