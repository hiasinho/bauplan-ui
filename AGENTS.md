# Working on BauplanUI

Read `AGENT.md` for the node protocol. Maintain a single source of truth: implement in the registry and catalog, then run `ruby bin/build && ruby site/build.rb` to regenerate the contract and docs. Never hand-edit generated files.

Use `BauplanUI` in prose and Ruby, `bauplan_ui` for the gem and identifiers, `bauplan-ui` for the CLI, asset files and events, and `bpu` for DOM prefixes. There is no bare `bauplan` command. Document the current API for new Rails applications. Record each tagged release in `site/changelog.json`. Demo content follows the architecture and design workshop in `DESIGN.md`.

## Visual release gate

Always validate UI changes visually in a browser. Inspect screenshots, not just DOM bounds or a passing test result. Check desktop and narrow screens, both color schemes, keyboard focus, nested controls, long labels and open interactive states. Compare the changed previews before and after the fix. For a release, review the whole catalog, including new components. Run `npm run visual` after building to capture desktop/light and mobile/dark previews under `build/visual/`. Look at the images and reproduce suspect states on their individual pages. Add a regression assertion for each reproducible defect.

Run `SHOTS=1 npm run adaptive` to check the rail transition, embedded panels, no-JS table and touch interactions. Inspect `build/touch/` alongside the ordinary phone previews: a narrow desktop viewport alone does not activate coarse-pointer styles. Do not assume a page without horizontal overflow has a usable main region.

Run the full Ruby and browser suites described in `README.md`. Before publishing use `ruby bin/release` as the last build so the offline studio contains the source ZIP. Keep generated site files on `gh-pages`, not `main`.

## BauplanUI Verify

Run the additional gates under “BauplanUI Verify” in README.md: seeded properties and Rails differential checks, mutation probes, three Playwright engines and a strict visual diff against a separately rendered approved revision. Review the individual differences and open-state screenshots. Do not mask failures with new snapshots. For nightly findings keep the minimized input, reproduce it deterministically and add a regression. Keep browser exploration local to disposable fixtures; do not point it at user applications or real records.
