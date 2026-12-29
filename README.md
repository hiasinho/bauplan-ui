# BauplanUI

Form follows specification.

[Website](https://hiasinho.github.io/bauplan-ui/) · [Adaptive layouts](https://hiasinho.github.io/bauplan-ui/layouts.html) · [Components](https://hiasinho.github.io/bauplan-ui/components.html) · [Rails forms](https://hiasinho.github.io/bauplan-ui/forms.html) · [Actions](https://hiasinho.github.io/bauplan-ui/actions.html) · [193 Lucide icons](https://hiasinho.github.io/bauplan-ui/icons.html) · [Compositions](https://hiasinho.github.io/bauplan-ui/compositions.html) · [Theme studio](https://hiasinho.github.io/bauplan-ui/themes.html) · [Agent contract](https://hiasinho.github.io/bauplan-ui/contract.json) · [llms.txt](https://hiasinho.github.io/bauplan-ui/llms.txt) · [Agent skill](https://hiasinho.github.io/bauplan-ui/skills/bauplan-ui/SKILL.md) · [Application playbook](docs/APPLICATIONS.md)

<img src="https://hiasinho.github.io/bauplan-ui/mark.webp" alt="The BauplanUI B in graphite, vermilion and ultramarine on a dimensioned drawing" width="425">

A Rails-ready UI kit for agent-authored applications. An agent picks a registered node, supplies validated props and fills named slots with other nodes. A single Ruby registry powers validation, rendering and the JSON contract. No Tailwind, Node or asset compilation in production.

Try the [Rails applications](https://github.com/hiasinho/bauplan-ui/tree/main/apps) in this checkout. Reserve cinema seats in Matinee, price a print order in Folio, cover a radio shift in Relay or run a lending desk in Toolroom. Each app includes sample data, Rails tests and a browser walkthrough.

## Rails

Requires Ruby 3.2 or later. The Rails integration is tested on Rails 8.1. Add the tagged source to the host app's Gemfile:

```ruby
gem "bauplan_ui", github: "hiasinho/bauplan-ui", tag: "v2.10.0"
```

Run `bundle install`, then `bundle exec bauplan-ui install` from the Rails root. This writes `bauplan-ui.css`, `bauplan-ui.js` and the optional browser compiler `theme.js` into `public/bauplan-ui/`. Run `bundle exec bauplan-ui doctor` to check all three files against the installed gem. This checks file contents, not whether the application loads them. Alternatively, feed `BauplanUI.asset('css')` and `BauplanUI.asset('js')` into your own asset pipeline. Serve Inter separately if required; otherwise system fonts fall back automatically.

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

### Propshaft assets

Instead of copying files with `install`, add the gem’s prebuilt files to the asset path. Propshaft fingerprints them in `assets:precompile`. The optional compiler is `bauplan-ui/theme`; `doctor` only checks installed copies.

```ruby
# config/initializers/assets.rb
Rails.application.config.assets.paths << BauplanUI.asset_path
```

```erb
<%= stylesheet_link_tag "bauplan-ui/bauplan-ui", "data-turbo-track": "reload" %>
<%= stylesheet_link_tag :app, "data-turbo-track": "reload" %>
<%= javascript_include_tag "bauplan-ui/bauplan-ui", "data-turbo-track": "reload", defer: true %>
```

### Rails layouts

Use one shell for the application. In a Rails layout, the block supplies `main` for `app_shell` or `children` for `sidebar`. Keep navigation and actions typed. Put the shell on the body’s `.bpu` canvas, not inside another main landmark.

```erb
<body class="bpu" data-bpu-fields>
  <%= bauplan_ui ui: :app_shell, mode: :page, scope: "studio",
        brand: {title: "Workshop"}, label: "Workspace",
        groups: [{links: [{label: "Reviews", href: reviews_path}]}] do %>
    <%= yield %>
  <% end %>
</body>
```

Each view can now render a page heading and two sibling forms. Rails binds each model independently. Give every form its own submission path, and return the invalid model with status 422 if a save fails.

```erb
<%= bauplan_ui ui: :page_header, title: "Settings" %>
<%= bauplan_ui_form({
  ui: :card, title: "Studio",
  children: [{ui: :input, attribute: :name, label: "Studio name"}],
  footer: [{ui: :button, type: :submit, label: "Save studio"}]
}, model: @studio, scope: @studio) %>
<%= bauplan_ui_form({
  ui: :card, title: "Reviewer",
  children: [{ui: :input, attribute: :name, label: "Reviewer name"}],
  footer: [{ui: :button, type: :submit, label: "Save reviewer"}]
}, model: @reviewer, scope: @reviewer) %>
```

Use a block for an ERB partial, not for markup stored in a string. `app_shell`, `dock` and `page` fill `main:`. A sidebar, card, stack, cluster, split, grid, dialog, popover_panel or sheet fills `children:`. Use a plain card for form content. A stack with `dividers: true` needs individual nodes, not a block. Keep headers, triggers, footers and actions typed.

```erb
<%= bauplan_ui ui: :dialog, title: "Edit drawing", scope: [:edit, @drawing],
      trigger: {ui: :button, label: "Edit drawing"},
      open: @drawing.errors.any?,
      footer: [{ui: :button, label: "Save", type: :submit, variant: :primary,
                form: dom_id(@drawing, :editor)}] do %>
  <%= form_with model: @drawing, id: dom_id(@drawing, :editor),
        builder: BauplanUI::FormBuilder do |f| %>
    <%= f.input :title %>
  <% end %>
<% end %>
```

The footer button submits the form by ID. A sheet keeps its `footer:` below the scrolling content when there is room. The entire sheet scrolls on short screens, with tall action groups or in the server-open fallback without JavaScript. A form or frame is one child, so put a `stack` block inside it for spacing. For native events on a dialog, sheet or drawer, use `dialog_data: {action: "close->editor#restore"}` with your Stimulus controller. `data:` stays on the wrapper.

Only `bauplan_ui` in Action View accepts this block. Render nonblank content and omit the body slot. Rails renders a layout’s yield separately: the outer scope does not assign IDs inside it. Use distinct field IDs or Rails namespaces for repeated editors of the same model. Keep business logic in Rails and return nodes from helpers for repeated patterns. The [decision dialog recipe](examples/decision_dialog.rb) shows how to share a typed command form. Don’t turn rendered markup into a node.

## Adaptive layouts

[Resize the live dashboard](https://hiasinho.github.io/bauplan-ui/layouts.html). Describe the task once, not once per device. The layout responds to the available container, even in a sheet or a narrow desktop pane.

```ruby
{ui: :page, width: :wide, padding: :lg,
 header: [{ui: :page_header, title: "Sessions"}],
 main: [{ui: :grid, columns: 3, min_cell: :card, children: session_cards}],
 aside: [{ui: :card, title: "Next delivery", children: [{ui: :text, text: "Friday"}]}]}
```

- **Frame the screen:** use `page` inside your existing main landmark, or `app_shell` for a sidebar and page together. The shell's `header` and `footer` are navigation slots. Use `mode: :embedded` inside a page. Wide content reserves more room before navigation moves inline; opt into `content: :compact` for a reading pane. Mark two to five top-level links `primary: true` with an icon and destination for a mobile bar, or use `bottom_navigation` separately.
- **Switch views:** use `segment_nav` for GET links that survive reload, `tabs` to show content in the page and `segments` to submit a radio value. Give the active link `current: true`. For Turbo Frame navigation, re-render the links inside the same frame as the results. Set `data: {"turbo-action" => "advance"}` on links for history. Put a project menu in the sidebar’s `switcher`; a top-level leaf link can have a `trailing` action.
- **Keep context visible:** use `dock` for a discussion or inspector beside the work. On narrow screens its native disclosure stacks above the work. `panel_data` receives toggle hooks. Rails owns the initial `open` value and any saved preference. Use a modal sheet instead when interaction with the page must stop.
- **Compose regions:** use `columns` with `first` and `second` slots and a ratio of `1:1`, `2:1` or `1:2`. They stack in source order. `master_detail` is a 1:2 recipe. `settings_layout` pairs each title and description with its fields. `filter_bar` and `action_bar` wrap related controls.
- **Measure content:** stack, cluster, split and grid take `width` (prose, form, wide, full), `padding`, logical `indent` and an accessible group `label`. Stack accepts `dividers: true`. Grid has a ceiling of 2–6 columns with `min_cell` compact, card or wide. Inspect the node contract's `adaptive` metadata.
- **Preserve comparisons:** `table` and `data_table` scroll by default. Choose `presentation: :adaptive` for labeled rows in narrow spaces. Set header/column `priority` to primary, secondary or detail for emphasis, not hiding.
- **Define the search scope:** `data_table` searches loaded rows, not your database. Set `searchable: false` on action columns and fields with separate filters. A cell’s `search_text:` replaces its default search terms; `""` excludes it. Sorting and filters still use `value:`. Use a Rails GET form for a shareable query or server pagination.

## Independent forms and dependent fields

Use `form: "new_contact"` on `input`, `textarea`, `native_select` or a submit button to associate it with a separate `<form id="new_contact">` in the same document. Put each form’s CSRF token and method override inside its own form. The referenced form owns validation and submission even when a field is visually inside another editor. Set `multipart: true` on the receiving form for uploads. Never nest forms.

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

A conditional fieldset matches `checked:` on a checkbox or switch, or `equals:` on an input, select or radio group. Set `source:` to the actual HTML ID. For a `radio_group` that is the group's own ID, and `equals:` is compared with the selected option's value. No selection matches nothing. The script hides and disables inactive fields without erasing their contents. Without scripts, all sections stay available. Ignore inactive parameters and enforce conditional requirements on the server.

When the radio group or select is in the same tree, `lint` reports an `equals:` that none of its option values has. Labels do not count.

```ruby
{ui: :radio_group, id: "delivery", label: "Delivery", name: "delivery",
 options: [{value: "collect", label: "Collect"}, {value: "courier", label: "Courier"}]},
{ui: :conditional, source: "delivery", equals: "courier",
 children: [{ui: :input, name: "address", label: "Address"}]}
```

### Blank options and hidden targets

If a model’s saved choice is missing from `options:`, the binding keeps its value to avoid silently replacing it. Bound `select`, `native_select`, `combobox`, `radio_group` and `multi_select` accept `unavailable_label: "Owner unavailable"`. By default, record collections, foreign keys and `_id`/`_ids` attributes use “Unavailable”; plain choices keep the value or enum label. For opaque values supplied as pairs on other attributes, give a short label explicitly. Validate the submitted value against the authorized choices on the server.

A `native_select` option can submit an empty string and still have a visible label: `{value: "", label: "Any room"}`. Set `value: ""` to select it. If a bound model returns `nil` or `""`, BauplanUI selects that option even when it is not first. It takes the place of `placeholder`; use one or the other. To make the select `required`, the blank option must be first and ungrouped.

`stack`, `split`, `cluster`, `grid` and `text` take `hidden: true`, for content your controller reveals later by setting `element.hidden = false`. A hidden text other than a title or heading may start as `text: ""`. Hiding changes visibility only: fields inside are still submitted. Use `conditional` when inactive fields must not be.

```ruby
{ui: :text, id: "save_status", hidden: true, text: ""}
```

## Style ordinary Rails fields

Set `<body class="bpu" data-bpu-fields>` once in the layout. To opt in for just one form inside `.bpu`, use `data: {bpu_fields: true}` as below. Keep the default Rails builder. No initializer or JavaScript is needed. Browsers without CSS `@scope` keep the native appearance.

```erb
<%= form_with model: @project, data: {bpu_fields: true} do |f| %>
  <%= bauplan_ui ui: :stack do %>
    <%= f.label :name %>
    <%= f.text_field :name, required: true %>
    <%= f.label :time_zone %>
    <%= f.select :time_zone, @zones %>
    <%= f.submit "Save project" %>
  <% end %>
<% end %>
```

This styles native text fields, dates, file inputs, selects, textareas, checkboxes, radios and submit buttons. The same styles apply to tag helpers such as `select_tag`. Rails still owns names, IDs, hidden fields and submitted values. Provide labels and accessible error messages yourself, or use `BauplanUI::FormBuilder` on a model form for automatic labels and errors. Set `data-bpu-fields="false"` around a custom widget to opt out.

A Ruby list such as `@zones = ActiveSupport::TimeZone.all.map { |zone| [zone.to_s, zone.tzinfo.name] }` keeps every city label. Use a Rails select for repeated values. Edinburgh and London can both submit `Europe/London`; the server cannot reconstruct the chosen city from that value. Store distinct keys if the city matters. Typed `native_select` options require unique values.

## Model-bound forms

Inside a `.bpu` wrapper, use the builder without an initializer or global configuration:

```erb
<%= form_with model: @project, builder: BauplanUI::FormBuilder do |f| %>
  <%= bauplan_ui ui: :stack do %>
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

For Active Storage, use `file_upload` to retain or remove saved files. For direct uploads, also start Rails' Active Storage JS and set `direct_upload: true`. A Turbo Frame failure should return the same frame and invalid model with status 422. A 303 in a frame updates only that frame. To refresh other records on the page, send Turbo Stream updates as well. [Full guide and interactive preview](https://hiasinho.github.io/bauplan-ui/forms.html) · [Runnable Rails test app](https://github.com/hiasinho/bauplan-ui/blob/v2.10.0/test/rails/server.rb).

### Multi-step forms

Use `form_steps` for one decision with one final submission. Put the error summary above the steps and the submit button in `actions:`. With JavaScript, Next checks the visible step, Back keeps edits, and a validation error can take the user back to an earlier step. Without JavaScript, every step is visible. Rails must validate the entire submission in either case.

```erb
<%= bauplan_ui_form({
  ui: :stack, children: [
    { ui: :error_summary, focus: true },
    { ui: :form_steps, id: "visit_steps", steps: [
        { title: "Describe the visit", children: [
          { ui: :input, attribute: :title, required: true },
          { ui: :textarea, attribute: :notes }
        ] },
        { title: "Schedule the visit", children: [
          { ui: :input, attribute: :visit_on, type: :date, required: true }
        ] }
      ],
      actions: [{ ui: :button, label: "Schedule visit", type: :submit, variant: :primary }]
    }
  ]
}, model: @visit, id: "schedule_visit", scope: "schedule_visit",
   data: { focus_errors: true }) %>
```

**After a rejected save.** For a foreground Turbo form, use a stable form ID, `data: { focus_errors: true }` and one `error_summary` with `focus: true` inside the form. Render the same form with the rejected values and HTTP 422. Test both a click and Enter in a field. Omit both focus options for autosaves and background updates, where moving focus would interrupt typing. Focus recovery applies to HTML responses, not Turbo Streams. It does not preserve edits made while a save is in flight.

Give the group a stable ID. A Turbo morph that reuses it keeps the visible step unless `current:` changes or field errors arrive. On the final step, put the intended default submitter first in `actions:`. For a required field inside `conditional`, consider `html: {novalidate: true}` on the Rails form: without JavaScript, an inactive field would otherwise block submission. Next still checks the current step. Rails must enforce the condition on save.

**Across routes.** Changing steps does not save a draft. If a second task opens on another page, save the permitted inputs in an authorized draft first. On Cancel, restore the original edits. On confirmation, validate both records and commit them together. If several choices must become one, ask which to use. The [site visit example](https://github.com/hiasinho/bauplan-ui/blob/v2.10.0/test/readiness/commissions.rb) shows the Rails side. Run `bauplan-ui guide workflows` for the authoring checklist.

### Server-open editors

Use this sheet for a frame request. For a direct edit URL, render a normal form with a link back. On success, update the row or detail and clear the editor in a Turbo Stream response. Give the edit link a stable record ID such as `id: dom_id(review, :edit)`. When the server-opened sheet disappears, BauplanUI returns focus to the opener, including a replacement link with the same unique ID and URL on that page. If the record disappears, the application must choose the next row or a heading. Test both paths: a 303 to a list with an empty editor frame can close the sheet without updating the list.

```erb
<%= turbo_frame_tag "editor" do %>
  <%= bauplan_ui_form({
    ui: :sheet, title: "Edit project", open: true,
    children: [{ui: :error_summary}, {ui: :input, attribute: :name, autofocus: true}],
    footer: [{ui: :button, type: :submit, label: "Save", variant: :primary}]
  }, model: @project, scope: [:editor, @project]) %>
<% end %>
```

Send the same frame and `open: true` on 422. For a rejected save that should focus `error_summary`, return the matching HTML frame with status 422, not a Turbo Stream. `focus: true` uses native autofocus; for a foreground Turbo morph, also [opt the form into error focus](#multi-step-forms). Test Enter as well as clicks. Dialog, sheet, drawer and alert dialog accept a trigger, an explicit open state, or both. Without JavaScript an open dialog is non-modal. Keep an ordinary route back for non-JS users. Use one autofocus target. `f.textarea :notes, autofocus: true` alone calls Rails; include a BauplanUI label, hint or error, or use `f.bauplan_ui(ui: :textarea, attribute: :notes, autofocus: true)` for the wrapped field. Use `hidden_field` for explicit name/value pairs or `attribute` bindings; `f.hidden_field` remains Rails-native. Use a root-relative `formaction` on a submit button for an alternate URL with the same method. Rails per-form CSRF tokens are scoped to the original action; for native alternate submissions pass `authenticity_token: form_authenticity_token` to the form helper, or use separate forms.

For generated IDs, `bauplan_ui`, `bauplan_ui_form` and `f.bauplan_ui` accept a scope string, a Rails record, or `[prefix, record]` via Rails dom_id. Give each frame or repeated unsaved record a unique prefix. This stabilizes a fragment across refreshes, not individual nodes after arbitrary reordering. Give those explicit IDs. For trusted custom leaves, `rails_view` is the current Action View instance or nil outside the helpers. Use it to access routes and translations; never pass it in a node.

### Turbo drafts

For an unrelated **morph refresh**, opt in on the Rails form with `data: {preserve_draft: true}`, or on a `form` node with `data: {"preserve-draft" => "true"}`. Enable Turbo's morph refresh method. Give each form a stable ID and action, especially when several forms post to the same URL. Keep the enclosing frame ID stable too. Keep editable fields inside that form when possible. A `form:` attribute associates an external control for submission, but it does not protect a separate frame or stream target from replacement.

- A clean form takes the server values. An edited form keeps its controls, including hidden fields such as `lock_version`. Handle stale writes in Rails. This is not a conflict resolver.
- For a 422 morph, put `error_summary` or `aria-invalid="true"` inside the returned form. These markers let the rejection replace a dirty editor and protect the rejected values on the next background refresh. A plain message inside the form alone can stay hidden behind the retained draft. Navigation and unmarked streams still take effect.
- A successful submission settles only the submitted edit. New input after Turbo captures the form stays dirty, even if the request paused before it was sent. An authoritative replacement can still overwrite those edits. For an alternate `formaction`, a redirect means saved and an in-place response means preview. Override that inference with `data: {"preserve-draft" => "true"}` (keep) or `"false"` (settle) on the submitter.
- Closing a dialog abandons protection for the fields inside it. After saving a frame-loaded sheet, replace its frame with an empty frame without `src`; clearing the contents alone can reload the sheet.

For a **background Turbo Stream**, also mark the stream. Use a single-target `replace` or `update` with `method="morph"`. Return the marked form with the same unique ID and action. The form itself can be the target of `replace`, but `update` must target a container around it. Turbo can then change the surrounding content without replacing the dirty editor.

```erb
<%= turbo_stream_action_tag "replace", target: dom_id(@card), method: :morph,
      data: {preserve_draft: true},
      template: render(partial: "cards/card", formats: [:html], locals: {card: @card}) %>
```

```ruby
broadcast_replace_to board, target: dom_id(card), partial: "cards/card",
  locals: {card: card}, attributes: {method: :morph, data: {preserve_draft: true}}
```

With turbo-rails 2.0.23, `turbo_stream.replace(..., data: ...)` drops the stream attribute. Check the rendered tag. Do not mark validation or save responses. Removal, a missing or ambiguous editor, changed identity and incoming validation errors let the server win. Multiple targets and custom asynchronous renderers are outside this guarantee. A kept editor retains its old lock version, so return fresh markup on save and handle conflicts.

The application chooses when to save. The [live drawing review](https://github.com/hiasinho/bauplan-ui/tree/v2.10.0/test/readiness/live) tests both blur and popover close in two independent Rails sessions. A save broadcasts a Turbo refresh over Action Cable. The other session updates its saved title but keeps any unsent edit and its original lock version. Rails rejects stale writes and shows both titles for comparison. When editing can continue during a save, update the saved summary and lock version on success rather than replacing the entire form.

Serialize writes per editor. A click on Save can also blur the field. A Turbo refresh can interrupt a pending request, so show the unsaved state and let the user compare before retrying. Do not rely on one page refresh per broadcast: Turbo can skip a refresh while a visit is in progress.

Draft protection needs bauplan-ui.js and covers Turbo morphs only. It does not store drafts across reload, Back, navigation, tab close or a deleted record. See the [Rails examples](https://github.com/hiasinho/bauplan-ui/tree/v2.10.0/test/rails/objectives/) and [refresh tests](https://github.com/hiasinho/bauplan-ui/blob/v2.10.0/test/modules/adaptive_rails.cjs).

## Actions and links

For repeated buttons, keep the visible label short and give the control a specific accessible name. For example, `{ui: :button, label: "Edit", accessible_label: "Edit drawing A-101", described_by: "revision-note"}`. Include the visible label in the accessible name. The description references one existing ID. An icon-only button already uses its label as its name.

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

For a GET anchor rendered by `link` or `button`, keep the real destination and add ordered Stimulus handlers with `data: {action: "click->draft#flush click->viewer#open"}`. The controllers decide when to prevent navigation, interrupt later handlers or resume after saving. Respect modified clicks. Don’t combine the hook with a non-GET method or typed `action`.

Use `popover_panel` for a native, light-dismiss panel shared by independent buttons. The browser owns visibility. With `bauplan-ui.js`, moving keyboard focus outside the panel dismisses it too. Set `popover_action` to `show`, `hide` or `toggle` (default). Use the managed `popover` instead for one anchored trigger. Don’t give its trigger another target.

```erb
<%= bauplan_ui ui: :button, label: "Review notes", badge: {label: "3"},
      popover_target: "review-notes" %>
<%= bauplan_ui ui: :popover_panel, id: "review-notes", label: "Review notes" do %>
  <%= render "notes" %>
<% end %>
```

See [the full action guide](https://hiasinho.github.io/bauplan-ui/actions.html). Use one binding per target. On a bound `item`, `primary_data:` follows the main link or button even when a badge or trailing control moves `data:` to a wrapper. Don’t repeat a key on the same element. Do not combine a raw data hook and a component property for the same action.

### Menu toggles and dialogs

Items in `dropdown_menu`, `context_menu` and `menubar` also take `data:`, `checked:` and `dialog:`. The `command` palette does not.

```ruby
{ui: :stack, children: [
  {ui: :dropdown_menu, trigger: {ui: :button, label: "Drawing"}, items: [
    {label: "Show dimensions", value: "dimensions", checked: false, data: {"drawing-id" => "7"}},
    {label: "Rename", dialog: "rename_drawing"}
  ]},
  {ui: :dialog, id: "rename_drawing", title: "Rename drawing", open: false,
   children: [{ui: :input, label: "Name", name: "name"}],
   footer: [{ui: :button, label: "Cancel", close: true}]}
]}
```

- **`form`:** the item submits a separate form by ID. Keep the token, method override, hidden fields and `data-turbo-confirm` on that form. Provide a visible submit button for use without JavaScript. If the menu shares an editor’s form, put Save before the menu in document order: Enter in a field can activate the first submitter even when the menu is closed.
- **`current`:** mark one GET destination in a menu. Breadcrumb items also take `current` and `data`; setting the last item to false suppresses the default current page. For native toggle listeners on a dropdown, context menu or popover use `popover_data`.
- **`checked`:** a boolean makes the item a `menuitemcheckbox`. Activation emits `bauplan-ui:select` with `{value, checked}`, where `checked` is the proposed new state. `preventDefault()` rejects it. Otherwise the menu updates `aria-checked` in the browser. Space keeps the menu open; Enter and click close it. Nothing is saved for you: persist the change in the app, and the next server render is authoritative. Do not combine it with `href`.
- **`dialog`:** the ID of a separate `dialog` or `alert_dialog` node, which needs its own `trigger:` or `open:` (`false` when only the menu opens it). Do not combine it with `checked`, `href`, `action` or `data: {action: ...}`. Opening it needs bauplan-ui.js.

```js
element.addEventListener('bauplan-ui:select', event => {
  const {value, checked} = event.detail
})
```

### Menu confirmations

To confirm a menu choice first, point `dialog:` at an `alert_dialog`. Keep the two as siblings and put your Stimulus controller on an element around the confirm button.

```ruby
{ui: :stack, data: {"controller" => "drawings"}, children: [
  {ui: :dropdown_menu, trigger: {ui: :button, label: "Drawing"}, items: [
    {label: "Archive…", dialog: "archive"}
  ]},
  {ui: :alert_dialog, id: "archive", open: false, tone: :danger,
   title: "Archive this drawing?", description: "You can restore it from the archive.",
   confirm: "Archive drawing", accept: {action: "drawings#archive"}}
]}
```

Cancel has focus first. Escape cancels, and focus returns to the menu button. `preventDefault()` on `bauplan-ui:confirm` stops the action and keeps the dialog open. With `open: true` the server renders it open.

This needs bauplan-ui.js. Where confirmation must work without JavaScript, link from the page to a server confirmation route that posts a native form:

```erb
<%= bauplan_ui_form({ui: :card, title: "Archive this drawing?",
  children: [{ui: :text, text: "You can restore it from the archive."}],
  footer: [{ui: :button, type: :submit, variant: :danger, label: "Archive drawing"},
           {ui: :link, label: "Cancel", href: drawing_path(@drawing)}]
}, url: archive_drawing_path(@drawing), method: :post) %>
```

## Inline text

Props typed `inline` take a plain string or a list of strings and `{strong: "text"}`, `{em: "text"}` or `{label: "text", href: "/path"}` records:

```ruby
{ui: :text, text: ["Read the ", {label: "site plan", href: "/plans"}, " before ", {strong: "Friday"}, "."]}
```

The props are `text.text`, `message.text`, `bubble.text`, `description` on `empty`, `item`, `alert` and `card`, and each `description_list` item's `value` and `detail`. The top-level `hint` on controls, `fieldset` and `progress` also accepts inline text. Option hints, errors, control labels and names stay plain strings.

```ruby
{ui: :input, label: "Sheet number",
 hint: ["Use the ", {label: ["studio ", {strong: "numbering guide"}], href: "/guide"}, "."]}
```

Inside a link record, `label` accepts a string or a list of strings and `strong` or `em` records. A link cannot contain another link. A linked checkbox or switch hint sits outside the label so following it does not change the choice.

Spaces in string runs are kept, so write them where words meet. The list cannot be empty or all blank, record text cannot be blank, and `href:` follows the same rules as any other `href:`. There is no HTML or Markdown to parse, and records cannot carry extra keys. A link in an `item` description sits beside the item's own action, not inside it.

In a project renderer, type a prop `:inline` and render it with `inline_text(value)`. `BauplanUI.inline_link?(value)` says whether it holds a link, so you can avoid wrapping it in another control.

### Translated sentences

Word order differs between languages, so do not glue translated fragments together. Keep one sentence with named placeholders and fill it with `BauplanUI.inline`:

```yaml
# config/locales/en.yml
en:
  drawings:
    review: "%{lead} is reviewing the %{plan}."
```

```erb
<%= bauplan_ui(ui: :text, text: BauplanUI.inline(I18n.t("drawings.review"),
  lead: {strong: person.name}, plan: {label: "plan", href: "/plans"})) %>
```

Call `I18n.t` without interpolation arguments, so the placeholders survive. Pass a string or one record per placeholder. To translate a formatted link label, use a second `BauplanUI.inline` call inside `label:`. Do not pass an array directly as a placeholder value. Every placeholder needs a part and every part needs a placeholder.

## Translations

BauplanUI looks up many of its own strings, such as close buttons, under `bauplan_ui.` in Rails I18n and falls back to English. Set the request's locale with `I18n.with_locale`:

```ruby
# app/controllers/application_controller.rb
around_action :use_locale

private def use_locale(&block)
  I18n.with_locale(current_user&.locale || I18n.default_locale, &block)
end
```

```yaml
# config/locales/de.yml
de:
  bauplan_ui:
    dialog:
      close: "Schließen"
```

In a `de` request the close button of a `dialog` is now “Schließen”. BauplanUI does not register translations in Rails. Add the keys you want to translate. Do not assume every string is covered; check your screens in each locale. Text you pass in props is yours to translate.

Start with the [Rails locale template](https://hiasinho.github.io/bauplan-ui/en.yml) or the [English defaults](lib/bauplan_ui/en.json) in the gem. Keep placeholder names. Supply the plural categories your locale needs, including `other`; configure matching Rails pluralization rules. Browser controls use their rendered locale and `Intl.PluralRules`. The app sets the document language and direction.

For calendars, Rails' `date.month_names`, `abbr_month_names`, `day_names` and `abbr_day_names` provide names. Override them under `bauplan_ui.calendar` (13 entries starting with null for months, seven starting on Sunday for weekdays). Use `title_month_names` for standalone month headings and `short_day_names` for weekday headings. Translate `calendar.day`, `calendar.title` and `data_table.date` for date order. Native date inputs still follow the browser. ISO values do not change.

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

Prefer the compiler: it derives contrast-aware foregrounds and accent colors from the seed. Keep any existing low-level theme overrides on `.bpu`, not `:root` or individual components. In project components, read the public properties below instead of the compiler's internal variables. Nodes do not accept arbitrary styles or classes.

### Live theme preferences

The installer copies the standalone compiler to `/bauplan-ui/theme.js`. For live editing, load it after the stylesheet and before your own script in the layout head. Apply saved preferences before first paint. Use one style element and replace its contents each time, including on reset.

```js
const key = 'workshop:appearance'
const style = document.createElement('style') // supply a nonce if your policy requires it
document.head.append(style)

function applyAppearance(settings) {
  style.textContent = BauplanUITheme.compile(settings)
}

try {
  applyAppearance(JSON.parse(localStorage.getItem(key)) || {})
} catch {
  applyAppearance({})
}
```

Call `applyAppearance({accent, radius, density})` on input. Convert the radius to a number. Store the same object as JSON, and report when storage is unavailable. Reset with `applyAppearance({})` and remove the saved key. For a programmatic slider change, set the input value and dispatch a bubbling `input` event so the control updates its output too. Avoid private selectors and per-page accent overrides. The compiler adjusts accent and focus together for contrast; it does not promise an exact brand color on every surface.

### Component styles

Use a recipe whenever the built-in nodes can do the job. For custom geometry, register a renderer, accept typed slots for built-in controls and style only your own elements. The [drawing review board](examples/revision_board.rb) uses [project CSS](examples/revision_board.css) for its lanes, not for its cards or dialog.

```css
.bpu-revisions-lane {
  display: flex;
  flex-direction: column;
  gap: var(--bpu-space-sm);
  padding: var(--bpu-space-md);
  border: var(--bpu-stroke) solid var(--bpu-line);
  border-radius: var(--bpu-radius);
  background: var(--bpu-canvas);
}
```

For a labeled status, pair `--bpu-status-positive` with `--bpu-status-positive-surface` (also neutral, accent, warning and danger). Use `--bpu-ink` on `--bpu-inset`. Never rely on color alone.

Discover the public properties with `bundle exec bauplan-ui tokens` or `BauplanUI.component_tokens`. Install the [Stylelint plugin](stylelint/README.md) to flag hard-coded design values. To try the [browser checks](docs/COMPONENTS.md) in a Rails app with Chrome:

```sh
npm install -D playwright-core axe-core
kit="$(bundle show bauplan_ui)"
bundle exec bauplan-ui -r "$kit/examples/revision_board.rb" preview \
  --css "$kit/examples/revision_board.css" --states "$kit/examples/revision_board.states.mjs"
```

Inspect the PNGs and `report.json` in `build/bauplan-ui-previews/`. Each example runs at 24 combinations of theme, light or dark mode, density and width. A passing check cannot judge whether a screen looks coherent. Keep real Rails workflow tests.

## Agent workflow

Read [AGENT.md](AGENT.md). Start with `guide screens` for whole pages, `guide forms` for editors, `guide workflows` for multi-step decisions, `guide overlays` for routed sheets or `guide actions` for form submissions and navigation. Filter by exact registered kind (`fits:` affects placement, not the filter), then inspect one contract:

```sh
bundle exec bauplan-ui guide screens
bundle exec bauplan-ui list --details --kind screen,layout,group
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

`.claude/skills/` is read by Claude Code. For agents that read `.agents/skills/`, such as Codex, change the directory. For any other agent, point its instructions at the file.

### Extensions

Load the [sample extension](https://github.com/hiasinho/bauplan-ui/blob/v2.10.0/examples/extension.rb) once in a Rails initializer to register `release_card`; no core edits:

```sh
bin/bauplan-ui -r examples/extension.rb list --details
bin/bauplan-ui -r examples/extension.rb contract release_card --compact
bin/bauplan-ui -r examples/extension.rb example release_card
bin/bauplan-ui -r examples/extension.rb check examples/extension.json
bin/bauplan-ui -r examples/extension.rb render examples/extension.json
```

Supply `description:` and `example:` when registering project recipes and renderers that take portable data. The contract, schema and CLI discover them at boot. The example must work outside Rails. A broken example returns `example_error` in the contract and fails `example NAME`, without blocking discovery of other nodes. See [project components and custom overlay openers](AGENT.md#project-components).

#### Custom openers

Use `register_opener` when a project marker or note opens an overlay. Choose `appearance:` once at registration: `:button` keeps the standard button, `:bare` fits the content without a button face, and `:block` fills the available width without one.

```ruby
BauplanUI.register_opener :sheet_reference, appearance: :bare,
  description: "Sheet reference that opens its notes",
  example: {ui: :sheet_reference, label: "A-101 notes"} do |n|
  strong { plain n[:label] }
end

{ui: :popover, trigger: {ui: :sheet_reference, label: "A-101 notes"},
 children: [{ui: :text, text: "Check the north entrance."}]}
```

Supply only phrasing content, never a link, button or other control. Keep the visible wording in the accessible label. BauplanUI owns the button, keyboard focus, disabled state and overlay behavior. Style only your own content and make it clear that it opens something.

#### Phlex components

Inside a trusted project renderer, pass a fresh `Phlex::HTML` instance to `render_phlex`:

```ruby
BauplanUI.register :plan_card, kind: :content, required: {title: :text, url: :href} do |n|
  render_phlex PlanCard.new(title: n[:title], url: n[:url])
end
```

With a Rails host, a component that implements `render_in` gets the current view, including the helper adapters provided by the optional `phlex-rails` gem. Return safe markup, not direct writes to the Rails buffer. Otherwise, plain Phlex components can read `context[:rails_view]` (nil outside Rails). Preview components that require helpers inside Rails.

Pass content to the component constructor using its block argument, not to `render_phlex`. The component owns its markup and escaping. Keep forms separate and supply unique IDs: BauplanUI cannot inspect the component for nested controls or reserve its IDs.

#### Project icons

Register a glyph once at boot, then use its name wherever a node takes `icon:`.

```ruby
BauplanUI.register_icon "section-mark",
  path: "M12 6a7 7 0 1 1 0 14a7 7 0 1 1 0-14z M2 13h20 M8.5 7 12 2l3.5 5"
```

The name is kebab-case and cannot replace an existing icon. `path:` is SVG path data on a 24×24 grid, not markup. It is drawn as a monochrome stroke in the text color, without fill. The [icon example](https://github.com/hiasinho/bauplan-ui/blob/v2.10.0/examples/project_icon.rb) also composes a node that uses it.

#### Application objects

A project renderer can take a real Ruby object, such as a value object or a presenter. Prefer portable data (text, numbers, records); it works with JSON, the CLI and examples.

```ruby
# config/initializers/ui.rb
Inspection = Data.define(:room, :result)

BauplanUI.register :inspection, kind: :inspection, fits: :content,
  description: "One room's inspection result",
  required: {inspection: {ruby: Inspection}}, optional: BauplanUI::BASE do |n|
  p(**attrs(n), class: "bpu-inspection") { plain "#{n[:inspection].room}: #{n[:inspection].result}" }
end
```

```erb
<%= bauplan_ui(ui: :card, title: "Annex", children: [
  {ui: :inspection, inspection: Inspection.new(room: "Kitchen", result: "Passed")}
]) %>
```

- `{ruby: NamedClass}` works only on a top-level required or optional prop of a `register` renderer. It does not work in records, lists or `compose` recipes.
- The value must be an instance of that class, passed from trusted Ruby. BauplanUI does not look it up from a request, parse it from JSON or render it from the CLI, and such a prop cannot have a portable `example:`. Load and authorize records in the application first.
- Define the class where a Rails code reload does not replace it: a registration keeps the class it was given.
- `fits: :content` lets a renderer with a custom kind fill ordinary content slots, including `card`. Slots that ask for the custom kind still accept it.

Discover it like any node. `-r` loads files that work without booting Rails:

```sh
bundle exec bauplan-ui -r config/initializers/ui.rb list --details
bundle exec bauplan-ui -r config/initializers/ui.rb contract inspection --compact
```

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
- **Semantics:** `BauplanUI.lint(node, document: true)` checks the HTML5 fragment for duplicate IDs, missing or incompatible label/ARIA/form/popover references, error-summary targets, nested interactive controls and `equals:` conditions that can never match. Add `gem "nokogiri", group: :development` for this optional check. Without document mode, unresolved targets are warnings: a host page may supply them. Inspect the final assembled page in a browser too, especially for multiple fragments, custom JavaScript or Rails views. Diagnostics may evaluate trusted recipes and renderers more than once. Keep them pure.
- **Impossible conditions:** `impossible_condition` means `equals:` matches no option value of the radio group or select it names. It is a warning for a fragment and an error with `document: true`; render and `check` still accept the tree. The diagnostic points at `.equals`. Disabled options count because the server can preselect them. Lint skips missing or ambiguous sources, free text, selects without enabled options, and controls with their own `data-controller` or `data-*-target`. A `data-action` alone does not count. Scripts that replace choices without those hooks can cause false positives.
- **Extensions:** load trusted registrations first, e.g. `bin/bauplan-ui -r examples/extension.rb check --all examples/extension.json`. Check bound forms in Rails, where model and form context exist. The existing `verify` command checks the shipped registry and catalog, not an application.

### Check a Rails response

For ERB syntax checks, keep `html-no-nested-forms` enabled with `@herb-tools/linter` 0.11.1 or later. A template linter cannot see every form emitted by a helper or partial. Check the assembled response too. `missing_form` means a `form_steps` group has no enclosing form in a complete document.

Add Nokogiri to the test bundle. In an integration test, check the actual response after Rails assembles the layout, partials and independent forms. For example:

```ruby
get settings_path
assert_response :success
assert_empty BauplanUI.lint_html(response.body)
```

Use `document: false` for fragments such as a Turbo Frame whose targets can live elsewhere. Rendered HTML diagnostics use `$` because the response has no Ruby paths. If you see `parse_error_limit`, fix the earlier markup errors and run the check again. Check the original response as well as the live page: a browser can silently repair nested forms. These checks do not prove which parameters were saved. Test invalid input, correction and reload with real Rails requests.

### Check keyboard focus

Tab through the real page, especially the last input above a sticky footer. Assert the intended field is focused, then check whether its center is exposed. With Playwright in a test project, point the import at `tools/focus.mjs` under `bundle show bauplan_ui`.

```js
import assert from "node:assert/strict";
import { checkFocus } from "./tools/focus.mjs";

await page.keyboard.press("Tab");
assert.ok(await page.getByLabel("Note").evaluate(el => el === document.activeElement));
const result = await checkFocus(page);
assert.ok(result.ok, JSON.stringify(result));
```

Pass a locator instead of the page to require focus inside a region. The check never scrolls or changes focus. It reports missing, out-of-scope, clipped or covered focus. Inspect screenshots too: hit testing cannot prove a visible focus ring or detect a pointer-transparent overlay. Check frames and shadow trees separately.

### RuboCop

For optional checks while writing Ruby, add this line alongside the matching `bauplan_ui` Git pin, run `bundle install`, and add `plugins: [rubocop-bauplan_ui]` to `.rubocop.yml` (or append to your plugins list).

```ruby
gem "rubocop-bauplan_ui", github: "hiasinho/bauplan-ui",
    tag: "v2.10.0", group: :development, require: false
```

Run `bundle exec rubocop --only BauplanUI app`. The plugin checks literal component names, properties, enum values and booleans at rendering and validation calls without booting Rails. List project components in `BauplanUI/UnknownComponent: AllowedComponents`. It skips dynamic trees and does not parse ERB or autocorrect. See [configuration and examples](rubocop/README.md). Keep view tests and document lint.

### Verification in a source checkout

After installing dependencies and building as below, run these additional gates. CI pins Ruby 4, Node 24, the unofficial Ruby Hegel adapter (`hegeltest` 0.5.8), and Playwright engines. The **installed gem still requires only Phlex**.

```sh
bundle exec ruby -e 'Dir["rubocop/test/**/*_test.rb"].sort.each { |f| require_relative f }'
bundle exec ruby test/choice_capybara.rb
SEED=246 CASES=300 bundle exec ruby test/properties.rb
SEED=246 CASES=300 bundle exec ruby test/differential.rb
bundle exec ruby test/mutations.rb
npx playwright-core install --with-deps chromium firefox webkit
npm run engines
npm run model
npm run styles
npm run previews
SHOTS=1 npm run adaptive
npm run visual
npm run diff -- /path/to/approved/build/visual build/visual
BOMBADIL=/path/to/bombadil npm run explore -- --time 20s
```

1. **Generate and replay.** Properties cover valid and invalid trees, recipes, Unicode, text preservation, ID allocation and theme limits. Inspect `--list`, or set `PROPERTY=valid_trees` to isolate one. Replay a minimized JSON failure with `REPLAY=build/properties/<file>.json ruby test/properties.rb`, even without Hegel. Retain confirmed examples under `test/properties/fixtures/`. A replay blob also works with the same generator and engine. The differential suite compares an HTML5 model of untouched submissions from native Rails helpers, FormBuilder and declarative forms; `ONLY=flat` or `ONLY=nested` plus `BLOB=...` replays a failure. Inspect `build/differential/`. Browser tests exercise real FormData, Turbo, multipart and direct uploads.
2. **Prove the checks detect faults.** Six targeted source mutations run in temporary copies. This is a fixed sample, not a coverage percentage. The model test exercises multi-select state transitions. Set `SEED`, `STEPS` and `RUNS` to vary the sequences; replay saved commands with `REPLAY=build/model/<file>.json npm run model`. The engine matrix requires all three browsers and includes a disposable Rails app. Open `build/engines/report.html` to compare screenshots. This is critical-path coverage, not full suite parity or a screen-reader review.
3. **Review pixels.** CI captures the approved v2.9.2 baseline, built with its own tools, and the candidate on the same machine and uploads an advisory comparison. For a strict local comparison use clean capture directories, the same browser, fonts and clock, and the command above. Exit 1 means differences; 2 means invalid input. Inspect `build/visual-diff/index.html`, including additions and resizing. Never approve a baseline by regenerating it from the candidate. Keep visual review a human release decision.
4. **Explore separately.** Nightly and manual workflows run larger rotating cases and [Bombadil 0.9.0](https://github.com/antithesishq/bombadil/releases/tag/v0.9.0). The runner verifies the binary digest, accepts only the local targets `forms`, `declarative`, `docs`, and starts fresh fixtures. Use no production data, credentials or services. 422 is expected only for a rejected project edit with errors. See `build/bombadil/summary.json`, logs and traces; exit 2 is a violation, 1 is a runner failure. Replay is best-effort. Minimize confirmed findings and add deterministic tests before treating them as release blockers. Exploratory failures never veto a release on their own.

The [paired authoring benchmark](https://github.com/hiasinho/bauplan-ui/blob/v2.8.0/test/benchmark/README.md) provides 12 assignments with follow-up edits and independent review criteria for BauplanUI and RubyUI + Tailwind. It is an evaluation protocol, not a claim that one stack wins. Keep the two Rails starters and reviewer observations separate from library CI.

## Build and verify

- Ruby + Phlex 2.4. `bundle install`, then `bundle exec ruby -e 'Dir["test/**/*_test.rb"].sort.each { |f| require_relative f }'`. Tests exercise Rails ActionView, form behavior, validation and coverage. Run `BAUPLAN_UI_PHLEX_RAILS=1 bundle exec ruby test/phlex_integration_test.rb` and `BAUPLAN_UI_PHLEX_RAILS=1 bundle exec ruby test/rails_body_test.rb` separately to test the optional adapter. Run `bin/bauplan-ui verify` for the packaged contract and every catalog example.
- `ruby bin/build` rebuilds the two contracts, examples, and offline `build/index.html`. This runs from disk without a server. Next, `ruby site/build.rb` generates the public static site under `build/site/`, with independent, deep-linkable HTML pages for all 98 nodes.
- `npm install --ignore-scripts` then `CHROME=/path/to/chrome npm test` runs the browser tests against the build. Default Chrome: /usr/bin/google-chrome. The actions fixture runs real Turbo and Stimulus against intercepted HTTPS requests. The Rails integration test starts an isolated Rails 8.1 server with SQLite, Disk storage and Turbo on a random loopback port. It exercises both builder and declarative forms, including JS-off submissions. Standalone rendering still requires only Phlex. Run `npm run visual` to capture desktop and phone component previews in `build/visual/` and an offline sheet at `build/visual.html`. CI also attaches the sheet as `component-previews`. Inspect the screenshots before release.
- Add the version, publication date and user-facing changes to `site/changelog.json`. The site generates the [changelog](https://hiasinho.github.io/bauplan-ui/changelog.html), JSON feed and search entries from this file.
- `ruby bin/release` builds the core and optional RuboCop gems separately, packages a source ZIP and embeds the ZIP in the gallery. Requires the development gem rubyzip.
- Replace `/art/` and `/people/` paths with your own media, or copy the example files in `studio/art` and `studio/people` to their corresponding public directories. To check the gallery use `bin/bauplan-ui -r studio/nodes.rb check examples/gallery.json`. Its sample inline_form only intercepts local demo submissions.
- `test/sheet.rb` produces the primitive review sheet. `test/snap.cjs` captures the gallery or sheet in Chrome.

## Scope

[Design decisions](https://github.com/hiasinho/bauplan-ui/blob/v2.8.0/DESIGN.md) · [Changelog](https://hiasinho.github.io/bauplan-ui/changelog.html) · [Coverage checklist](https://github.com/hiasinho/bauplan-ui/blob/v2.8.0/test/reference.json)

This is an independent Rails implementation covering the 66 jobs in the referenced shadcn component index, not a React port or an API-compatible replacement. The 32 additional primitives and patterns support layout, media and full screens. Use server-side paging for large data sets. Calendar text is English unless [translated](#translations); a range can span blocked days. Automated browser coverage targets Chromium and does not replace full assistive-technology testing. The documentation site adds its own sample actions, not server-side persistence.

Inter and Lucide licenses are in licenses/. Studio portraits: Unsplash photos 1494790108377-be9c29b29330, 1500648767791-00dcc994a43e, 1534528741775-53994a69daeb and 1506794778202-cad84cf45f1d. Demo identities are fictional. Original demo artwork is rendered with Blender from site/models.py and encoded by studio/art/make_art.py.
