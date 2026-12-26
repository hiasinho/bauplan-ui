// Run installed from the gem, with dependencies and project files in the caller's app.
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join, resolve} from 'node:path';
import {json} from 'node:stream/consumers';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';

const require = createRequire(resolve('package.json'));
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const message = error => error?.message || String(error);

function options() {
  const file = {type: 'string', multiple: true};
  const {values: {css = [], states = [], out = []}} = parseArgs({options: {css: file, states: file, out: file}});
  if (out.length > 1 || states.length > 1 || [...css, ...states, ...out].some(path => !path.trim())) {
    throw new Error('Expected [--css FILE ...] [--states FILE.mjs] [--out DIR]');
  }
  return {css, states: states[0], out: out[0] ?? 'build/bauplan-ui-previews'};
}

async function stateHooks(file, examples) {
  if (!file) return new Map();
  const hooks = (await import(pathToFileURL(resolve(file)).href)).default;
  if (!object(hooks)) throw new Error('--states must export a default object of component functions');
  for (const [component, hook] of Object.entries(hooks)) {
    if (!Object.hasOwn(examples, component)) throw new Error(`Unknown --states component: ${component}`);
    if (typeof hook !== 'function') throw new Error(`Expected a --states function for ${component}`);
  }
  return new Map(Object.entries(hooks));
}

function* profiles(component) {
  for (const theme of ['default', 'cobalt']) {
    for (const scheme of ['light', 'dark']) {
      for (const density of ['compact', 'standard', 'comfortable']) {
        for (const width of [1280, 390]) yield {component, theme, scheme, density, width};
      }
    }
  }
}

