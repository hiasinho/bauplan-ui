---
name: bauplan-ui
description: Design and build Rails screens with BauplanUI (the bauplan_ui gem). Use when creating a new Rails application, page, form or workflow that uses BauplanUI.
---

# BauplanUI applications

**Match the job, not an old interface.** Build a screen someone can finish a complete task with, aiming for interaction equivalence with native components rather than reproducing legacy CSS or old chrome. BauplanUI renders validated trees; the application owns routes, permissions, persistence, autosave and wording. A valid tree does not show that the screen is usable.

## 1. Discover, only as far as needed

From the Rails app, run these against the installed gem. If it is missing, see Setup below. Stop when you can write the tree.

```sh
bundle exec bauplan-ui guide screens              # also: forms, overlays, actions, workflows
bundle exec bauplan-ui list --details --kind screen,layout,group
bundle exec bauplan-ui contract NODE --compact    # props and rules of one node
bundle exec bauplan-ui example NODE                # a runnable tree
```

The detailed list is one JSON object, not JSON Lines. Parse the whole output or grep for an entry by name. Put `-r file.rb` before the command for trusted app registrations that load without Rails. Trust the installed contract over this file and your memory. Do not dump the full contract or read library source.

For more, read these from the `bundle show bauplan_ui` directory:

- `docs/APPLICATIONS.md`: the full playbook with a worked job spec. Read it for a new application or a workflow with permissions or autosave.
- `docs/COMPONENTS.md`: recipes, project renderers, public CSS tokens, optional Stylelint and offline previews.
- `AGENT.md`: the node protocol, layouts, bindings and extensions.
- `README.md`: Rails forms, actions, themes and Turbo drafts.

Without the gem: https://hiasinho.github.io/bauplan-ui/llms.txt links one JSON contract per component.

### Setup

```ruby
# Gemfile
gem "bauplan_ui", github: "hiasinho/bauplan-ui", tag: "v2.10.0"
```

Run `bundle install` and include `BauplanUI::Helper` in `ApplicationHelper`. With Propshaft, add `Rails.application.config.assets.paths << BauplanUI.asset_path` in `config/initializers/assets.rb` and load `"bauplan-ui/bauplan-ui"` via `stylesheet_link_tag` before `:app` and via `javascript_include_tag` with `defer: true`. Otherwise run `bundle exec bauplan-ui install` and load `/bauplan-ui/bauplan-ui.css` and deferred `/bauplan-ui/bauplan-ui.js`. The `theme` script is optional, for browser theme generation only. `bundle exec bauplan-ui doctor` checks installer output only.

## 2. Specify before designing

Write half a page:

- The complete task, who does it, and the project's own words.
- Routes, status codes and permissions, enforced on the server.
- Exact submitted params. Autosave trigger and what it sends, or "none".
- Empty, loading, invalid, stale (409/missing queue records), failed and long-content cases.
- Behavior without JavaScript, stale queue revalidation, and where keyboard focus restores after morphs and list changes.
- Draft handoffs across routes or forms: list every field (including uncommitted choices, notes and dates), map what travels and returns, and ask before narrowing. Keep a permitted draft in Rails; Cancel on a detour restores the edits. Reauthorize and check the lock version before writing.

## 3. Set design criteria, then score

Set these before drawing. Score 0 (fails), 1 (hesitation or workaround) or 2 (meets).

| Criterion | Meets when |
| --- | --- |
| Speed | The main job takes no more than the steps you wrote down |
| Orientation | Project, task and save state are readable as text |
| Small screen | At 390×844 the first fields are visible; no sideways page scroll |
| Recovery | No failure loses typed input |
| Keyboard | The job completes without a pointer, with visible, unobstructed focus |
| Touch | Native mobile density in a coarse-pointer context (~44 px targets) |

Outline two layouts as regions in reading order, score both, pick one and note why. Every criterion must score 2 to ship unless the owner accepts a named gap. Score again from the built screen.

Design with restraint: match the job with native components and interaction equivalence, not legacy CSS or old chrome; one primary action per region, named for the result; one column until the job needs more; fields in the order people think; no card, metric, icon or badge without a purpose. Check the longest real names.

