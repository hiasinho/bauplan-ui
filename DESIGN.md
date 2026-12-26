# BauplanUI design decisions

## v2.0: identity

**Form follows specification.** A Bauplan is a building plan. The library's vocabulary and demos come from an architecture and design workshop: plans, rooms, material studies and revisions. Three projects recur: West studio (`/art/studio.webp`), Garden court (`/art/court.webp`) and Glass pavilion (`/art/pavilion.webp`).

The approved mark, Module, builds a B from three blocks: a red tower, a blue stairwell and black steel windows, on drafting paper. Components stay domain-neutral, and media nodes such as the player and queue remain because applications use them.

Version 2.0.0 renames every public and internal identifier in one break, without aliases. See [MIGRATING.md](MIGRATING.md). The records below describe earlier releases using the current name.

## What the v1 council kept and rejected

BauplanUI is an independently implemented Rails library. The design review used the [shadcn component index](https://ui.shadcn.com/docs/components) as a checklist of 66 jobs, not as source code. [The frozen list](test/reference.json) makes coverage testable even if upstream changes. Matching names do not imply identical APIs, styling, variants or behavior.

| Reference | Adopted | Avoided |
| --- | --- | --- |
| [shadcn/ui](https://ui.shadcn.com/docs) | A runnable sample per component, source visible next to the result, real composition examples. | Copying source files into every consuming app. A single tagged gem prevents per-project drift. |
| [Radix](https://www.radix-ui.com/primitives/docs/guides/composition), [Base UI](https://base-ui.com/) | Explicit trigger semantics, focus return and keyboard behavior. | Open-ended child replacement. In BauplanUI a modal trigger must expand into a non-submitting button. |
| [React Aria](https://react-spectrum.adobe.com/react-aria/) | Native form submission and predictable interactions. | A JavaScript component tree for forms already rendered on the server. |
| [Mantine](https://mantine.dev/) and [daisyUI](https://daisyui.com/) | One shared token system and theme-wide changes. | Arbitrary style hooks on each component part. Six theme inputs control the defaults, including dark mode. |
| [Polaris](https://polaris.shopify.com/), [Tailwind Plus](https://tailwindcss.com/plus) and [Bootstrap](https://getbootstrap.com/) | Cohesive screen patterns and documented common states. | Domain-specific wrappers and class strings that silently accept typos. |
| [ViewComponent](https://viewcomponent.org/) and [Phlex](https://www.phlex.fun/) | Named slots and Ruby-native rendering. | A Ruby-only authoring surface. Agent input can be validated as data. |

## Decisions and evidence

- **Astra 6.3:** A slot's declared kind is not enough. Validate the output of a recipe, not just its name. Tests cover a fake action, invalid submit triggers and forbidden screens hidden in a stack.
- **Fable 5.2:** Prefer native controls and document behavior without scripts. Tabs expose their sections, a date picker retains its native input, and selection controls post ordinary Rails params. JS still matters for keyboard menus, client filtering and other transient state. A single universal interaction controller was rejected in favor of five independently scoped modules.
- **Opus 5.6:** Keep the CLI and the demos on the real renderer. A bad chart series or malformed data cell is a validation failure, not a partially working page. A failed check includes a path. Check one example or verify the entire contract.
- **Google Neon:** Keep the public vocabulary broad but constrained. The theme compiler is available in Ruby and JavaScript. Tests compare their output and check the cascade against local density choices.

## v1.1: interaction and component councils

- **Intent over appearance.** Agents can ask for a button with href, but the result is an anchor. A short action is explicitly a Stimulus click, including inside nested records. Conflicting raw bindings are errors instead of concatenating handlers. Native widget behaviors such as tabs and menu opening are not replaced with links.
- **No method links.** All four reviewers objected to mutations that degrade to a GET. A mutation renders a non-submitting button. BauplanUI JS creates a separate Rails-compatible form on activation; this works inside a menu or another form. Use bauplan_ui_form for a no-script workflow. The integration fixture uses real Turbo and Stimulus, including cancellation, parameter decoding, a frame response and a second activation while a request is pending.
- **No clickable wrapper elements.** Primary actions and secondary controls are siblings. A row is still a row, not a button. Disablement and keyboard behavior must survive compositions; even a slot that looks decorative can contain an interactive extension.
- **Add semantics, compose presentation.** Link, fieldset, error summary, multi-select, file upload, description list and timeline fill native navigation, form and detail-page gaps. A split button, banner, bulk toolbar and filter bar are compositions of existing nodes. A tree view and a generic server-query protocol were deferred: the host owns query policy, paging and authorization.
- **Visual review is a separate check.** The original pagination sample fit inside the viewport but its own contents overlapped. Desktop and mobile screenshots, bounds assertions on individual controls, and exercising the live page are all release checks.

## v1.2: Rails forms council

Astra, Fable, Opus and Neon agreed on a lazy Action View subclass and one resolver. We rejected both interpolating parameter strings and an independent preprocessor: Rails owns indices, scope and persisted IDs; recipes can create bound controls after a pre-pass. Instead the current builder follows normalization through slots, typed records and recipe expansion. Nested fields_for collects normal nodes and Rails' hidden ID capture separately. HTML never becomes a node prop. A tree is trusted application code, not a way to invoke arbitrary methods from request parameters.

Keep ordinary Rails positional helpers, use options: for the enhanced select and require a real model context for attribute:. Infer conservatively; the server decides validity. Invalid submissions must re-render rather than fail component validation. Keep direct uploads in the host's Active Storage client; signed IDs preserve persisted blobs, and native multipart is the fallback. Test these decisions with a real Rails app in Chromium as well as a standalone gem smoke test.

## v1.3: BauplanUI Verify

Use the cheapest check that can actually observe the defect. A schema can rule out an invented property, but a renderer may still drop a value, a browser may repair invalid nesting, and a valid control can still be unusable. Export draft 2020-12 from the registry. Run independent diagnostics through the Ruby rules; render and parse the resulting HTML for semantic lint. Missing external references are context-dependent, so fragments warn and complete trees fail. Model-bound forms are checked in Rails, not faked by standalone lint.

Keep production dependency-free beyond Phlex. A pinned, test-only Hegel adapter generates trees and minimizes failures; portable JSON regressions outlive generator changes. Native Rails is the oracle for submitted values rather than byte-identical markup. A separate interaction model checks state after each command in real Chromium. Three-engine Playwright tests focus on high-risk boundaries: focus, keyboard, overlays, form submissions and Turbo. Mutation probes establish sensitivity to selected defects; they are not a general mutation score.

A fresh seed or a Bombadil trace is a lead. Keep exploration advisory, local to fake data and disposable services, and promote confirmed findings to fixed tests. Render the approved release and candidate on the same runner, inspect visual diffs and interactive states, and require an explicit review before moving the baseline. Pixel comparison never replaces looking at a screen.

## v1.4: adaptive application layouts

The council challenged a Rails migration spike rather than counting Tailwind classes as requirements. A class translation rate cannot establish task parity. We rejected viewport maps on every node, an unrestricted styling escape hatch, and building a bespoke component for every domain object. We also rejected the assumption that a contract-valid layout that does not overflow is usable.

The decisive case was a sidebar, a three-card grid and a five-column data table. At 721px outer width the embedded shell gave the grid 675px. At 722px its 244px rail took that down to 432px. Every node was valid; the third card dropped and the table suddenly required panning. A narrow panel on a wide desktop had the same problem. Navigation now reserves room for the declared kind of main content. It does not measure arbitrary child trees or guarantee that any data set fits.

The author declares what deserves space; the library handles local thresholds. A few measures, cell sizes and unequal regions serve both pages and panels. Shell and master/detail are recipes. Column priority changes emphasis, not visibility. One DOM preserves keyboard order, form state and selection. Tables remain tables by default; comparison and reading one record at a time are different tasks.

Server-open overlays and Rails record scopes address lifecycle rather than styling. Record identity alone does not distinguish simultaneous instances, so a frame prefix is explicit. Registered Ruby leaves can use the current view without adding request objects to portable JSON. Keep this boundary trusted.

Compare real agent outcomes on multiple applications, including follow-up edits. The paired benchmark under test/benchmark separates technical checks, human completion and cost. It supplies no claimed migration percentage.

## Boundaries

The host application owns persistence, authorization, error recovery, translation and expensive queries. The kit supplies HTML, interaction behavior and CSS. Examples use sample data. The browser test suite exercises Chrome, simulated Turbo lifecycle events and automated accessibility rules, not every assistive technology or browser. A passing schema cannot decide if a screen solves the right problem.
