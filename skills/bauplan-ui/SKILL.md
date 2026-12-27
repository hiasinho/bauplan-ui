---
name: bauplan-ui
description: Design and build Rails screens with BauplanUI (the bauplan_ui gem). Use when creating a new Rails application, page, form or workflow that uses BauplanUI.
---

# BauplanUI applications

Build a screen someone can finish a job with. BauplanUI renders validated trees. The application owns routes, permissions, persistence, autosave and wording. A valid tree does not show that the screen is usable.

## 1. Discover, only as far as needed

From the Rails app, run these against the installed gem. If it is missing, see Setup below. Stop when you can write the tree.

```sh
bundle exec bauplan-ui guide screens              # also: forms, overlays, actions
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
gem "bauplan_ui", github: "hiasinho/bauplan-ui", tag: "v2.7.0"
```

Run `bundle install` and `bundle exec bauplan-ui install`. Include `BauplanUI::Helper` in `ApplicationHelper`. Load `/bauplan-ui/bauplan-ui.css` and deferred `/bauplan-ui/bauplan-ui.js`; opt in once on `<body class="bpu" data-bpu-fields>` to wrap the UI and style ordinary Rails form helpers (or `data: {bpu_fields: true}` per form; opt out with `data-bpu-fields="false"`). That styles controls only — no automatic labels, error rendering or changed submissions. Do not set `BauplanUI::FormBuilder` as Rails' default builder. The installer also writes `/bauplan-ui/theme.js`, optional for browser theme generation. `bundle exec bauplan-ui doctor` (or `doctor DIRECTORY`) checks installed file bytes only.

## 2. Specify before designing

Write half a page:

- The job, who does it, and the project's own words.
- Routes, status codes and permissions, enforced on the server.
- Exact submitted params. Autosave trigger and what it sends, or "none".
- Empty, loading, invalid, stale, failed and long-content cases.
- Behaviour without JavaScript and on navigation. What input must survive, and when it is cleared.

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

Design with restraint: one primary action per region, named for the result; one column until the job needs more; fields in the order people think; no card, metric, icon or badge without a purpose. Check the longest real names.

## 4. Build

Use the shell in the Rails layout, on `<body class="bpu" data-bpu-fields>`, with `csrf_meta_tags` in the head:

```erb
<%= bauplan_ui ui: :app_shell, brand: {title: "West studio"}, label: "Studio navigation",
      groups: [{links: [{label: "Projects", href: "/projects"}]}] do %>
  <%= yield %>
<% end %>
```

Only `BauplanUI::Helper#bauplan_ui` takes a block, replacing the body slot in `RAILS_BODIES`: `main:` on `app_shell` and `page`; `children:` on `sidebar`, `card`, `stack` (without `dividers: true`), `cluster`, `grid`, `split`, `sheet` and `dialog`. Use a plain card without a primary action for an editor. Nested `bauplan_ui` blocks are accepted; never pass both the explicit slot and a block, and never nest `<form>` elements. Typed slots (`trigger:`, `footer:`, etc.) stay typed nodes — including a footer submit `button` with `form:` targeting a form inside the block. Use helpers returning hashes for typed node trees; never pass HTML strings or rendered fragments as nodes.