## 4. Build

Use the shell in the Rails layout, on `<body class="bpu" data-bpu-fields>`, with `csrf_meta_tags` in the head:

```erb
<%= bauplan_ui ui: :app_shell, brand: {title: "West studio"}, label: "Studio navigation",
      groups: [{links: [{label: "Projects", href: "/projects"}]}] do %>
  <%= yield %>
<% end %>
```

Only `BauplanUI::Helper#bauplan_ui` takes a block, replacing a container body slot (`main:` on `app_shell`/`page`/`dock`; `children:` on `sidebar`, `card`, `stack` without dividers, `cluster`, `grid`, `split`, `sheet`, `dialog`, `popover_panel`). Never pass both the explicit slot and a block, and never nest `<form>` elements. Keep `trigger:`, `footer:` and other slots typed (e.g. a footer submit `button` with `form:` targeting a form inside the block); never pass HTML strings or rendered fragments as nodes.

- **Forms:** use `bauplan_ui_form(tree, model: record)` (`attribute:`) or `form_with model: record, builder: BauplanUI::FormBuilder` (`f.input`, `f.textarea`, etc.) on model forms; never set `BauplanUI::FormBuilder` as Rails' default. Keep independent forms as siblings in ERB, or use sibling `form` nodes (`url:`, `method:`, `name:` controls). Typed `input`, `textarea`, `native_select` and `button` accept `form: :id` to submit with a sibling form. Reserve raw Rails helpers (styled by `data-bpu-fields`) for cases like `select_tag`/`options_for_select` with time zone aliases. Give forms and referenced controls explicit stable IDs and stable `scope:`/`namespace:` values.
- **Workflows:** `guide workflows` distinguishes one form from a route handoff. For one form, use `form_steps` with a stable `id:`, at least two titled `steps:` with typed `children:`, and typed final `actions:`. It stores nothing. Next validates the current step, Back does not; final submit is native. Without JavaScript, all steps and final actions remain available.
- **Rejected foreground Turbo saves:** give the Rails form a stable `id:` and `data: {focus_errors: true}`, and render `error_summary` with `focus: true` on the 422 page or frame. Do not opt autosave into focus changes.
- **Workspace choices:** use `dock` to keep a collapsible inspector or conversation alongside work. Use `segment_nav` for shareable GET destinations with server-set `current: true`, not for client-side `tabs` or a `segments` field value.
- **Native popover:** use `popover_panel` (unique `id:`, `label:` and body) with a standalone `button` whose `popover_target:` matches the ID. It works without BauplanUI JS in browsers with native Popover support; use a menu for enhanced menu keyboard behavior or a dialog for modal work.
- **Tables and search:** `data_table` searches and filters rendered rows only. Exclude non-searchable columns with `searchable: false` and use per-cell `search_text:` as an exact override (`""` excludes that cell). For shareable, paginated or database-wide results, query in Rails with a GET `form` and use `table` (or `search: false` on `data_table`).
- **Server-open sheet and overlays:** put an empty `editor` frame outside the list and link to edit with `href:` and `frame: "editor"`. On `turbo_frame_request?`, render the frame with an open `sheet` (either a `bauplan_ui` block around `form_with(id: dom_id(record, :sheet), builder: BauplanUI::FormBuilder)` plus typed `footer:` submit `button` with `form:`, or a bound `bauplan_ui_form` tree with `open: true`, `error_summary` and stable `scope:`). Otherwise render a normal form and return link. Keep sheet actions in the typed `footer:` slot: BauplanUI automatically pins it below a scrolling body when space allows and falls back to whole-sheet scroll when tight (no custom CSS). On 422 render the same branch with the invalid model. On frame success send a Turbo Stream that morphs/revalidates the changed row (handling 409/missing queue records on the server) and replaces the editor with a fresh empty frame; restore keyboard focus to the triggering link or next logical row/heading. Use 303 to the list for non-frame success. On `dialog`, `sheet` and `drawer`, use `dialog_data:` for hooks on `<dialog>` (`data:` stays on the wrapper).
- **Actions and bound items:** use one typed binding; only a GET `button` or `link` can combine navigation with a raw `data.action` hook. Use a native form for no-JS mutations with explicit `type: :submit`. On bound `item`, use `primary_data:` for hooks on the link or button (`data:` stays on the row root). An overridden button `accessible_label:` includes its visible label, detail and badge text. Give disclosures link-free titles; use `detail:` or `badge:` for status or counts.
- **Dependent fields:** `conditional` takes the rendered control ID as `source:` (for radios, the group ID) and `checked:` or `equals:`. Enforce the rule on the server with and without JavaScript.
- **Native first, recipes over private markup:** use native components before custom renderers. Prefer a tree-returning helper, then `BauplanUI.compose` with `description:` and `example:` — see `examples/decision_dialog.rb` for a reusable decision workflow recipe instead of private markup and CSS. Register a custom leaf only for genuinely missing markup; style only what you own with public tokens (`bauplan-ui tokens`) and keep branding in the global theme.
- Authorized collections only. Never build trees, bindings or method names from request params.

