import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import stylelint from 'stylelint';

const name = 'bauplan-ui/use-tokens';
const config = {plugins: [resolve('stylelint/index.mjs')], rules: {[name]: true}};
const lint = async code => {
  const {results: [result]} = await stylelint.lint({config, code});
  assert.deepEqual(result.invalidOptionWarnings, []);
  assert.deepEqual(result.parseErrors, []);
  return result.warnings;
};
assert.deepEqual(JSON.parse(readFileSync('stylelint/tokens.json')), JSON.parse(readFileSync('assets/component-tokens.json')));
for (const path of ['test/readiness/ui.css', 'examples/revision_board.css']) {
  assert.deepEqual(await lint(readFileSync(path, 'utf8')), [], path);
}

// The CLI reads top-level rules even when the linted files match an override.
// Exercise the documented configuration in isolation, not only the API.
const app = mkdtempSync(resolve(tmpdir(), 'bpu-stylelint-'));
try {
  const components = 'app/assets/stylesheets/components';
  mkdirSync(resolve(app, components), {recursive:true});
  mkdirSync(resolve(app, 'node_modules'));
  symlinkSync(resolve('stylelint'), resolve(app, 'node_modules/stylelint-plugin-bauplan-ui'), 'junction');
  const example = readFileSync('stylelint/README.md', 'utf8').split('```js\n')[1].split('```')[0];
  writeFileSync(resolve(app, 'stylelint.config.mjs'), example);
  writeFileSync(resolve(app, 'app/assets/stylesheets/theme.css'), '.theme {color:red}');
  const run = value => {
    writeFileSync(resolve(app, components, 'lane.css'), '.lane {color:' + value + '}');
    return spawnSync(process.execPath, [resolve('node_modules/stylelint/bin/stylelint.mjs'), 'app/**/*.css'], {cwd:app, encoding:'utf8'});
  };
  const clean = run('var(--bpu-ink)');
  assert.equal(clean.status, 0, clean.stderr);
  const bad = run('red');
  assert.equal(bad.status, 2, bad.stderr);
  assert.match(bad.stderr + bad.stdout, /bauplan-ui\/use-tokens/);
} finally { rmSync(app,{recursive:true, force:true}); }