// Executed inside the disposable page, including for every explicitly authored state.
async function audit() {
  const errors = [];
  // A standalone example may be bare text, a display:contents wrapper or an SVG.
  const visible = [...document.body.querySelectorAll('*')].some(el => {
    if (!el.checkVisibility({visibilityProperty:true, opacityProperty:true})) return false;
    const rect = el.getBoundingClientRect();
    return rect.width && rect.height && rect.right > 0 && rect.left < innerWidth && rect.bottom > 0;
  });
  const text = [...document.body.childNodes].some(n => n.nodeType === Node.TEXT_NODE && n.data.trim());
  if (!visible && !text) errors.push('No visible example content');
  for (const img of document.images) {
    if (img.complete && !img.naturalWidth) errors.push('Broken image: ' + (img.currentSrc || img.getAttribute('src')));
  }
  const ids = new Set();
  for (const {id} of document.querySelectorAll('[id]')) {
    if (ids.has(id)) errors.push(`Duplicate id: ${id}`);
    ids.add(id);
  }
  const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
  if (overflow > 0) errors.push(`Horizontal overflow: ${overflow}px`);
  const {violations} = await window.axe.run(document, {
    runOnly: {type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']}
  });
  for (const {id, help, nodes} of violations) {
    errors.push(`axe ${id}: ${help} (${nodes.map(node => node.target.join(' ')).join(', ')})`);
  }
  return errors;
}

async function keyboardFocus(page, errors) {
  const focused = () => page.evaluate(() => document.activeElement !== document.body);
  // Start just before an autofocus target so Tab won't skip it or leave the page.
  if (await focused()) await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  if (await focused()) return true;
  const interactive = await page.evaluate(() => {
    const controls = 'button,input,select,textarea,a[href],summary,[tabindex],[contenteditable]';
    return [...document.querySelectorAll(controls)].some(el => el.tabIndex >= 0 && !el.matches(':disabled') &&
      !el.closest('[inert]') && el.checkVisibility({visibilityProperty: true}));
  });
  if (interactive) errors.push('Tab did not focus an interactive control');
  return false;
}

async function preview(browser, assets, profile, html, hook, report, out) {
  const {component, theme, scheme, density, width} = profile;
  const name = [component, theme, scheme, density, width].join('-');
  const mobile = width === 390;
  const page = await browser.newPage({
    viewport: {width, height: mobile ? 844 : 900}, hasTouch: mobile, isMobile: mobile,
    colorScheme: scheme, reducedMotion: 'reduce', offline: true, serviceWorkers: 'block'
  });
  const pending = [];
  const states = new Set();
  async function capture(state) {
    if (typeof state !== 'string' || !/^[a-z0-9][a-z0-9_-]*$/.test(state)) throw new Error(`Invalid state name: ${state}`);
    if (states.has(state)) throw new Error(`Duplicate state: ${state}`);
    states.add(state);
    const screenshot = `${name}-${state}.png`;
    await page.screenshot({path: join(out, screenshot), fullPage: true, animations: 'disabled'});
    const errors = await page.evaluate(audit);
    errors.push(...pending.splice(0));
    report.results.push({...profile, state, screenshot, errors});
  }

  try {
    page.setDefaultTimeout(5000);
    page.on('pageerror', error => pending.push(`Page error: ${message(error)}`));
    await page.context().route('**/*', route => {
      pending.push(`Blocked request: ${route.request().url()}`);
      return route.abort();
    });
    // Leave room for the outline of a standalone control at the viewport edge.
    const styles = [':where(body){padding:8px}', assets.css, assets.themes[theme], ...assets.projectCSS]
      .map(css => `<style>${css.replace(/<\/style/gi, '<\\/style')}</style>`).join('\n');
    await page.setContent(`<!doctype html><html lang="en"><head><meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'">
      <script>document.addEventListener('securitypolicyviolation', event => {
        throw new Error('Blocked request: ' + event.blockedURI + ' (' + event.effectiveDirective + ')');
      });</script>
      <title>BauplanUI: ${component}</title>${styles}</head>
      <body class="bpu" data-theme="${scheme}" data-density="${density}">${html}
      <script>${assets.js.replace(/<\/script/gi, '<\\/script')}</script></body></html>`);
    await page.addScriptTag({path: assets.axe});
    await capture('default');
    if (await keyboardFocus(page, pending)) await capture('focus');
    if (hook) {
      states.add('focus'); // Reserved even on a static example.
      const before = states.size;
      await hook({page, capture});
      if (states.size === before) throw new Error('--states hook did not capture a state');
    }
  } catch (error) {
    pending.push(message(error));
  } finally {
    await page.close();
    for (const error of pending) report.errors.push(`${name}: ${error}`);
  }
}

async function run({css, states, out}, report) {
  const projectCSS = css.map(file => {
    try { return readFileSync(file, 'utf8'); }
    catch (error) { throw new Error('Cannot read --css ' + file + ': ' + error.code); }
  });
  const input = await json(process.stdin);
  if (!object(input) || typeof input.version !== 'string' || !input.version || typeof input.css !== 'string' || typeof input.js !== 'string' ||
      !['default', 'cobalt'].every(theme => typeof input.themes?.[theme] === 'string') || !object(input.examples)) {
    throw new Error('Expected BauplanUI preview JSON with version, css, js, themes (default, cobalt) and examples');
  }
  report.version = input.version;
  const examples = Object.entries(input.examples).filter(([component, example]) => {
    if (/^[a-z][a-z0-9_]*$/.test(component) && object(example) && !Object.hasOwn(example, 'error') &&
        typeof example.html === 'string' && example.html.trim()) return true;
    report.errors.push(`${component}: ${example?.error || 'Invalid component name or missing example HTML'}`);
    return false;
  });
  if (!Object.keys(input.examples).length) report.errors.push('No project component examples');
  const hooks = await stateHooks(states, input.examples);
  if (!examples.length) return;

  let axe, chromium;
  try {
    axe = require.resolve('axe-core/axe.min.js');
    chromium = require('playwright-core').chromium;
  } catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND') throw error;
    throw new Error('Install browser checks in your project: npm install -D playwright-core axe-core');
  }
  const assets = {...input, projectCSS, axe};
  const browser = await chromium.launch({executablePath: process.env.CHROME || '/usr/bin/google-chrome'});
  try {
    for (const [component, {html}] of examples) {
      for (const profile of profiles(component)) await preview(browser, assets, profile, html, hooks.get(component), report, out);
    }
  } finally {
    await browser.close();
  }
}

async function main() {
  const args = options();
  mkdirSync(args.out, {recursive: true});
  const report = {version: null, results: [], errors: []};
  try {
    await run(args, report);
  } catch (error) {
    report.errors.push(message(error));
  }
  const path = join(args.out, 'report.json');
  writeFileSync(path, JSON.stringify(report, null, 2) + '\n');
  const errors = report.errors.concat(report.results.flatMap(result => result.errors.map(error => `${result.screenshot}: ${error}`)));
  console.log(`BauplanUI: ${report.results.length} screenshots, ${errors.length} errors. ${path}`);
  for (const error of errors.slice(0, 3)) console.error(error);
  if (errors.length) process.exitCode = 1;
}

main().catch(error => {
  console.error(`BauplanUI preview: ${message(error)}`);
  process.exitCode = 1;
});
