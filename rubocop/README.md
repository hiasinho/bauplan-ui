# rubocop-bauplan_ui

Optional RuboCop plugin for Ruby code that authors BauplanUI nodes. Version 2.10.0 uses the `bauplan_ui` 2.10.0 registry and RuboCop `>= 1.72, < 2`. The core gem does not install RuboCop.

Use the same Git tag for both gems in the application's `Gemfile`. Keep the core entry only once, then run `bundle install`:

```ruby
gem "bauplan_ui", github: "hiasinho/bauplan-ui", tag: "v2.10.0"
gem "rubocop-bauplan_ui", github: "hiasinho/bauplan-ui", tag: "v2.10.0",
    group: :development, require: false
```

Load the plugin in `.rubocop.yml` (RuboCop's `plugins`, not `require`):

```yaml
plugins: [rubocop-bauplan_ui]

# Optional: exact names of components registered by your project.
BauplanUI/UnknownComponent:
  AllowedComponents:
    - section_header
```

Run `bundle exec rubocop --only BauplanUI app` to isolate these checks. All three are enabled in an ordinary `bundle exec rubocop` run once the plugin is loaded. None autocorrects.

```ruby
BauplanUI.render(ui: :buton)                         # UnknownComponent
bauplan_ui(ui: :button, lable: "Save")              # UnknownProperty
f.bauplan_ui(ui: :input, attribute: :name, required: "yes") # InvalidValue
```

- **UnknownComponent** checks string and symbol `ui` names. Allowed project names suppress this diagnostic; they don't supply a schema. Unknown trees are opaque. Project icon names need no configuration.
- **UnknownProperty** checks keys on known components and typed records. Rails binding keys and `fields_for` templates are recognized. Call options such as `scope:` are separate from node props.
- **InvalidValue** checks literal enum values and booleans. Enum comparisons follow the registry's string conversion (for example `columns: 3` on `grid`); booleans must be `true` or `false`.

## Scope

The cops inspect literal nodes passed to `BauplanUI.render`, `BauplanUI.validate`, `bauplan_ui`, `bauplan_ui_form({ ... }, model: record)` and `f.bauplan_ui`. They recognize bare or `self` helpers and the builder names `f`, `form` and `builder`. They follow literal slots, layout children, single nodes, lists, records and table cells, not every hash containing `ui`.

They don't load Rails, run application initializers, evaluate Ruby, parse ERB or follow variables. Computed names, merged hashes, hashes with splats or ambiguous keys, and dynamic values are skipped. A dynamic label doesn't hide a misspelled sibling key. These checks don't verify required fields, slot kinds, binding behavior or cross-field rules. Keep runtime validation and Rails view tests.
