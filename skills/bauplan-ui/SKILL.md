---
name: bauplan-ui
description: Design and build Rails screens with BauplanUI (the bauplan_ui gem). Use when creating a new Rails application, page, form or workflow that uses BauplanUI, or when rewriting a screen to use it.
---

# BauplanUI applications

Build a screen someone can finish a job with. BauplanUI renders validated trees. The application owns routes, permissions, persistence, autosave and wording. A valid tree does not show that the screen is usable.

## Setup

Run `bundle show bauplan_ui` in the application. If the gem is missing:

```ruby
# Gemfile
gem "bauplan_ui", github: "hiasinho/bauplan-ui", tag: "v2.5.0"
```

Run `bundle install` and `bundle exec bauplan-ui install` (again after every upgrade). Then `include BauplanUI::Helper` in `ApplicationHelper`, load `/bauplan-ui/bauplan-ui.css` and, deferred, `/bauplan-ui/bauplan-ui.js` in the layout, and render inside an element with class `bpu`. Upgrade notes: the README in the gem directory.

## 1. Discover, only as far as needed

Each step costs more context. Stop when you can write the tree.

```sh
bundle exec bauplan-ui list --details            # every node, one line each
bundle exec bauplan-ui contract NODE --compact   # props and rules of one node
bundle exec bauplan-ui example NODE              # a runnable tree
```

Put `-r file.rb` before the command for trusted app registrations that load without Rails, e.g. `bundle exec bauplan-ui -r config/initializers/ui.rb list --details`. Trust the installed contract over this file and your memory: if a node or option is missing, the release does not have it. Do not dump the full contract or read library source.

For more, read these from the `bundle show bauplan_ui` directory:

- `docs/APPLICATIONS.md`: the full playbook with a worked job spec. Read it for a new application or a workflow with permissions or autosave.
- `docs/COMPONENTS.md`: recipes, project renderers, public CSS tokens, optional Stylelint and offline previews (2.4).
- `AGENT.md`: the node protocol, layouts, bindings and extensions.
- `README.md`: Rails forms, actions, themes and Turbo drafts.

Without the gem: https://hiasinho.github.io/bauplan-ui/llms.txt links one JSON contract per component.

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
| Keyboard | The job completes without a pointer, with visible focus |
| Touch | Targets are about 44 px in a coarse-pointer context |

Outline two layouts as regions in reading order, score both, pick one and note why. Every criterion must score 2 to ship unless the owner accepts a named gap. Score again from the built screen.

Design with restraint: one primary action per region, named for the result; one column until the job needs more; fields in the order people think; no card, metric, icon or badge without a purpose. Check the longest real names.

## 4. Build

- Record form: `bauplan_ui_form(tree, model: record, url: path)` with `attribute:` bindings. In ERB: `form_with model: record, builder: BauplanUI::FormBuilder`.
- Form inside a larger tree: `{ui: :form, url: "/path", method: :patch, id: "...", children: [...]}` with `name:` controls, rendered with `bauplan_ui`. `url` and `method` are required. Never nest forms.
- Dependent fields: `{ui: :conditional, source: "rendered_control_id", checked: true, children: [...]}`, or `equals: "value"`. For radios, `source` is the `radio_group` ID. With JavaScript, inactive fields are not submitted. Without it they are, so enforce the rule on the server.
- `formnovalidate: true` on a submit button skips browser checks for that action. The server still validates.
- Repeated pattern: `BauplanUI.compose` with `description:` and `example:`. `register` for specialist leaves, `register_opener` for custom content inside an overlay trigger. Register once at boot. From 2.5 use `appearance: :bare` for a marker or `:block` for a full-width note on `register_opener`, not its node. Use only noninteractive phrasing content. For a trusted Phlex HTML component call `render_phlex(PlanCard.new(...))` inside a renderer.
- Project CSS (2.4): first try a recipe without CSS. Style only new markup you own, never built-in selectors. Run `bundle exec bauplan-ui tokens`. Use `var(--bpu-ink)`, `var(--bpu-space-md)` and other public tokens inside `.bpu`. Keep geometry local, change branding globally and never set `--bpu-*` yourself.
- Project glyph: `BauplanUI.register_icon("section-mark", path: "M2 12h20")`, then `icon: "section-mark"`. Path data only, 24×24, stroked, monochrome.
- Application object (only when portable data will not do): `BauplanUI.register :inspection, kind: :inspection, fits: :content, required: {inspection: {ruby: Inspection}} do |n| ... end`. Top-level renderer props only, passed from trusted Ruby: no JSON, CLI rendering, `example:` or request lookup. Define the class where a code reload does not replace it. Inspect with `-r file.rb contract inspection --compact`.
- Blank choice: `{value: "", label: "Any room"}` in `native_select`, without `placeholder`. `hidden: true` on `stack`, `split`, `cluster`, `grid` and `text` hides but still submits; a hidden non-heading `text` may be `text: ""`.
- Menu items (`dropdown_menu`, `context_menu`, `menubar`): `data:`; `checked:` for a toggle, persisted by you from `bauplan-ui:select` `{value, checked}`; `dialog: "id"` to open a separate `dialog` or (2.3) `alert_dialog` node (`open: false` if it has no trigger). To confirm a choice, use `alert_dialog` with `accept:`; without JavaScript, use a server confirmation route and native form. No `dialog` with `checked`, `href` or `action`; no `checked` with `href`.
- Link or emphasis in a sentence (2.3): props the contract types `inline` take `["See ", {label: "the plan", href: "/plans"}, "."]`, with `strong:` and `em:` records too. From 2.5, this includes top-level hints. An inline link label can take strings and strong/em runs but no link. Option hints and control labels stay plain. No HTML.
- Translations (2.3): library strings come from `bauplan_ui.` I18n keys, else English; check each locale. For your own sentences use `BauplanUI.inline(I18n.t("key"), name: {strong: value})` with `%{name}` in the translation.
- Authorized collections only. Never build trees or method names from request params. Include `csrf_meta_tags`.
- Return 422 for invalid input and 303 after success.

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

For project components (2.4), install `playwright-core` and `axe-core` as development dependencies in the app. Set `CHROME` if not `/usr/bin/google-chrome`. Run `bundle exec bauplan-ui -r config/initializers/ui.rb preview`, adding `--css FILE` for each project stylesheet and `--states FILE.mjs` for open states. Check `build/bauplan-ui-previews/report.json` and inspect the screenshots. Missing examples fail; use `BauplanUI.previews(examples: ...)` in Rails for Ruby-only fixtures. See `docs/COMPONENTS.md` in the gem. Offline previews do not test app behaviour.

With disposable data, never real records:

- Request tests for permissions, status codes, params and server-side conditional rules.
- Rails view or system tests for bound forms and invalid redisplay.
- Browser screenshots you have looked at: wide and 390×844, light and dark, empty, error, long and open states.
- Keyboard only, then a coarse-pointer context, then JavaScript off.
- Back, Turbo return, reload and draft clearing.

Resolved JSON trees can also use `bundle exec bauplan-ui check --all` and `lint`; from 2.3, `lint` flags a condition that can never match. Neither judges usability. Say which checks you could not run.

## 6. Hand off

Leave the spec, scores with screenshot paths, test commands, untested cases and known gaps in the repository. A fresh agent should be able to make a small follow-up change from the repository alone.

## Rewrites

Inventory current routes, permissions, params and behaviour first. Mark each keep, change or drop; get approval for changes. Test kept behaviour before editing, then compare against the same criteria.
