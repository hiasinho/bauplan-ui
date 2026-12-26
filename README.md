# Timbre UI · 1.2.1

[Website](https://hiasinho.github.io/timbre-ui/) · [86 components](https://hiasinho.github.io/timbre-ui/components.html) · [Rails forms](https://hiasinho.github.io/timbre-ui/forms.html) · [Actions](https://hiasinho.github.io/timbre-ui/actions.html) · [193 Lucide icons](https://hiasinho.github.io/timbre-ui/icons.html) · [Compositions](https://hiasinho.github.io/timbre-ui/compositions.html) · [Theme studio](https://hiasinho.github.io/timbre-ui/themes.html) · [Agent contract](https://hiasinho.github.io/timbre-ui/contract.json)

<img src="site/instrument.webp" alt="Timbre studio sampler" width="425">


A Rails-ready UI kit for agent-authored applications. An agent picks a registered node, supplies validated props and fills named slots with other nodes. A single Ruby registry powers validation, rendering and the JSON contract. No Tailwind, Node or asset compilation in production.

## Rails

Add the tagged source to the host app's Gemfile:

```ruby
gem "timbre_ui", github: "hiasinho/timbre-ui", tag: "v1.2.1"
```

Run `bundle install`, then `bundle exec timbre install` from the Rails root. This writes `public/timbre/timbre.css` and `timbre.js`; re-run after updates. Alternatively, feed `Timbre.asset('css')` and `Timbre.asset('js')` into your own asset pipeline. Serve Inter separately if required; otherwise system fonts fall back automatically.

```ruby
# app/helpers/application_helper.rb
module ApplicationHelper
  include Timbre::Helper
end
```

```erb
<!-- Layout head -->
<link rel="stylesheet" href="/timbre/timbre.css">
<script defer src="/timbre/timbre.js"></script>

<!-- Views -->
<main class="tmb" data-theme="light">
  <%= timbre(ui: :button, label: "New track", icon: :plus, variant: :primary, href: new_track_path) %>
  <%= timbre_form({
    ui: :card, title: "Alerts",
    children: [{ui: :switch, name: "profile[alerts]", label: "New replies", checked: @profile.alerts}],
    footer: [{ui: :button, type: :submit, variant: :primary, label: "Save"}]
  }, url: profile_path, method: :patch) %>
</main>
```

Use standard Rails routes and strong params. `timbre_form` delegates routing, CSRF, method overrides and Turbo to Rails `form_with`. Inside an existing form use `timbre` instead. A named checkbox or switch posts 0 when off and 1 when on. Use `include_hidden: false` for repeated array fields (automatic for names ending in []). Include the JS bundle for enhanced controls and Turbo cleanup. Use a unique explicit scope for fragments reused in the same document. For native forms, placeholders and plain layout there is no hydration step.

## Model-bound forms

Inside a `.tmb` wrapper, use the builder without an initializer or global configuration:

```erb
<%= form_with model: @project, builder: Timbre::FormBuilder, class: "tmb-stack" do |f| %>
  <%= f.error_summary focus: true %>
  <%= f.input :name %>
  <%= f.textarea :description %>
  <%= f.switch :public %>
  <%= f.select :status, options: Project.statuses.keys %>
  <%= f.multi_select :tag_ids, options: @tags %>
  <%= f.file_upload :cover, accept: "image/*" %>
  <%= f.fields_for :tracks do |track| %>
    <%= track.input :title %>
  <% end %>
  <%= f.submit "Save project", variant: :primary %>
<% end %>
```

With `Timbre::Helper`, bind an agent-authored tree to the same model:

```erb
<%= timbre_form({
  ui: :card, title: "Edit project",
  children: [
    { ui: :error_summary },
    { ui: :input, attribute: :name },
    { ui: :fields_for, association: :tracks, children: [
      { ui: :input, attribute: :title }
    ] }
  ],
  footer: [{ ui: :button, label: "Save", type: :submit, variant: :primary }]
}, model: @project) %>
```

Rails supplies names, namespaces, nested indices and hidden IDs. Use `accepts_nested_attributes_for :tracks` and permit the corresponding `tracks_attributes: [:id, :title]`. Supply authorized collections and permit `tag_ids: []`. Bound controls infer values, errors, translations (`helpers.label.project.name`, `helpers.hint.project.name`) and unconditional presence validations. Explicit props win. Use `namespace:` to distinguish copies of a form, `form_scope:` to change the parameter root in `timbre_form`, and `scope:` for generated fragment IDs.

For Active Storage, use `file_upload` to retain or remove saved files. For direct uploads, also start Rails' Active Storage JS and set `direct_upload: true`. A Turbo Frame failure should return the same frame and invalid model with status 422. On success redirect with 303 or render a Turbo Stream. [Full guide and interactive preview](https://hiasinho.github.io/timbre-ui/forms.html) · [Runnable Rails test app](test/rails/server.rb).

## Actions and links

Use the same properties on buttons, links, cards, people, items, artwork, attachments, media rows and nested menu, sidebar and breadcrumb entries. In an ERB view:

```erb
<%= timbre(ui: :breadcrumb, items: [
  {label: "Tracks", href: tracks_path}, {label: @track.title}
]) %>
<%= timbre(ui: :button, label: "Play", action: "player#play",
           params: {"track-id" => @track.id.to_s}) %>
<%= timbre(ui: :button, label: "Delete", href: track_path(@track),
           method: :delete, confirm: "Delete this track?") %>
```

- **Navigate:** `href` renders an anchor. Use `frame` for Turbo Frame navigation and `target: "_blank"` for a new tab.
- **Run a controller:** `action` renders a button with `data-action="click->player#play"`. Mount Stimulus on that element or an ancestor. Parameters become `event.params`. Use raw `data: {action: "..."}` instead for other event descriptors.
- **Mutate:** use a local path, `post`, `patch`, `put` or `delete`, optional `confirm`, and Rails `csrf_meta_tags`. Timbre JS submits a separate POST form with the CSRF token and Rails method override. No JS means no mutation and no accidental GET. For a native Rails submit, use `timbre_form` plus `type: :submit`. File inputs automatically enable multipart.
- **Compose:** tables and indexes also accept `{cells: [...], label: "Open track", href: track_path(track)}` instead of a bare cell array. Give interactive cards a title or label. The surface click uses timbre.js; primary keyboard targets and secondary controls are siblings, never nested.
- **Choose a component:** use `link` for text and `button` for emphasis. Pagers accept GET links or page actions; disclosures, overlay openers and form widgets keep native behavior. Use the event manifest in the contract for those. `alert_dialog.confirm` is the label; bind its `accept` record for the action.

See [the full action guide](https://hiasinho.github.io/timbre-ui/actions.html). Preserve old raw data hooks or migrate to the new props, never both for one binding. Run `bundle exec timbre install` again after updating the tag.

## Theme

Customize in the gallery, export CSS, then link it **after** the core styles. Switch the wrapper between `data-theme="light"` and `data-theme="dark"`. The export includes both. Compile from Ruby with `Timbre.theme(accent: '#036bd6', radius: 10)`, or from JSON:

```sh
bundle exec timbre theme --contract
echo '{"accent":"#036bd6","radius":10}' | bundle exec timbre theme > public/timbre/theme.css
```

The optional standalone JavaScript compiler produces the same CSS:

```js
require('./assets/theme.js')
console.log(TimbreTheme.compile({accent:'#036bd6', radius:10, density:'compact',
  surface:'cool', font:'system', shadow:'none'}))
```

For direct CSS edits set semantic variables on `.tmb`, not `:root`. E.g. `.tmb { --radius: 12px; --pad: 20px; }`. The compiler derives contrast-aware foregrounds and accent colors from the seed. Per-node style/class overrides are intentionally not part of the API.

## Agent workflow

Read [AGENT.md](AGENT.md) and [contract.json](contract.json). Load the [sample extension](examples/extension.rb) once in a Rails initializer to register `release_card`; no core edits:

```sh
bin/timbre -r examples/extension.rb contract
bin/timbre -r examples/extension.rb check examples/extension.json
bin/timbre -r examples/extension.rb render examples/extension.json
```

The packaged gem includes the core library and example recipe. The full source also includes the studio extensions and showcase. The studio renders the actual Ruby nodes, not a second set of lookalikes. Demo changes are in-memory. Invites don't send emails. Music is synthesized locally, with 16-bit mono WAV, AIFF and signed little-endian RAW export. Gallery-specific behaviors, photo paths and selectors are examples, not implicit backend operations.

## Build and verify

- Ruby + Phlex 2.4. `bundle install`, then `bundle exec ruby -e 'Dir["test/**/*_test.rb"].sort.each { |f| require_relative f }'`. Tests exercise Rails ActionView, form behavior, validation and coverage. Run `bin/timbre verify` for the packaged contract and every catalog example.
- `ruby bin/build` rebuilds the two contracts, examples, and offline `build/index.html`. This runs from disk without a server. Next, `ruby site/build.rb` generates the public static site under `build/site/`, with independent, deep-linkable HTML pages for all 86 nodes.
- `npm install --ignore-scripts` then `CHROME=/path/to/chrome npm test` runs the browser tests against the build. Default Chrome: /usr/bin/google-chrome. The actions fixture runs real Turbo and Stimulus against intercepted HTTPS requests. The Rails integration test starts an isolated Rails 8.1 server with SQLite, Disk storage and Turbo on a random loopback port. It exercises both builder and declarative forms, including JS-off submissions. Standalone rendering still requires only Phlex. Run `npm run visual` to capture desktop and phone component previews in `build/visual/` and an offline sheet at `build/visual.html`. CI also attaches the sheet as `component-previews`. Inspect the screenshots before release.
- `ruby bin/release` packages the gem and a complete source ZIP and embeds the ZIP in the gallery. Requires the development gem rubyzip.
- Replace `/art/` and `/people/` paths with your own media, or copy the example files in `studio/art` and `studio/people` to their corresponding public directories. To check the gallery use `bin/timbre -r studio/nodes.rb check examples/gallery.json`. Its sample inline_form only intercepts local demo submissions.
- `test/sheet.rb` produces the primitive review sheet. `test/snap.cjs` captures the gallery or sheet in Chrome.

## Scope

[Design decisions](DESIGN.md) · [Coverage checklist](test/reference.json)

This is an independent Rails implementation covering the 66 jobs in the referenced shadcn component index, not a React port or an API-compatible replacement. The 20 additional primitives and patterns support layout, media and full screens. Use server-side paging for large data sets. Calendar strings are English; a range can span blocked days. Automated browser coverage targets Chromium and does not replace full assistive-technology testing. The documentation site adds its own sample actions, not server-side persistence.

Inter and Lucide licenses are in licenses/. Studio portraits: Unsplash photos 1494790108377-be9c29b29330, 1500648767791-00dcc994a43e, 1534528741775-53994a69daeb and 1506794778202-cad84cf45f1d. Demo identities are fictional. Original procedural artwork: studio/art/make_art.py.
