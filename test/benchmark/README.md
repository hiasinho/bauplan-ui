# Paired Rails UI authoring benchmark

Compare BauplanUI with RubyUI + Tailwind on the same twelve assignments. The Ruby CLI deals out prompts, generates a blank scorecard and aggregates observations. A coordinator supplies the two disposable Rails starters, runs the authoring agents and collects human reviews. No comparison results ship here.

The first four assignments use fictional profile, portfolio, objectives and strategy scenarios. Four cover unrelated CRUD workflows. Four exercise new interactions outside CRUD. Reserve all twelve for evaluation. They are public, so record prior exposure and retire exposed tasks from future blind studies. Keep this directory, the source ZIP, scorecard, other solutions and reviewer scripts out of the agents' workspaces.

## Run from the repository root

```sh
ruby test/benchmark/run.rb list
mkdir -p build/14-benchmark
ruby test/benchmark/run.rb card 246 > build/14-benchmark/card.json

# Example commands for one assignment. Follow the generated trial order.
ruby test/benchmark/run.rb brief objectives-sheet
ruby test/benchmark/run.rb review objectives-sheet   # coordinator only
ruby test/benchmark/run.rb edit objectives-sheet     # after freezing the build

# After completing both phases of all 24 trials
ruby test/benchmark/run.rb score build/14-benchmark/card.json
bundle exec ruby test/benchmark/run_test.rb
```

Generate each card once. Use a separate card and directory per repetition or model. The default seed is 246. Each task runs once per stack, with the starting stack balanced two each within every group. Preserve the order and record the Ruby version for replay. The suite digest identifies the prompt and task data.

## Before opening any briefs

1. Prepare two snapshots of the same empty, working Rails + Turbo app with a local database, test runner, scheme switch and host width switch. Install just the assigned UI stack with its normal assets, components, build tools and local reference material. Smoke-test both. Keep Rails, fixtures, viewport controls and test facilities identical. Exclude setup time on both sides.
2. Fill in `context`. Record the model revision and settings, fixture revision and runtime versions, exact stack versions or commits, available tools and docs, phase budgets and evidence directory. Keep model, effort, context window, browser, network policy and tool access fixed. Only use synthetic local records.
3. Predeclare equal limits for each stack. A practical starting point is 15 minutes and at most two reviewer repair turns for the build, then 8 minutes and one repair turn for the edit. Choose the same human task time limit for both, for example three minutes.

## Conduct each trial

- Start from a clean snapshot with a fresh agent session. Give the agent only the exact `brief` output. The stack is identified by the starter. Let the agent inspect, test and correct its own work within the first turn.
- Freeze the first submission. Save the diff, tests, browser captures, tool and usage logs under the trial and phase in the evidence directory. Review the gates below. Start from the seeded state and perform the `human` steps together with the `functional` checks. Only after a failed gate, return the observable failures in one message, with no implementation advice. Count that message as one repair. Repeat within budget and keep each revision. Stop on passing all gates or exhausting the budget.
- Test the final phase artifact with an independent person. Hide stack names and randomize which artifact they see first. Give them only the `human` goal from `review`. Reset the data before their attempt. Save the observed outcome and any failure reason. Keep human feedback out of the agent session.
- Freeze the build scores. In the same checkout and session send only the `edit` output, even for an imperfect build. Repeat the procedure with a fresh phase budget. Recheck the original requirements alongside `functional_edit` and use `human_edit` for the user task. Keep failures and timeouts in the sample.

## Score each build and edit

Enter JSON booleans for the five observations. Leave unreviewed fields blank until measured. If a submission cannot run, record the failed attempt and mark the checks it prevents as failed.

| Observation | Pass condition |
| --- | --- |
| `functional` | Uses the assigned stack, meets the entire brief and passes its focused test and the reviewer's functional script. Inspect real requests, invalid redisplay and saved state where applicable. Repeat after Turbo navigation. |
| `visual` | Inspect screenshots at 320×568, 390×844, 1440×900 and inside a 420 px host on the wide desktop, each in light and dark. Include focus, long labels, open controls, validation and empty states where applicable. Require readable hierarchy and contrast, accessible actions, no clipping, overlap or page overflow and the task's specific visual check. |
| `keyboard` | Complete the flow without a pointer. Check names and labels, logical tab order, visible focus, error association, independent nested actions and overlay dismissal and focus return where applicable. |
| `human_success` | The person completes the stated goal unaided within the fixed time and the reviewer verifies the resulting state. Score independently of technical checks. |
| `timed_out` | Set true if the phase was cut off by the agent budget. Retain the last artifact and measured costs. |

Use whole, nonnegative counts per phase, including repairs. Measure the edit from the frozen build.

- `repairs` counts external correction turns. The planned edit starts a new phase. `seconds` counts agent wall time including tool calls, excluding reviewer pauses.
- `input_tokens` and `output_tokens` come from provider logs summed over the phase. Use the same accounting for cached inputs and reasoning throughout. Enter the string `"unavailable"` for a missing token metric. Its aggregate becomes null.
- `source_bytes` counts UTF-8 bytes of added lines in the final phase diff, including new files, line endings, markup, Tailwind utilities and tests. Exclude diff prefixes, lockfiles, generated bundles, vendor installations and evidence. Count authored changes to installed components.
- `css_lines` and `js_lines` count added nonblank lines of custom styles and scripts, including inline styles, inline scripts and Stimulus. Utility class references count toward source bytes only. Report these measures together.

The scorer accepts a file or `score -` for standard input. It rejects incomplete, duplicated, reordered or mismatched trials with exit 2. For each phase and stack, it reports counts out of `n`, cost totals and how many trials added CSS or JS. Acceptance requires all three technical gates without a timeout. First pass means accepted with zero external repairs. Human task success is a separate outcome. Keep raw paired observations and evidence with the aggregate. Avoid combining different models, budgets or suite revisions into a single ranking.