## Draft limits

`data: {preserve_draft: true}` on a Rails form (on a `form` node, `data: {"preserve-draft" => "true"}`) keeps edited controls while a **Turbo morph** refreshes the page or frame.

- Needs bauplan-ui.js, Turbo morphing, and a stable form ID and action.
- This is not storage across reload, Back, navigation, tab close or deletion of the record. One `form_steps` node stays in one form; a handoff to another form or route requires the Rails draft described above.
- Hidden fields such as `lock_version` are kept too. Detect stale writes in Rails; this does not merge conflicts.
- A 422 response, ordinary stream or replaced frame still replaces the form. For a background stream only, mark the single-target `replace` or `update` tag with `method="morph" data-preserve-draft="true"` and return the same marked editor inside the target. Redisplay every submitted value, with `error_summary`.
- Closing a dialog, drawer or sheet around the form drops protection.
- It is not autosave. Keep an explicit Save.

Test what survives. Do not assume it.

## 5. Prove

If the project configured `rubocop-bauplan_ui`, run `bundle exec rubocop --only BauplanUI app`. It checks literals, not ERB or rendered behavior.

For project components, run `bundle exec bauplan-ui -r config/initializers/ui.rb preview` with `--css FILE` and `--states FILE.mjs` (see `docs/COMPONENTS.md`; use `BauplanUI.previews(examples: ...)` in Rails for Ruby-only fixtures). Inspect `build/bauplan-ui-previews/report.json` and screenshots.

With disposable data, never real records:

- Request tests for permissions, status codes (including 409/stale conflicts), params and server-side conditional rules.
- `BauplanUI.lint_html(response.body, document: true)` on the complete Rails response (requires Nokogiri), plus system tests for complete tasks: bound forms, invalid redisplay, stale queue revalidation without reload, and direct edit/Cancel without a frame. Use Capybara `check` and `choose` by visible label.
- Browser screenshots you have looked at: wide and 390×844, light and dark, empty, error, long (including long `sheet` footer labels on phones) and open states.
- Keyboard only with focus restoration checks (after Escape, save or row removal) and real occlusion checks (confirm sticky bars, footers and overlays never cover `document.activeElement`, e.g. with `tools/focus.mjs` / `elementFromPoint`), then a real coarse-pointer context checking native mobile density, then JavaScript off.
- Enter from a field versus clicking each relevant submitter; Next/Back, invalid step reveal and morphs. For handoffs check return, reload, Cancel with all edits restored, and draft clearing. Recheck the saved record and queue, including other workflows that share the controller.
- Re-check tests against intended outcomes: confirm tests prove the real user outcome (persisted state, revalidated queue, preserved/disclosed edits, restored focus), not only green assertions or matching old markup.

Resolved JSON trees can also use `bundle exec bauplan-ui check --all` and `lint`; `lint` flags a condition that can never match. Neither judges usability. Say which checks you could not run.

## 6. Hand off

Leave the spec, scores with screenshot paths, test commands, untested cases and known gaps in the repository. A fresh agent should be able to make a small follow-up change from the repository alone.
