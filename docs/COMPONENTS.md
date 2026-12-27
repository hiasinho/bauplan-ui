# Building project components with BauplanUI

**Match the job, not an old interface.** Start with `bundle exec bauplan-ui guide screens` (also `forms`, `overlays`, `actions`) and `bundle exec bauplan-ui list --details --kind screen,layout,group`. The detailed list is one JSON object, not JSON Lines; parse the whole output or grep for an entry by name.

Use native BauplanUI components before custom renderers, aiming for interaction equivalence rather than reproducing legacy CSS or old chrome. Check built-in props before wrapping or rewriting a component — for example, `item` `primary_data:` hooks a bound link/button without a custom row renderer, `sheet`'s typed `footer:` stays pinned below a scrolling body automatically (falling back to whole-sheet scroll when tight), and `data_table` supports column `searchable: false` and per-cell `search_text:` overrides for local search (or `search: false` with a server GET query). Use a Rails helper returning a node hash for app-specific composition, **compose** a repeated workflow as a typed, discoverable node, and **register** a renderer only for genuinely missing markup such as the lanes of a drawing board.

## 1. Start with a recipe, no CSS

[Install the gem](../README.md#rails) and follow the [Rails layout setup](APPLICATIONS.md#put-the-shell-in-the-rails-layout). For a decision workflow that opens an overlay and submits a form, use a reusable recipe like [`examples/decision_dialog.rb`](../examples/decision_dialog.rb) rather than private ERB markup and custom CSS. Load it with `-r` and run `example decision_dialog`. It combines native `dialog`, `form` and `button` nodes so keyboard behavior, focus return, validation and discoverability (`contract`, `example`, `preview`) come from BauplanUI with zero private CSS. Keep it outside other forms; the recipe takes resolved field names. For a model-bound editor use the [server-open sheet pattern](APPLICATIONS.md#open-a-sheet-from-the-server) instead.

```ruby
# config/initializers/ui.rb
BauplanUI.compose :drawing_note, kind: :group,
  description: "One review note on a drawing.",
  required: {drawing: :text, note: :text},
  example: {ui: :drawing_note, drawing: "West elevation", note: "Check the sill height."} do |n|
  {ui: :card, title: n[:drawing], children: [{ui: :text, text: n[:note]}]}
end
```

Register once at boot, never in the view. Restart Rails after changing initializers. The recipe receives normalized props and must return the declared kind. Both the inputs and the returned tree are checked. Inspect the result without booting Rails:

```sh
bundle exec bauplan-ui -r config/initializers/ui.rb contract drawing_note --compact
bundle exec bauplan-ui -r config/initializers/ui.rb example drawing_note
```

Render inside `.bpu`:

```erb
<%= bauplan_ui(ui: :drawing_note, drawing: "Lantern detail", note: "Add the flashing dimension.") %>
```

Compose hashes, not rendered HTML or fragment bridges. `BauplanUI::Helper#bauplan_ui` blocks fill only built-in container body slots (see [Rails layout setup](APPLICATIONS.md#put-the-shell-in-the-rails-layout)), never typed slots (`trigger:`, `footer:`, etc.) or project recipe slots.

## 2. Add only the missing layout

The gem ships a working renderer, stylesheet and keyboard test. Copy these **project files**, not the library's component HTML or styles:

```sh
kit="$(bundle show bauplan_ui)"
mkdir -p test/ui
cp "$kit/examples/revision_board.rb" config/initializers/revision_board.rb
cp "$kit/examples/revision_board.css" public/revision_board.css
cp "$kit/examples/revision_board.states.mjs" test/ui/revision_board.states.mjs
```

Load `<link rel="stylesheet" href="/revision_board.css">` after the library and any global theme. The [renderer](../examples/revision_board.rb) declares each lane's `cards` as a nonempty slot of groups. It uses `attrs(n)` for root attributes, `plain` for the lane title and `nodes` for the cards. The recipe above fits that slot:

```erb
<%= bauplan_ui(ui: :revision_board, label: "Drawing review", lanes: [
  {title: "In review", cards: [
    {ui: :drawing_note, drawing: "West elevation", note: "Check the sill height."}
  ]}
]) %>
```

Give every portable registration a short `description:` and an `example:` rooted at its own `ui:`. Include realistic labels and controls. Keep the file standalone for `-r`; pass authorized data from Rails at render time. Never load registrations, state hooks or trees from request input. See the [extension protocol](../AGENT.md#project-components) for custom openers, icons and Ruby-only props.

A list such as `{list: {record: {title: :text}, optional: {note: :text}}, min: 2}` requires two or more records. Each needs a title and may have a note. Lists default to at least one entry. Use `{slot: [:group], min: 1}` for an array of child groups (slots default to zero), or `{node: [:group]}` for one. Inside a renderer call `nodes(n[:cards])` for several, `draw(n[:card])` for one.

### Project openers and Phlex components

For a clickable note, register the note with `BauplanUI.register_opener :review_note, appearance: :block`. For a small marker choose `:bare`. Both omit the button face. The default `:button` keeps it. Use the registration as an overlay trigger and style only your noninteractive phrasing content. Check touch, focus, open and disabled states. See [custom openers](../README.md#custom-openers).

To reuse a trusted Phlex component in a renderer, call `render_phlex PlanCard.new(...)`. A Rails component with `render_in` receives the host view. Use its helper adapters or `view_context` with phlex-rails. Create a fresh instance each time. Do not pass HTML strings, component classes or a block to `render_phlex`. See [Phlex components](../README.md#phlex-components).

## 3. Use public tokens for design, project CSS for geometry

Run `bundle exec bauplan-ui tokens` or read `BauplanUI.component_tokens.fetch("--bpu-ink")`. Use the **key** in `var()`, not the current value or its underlying variables. The installed CSS provides these properties inside `.bpu`. A nested `data-density` changes the spacing scale. A nested `data-theme="dark"` changes colors. To reset a dark area to light, start a new `.bpu` scope. Reserve all `--bpu-*` names for the library. Change branding [once in the theme](../README.md#theme), not by overriding a token.

For example, the [board CSS](../examples/revision_board.css) chooses how wide a lane must be but lets density set the gap:

```css
.bpu-revisions {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 17rem), 1fr));
  gap: var(--bpu-space-md);
}
```

- Target only markup you own. Never depend on a built-in's class, DOM shape or state selectors. For local aliases use names like `--revisions-inset: calc(var(--bpu-unit) * 2)`. If `<body class="bpu" data-bpu-fields>` is active, opt a custom-styled widget subtree out with `data-bpu-fields="false"`. Preserve native mobile density: let coarse-pointer rules and density tokens size touch targets (~44 px) rather than forcing cramped mobile overrides.
- Use tokens for surfaces and text, typography, spacing, shape, shadows, focus and motion. Pair `--bpu-accent` with `--bpu-on-accent`. For a custom control use `outline: var(--bpu-focus-ring)` and `outline-offset: var(--bpu-focus-offset)` on `:focus-visible`. Pair status fills with `--bpu-on-good`, `--bpu-on-warn` or `--bpu-on-bad`. Use `--bpu-pill` for fully rounded bars. Label chart series as well as colouring them. Use `--bpu-ink` on subtle and hover surfaces; don't assume the accent has enough text contrast there.
- Optional CI check: follow the [Stylelint setup](../stylelint/README.md) to `npm pack` the installed gem's `stylelint/` directory, install the tarball and enable `"bauplan-ui/use-tokens": true`. Set the override's `files` to `["public/revision_board.css"]` for this example and run `npx stylelint public/revision_board.css`. Exclude generated theme and library CSS. Replace literals like `padding: 12px` with a semantic token such as `var(--bpu-space-md)`. Explain narrow exceptions in Stylelint disable comments. The rule checks declarations, not the computed cascade or visual fit.

## 4. Preview every project registration

Use Node and Chrome in development or CI only. From the app root:

```sh
npm install --save-dev playwright-core axe-core
# Set CHROME to the executable if it isn't /usr/bin/google-chrome.
bundle exec bauplan-ui -r config/initializers/ui.rb -r config/initializers/revision_board.rb preview \
  --css public/revision_board.css --states test/ui/revision_board.states.mjs \
  --out build/bauplan-ui-previews
```

Repeat `--css` in load order. No server or URL is needed. Each example runs offline in Chrome across **24 profiles**: default and cobalt themes × light and dark × compact, standard and comfortable × desktop (1280×900) and touch (390×844). Each gets a default screenshot and, where applicable, first keyboard focus. The optional [states module](../examples/revision_board.states.mjs) exports a default object keyed by component name. Its `async revision_board({page, capture})` presses Enter, checks focus in the dialog, calls `await capture('notes')`, then verifies Escape returns focus. Each supplied hook must capture at least one uniquely named state per profile; `default` and `focus` are reserved.

Fail CI on a nonzero exit. Read `build/bauplan-ui-previews/report.json`: check top-level `errors` and each result's `errors`; `screenshot` is relative to that directory. Use the report, not a count of files from earlier runs.

- **Missing or invalid example:** load all required files with `-r` before `preview`; run `example NAME` with the same registrations. Fix the example or renderer. `verify` checks the shipped catalog, not your components.
- **Blocked request:** use self-contained fixtures. The preview does not load application routes, external assets or your Stimulus controllers. Test those in Rails.
- **Blank example, broken image, duplicate ID, horizontal overflow, page error or axe violation:** inspect the named profile and state. Fix and rerun. Also open the screenshots: automated checks cannot judge clipped text, visible focus, native mobile density or a usable reading order. Test long translations, nested controls, your actual theme, stable scoped IDs, keyboard focus restoration and the full keyboard path (including focus occlusion checks against sticky bars/footers, e.g. with `tools/focus.mjs` / `elementFromPoint`) in the app, and re-check tests against intended user outcomes rather than only passing checks.

### When a fixture needs Rails

`preview --json` emits the runner input instead of launching Chrome. It still exits nonzero for invalid examples. It can contain per-component errors; pass it to the runner for a pass/fail result. For Ruby-only props, supply trusted disposable objects **inside the loaded application**, not in a portable `example:`. For example, with the [inspection registration](../AGENT.md#project-components) and a local `inspection` fixture:

```ruby
payload = BauplanUI.previews(examples: {inspection: {ui: :inspection, inspection: inspection}})
File.write("tmp/ui-previews.json", JSON.generate(payload))
```

```sh
node "$(bundle show bauplan_ui)/tools/preview.mjs" --css public/revision_board.css < tmp/ui-previews.json
```

The overrides replace samples by name, not the set of registrations. Supply every missing sample. Only rendered HTML goes into the payload for a successful example; it can still contain sensitive text. Keep fixtures, reports and screenshots local and disposable. Use Rails system tests for model binding, authorization, navigation and saves. Also lint the complete Rails response with `BauplanUI.lint_html(response.body, document: true)` to check IDs and references across components and separate renders.
