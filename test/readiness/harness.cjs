const assert = require('node:assert/strict');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {chromium, firefox, webkit} = require('playwright-core');

const root = path.resolve(__dirname, '../..');
const output = path.join(root, 'build/readiness');

async function audit(page, {scripts = true} = {}) {
  const canvas = await page.evaluate(() => {
    const body = getComputedStyle(document.body);
    const probe = document.createElement('span');
    probe.style.color = 'var(--canvas)';
    document.body.append(probe);
    const expected = getComputedStyle(probe).color;
    probe.remove();
    return {expected, actual: body.backgroundColor};
  });
  assert.equal(canvas.actual, canvas.expected, 'apply the active theme to the entire application canvas');
  const issues = await page.evaluate(() => {
    const ids = [...document.querySelectorAll('[id]')].map(e => e.id);
    return {overflow: Math.max(document.documentElement.scrollWidth - innerWidth, 0),
      duplicates: ids.filter((id, i) => ids.indexOf(id) !== i)};
  });
  assert.deepEqual(issues, {overflow: 0, duplicates: []});
  // axe needs page scripts. Always check the canvas, geometry and IDs.
  if (!scripts) return;
  // A 422 can replace an already-open sheet. Measure the replacement's resting
  // contrast, not a frame of its entrance. Leave persistent animations alone.
  await page.waitForFunction(() => [...document.querySelectorAll('dialog[open]')].every(dialog =>
    getComputedStyle(dialog).opacity === '1' &&
    dialog.getAnimations().every(animation => animation.playState !== 'running' ||
      !Number.isFinite(animation.effect?.getComputedTiming().endTime))));
  if (!await page.evaluate(() => !!window.axe)) await page.addScriptTag({path: require.resolve('axe-core/axe.min.js')});
  const violations = await page.evaluate(async () => (await axe.run(document, {
    runOnly: {type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']}
  })).violations.map(v => [v.id, v.nodes.slice(0, 3).map(n => [n.target, n.failureSummary])]));
  assert.deepEqual(violations, [], 'axe: ' + page.url());
}

async function run(scenario, test) {
  const server = spawn('bundle', ['exec', 'ruby', 'test/readiness/server.rb', scenario], {
    cwd: root, stdio: ['pipe', 'pipe', 'inherit']
  });
  const closed = once(server, 'close');
  const engine = process.env.READINESS_ENGINE || 'chromium';
  const shot = (page, suffix) => page.screenshot({
    fullPage: true, animations: 'disabled', path: path.join(output, scenario + '-' + suffix + '.png')
  });
  let browser;
  try {
    const [line] = await Promise.race([once(server.stdout, 'data'), closed]);
    assert(Buffer.isBuffer(line), 'Rails exited before announcing its URL');
    const url = line.toString().trim();
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/);
    browser = await ({chromium, firefox, webkit})[engine].launch(engine === 'chromium'
      ? {executablePath: process.env.CHROME || '/usr/bin/google-chrome'} : {});
    const errors = [];
    browser.on('context', context => context.on('page', page => {
      page.setDefaultTimeout(7500);
      page.on('pageerror', err => errors.push(err.message));
    }));
    await test({browser, url, shot, audit});
    assert.deepEqual(errors, [], 'browser errors');
    console.log(scenario, engine, 'passed');
  } catch (error) {
    for (const context of browser?.contexts() || []) {
      for (const page of context.pages()) await shot(page, 'failure').catch(() => {});
    }
    console.error(error);
    process.exitCode = 1;
  } finally {
    server.stdin.end();
    await browser?.close();
    await closed;
  }
}

module.exports = {run};
