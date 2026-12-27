# Stylelint for BauplanUI

Use the optional `bauplan-ui/use-tokens` rule on application component stylesheets. It checks declarations, not HTML, selectors or whether a component is well designed.

## Install from the gem

Use Node 24 and run these commands at the application root. The plugin ships in the matching gem. Pack it instead of pointing npm at a machine-specific Bundler directory.

```sh
mkdir -p vendor/javascript
archive=$(npm pack "$(bundle show bauplan_ui)/stylelint" --silent --pack-destination vendor/javascript)
npm install -D stylelint@17.16.0 "./vendor/javascript/$archive"
```

Keep the tarball, package manifest and lockfile together in version control. No Node process or Stylelint dependency is needed to serve the application.

Merge this into `stylelint.config.mjs`, limiting the rule to the directory that holds your custom components:

```js
export default {
  plugins: ['stylelint-plugin-bauplan-ui'],
  rules: {},
  overrides: [{
    files: ['app/assets/stylesheets/components/**/*.css'],
    rules: {'bauplan-ui/use-tokens': true}
  }]
};
```

Run `npx stylelint "app/assets/stylesheets/components/**/*.css"` in CI. Do not lint the framework, application theme, generated CSS or third-party files with this rule.

## What to fix

```css
/* Use the active theme, not a local imitation of it. */
.bpu-floor-key {
  color: var(--bpu-ink);
  padding: var(--bpu-space-sm);
  border: var(--bpu-stroke) solid var(--bpu-line);
  border-radius: var(--bpu-corner);
  grid-template-columns: repeat(9, minmax(0, 1fr));
}
```

The rule flags literal colors, font sizes and weights, spacing, corners, shadow lengths, border widths and motion durations. It also checks the spelling of `--bpu-*` references and reserves those names for the library. Discover tokens with `bundle exec bauplan-ui tokens`. Use a project prefix such as `--floor-*` for local aliases.

Grid tracks, positions, dimensions, path geometry, transforms and `@font-face` descriptors (`font-family`, `font-weight`, `font-style`, `font-stretch`, `src` and font metrics) belong to the component; `@font-face` still warns on reserved or invalid token names. Zero, inherited values, system colors and token-based calculations are useful too. For a fixed color sample or another deliberate exception, keep the reason next to the declaration:

```css
.bpu-proof {
  /* stylelint-disable-next-line bauplan-ui/use-tokens -- printed ink reference, not a UI color */
  background: #d14320;
}
```

## Scope selectors to elements you own

BauplanUI defines its built-in styles inside `@layer bauplan_ui.*`. In CSS Cascade Layers, any unlayered rule overrides layered rules regardless of specificity. An unlayered element selector can use valid tokens, pass `bauplan-ui/use-tokens` and still break built-in controls inside `.bpu`:

```css
/* Collides with layered BauplanUI buttons even though the tokens are valid. */
button { padding: var(--bpu-space-sm); color: var(--bpu-ink); }

/* Isolates styles to markup the application owns. */
.floor-key-toggle { padding: var(--bpu-space-sm); color: var(--bpu-ink); }
```

The same applies to descendant element selectors on containers that hold BauplanUI slots (such as `.bpu-floor-key button`): they reach into nested library components. Attach scoped project classes to the elements your renderer owns, and never target BauplanUI's internal classes or DOM structure.

There is no autofix. The rule intentionally checks declarations only instead of policing selectors with brittle heuristics, and it cannot infer meaning, follow arbitrary variables across files, check contrast or prove that a token is appropriate for its use. Review the rendered result in both schemes.