const rejected = [
  'color: #c00', 'color: Red', 'color: var(--app-ink, #444)', 'background: hsl(200 0% 40% / .2)',
  'background-image: linear-gradient(white, var(--bpu-paper))', 'fill: oklch(70% 0.1 60)',
  'stroke: blue', 'border: 1px solid var(--bpu-line)', 'border-inline-start: solid tomato',
  'box-shadow: 0 2px 6px var(--bpu-ink)', 'font-family: "Inter"', 'font-size: 15px',
  'font-weight: bold', 'font: 600 1rem system-ui', 'line-height: 1.3', 'letter-spacing: -.01em',
  'margin-inline-start: 1rem', 'padding: 0 1px', 'column-gap: 3vw', 'gap: calc(var(--bpu-unit) + 2px)',
  'border-radius: 7px', 'border-start-start-radius: .2em', 'outline: 2px solid currentColor',
  'transition: opacity .2s ease', 'animation-duration: 300ms', 'color: var(--bpu-inx)',
  '--bpu-ink: inherit', 'background: var(--paper)', '--local-color: #fff', 'color: var(--local, var(--bpu-typo))',
  '--bpu-brand: var(--bpu-ink)', '--project-speed: 120ms', '--project-tone: var(--chart-3)',
  '--project-surface: color-mix(in srgb, coral 20%, var(--bpu-paper))',
  'background: repeating-conic-gradient(from 90deg, currentColor, #ffeedd80 20%)',
  'color: rgb(from #abc r g b / .4)', 'color: attr(data-tone type(<color>), blue)',
  'grid-row-gap: .4em', 'border-spacing: var(--bpu-unit) 2px', 'padding: env(safe-area-inset-top, 1px)',
  'font-family: "inherit"', 'font-weight: calc(500)', 'line-height: clamp(1.2, var(--bpu-leading-body), 1.6)',
  'font: italic var(--bpu-size-body)/1.2 var(--bpu-font)', 'border-block-end: thick solid currentColor',
  'outline-width: medium', 'outline-offset: -2px', 'filter: drop-shadow(0 1px 0 currentColor)',
  'filter: drop-shadow(0 0 var(--bpu-unit) rebeccapurple)', 'text-shadow: 0 0 .25em currentColor',
  'transition: opacity var(--bpu-duration-fast) ease, transform var(--speed, 75ms)',
  'gap: min(2*1rem, var(--bpu-unit))', 'padding-block: clamp(0px, 2*var(--bpu-units), var(--bpu-pad))'
];
for (const decl of rejected) {
  const warnings = await lint('.plan {\n  ' + decl + ';\n}');
  assert(warnings.length > 0, decl);
  for (const warning of warnings) {
    assert.equal(warning.rule, name, decl);
    assert.equal(warning.line, 2, decl);
    assert(warning.endColumn > warning.column);
  }
}
assert.deepEqual(await lint(`
  .lane {
    --project-surface: color-mix(in srgb, var(--bpu-paper) 80%, transparent);
    --project-track: minmax(12rem, 1fr);
    --project-gradient: radial-gradient(circle at 30% 50%, var(--bpu-paper), transparent 3rem);
    --project-duration: calc(2 * var(--bpu-duration-fast));
    --project-message: "red var(--bpu-typo)";
    mask-image: url(#abc);
    background: url(data:image/svg+xml,%3Csvg%20fill='red'%3E) no-repeat center / 2rem;
    color: rgb(from var(--bpu-ink) r g b / .4);
    color: light-dark(CanvasText, var(--bpu-ink));
    fill: url(#bad) currentColor;
    filter: blur(2px) drop-shadow(0 0 var(--bpu-unit) color-mix(in srgb, var(--bpu-ink) 40%, transparent));
    font: italic small-caps var(--bpu-weight-normal) var(--bpu-size-body) var(--bpu-font);
    font-weight: calc(2 * var(--bpu-weight-normal));
    line-height: calc(var(--bpu-leading-body) / 2);
    padding-inline: clamp(0, 2*var(--bpu-unit), var(--bpu-pad));
    padding-bottom: env(safe-area-inset-bottom, var(--bpu-unit));
    margin-block-end: calc(-1 * (var(--bpu-unit) / 2));
    outline-offset: var(--bpu-focus-offset);
    transition: opacity 0ms steps(3) 0s, filter var(--bpu-duration-normal) cubic-bezier(0, .4, .6, 1);
    animation: red var(--bpu-duration-normal) 2;
    &:focus-visible { outline: var(--bpu-focus-ring); }
    background: var(--project-surface);
    color: currentColor;
    border: var(--bpu-stroke) solid var(--bpu-line);
    border-radius: 50%;
    padding: calc(var(--bpu-unit) * 2) 0;
    margin-inline: auto;
    font: var(--bpu-weight-normal) var(--bpu-size-body)/var(--bpu-leading-body) var(--bpu-font);
    letter-spacing: inherit;
    outline: var(--bpu-focus-ring);
    box-shadow: none;
    transition: opacity var(--bpu-duration-fast) var(--bpu-ease);
    content: "#fff";
    grid-template-columns: repeat(9, minmax(0, 1fr));
    background-image: url("red.png#fff");
    height: 23rem; transform: translateX(30px);
    fill: CanvasText; stroke-dasharray: 3 2;
    /* stylelint-disable-next-line bauplan-ui/use-tokens -- fixed proofing sample */
    color: #123456;
  }
`), []);
// Source spans point to the offending operand even after comments, raw CSS
// nesting, multiline function arguments and compact multiplication.
const nested = `.x {
  &:focus {
    background: linear-gradient(45deg, /* not red */
        var(--local, #abc), var(--bpu-typo));
    gap: clamp(0, 2*var(--bpu-units), 3*2px);
    color: rgb(var(--bpu-missing) 0 0);
  }
}`;
const spans = (await lint(nested)).map(({line, column, endColumn}) =>
  [line, nested.split('\n')[line - 1].slice(column - 1, endColumn - 1)]);