- **Forms:** on model forms, use `bauplan_ui_form(tree, model: record)` (`attribute:`) or `form_with model: record, builder: BauplanUI::FormBuilder` (`f.input`, `f.textarea`, etc.) rather than hand-wiring ordinary fields; never set `BauplanUI::FormBuilder` as Rails' default. Keep independent forms as siblings in ERB, or use sibling `form` nodes (`url:`, `method:`, `name:` controls). Typed `input`, `textarea`, `native_select` and `button` accept `form: :id` to submit with a sibling form without nesting. For raw Rails helpers — e.g. `select_tag`/`options_for_select` with time zone alias values (which duplicate option values that `native_select` rejects) — rely on `data-bpu-fields`. Use distinct stable `scope:` values, Rails `namespace:` when IDs collide, and explicit stable IDs on forms and referenced controls.
- **Server-open sheet and overlays:** put an empty `editor` frame outside the list and link to edit with `href:` and `frame: "editor"`. Only on `turbo_frame_request?`, render the matching frame with an open `sheet` — either a `bauplan_ui` block around a Rails `form_with(id: dom_id(record, :sheet), builder: BauplanUI::FormBuilder)` plus a typed `footer:` submit `button` with `form:`, or a bound `bauplan_ui_form` tree (`open: true`, `error_summary`, stable `scope: [:editor, record]`). Otherwise render a normal form and return link outside the frame. On invalid save render the same branch with the invalid model and HTTP 422. On frame success send a Turbo Stream that morphs the changed row and replaces the editor with a fresh empty frame; a frame redirect leaves the list stale. Use 303 to the list for non-frame success. On `dialog`, `sheet` and `drawer`, use `dialog_data:` for `data-*` hooks on the native `<dialog>` element (`data:` stays on the wrapper). Test the updated row without reloading and the direct edit without JavaScript.
- **Actions:** use a single typed binding: `href:` for navigation, `action: "controller#method"` for Stimulus, or local `href:` with `method:` for an enhanced mutation. Use a native form for a no-JavaScript mutation; set `type: :submit` explicitly. `accessible_label:` takes text and must include a text button's visible label. `described_by:` takes an ID of supporting text.
- **Dependent fields:** `conditional` takes the actual rendered control ID as `source:` and either `checked:` or `equals:`. For radios, use the group's ID. Inactive controls are not submitted with JavaScript; enforce the rule on the server either way.
- **Compose before styling:** try a tree-returning helper, then `BauplanUI.compose` with `description:` and `example:`. See `examples/decision_dialog.rb` in the gem for an overlay recipe with a native form. Register a leaf only for missing markup; style only what you own with public tokens (`bauplan-ui tokens`). Keep branding in the global theme.
- Authorized collections only. Never build trees, bindings or method names from request params.

## Draft limits

`data: {preserve_draft: true}` on a Rails form (on a `form` node, `data: {"preserve-draft" => "true"}`) keeps edited controls while a **Turbo morph** refreshes the page or frame.

- Needs bauplan-ui.js, Turbo morphing, and a stable form ID and action.
- Nothing survives reload, Back, navigation, tab close or deletion of the record. Build persistence if the job needs it.
- Hidden fields such as `lock_version` are kept too. Detect stale writes in Rails; this does not merge conflicts.
- A 422 response, ordinary stream or replaced frame still replaces the form. For a background stream only, mark the single-target `replace` or `update` tag with `method="morph" data-preserve-draft="true"` and return the same marked editor inside the target. Redisplay every submitted value, with `error_summary`.
- Closing a dialog, drawer or sheet around the form drops protection.
- It is not autosave. Keep an explicit Save.

Test what survives. Do not assume it.

## 5. Prove

If the project configured `rubocop-bauplan_ui`, run `bundle exec rubocop --only BauplanUI app`. It checks literals, not ERB or rendered behavior.

For project components, install `playwright-core` and `axe-core` as development dependencies in the app. Set `CHROME` if not `/usr/bin/google-chrome`. Run `bundle exec bauplan-ui -r config/initializers/ui.rb preview`, adding `--css FILE` for each project stylesheet and `--states FILE.mjs` for open states. Check `build/bauplan-ui-previews/report.json` and inspect the screenshots. Missing examples fail; use `BauplanUI.previews(examples: ...)` in Rails for Ruby-only fixtures. See `docs/COMPONENTS.md` in the gem. Offline previews do not test app behaviour.

With disposable data, never real records:

- Request tests for permissions, status codes, params and server-side conditional rules.
- `BauplanUI.lint_html(response.body, document: true)` on the complete Rails response (requires Nokogiri), plus system tests for bound forms and invalid redisplay. Use Capybara `check` and `choose` by visible label; assert what was saved.
- Browser screenshots you have looked at: wide and 390×844, light and dark, empty, error, long and open states.
- Keyboard only with real occlusion checks (confirm sticky bars, footers and overlays never cover `document.activeElement`, e.g. with `tools/focus.mjs` / `elementFromPoint`), then a real coarse-pointer context checking native mobile density, then JavaScript off.
- Back, Turbo return, reload and draft clearing.

Resolved JSON trees can also use `bundle exec bauplan-ui check --all` and `lint`; `lint` flags a condition that can never match. Neither judges usability. Say which checks you could not run.

## 6. Hand off

Leave the spec, scores with screenshot paths, test commands, untested cases and known gaps in the repository. A fresh agent should be able to make a small follow-up change from the repository alone.
