# BauplanUI

Form follows specification.

[Website](https://hiasinho.github.io/bauplan-ui/) · [Adaptive layouts](https://hiasinho.github.io/bauplan-ui/layouts.html) · [Components](https://hiasinho.github.io/bauplan-ui/components.html) · [Rails forms](https://hiasinho.github.io/bauplan-ui/forms.html) · [Actions](https://hiasinho.github.io/bauplan-ui/actions.html) · [193 Lucide icons](https://hiasinho.github.io/bauplan-ui/icons.html) · [Compositions](https://hiasinho.github.io/bauplan-ui/compositions.html) · [Theme studio](https://hiasinho.github.io/bauplan-ui/themes.html) · [Agent contract](https://hiasinho.github.io/bauplan-ui/contract.json) · [llms.txt](https://hiasinho.github.io/bauplan-ui/llms.txt) · [Agent skill](https://hiasinho.github.io/bauplan-ui/skills/bauplan-ui/SKILL.md) · [Application playbook](docs/APPLICATIONS.md)

<img src="https://hiasinho.github.io/bauplan-ui/mark.webp" alt="The BauplanUI B in graphite, vermilion and ultramarine on a dimensioned drawing" width="425">

A Rails-ready UI kit for agent-authored applications. An agent picks a registered node, supplies validated props and fills named slots with other nodes. A single Ruby registry powers validation, rendering and the JSON contract. No Tailwind, Node or asset compilation in production.

For a complete Rails application, see [Toolroom](https://github.com/hiasinho/bauplan-ui/tree/main/apps/toolroom). Run a lending desk with two staff roles, checkouts, returns and repairs. The app uses the local checkout and has no screen-specific CSS.

## Rails

Requires Ruby 3.2 or later. The Rails integration is tested on Rails 8.1. Add the tagged source to the host app's Gemfile:

```ruby
gem "bauplan_ui", github: "hiasinho/bauplan-ui", tag: "v2.1.0"
```

Run `bundle install`, then `bundle exec bauplan-ui install` from the Rails root. This writes `public/bauplan-ui/bauplan-ui.css` and `bauplan-ui.js`; re-run after updates. Alternatively, feed `BauplanUI.asset('css')` and `BauplanUI.asset('js')` into your own asset pipeline. Serve Inter separately if required; otherwise system fonts fall back automatically.

```ruby
# app/helpers/application_helper.rb
module ApplicationHelper
  include BauplanUI::Helper
end
```

```erb
<!-- Layout head -->
<link rel="stylesheet" href="/bauplan-ui/bauplan-ui.css">
<script defer src="/bauplan-ui/bauplan-ui.js"></script>

<!-- Views -->
<main class="bpu" data-theme="light">
  <%= bauplan_ui(ui: :button, label: "New drawing", icon: :plus, variant: :primary, href: new_drawing_path) %>
  <%= bauplan_ui_form({
    ui: :card, title: "Alerts",
    children: [{ui: :switch, name: "profile[alerts]", label: "New replies", checked: @profile.alerts}],
    footer: [{ui: :button, type: :submit, variant: :primary, label: "Save"}]
  }, url: profile_path, method: :patch) %>
</main>
```

Use standard Rails routes and strong params. `bauplan_ui_form` delegates routing, CSRF, method overrides and Turbo to Rails `form_with`. Inside an existing form use `bauplan_ui` instead. A named checkbox or switch posts 0 when off and 1 when on. Use `include_hidden: false` for repeated array fields (automatic for names ending in []). Include the JS bundle for enhanced controls and Turbo cleanup. Use a unique explicit scope for fragments reused in the same document. For native forms, placeholders and plain layout there is no hydration step.

### Upgrade from 2.0.0

Change the tag to `v2.1.0`, then:

```sh
bundle install
bundle exec bauplan-ui install
```

No names change. The install step is required for conditional fields, draft protection and the CSS fixes. If you use your own asset pipeline, rebuild it. Then check:

- `f.submit` with `formnovalidate: true` now renders a BauplanUI `<button>`, not Rails' `<input type="submit">`. Update selectors that expect the input.
- `register` and `compose` now raise at boot for prop keys that are not symbols, a prop named `ui`, or `id`, `data` or `aria` declared with another type.
- `<body class="bpu">` now has no margin and paints the canvas color.
- Primary-priority table cells wrap. The `data_table` bulk actions stay in view while scrolling.

New in 2.1.0: the [`form` and `conditional` nodes](#independent-forms-and-dependent-fields), [Turbo draft protection](#turbo-drafts), `formnovalidate` on buttons, `register_opener`, extension `description:` and `example:`, `list --details`, `contract NODE --compact`, the [application playbook](docs/APPLICATIONS.md) and an [agent skill](#agent-skill).

### Upgrade from 1.x

Version 2.0.0 renamed the gem, Ruby API, CLI, CSS and JavaScript with no compatibility aliases. Follow [MIGRATING.md](https://github.com/hiasinho/bauplan-ui/blob/v2.1.0/MIGRATING.md), using the `v2.1.0` tag.

## Adaptive layouts

[Resize the live dashboard](https://hiasinho.github.io/bauplan-ui/layouts.html). Describe the task once, not once per device. The layout responds to the available container, even in a sheet or a narrow desktop pane.

```ruby
{ui: :page, width: :wide, padding: :lg,
 header: [{ui: :page_header, title: "Sessions"}],
 main: [{ui: :grid, columns: 3, min_cell: :card, children: session_cards}],
 aside: [{ui: :card, title: "Next delivery", children: [{ui: :text, text: "Friday"}]}]}
```

- **Frame the screen:** use `page` inside your existing main landmark, or `app_shell` for a sidebar and page together. The shell's `header` and `footer` are navigation slots. Use `mode: :embedded` inside a page. Wide content reserves more room before navigation moves inline; opt into `content: :compact` for a reading pane. Mark two to five top-level links `primary: true` with an icon and destination for a mobile bar, or use `bottom_navigation` separately.
- **Compose regions:** use `columns` with `first` and `second` slots and a ratio of `1:1`, `2:1` or `1:2`. They stack in source order. `master_detail` is a 1:2 recipe. `settings_layout` pairs each title and description with its fields. `filter_bar` and `action_bar` wrap related controls.
- **Measure content:** stack, cluster, split and grid take `width` (prose, form, wide, full), `padding`, logical `indent` and an accessible group `label`. Stack accepts `dividers: true`. Grid has a ceiling of 2–6 columns with `min_cell` compact, card or wide. Inspect the node contract's `adaptive` metadata.
- **Preserve comparisons:** `table` and `data_table` scroll by default. Choose `presentation: :adaptive` for labeled rows in narrow spaces. Set header/column `priority` to primary, secondary or detail for emphasis, not hiding.

## Independent forms and dependent fields

Use sibling `form` nodes in a card or layout when actions submit independently. Use a model-bound helper instead when Rails should resolve field names and errors. Do not nest the two.

```erb
<%= bauplan_ui(ui: :card, title: "Drawing alerts", children: [
  {ui: :form, method: :patch, url: "/preferences", children: [
    {ui: :switch, id: "notify", label: "Email me", name: "notify"},
    {ui: :conditional, source: "notify", checked: true, children: [
      {ui: :input, label: "Email", name: "email", type: :email}
    ]},
    {ui: :button, label: "Save", type: :submit, variant: :primary}
  ]},
  {ui: :form, method: :delete, url: "/alerts", children: [
    {ui: :button, label: "Clear alerts", type: :submit}
  ]}
]) %>
```

A form node uses Rails' native `form_with` for local paths. For an alternate submitter in the same tree it requests a Rails token valid across actions. Standalone HTML has no Rails CSRF token. Use `formnovalidate: true` on a submit button for drafts that may be incomplete. Never bypass server validation. Use a server confirmation step when confirmation must work without JavaScript.

A conditional fieldset matches `checked:` on a checkbox or switch, or `equals:` on an input or select. Set `source:` to the actual HTML ID. The script hides and disables inactive fields without erasing their contents. Without scripts, all sections stay available. Ignore inactive parameters and enforce conditional requirements on the server.

## Model-bound forms

Inside a `.bpu` wrapper, use the builder without an initializer or global configuration:

```erb
<%= form_with model: @project, builder: BauplanUI::FormBuilder, class: "bpu-stack" do |f| %>
  <%= f.error_summary focus: true %>
  <%= f.input :name %>
  <%= f.textarea :description %>
  <%= f.switch :public %>
  <%= f.select :status, options: Project.statuses.keys %>
  <%= f.multi_select :tag_ids, options: @tags %>
  <%= f.file_upload :cover, accept: "image/*" %>
  <%= f.fields_for :rooms do |room| %>
    <%= room.input :title %>
  <% end %>
  <%= f.submit "Save project", variant: :primary %>
<% end %>
```

With `BauplanUI::Helper`, bind an agent-authored tree to the same model:

```erb
<%= bauplan_ui_form({
  ui: :card, title: "Edit project",
  children: [
    { ui: :error_summary },
    { ui: :input, attribute: :name },
    { ui: :fields_for, association: :rooms, children: [
      { ui: :input, attribute: :title }
    ] }
  ],
  footer: [{ ui: :button, label: "Save", type: :submit, variant: :primary }]
}, model: @project) %>
```

Rails supplies names, namespaces, nested indices and hidden IDs. Use `accepts_nested_attributes_for :rooms` and permit the corresponding `rooms_attributes: [:id, :title]`. Supply authorized collections and permit `tag_ids: []`. Bound controls infer values, errors, translations (`helpers.label.project.name`, `helpers.hint.project.name`) and unconditional presence validations. Explicit props win. Use `namespace:` to distinguish copies of a form, `form_scope:` to change the parameter root in `bauplan_ui_form`, and `scope:` for generated fragment IDs.

For Active Storage, use `file_upload` to retain or remove saved files. For direct uploads, also start Rails' Active Storage JS and set `direct_upload: true`. A Turbo Frame failure should return the same frame and invalid model with status 422. On success redirect with 303 or render a Turbo Stream. [Full guide and interactive preview](https://hiasinho.github.io/bauplan-ui/forms.html) · [Runnable Rails test app](https://github.com/hiasinho/bauplan-ui/blob/v2.1.0/test/rails/server.rb).

### Server-open editors

```erb
<%= turbo_frame_tag "editor" do %>
  <%= bauplan_ui_form({
    ui: :sheet, title: "Edit project", open: true,
    children: [{ui: :error_summary}, {ui: :input, attribute: :name, autofocus: true}],
    footer: [{ui: :button, type: :submit, label: "Save", variant: :primary}]
  }, model: @project, scope: [:editor, @project]) %>
<% end %>
```

Send the same frame and `open: true` on 422. Dialog, sheet and drawer accept a trigger, an explicit open state, or both. Without JavaScript an open dialog is non-modal. Keep an ordinary route back for non-JS users. Use one autofocus target. For compatibility, `f.textarea :notes, autofocus: true` alone calls Rails; include a BauplanUI label, hint or error, or use `f.bauplan_ui(ui: :textarea, attribute: :notes, autofocus: true)` for the wrapped field. Use `hidden_field` for explicit name/value pairs or `attribute` bindings; `f.hidden_field` remains Rails-native. Use a root-relative `formaction` on a submit button for an alternate URL with the same method. Rails per-form CSRF tokens are scoped to the original action; for native alternate submissions pass `authenticity_token: form_authenticity_token` to the form helper, or use separate forms.

For generated IDs, `bauplan_ui`, `bauplan_ui_form` and `f.bauplan_ui` accept a scope string, a Rails record, or `[prefix, record]` via Rails dom_id. Give each frame or repeated unsaved record a unique prefix. This stabilizes a fragment across refreshes, not individual nodes after arbitrary reordering. Give those explicit IDs. For trusted custom leaves, `rails_view` is the current Action View instance or nil outside the helpers. Use it to access routes and translations; never pass it in a node.

### Turbo drafts

For an unrelated **morph refresh**, opt in on the Rails form with `data: {preserve_draft: true}`, or on a `form` node with `data: {"preserve-draft" => "true"}`. Enable Turbo's morph refresh method. Give each form a stable ID and action, especially when several forms post to the same URL. Keep the enclosing frame ID stable too.

- A clean form takes the server values. An edited form keeps its controls, including hidden fields such as `lock_version`. Handle stale writes in Rails. This is not a conflict resolver.
- A 422 response can replace the form. Use `error_summary` or `aria-invalid="true"` so the rejected values survive the next background refresh. Explicit stream replacements and navigation still take effect.
- A successful submission settles the draft. For an alternate `formaction`, a redirect means saved and an in-place response means preview. Override that inference with `data: {"preserve-draft" => "true"}` (keep) or `"false"` (settle) on the submitter.
- Closing the editor abandons protection. After saving a frame-loaded sheet, replace its frame with an empty frame without `src`; clearing the contents alone can reload the sheet.

Draft protection needs bauplan-ui.js and covers Turbo morphs only. It does not store drafts across reload, Back, navigation, tab close or a deleted record. See the [Rails examples](https://github.com/hiasinho/bauplan-ui/tree/v2.1.0/test/rails/objectives/) and [refresh tests](https://github.com/hiasinho/bauplan-ui/blob/v2.1.0/test/modules/adaptive_rails.cjs).

## Actions and links

Use the same properties on buttons, links, cards, people, items, artwork, attachments, media rows and nested menu, sidebar and breadcrumb entries. In an ERB view:

```erb
<%= bauplan_ui(ui: :breadcrumb, items: [
  {label: "Drawings", href: drawings_path}, {label: @drawing.title}
]) %>
<%= bauplan_ui(ui: :button, label: "Measure", action: "viewer#measure",
           params: {"drawing-id" => @drawing.id.to_s}) %>
<%= bauplan_ui(ui: :button, label: "Delete", href: drawing_path(@drawing),
           method: :delete, confirm: "Delete this drawing?") %>
```

- **Navigate:** `href` renders an anchor. Use `frame` for Turbo Frame navigation and `target: "_blank"` for a new tab.
- **Run a controller:** `action` renders a button with `data-action="click->player#play"`. Mount Stimulus on that element or an ancestor. Parameters become `event.params`. Use raw `data: {action: "..."}` instead for other event descriptors.
- **Mutate:** use a local path, `post`, `patch`, `put` or `delete`, optional `confirm`, and Rails `csrf_meta_tags`. BauplanUI JS submits a separate POST form with the CSRF token and Rails method override. No JS means no mutation and no accidental GET. For a native Rails submit, use `bauplan_ui_form` plus `type: :submit`. File inputs automatically enable multipart.
- **Compose:** tables and indexes also accept `{cells: [...], label: "Open drawing", href: drawing_path(drawing)}` instead of a bare cell array. Give interactive cards a title or label. The surface click uses bauplan-ui.js; primary keyboard targets and secondary controls are siblings, never nested.
- **Choose a component:** use `link` for text and `button` for emphasis. Pagers accept GET links or page actions; disclosures, overlay openers and form widgets keep native behavior. Use the event manifest in the contract for those. `alert_dialog.confirm` is the label; bind its `accept` record for the action.

For a custom confirmation, set `window.BauplanUI.config.confirm = (message, form, submitter) => ...` after loading bauplan-ui.js. Return a boolean or a promise of one. If unset, BauplanUI uses Turbo's forms confirm handler when available, otherwise the browser prompt.

See [the full action guide](https://hiasinho.github.io/bauplan-ui/actions.html). Preserve old raw data hooks or migrate to the new props, never both for one binding. Run `bundle exec bauplan-ui install` again after updating the tag.

## Theme

Customize in the gallery, export CSS, then link it **after** the core styles. Switch the wrapper between `data-theme="light"` and `data-theme="dark"`. The export includes both. Compile from Ruby with `BauplanUI.theme(accent: '#036bd6', radius: 10)`, or from JSON:

```sh
bundle exec bauplan-ui theme --contract
echo '{"accent":"#036bd6","radius":10}' | bundle exec bauplan-ui theme > public/bauplan-ui/theme.css
```

The optional standalone JavaScript compiler produces the same CSS:

```js
require('./assets/theme.js')
console.log(BauplanUITheme.compile({accent:'#036bd6', radius:10, density:'compact',
  surface:'cool', font:'system', shadow:'none'}))
```

For direct CSS edits set semantic variables on `.bpu`, not `:root`. E.g. `.bpu { --radius: 12px; --pad: 20px; }`. The compiler derives contrast-aware foregrounds and accent colors from the seed. Per-node style/class overrides are intentionally not part of the API.

## Agent workflow

Read [AGENT.md](AGENT.md). Discover nodes from the installed version, one at a time:

```sh
bundle exec bauplan-ui list --details
bundle exec bauplan-ui contract button --compact
bundle exec bauplan-ui example button
```

For a new screen, follow the [application playbook](docs/APPLICATIONS.md): specify the job, set design criteria, build, then prove it in a browser.

### Agent skill

[skills/bauplan-ui/SKILL.md](skills/bauplan-ui/SKILL.md) is a single self-contained file. Install it in your application, not in a checkout of this library. From the Rails root, copy the version that matches your installed gem:

```sh
mkdir -p .claude/skills/bauplan-ui
cp "$(bundle show bauplan_ui)/skills/bauplan-ui/SKILL.md" .claude/skills/bauplan-ui/SKILL.md
```

Or download the published copy, which follows the latest release:

```sh
curl -fsSL --create-dirs -o .claude/skills/bauplan-ui/SKILL.md \
  https://hiasinho.github.io/bauplan-ui/skills/bauplan-ui/SKILL.md
```

`.claude/skills/` is read by Claude Code. For agents that read `.agents/skills/`, such as Codex, change the directory. For any other agent, point its instructions at the file. Copy it again after upgrading.

### Extensions

Load the [sample extension](https://github.com/hiasinho/bauplan-ui/blob/v2.1.0/examples/extension.rb) once in a Rails initializer to register `release_card`; no core edits:

```sh
bin/bauplan-ui -r examples/extension.rb list --details
bin/bauplan-ui -r examples/extension.rb contract release_card --compact
bin/bauplan-ui -r examples/extension.rb example release_card
bin/bauplan-ui -r examples/extension.rb check examples/extension.json
bin/bauplan-ui -r examples/extension.rb render examples/extension.json
```

Supply `description:` and `example:` when registering project recipes and renderers. The contract, schema and CLI discover them at boot. The example must work outside Rails. A broken example returns `example_error` in the contract and fails `example NAME`, without blocking discovery of other nodes. See [project components and custom overlay openers](AGENT.md#project-components).

The packaged gem includes the core library, example recipe, application playbook and agent skill. The full source also includes the studio extensions and showcase. The studio is an interactive architectural workshop that runs offline (`build/index.html`, published as `studio.html`). It renders the actual Ruby nodes, not a second set of lookalikes. In it you tour the rooms of West studio, Garden court and Glass pavilion, check the next reviews and export a project as an SVG plan, CSV room list or JSON. Demo changes are in-memory. Invites don't send emails. Media nodes such as the player and queue remain part of the library. Gallery-specific behaviors, photo paths and selectors are examples, not implicit backend operations.

## BauplanUI Verify

[Verification guide](https://hiasinho.github.io/bauplan-ui/verify.html) · [JSON Schema](https://hiasinho.github.io/bauplan-ui/schema.json)

```sh
bundle exec bauplan-ui schema > bauplan-ui.schema.json  # or: schema button
bundle exec bauplan-ui example input > field.json
bundle exec bauplan-ui check --all field.json
bundle exec bauplan-ui lint field.json
bundle exec bauplan-ui lint --document field.json
```

- **Structure:** `BauplanUI.schema` exports draft 2020-12 from the active registry. Use it for editor support, not as the final verdict. JSON Schema cannot distinguish 1.0 from 1, check dynamic membership, run recipe code or validate Rails objects. Run Ruby after structural validation.
- **Diagnostics:** `BauplanUI.diagnose(node)` and `check --all` collect independent errors, not every possible consequence. Both check and lint accept a single tree from a file or stdin. With `--all` or lint, stdout always carries `{"valid":false,"issues":[...]}` on input failure (exit 1). Repair by `code` and `path`, not English message text. Issues have a severity, message and, where possible, a suggestion, id and related_path. A clean result exits 0. Plain `check` retains first-error stderr behaviour.
- **Semantics:** `BauplanUI.lint(node, document: true)` checks the HTML5 fragment for duplicate IDs, missing or incompatible label/ARIA/form/popover references, error-summary targets and nested interactive controls. Add `gem "nokogiri", group: :development` for this optional check. Without document mode, unresolved targets are warnings: a host page may supply them. Inspect the final assembled page in a browser too, especially for multiple fragments, custom JavaScript or Rails views. Diagnostics may evaluate trusted recipes and renderers more than once. Keep them pure.
- **Extensions:** load trusted registrations first, e.g. `bin/bauplan-ui -r examples/extension.rb check --all examples/extension.json`. Check bound forms in Rails, where model and form context exist. The existing `verify` command checks the shipped registry and catalog, not an application.

### Verification in a source checkout

After installing dependencies and building as below, run these additional gates. CI pins Ruby 4, Node 24, the unofficial Ruby Hegel adapter (`hegeltest` 0.5.8), and Playwright engines. The **installed gem still requires only Phlex**.

```sh
SEED=246 CASES=300 bundle exec ruby test/properties.rb
SEED=246 CASES=300 bundle exec ruby test/differential.rb
bundle exec ruby test/mutations.rb
npx playwright-core install --with-deps chromium firefox webkit
npm run engines
npm run model
SHOTS=1 npm run adaptive
npm run visual
npm run diff -- /path/to/approved/build/visual build/visual
BOMBADIL=/path/to/bombadil npm run explore -- --time 20s
```

1. **Generate and replay.** Properties cover valid and invalid trees, recipes, Unicode, text preservation, ID allocation and theme limits. Inspect `--list`, or set `PROPERTY=valid_trees` to isolate one. Replay a minimized JSON failure with `REPLAY=build/properties/<file>.json ruby test/properties.rb`, even without Hegel. Retain confirmed examples under `test/properties/fixtures/`. A replay blob also works with the same generator and engine. The differential suite compares an HTML5 model of untouched submissions from native Rails helpers, FormBuilder and declarative forms; `ONLY=flat` or `ONLY=nested` plus `BLOB=...` replays a failure. Inspect `build/differential/`. Browser tests exercise real FormData, Turbo, multipart and direct uploads.
2. **Prove the checks detect faults.** Six targeted source mutations run in temporary copies. This is a fixed sample, not a coverage percentage. The model test exercises multi-select state transitions. Set `SEED`, `STEPS` and `RUNS` to vary the sequences; replay saved commands with `REPLAY=build/model/<file>.json npm run model`. The engine matrix requires all three browsers and includes a disposable Rails app. Open `build/engines/report.html` to compare screenshots. This is critical-path coverage, not full suite parity or a screen-reader review.
3. **Review pixels.** CI captures the approved v1.4.0 baseline, built with its own tools, and the candidate on the same machine and uploads an advisory comparison. For a strict local comparison use clean capture directories, the same browser, fonts and clock, and the command above. Exit 1 means differences; 2 means invalid input. Inspect `build/visual-diff/index.html`, including additions and resizing. Never approve a baseline by regenerating it from the candidate. Keep visual review a human release decision.
4. **Explore separately.** Nightly and manual workflows run larger rotating cases and [Bombadil 0.9.0](https://github.com/antithesishq/bombadil/releases/tag/v0.9.0). The runner verifies the binary digest, accepts only the local targets `forms`, `declarative`, `docs`, and starts fresh fixtures. Use no production data, credentials or services. 422 is expected only for a rejected project edit with errors. See `build/bombadil/summary.json`, logs and traces; exit 2 is a violation, 1 is a runner failure. Replay is best-effort. Minimize confirmed findings and add deterministic tests before treating them as release blockers. Exploratory failures never veto a release on their own.

The [paired authoring benchmark](https://github.com/hiasinho/bauplan-ui/blob/v2.1.0/test/benchmark/README.md) provides 12 assignments with follow-up edits and independent review criteria for BauplanUI and RubyUI + Tailwind. It is an evaluation protocol, not a claim that one stack wins. Keep the two Rails starters and reviewer observations separate from library CI.

## Build and verify

- Ruby + Phlex 2.4. `bundle install`, then `bundle exec ruby -e 'Dir["test/**/*_test.rb"].sort.each { |f| require_relative f }'`. Tests exercise Rails ActionView, form behavior, validation and coverage. Run `bin/bauplan-ui verify` for the packaged contract and every catalog example.
- `ruby bin/build` rebuilds the two contracts, examples, and offline `build/index.html`. This runs from disk without a server. Next, `ruby site/build.rb` generates the public static site under `build/site/`, with independent, deep-linkable HTML pages for all 98 nodes.
- `npm install --ignore-scripts` then `CHROME=/path/to/chrome npm test` runs the browser tests against the build. Default Chrome: /usr/bin/google-chrome. The actions fixture runs real Turbo and Stimulus against intercepted HTTPS requests. The Rails integration test starts an isolated Rails 8.1 server with SQLite, Disk storage and Turbo on a random loopback port. It exercises both builder and declarative forms, including JS-off submissions. Standalone rendering still requires only Phlex. Run `npm run visual` to capture desktop and phone component previews in `build/visual/` and an offline sheet at `build/visual.html`. CI also attaches the sheet as `component-previews`. Inspect the screenshots before release.
- `ruby bin/release` packages the gem and a complete source ZIP and embeds the ZIP in the gallery. Requires the development gem rubyzip.
- Replace `/art/` and `/people/` paths with your own media, or copy the example files in `studio/art` and `studio/people` to their corresponding public directories. To check the gallery use `bin/bauplan-ui -r studio/nodes.rb check examples/gallery.json`. Its sample inline_form only intercepts local demo submissions.
- `test/sheet.rb` produces the primitive review sheet. `test/snap.cjs` captures the gallery or sheet in Chrome.

## Scope

[Design decisions](https://github.com/hiasinho/bauplan-ui/blob/v2.1.0/DESIGN.md) · [Migrating from 1.x](https://github.com/hiasinho/bauplan-ui/blob/v2.1.0/MIGRATING.md) · [Coverage checklist](https://github.com/hiasinho/bauplan-ui/blob/v2.1.0/test/reference.json)

This is an independent Rails implementation covering the 66 jobs in the referenced shadcn component index, not a React port or an API-compatible replacement. The 32 additional primitives and patterns support layout, media and full screens. Use server-side paging for large data sets. Calendar strings are English; a range can span blocked days. Automated browser coverage targets Chromium and does not replace full assistive-technology testing. The documentation site adds its own sample actions, not server-side persistence.

Inter and Lucide licenses are in licenses/. Studio portraits: Unsplash photos 1494790108377-be9c29b29330, 1500648767791-00dcc994a43e, 1534528741775-53994a69daeb and 1506794778202-cad84cf45f1d. Demo identities are fictional. Original demo artwork is rendered with Blender from site/models.py and encoded by studio/art/make_art.py.
