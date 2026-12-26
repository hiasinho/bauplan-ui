// Exercise the actual Rails request, validation, persistence and upload paths.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const path = require('node:path');
const { chromium } = require('playwright-core');

const cover = text => ({ name: 'cover.txt', mimeType: 'text/plain', buffer: Buffer.from(text) });
const secondTitle = '#project_tracks_attributes_1_title';

async function project(page, url) {
  const response = await page.request.get(url + '/projects/1');
  assert.equal(response.status(), 200);
  return response.json();
}

async function submit(page, status) {
  const [response] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/projects/1'),
    page.getByRole('button', { name: 'Save project' }).click()
  ]);
  assert.equal(response.status(), status);
  return response;
}

async function editor(browser, url, turbo) {
  const page = await browser.newPage({
    javaScriptEnabled: turbo, reducedMotion: 'reduce', colorScheme: turbo ? 'light' : 'dark',
    viewport: { width: turbo ? 1024 : 360, height: 900 }
  });
  page.setDefaultTimeout(6000);
  const response = await page.goto(url + '/projects/1/edit' + (turbo ? '' : '?declarative=1&theme=dark'));
  assert.equal(response.status(), 200);
  assert.equal(await page.getAttribute('form', 'enctype'), 'multipart/form-data');
  assert(await page.inputValue('[name=authenticity_token]'));
  assert.equal(await page.getAttribute('#project_name', 'name'), 'project[name]');
  assert.equal(await page.getByLabel('Release name').inputValue(), turbo ? 'Blue Meridian' : 'Autumn');
  assert(await page.getByText('Use the title as printed on the sleeve.').isVisible());
  assert(await page.locator('#project_name').evaluate(el => el.required));
  assert.equal(await page.getAttribute(secondTitle, 'name'), 'project[tracks_attributes][1][title]');
  assert.equal(await page.inputValue('[name="project[tracks_attributes][1][id]"]'), '2');
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  return page;
}

async function turboSave(browser, url) {
  const page = await editor(browser, url, true);
  const uploads = [];
  page.on('response', r => {
    if (r.url().includes('/rails/active_storage/')) uploads.push([r.request().method(), r.status()]);
  });
  await page.evaluate(() => { document.querySelector('h1').textContent = 'Outside the frame'; });
  assert(await page.isChecked('#project_public'));
  assert.equal(await page.inputValue(secondTitle), 'Finale');
  await page.fill('#project_name', 'A');
  await page.fill('#project_description', 'Live <mix> & notes');
  await page.press('#project_public', 'Space');
  await page.selectOption('#project_status', 'mastered');
  await page.click('#project_tag_ids-trigger');
  await page.getByText('Folk', { exact: true }).click();
  await page.keyboard.press('Escape');
  await page.fill(secondTitle, 'B');
  await page.setInputFiles('#project_cover', cover('direct upload'));

  // The blob is uploaded once. Rails must keep its signed ID across the frame replacement.
  const invalid = await submit(page, 422);
  assert.equal(invalid.request().headers()['turbo-frame'], 'editor');
  assert.deepEqual(uploads, [['POST', 200], ['PUT', 204]]);
  await page.locator('#editor [role=alert]').waitFor();
  assert.equal(await page.textContent('h1'), 'Outside the frame');
  assert.deepEqual(await project(page, url), {
    name: 'Blue Meridian', description: 'Studio mix', public: true, status: 'draft',
    tracks: [[1, 'Prelude'], [2, 'Finale']], tags: ['Ambient'], cover: false
  });
  assert.equal(await page.getAttribute(secondTitle, 'aria-invalid'), 'true');
  assert.equal(await page.inputValue(secondTitle), 'B');
  assert.equal(await page.inputValue('#project_description'), 'Live <mix> & notes');
  assert.equal(await page.inputValue('#project_status'), 'mastered');
  assert.equal(await page.isChecked('#project_public'), false);
  assert(await page.getByLabel('Keep cover.txt').isChecked());
  assert(await page.inputValue('input[type=checkbox][name="project[cover]"]'));
  await page.locator('#project_tag_ids[data-tmb-ready]').waitFor();
  await page.locator('[role=alert] a[href="#project_name"]').click();
  assert.equal(await page.evaluate(() => document.activeElement.id), 'project_name');

  await page.fill('#project_name', 'Autumn');
  await page.fill(secondTitle, 'Coda');
  const saved = await submit(page, 200);
  assert.match(saved.headers()['content-type'], /^text\/vnd\.turbo-stream\.html/);
  await page.locator('#result').getByText('Saved Autumn').waitFor();
  assert.equal(uploads.length, 2);
  assert.deepEqual(await project(page, url), {
    name: 'Autumn', description: 'Live <mix> & notes', public: false, status: 'mastered',
    tracks: [[1, 'Prelude'], [2, 'Coda']], tags: ['Ambient', 'Folk'], cover: 'direct upload'
  });
  assert.deepEqual(await page.pageErrors(), []);
  await page.close();
}

async function nativeSave(browser, url) {
  const page = await editor(browser, url, false);
  assert.equal(await page.inputValue(secondTitle), 'Coda');
  assert.equal(await page.locator('#project_tag_ids :checked').count(), 2);
  await page.fill('#project_name', 'X');
  await submit(page, 422);
  await page.locator('#project_name[aria-invalid=true]').waitFor();
  assert.equal(await page.inputValue('#project_name'), 'X');
  await page.fill('#project_name', 'Winter');
  await page.fill('#project_tracks_attributes_0_title', 'Overture');
  await page.click('#project_tag_ids-trigger');
  for (const tag of ['Ambient', 'Folk']) await page.locator('#project_tag_ids-panel').getByText(tag).click();
  await page.keyboard.press('Escape');
  await page.setInputFiles('#project_cover', cover('multipart upload'));
  const saved = await submit(page, 303);
  assert.match(saved.request().headers()['content-type'], /^multipart\/form-data/);
  await page.locator('#project_name[value=Winter]').waitFor();
  await submit(page, 303); // Submitting with no new file retains the existing attachment.
  assert.deepEqual(await project(page, url), {
    name: 'Winter', description: 'Live <mix> & notes', public: false, status: 'mastered',
    tracks: [[1, 'Overture'], [2, 'Coda']], tags: [], cover: 'multipart upload'
  });
  await page.locator('label').filter({ hasText: 'Keep cover.txt' }).click();
  await page.getByText('Remove track', { exact: true }).last().click();
  await submit(page, 303);
  const updated = await project(page, url);
  assert.equal(updated.cover, false);
  assert.deepEqual(updated.tracks, [[1, 'Overture']]);
  await page.close();
}

(async () => {
  const server = spawn('bundle', ['exec', 'ruby', 'test/rails/server.rb'], {
    cwd: path.resolve(__dirname, '../..'), stdio: ['pipe', 'pipe', 'inherit']
  });
  const closed = once(server, 'close');
  let browser;
  try {
    const [line] = await Promise.race([once(server.stdout, 'data'), closed]);
    assert(Buffer.isBuffer(line), 'Rails exited before announcing its URL');
    const url = line.toString().trim();
    browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
    await turboSave(browser, url);
    await nativeSave(browser, url);
    console.log('Rails browser checks passed');
  } finally {
    server.stdin.end();
    await browser?.close();
    await closed;
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