assert.deepEqual(spans, [
  [4, '#abc'], [4, '--bpu-typo'], [5, '--bpu-units'], [5, '2px'],
  [6, 'rgb(var(--bpu-missing) 0 0)'], [6, '--bpu-missing']
]);
const shorthand = await lint('.x { font: 600 1rem/1.3 "Inter"; }');
assert.deepEqual(shorthand.map(w => w.text.match(/var\(--bpu-([\w-]+)\)/)?.[1]),
  ['weight-strong', 'size-body', 'leading-body', 'font']);
const [typo] = await lint('.x { color: var(--bpu-unk); }');
assert.equal(typo.column, 17);
assert.match(typo.text, /--bpu-unk/);

// @font-face descriptors (weights, styles, family, metrics) are font metadata,
// not component token sites, whether top-level or inside conditional at-rules.
assert.deepEqual(await lint(`
  @font-face {
    font-family: "Bauplan Studio";
    src: local("Crimson Pro"), url("/fonts/studio.woff2") format("woff2") tech(variations);
    font-weight: 100 900;
    font-style: normal;
    font-stretch: 75% 125%;
    font-display: swap;
    font-variant: normal;
    font-feature-settings: "cv11", "ss01";
    font-variation-settings: "wght" 500;
    font-named-instance: "Regular";
    unicode-range: U+0000-00FF, U+0131;
    ascent-override: 92%;
    descent-override: 22%;
    line-gap-override: 0%;
    size-adjust: 102%;
  }
  @FONT-FACE {
    font-family: Crimson;
    font-weight: bold;
    font-style: oblique 0deg 14deg;
    font-width: condensed;
    src: url("/fonts/studio-bold.woff2") format("woff2");
  }
  @layer app {
    @supports (font-variation-settings: normal) {
      @media screen {
        @font-face {
          font-family: 'Studio Mono';
          font-weight: 400;
          font-style: italic;
          src: url("/fonts/mono.woff2") format("woff2");
        }
      }
    }
  }
`), []);

// Meaningful token warnings still apply inside @font-face, and normal rules in
// other contexts keep flagging literal typography and color values.
const fontFaceWarnings = `@font-face {
  --bpu-font: "Studio";
  --font: "Studio";
  font-family: var(--bpu-typo);
  font-weight: var(--paper);
}
@layer app {
  @font-face {
    font-family: "Studio";
    font-weight: 400 700;
    font-style: italic;
  }
  .studio-title {
    font-family: "Studio";
    font-weight: 600;
    @media (min-width: 40rem) {
      font-weight: bold;
    }
  }
}
@keyframes pulse {
  from { color: #c00; }
}`;
const fontFaceResults = await lint(fontFaceWarnings);
const fontFaceSpans = fontFaceResults.map(({line, column, endColumn}) =>
  [line, fontFaceWarnings.split('\n')[line - 1].slice(column - 1, endColumn - 1)]);
assert.deepEqual(fontFaceSpans, [
  [2, '--bpu-font'],
  [3, '--font'],
  [4, '--bpu-typo'],
  [5, '--paper'],
  [14, '"Studio"'],
  [15, '600'],
  [17, 'bold'],
  [22, '#c00']
]);
assert.match(fontFaceResults[0].text, /Do not set "--bpu-font"/);
assert.match(fontFaceResults[1].text, /Do not set "--font"/);
assert.match(fontFaceResults[2].text, /Unknown BauplanUI token "--bpu-typo"/);
assert.match(fontFaceResults[3].text, /Use var\(--bpu-paper\) instead of the theme input "--paper"/);
assert.match(fontFaceResults[4].text, /Replace "Studio" in font-family/);
assert.match(fontFaceResults[5].text, /Replace "600" in font-weight/);
assert.match(fontFaceResults[6].text, /Replace "bold" in font-weight/);
assert.match(fontFaceResults[7].text, /Replace "#c00" in color/);

// Declarations only: valid tokens on element selectors are not flagged with
// selector heuristics, while literal values on them still warn.
assert.deepEqual(await lint('button { padding: var(--bpu-space-sm); color: var(--bpu-ink); }'), []);
assert.equal((await lint('button { color: red; }')).length, 1);

console.log('Stylelint: project styles clean, ' + rejected.length + ' drifts detected; geometry, @font-face and exceptions accepted');
