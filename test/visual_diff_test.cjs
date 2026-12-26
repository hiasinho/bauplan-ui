const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { PNG } = require('pngjs');
const { chromium } = require('playwright-core');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bauplan-ui-visual-diff-'));
const out = path.join(root, 'build/visual-diff');
const runner = path.join(__dirname, 'visual_diff.cjs');

function run(expected, ...args) {
  const result = spawnSync(process.execPath, [runner, 'before', 'after', ...args], { cwd: root, encoding: 'utf8' });
  assert.equal(result.status, expected, result.stderr + result.stdout);
  return result.stderr;
}

function shot(file, first = 255, width = 16) {
  const image = new PNG({ width, height: 8 });
  image.data.fill(255);
  image.data.fill(first, 0, 3);
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), PNG.sync.write(image));
}

async function review() {
  // A copy of the HTML alone must work offline.
  const copy = path.join(root, 'review.html');
  fs.copyFileSync(path.join(out, 'index.html'), copy);
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
  try {
    const page = await browser.newPage({ offline: true });
    await page.goto(pathToFileURL(copy).href);
    assert.equal(await page.locator('article').count(), 4);
    assert.equal(await page.locator('script').count(), 0);
    assert.equal(await page.locator('img').count(), 7);
    assert(await page.evaluate(() => [...document.images].every(img => img.src.startsWith('data:image/png;base64,') && img.naturalWidth)));
    const figures = page.locator('article').filter({ hasText: 'light/input.png' }).locator('figure');
    const stacked = () => figures.evaluateAll(nodes => nodes[1].offsetTop > nodes[0].offsetTop);
    assert.equal(await stacked(), false);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Space');
    assert.equal(await stacked(), true);
    await page.keyboard.press('Space');
    await page.setViewportSize({ width: 320, height: 640 });
    await page.emulateMedia({ colorScheme: 'dark' });
    assert.equal(await stacked(), true);
    await page.locator('summary').press('Enter');
    assert(await page.getByText('dark/input.png').isVisible());
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  } finally { await browser.close(); }
}

(async () => {
  try {
    for (const dir of ['before', 'after']) shot(dir + '/unrelated.png');
    assert.match(run(2, '--advisory'), /No screenshots/);
    shot('before/dark/input.png');
    shot('after/dark/input.png', 254); // imperceptible variation
    run(0);
    assert.match(fs.readFileSync(path.join(out, 'index.html'), 'utf8'), /All screenshots match/);

    const added = 'dark/<script>&"long-' + 'name'.repeat(20) + '.png';
    shot('after/' + added);
    run(1); // additions alone must fail
    shot('before/dark/badge.png');
    shot('before/light/input.png');
    shot('after/light/input.png', 0);
    shot('before/light/stack.png');
    shot('after/light/stack.png', 255, 18);
    run(1);

    const report = JSON.parse(fs.readFileSync(path.join(out, 'report.json')));
    assert.deepEqual(report.counts, { changed: 1, resized: 1, missing: 1, added: 1, unchanged: 1 });
    const [addition, missing, same, changed, resized] = report.results;
    assert.deepEqual(report.results.map(r => r.status), ['added', 'missing', 'unchanged', 'changed', 'resized']);
    assert.equal(addition.path, added);
    assert.equal(addition.before, null);
    assert.equal(missing.after, null);
    assert.equal(same.pixels, 0);
    assert.equal(changed.pixels, 1);
    assert.equal(changed.diff, 'diff/light/input.png');
    const diff = PNG.sync.read(fs.readFileSync(path.join(out, changed.diff)));
    assert.deepEqual([...diff.data.subarray(0, 4)], [255, 0, 0, 255]);
    assert.deepEqual(resized.before, { width: 16, height: 8 });
    assert.deepEqual(resized.after, { width: 18, height: 8 });
    assert.equal(resized.diff, undefined);
    await review();

    run(0, '--advisory', '--out', 'alternate');
    assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'alternate/report.json'))).advisory, true);
    shot('after/light/input.png');
    shot('build/visual-diff/diff/light/unrelated.png');
    run(1);
    assert(!fs.existsSync(path.join(out, changed.diff)));
    assert(fs.existsSync(path.join(out, 'diff/light/unrelated.png')));
    fs.writeFileSync(path.join(root, 'after/light/input.png'), 'broken');
    assert.match(run(2, '--advisory'), /input\.png/);
    console.log('PASS: visual differences, offline review and advisory exits');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
})().catch(error => { console.error(error); process.exitCode = 1; });
