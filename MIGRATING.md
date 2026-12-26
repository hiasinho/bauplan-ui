# Migrating from Timbre UI 1.x to BauplanUI 2.0.0

Version 2.0.0 is a single clean break. Timbre UI is now BauplanUI, and no old names are kept as aliases. Update the gem, code, installed assets and custom CSS or JavaScript in one deploy.

## 1. Gem and repository

```ruby
# Before
gem "timbre_ui", github: "hiasinho/timbre-ui", tag: "v1.4.0"
# After
gem "bauplan_ui", github: "hiasinho/bauplan-ui", tag: "v2.0.0"
```

Change `require "timbre_ui"` to `require "bauplan_ui"`, including subpaths such as `timbre_ui/schema`. Run `bundle install`. The source archive is now `bauplan-ui-2.0.0.zip`.

## 2. Ruby and Rails

| 1.x | 2.0.0 |
| --- | --- |
| `Timbre` (`Timbre::Helper`, `Timbre::FormBuilder`, `Timbre::Invalid`, …) | `BauplanUI` |
| `timbre(node)` | `bauplan_ui(node)` |
| `timbre_form(tree, …)` | `bauplan_ui_form(tree, …)` |
| `f.timbre(node)` | `f.bauplan_ui(node)` |
| I18n keys under `timbre.*` | `bauplan_ui.*` |
| `TIMBRE_*` environment variables | `BAUPLAN_UI_*` |

Rename the top-level `timbre:` key to `bauplan_ui:` in your locale files. Update custom recipes and renderers that call `Timbre.compose` or `Timbre.register`. Node names and props are not part of the rename.

## 3. CLI

The executable is `bauplan-ui`. There is no `bauplan` command.

```sh
bundle exec bauplan-ui install
bundle exec bauplan-ui -r my_recipes.rb check --all page.json
```

In a source checkout use `bin/bauplan-ui`.

## 4. Installed assets

Run `bundle exec bauplan-ui install`. It writes `bauplan-ui.css` and `bauplan-ui.js` to `public/bauplan-ui/`. Update your layout:

```erb
<link rel="stylesheet" href="/bauplan-ui/bauplan-ui.css">
<script defer src="/bauplan-ui/bauplan-ui.js"></script>
```

If you use a custom theme, regenerate it from your token file:

```sh
bundle exec bauplan-ui theme your-theme.json > public/bauplan-ui/theme.css
```

Load `<link rel="stylesheet" href="/bauplan-ui/theme.css">` after the core stylesheet. If you feed `Timbre.asset(…)` into an asset pipeline, use `BauplanUI.asset(…)`. Remove the old `public/timbre/` assets once no deployed page references them.

## 5. CSS

| 1.x | 2.0.0 |
| --- | --- |
| `.tmb` wrapper | `.bpu` wrapper |
| `tmb-*` classes, such as `tmb-stack` | `bpu-*` |
| `data-tmb-*` attributes | `data-bpu-*` |
| `@layer timbre.*` | `@layer bauplan_ui.*` |

Search your views, stylesheets, system tests and JavaScript selectors. A wrapper left as `.tmb` renders unstyled.

## 6. JavaScript

| 1.x | 2.0.0 |
| --- | --- |
| `window.Timbre` | `window.BauplanUI` |
| `TimbreTheme` | `BauplanUITheme` |
| `timbre:select`, `timbre:confirm`, `timbre:change`, `timbre:dismiss`, `timbre:copy`, `timbre:otp-complete` | `bauplan-ui:` followed by the same name |
| `tmb:otp-complete` | `bpu:otp-complete` |
| `element.dataset.tmb…` | `element.dataset.bpu…` |

Update Stimulus descriptors too, for example `timbre:select->viewer#open` becomes `bauplan-ui:select->viewer#open`. An old event listener fails silently, so search for both prefixes.

## 7. Demo names and paths

If you copied examples or demo media, replace these. Applications using their own media need no change.

| 1.x demo | 2.0.0 demo |
| --- | --- |
| `/art/sunset.webp` | `/art/studio.webp` (West studio) |
| `/art/ocean.webp` | `/art/court.webp` (Garden court) |
| `/art/violet.webp` | `/art/pavilion.webp` (Glass pavilion) |

## Check the result

```sh
rg -i 'timbre|\btmb\b|tmb[-:]|data-tmb|dataset\.tmb' app config lib test spec public
bundle exec bauplan-ui verify
```

The search should find nothing of yours. Then run your tests and check forms, overlays and custom event handlers in a browser.
