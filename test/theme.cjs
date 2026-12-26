const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const themeJsPath = path.join(root, 'assets/theme.js');
const themeJsonPath = path.join(root, 'assets/theme.json');
const bauplanUiCssPath = path.join(root, 'assets/bauplan-ui.css');

const source = fs.readFileSync(themeJsPath, 'utf8');
const schema = JSON.parse(fs.readFileSync(themeJsonPath, 'utf8'));

// 1. Standalone check: zero imports, runs synchronously in a bare browser-like global without Node APIs.
assert(!/\b(?:require|import|fetch)\s*\(/.test(source), 'assets/theme.js must have no imports or fetch');
assert(!/^\s*import\s+/m.test(source), 'assets/theme.js must not use ES import');

const sandbox = {};
sandbox.globalThis = sandbox;
vm.runInNewContext(source, sandbox, { filename: 'assets/theme.js' });
const T = sandbox.BauplanUITheme;
assert(T && typeof T.compile === 'function' && typeof T.contrast === 'function' && T.defaults, 'BauplanUITheme API missing');
assert(Object.isFrozen(T));
assert(Object.isFrozen(T.defaults));
assert(Object.isFrozen(T.contract));

// 2. Shared schema consistency check (both VM browser sandbox and Node require).
assert.deepEqual(JSON.parse(JSON.stringify(T.defaults)), schema.defaults);
assert.deepEqual(JSON.parse(JSON.stringify(T.contract)), {
  layer: schema.layer,
  defaults: schema.defaults,
  tokens: schema.tokens
});

const loaded = require(themeJsPath);
assert.strictEqual(loaded, globalThis.BauplanUITheme);
assert.deepEqual(loaded.defaults, schema.defaults);
assert.deepEqual(loaded.contract, {
  layer: schema.layer,
  defaults: schema.defaults,
  tokens: schema.tokens
});

// 3. Compilation and normalization checks.
const defCss = T.compile();
assert.equal(defCss, T.compile({}));
assert.equal(defCss, T.compile(undefined));
assert.match(defCss, /^\/\* BauplanUI \{.*\} \*\/\n@layer bauplan_ui\.tokens \{\n/);
assert.equal(
  T.compile({ accent: '#FF5526', radius: -0 }),
  T.compile({ accent: '#ff5526', radius: 0 })
);

// 4. Validation checks.
for (const bad of [
  null, 'bad', [], 42,
  { unknown: 'x' },
  { accent: '#fff' },
  { accent: 'red' },
  { accent: 123 },
  { accent: undefined },
  { radius: -1 },
  { radius: 31 },
  { radius: 16.5 },
  { radius: '16' },
  { radius: true },
  { density: 'huge' },
  { density: ['compact'] },
  { surface: 'obsidian' },
  { font: 'comic' },
  { shadow: 'massive' }
]) {
  assert.throws(() => T.compile(bad), `Expected error for ${JSON.stringify(bad)}`);
}

// 5. Extreme contrast checks (pure JS).
const extremeAccents = ['#000000', '#ffffff', '#ffff00', '#00ff00', '#0000ff', '#ff0000', '#1747ad', '#ff5526'];
for (const accent of extremeAccents) {
  for (const surface of schema.tokens.surface.values) {
    const css = T.compile({ accent, surface });
    const matches = [...css.matchAll(/--paper:(#[0-9a-f]{6});.*?--signal:(#[0-9a-f]{6}); --accent:(#[0-9a-f]{6}); --focus:(#[0-9a-f]{6}); --on-accent:(#[0-9a-f]{6});/gs)];
    assert.equal(matches.length, 2);
    for (const [, paper, signal, acc, focus, onAcc] of matches) {
      assert.equal(acc, focus);
      assert(T.contrast(acc, onAcc) >= 4.5, `accent/on-accent contrast failed for ${accent}/${surface}`);
      assert(T.contrast(acc, paper) >= 4.5, `accent/paper contrast failed for ${accent}/${surface}`);
      assert(T.contrast(signal, paper) >= 3.0, `signal/paper contrast failed for ${accent}/${surface}`);
    }
  }
}

// 6. Browser cascade verification (@layer bauplan_ui.tokens, local data-density, dark shadow:none, extreme themes).
const chrome = process.env.CHROME || '/usr/bin/google-chrome';
if (fs.existsSync(chrome)) {
  const bauplanUiCss = fs.readFileSync(bauplanUiCssPath, 'utf8');
  const html = `<!doctype html><html><head><style>${bauplanUiCss}</style><style id="theme-css"></style></head><body class="bpu" data-theme="light"><div id="outer"><div id="inner"></div></div><pre id="out"></pre><script>${source};
const expected = ${JSON.stringify(schema.palette.density)};
const surfaces = ${JSON.stringify(schema.palette.surfaces)};
const problems = [];
const style = document.getElementById('theme-css');
const outer = document.getElementById('outer');
const inner = document.getElementById('inner');
const readDensity = el => ['unit','control','pad'].map(k => parseInt(getComputedStyle(el).getPropertyValue('--' + k), 10));

for (const g of ['compact', 'standard', 'comfortable']) {
  style.textContent = BauplanUITheme.compile({ density: g });
  delete document.body.dataset.density;
  delete outer.dataset.density;
  delete inner.dataset.density;
  if (JSON.stringify(readDensity(document.body)) !== JSON.stringify(expected[g])) problems.push(['global', g, readDensity(document.body)]);
  for (const l of ['compact', 'standard', 'comfortable']) {
    outer.dataset.density = l;
    if (JSON.stringify(readDensity(outer)) !== JSON.stringify(expected[l])) problems.push(['descendant', g, l, readDensity(outer)]);
    delete outer.dataset.density;
    document.body.dataset.density = l;
    if (JSON.stringify(readDensity(document.body)) !== JSON.stringify(expected[l])) problems.push(['root', g, l, readDensity(document.body)]);
    delete document.body.dataset.density;
  }
}

// Nested local density overrides
style.textContent = BauplanUITheme.compile({ density: 'compact' });
outer.dataset.density = 'standard';
inner.dataset.density = 'comfortable';
if (JSON.stringify(readDensity(outer)) !== JSON.stringify(expected.standard)) problems.push(['nested-outer', readDensity(outer)]);
if (JSON.stringify(readDensity(inner)) !== JSON.stringify(expected.comfortable)) problems.push(['nested-inner', readDensity(inner)]);
delete outer.dataset.density;
delete inner.dataset.density;

// shadow:none clears --lift in both light and dark modes
style.textContent = BauplanUITheme.compile({ shadow: 'none' });
for (const mode of ['light', 'dark']) {
  document.body.dataset.theme = mode;
  const lift = getComputedStyle(document.body).getPropertyValue('--lift').trim();
  if (lift !== 'none') problems.push(['shadow-none', mode, lift]);
}

// Extreme themes computed contrast
for (const accent of ${JSON.stringify(extremeAccents)}) {
  for (const surface of ['neutral', 'cool', 'warm']) {
    style.textContent = BauplanUITheme.compile({ accent, surface });
    for (const mode of ['light', 'dark']) {
      document.body.dataset.theme = mode;
      const cs = getComputedStyle(document.body);
      const val = n => cs.getPropertyValue('--' + n).trim();
      const [, , subtle, hover, line, edge] = surfaces[surface][mode];
      if (val('subtle') !== subtle || val('hover') !== hover || val('line') !== line || val('edge') !== edge) {
        problems.push(['surface', surface, mode, val('hover'), val('edge')]);
      }
      for (const fg of ['ink', 'muted', 'focus']) {
        const ratio = BauplanUITheme.contrast(val(fg), val('hover'));
        if (ratio < (fg === 'focus' ? 3 : 4.5)) problems.push(['hover', fg, accent, surface, mode, ratio]);
      }
      if (BauplanUITheme.contrast(val('accent'), val('on-accent')) < 4.5 ||
          BauplanUITheme.contrast(val('accent'), val('paper')) < 4.5 ||
          BauplanUITheme.contrast(val('signal'), val('paper')) < 3.0) {
        problems.push(['contrast', accent, surface, mode]);
      }
    }
  }
}
document.getElementById('out').textContent = JSON.stringify(problems);
</script></body></html>`;

  const dom = execFileSync(
    chrome,
    ['--headless=new', '--no-sandbox', '--disable-gpu', '--dump-dom', 'data:text/html;base64,' + Buffer.from(html).toString('base64')],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
  );
  const match = dom.match(/<pre id="out">(.*?)<\/pre>/s);
  assert(match, 'Chrome cascade test did not emit output');
  assert.deepEqual(JSON.parse(match[1]), []);
  console.log('PASS: theme.js standalone, schema consistency, validation, contrast, Chrome @layer bauplan_ui.tokens cascade');
} else {
  console.log('PASS: theme.js standalone, schema consistency, validation, contrast (Chrome binary not found)');
}
