const assert = require('node:assert/strict');
const {run} = require('./harness.cjs');

run('inventory', async ({browser, url, shot, audit}) => {
  const OAK = 'WD-0142', BRICK = 'MS-0204', RESIN = 'AD-0616', PLY = 'WD-0157', FELT = 'TX-0701';
  const open = async (path = '/', options = {}) => {
    const page = await browser.newPage({viewport: {width: 1440, height: 900}, ...options});
    assert.equal((await page.goto(url + path)).status(), 200);
    return page;
  };
  const row = (page, sku) => page.getByRole('row').filter({hasText: sku});
  const link = (page, sku) => row(page, sku).getByRole('link');
  const pick = (page, sku) => page.getByRole('checkbox', {name: `Select ${sku}`});
  const sheet = page => page.getByRole('dialog', {name: /^Edit /});
  const button = (scope, name) => scope.getByRole('button', {name, exact: true});
  const skus = page => page.getByRole('row').filter({hasText: /[A-Z]{2}-\d{4}/})
    .evaluateAll(rows => rows.map(tr => tr.textContent.match(/[A-Z]{2}-\d{4}/)[0]));
  const at = (page, params) => page.waitForURL(to => Object.entries(params).every(([key, value]) => (to.searchParams.get(key) || '') === value));
  const opened = async page => {
    await sheet(page).waitFor();
    // Contrast is measured on the finished panel, not halfway through its entrance.
    await sheet(page).evaluate(el => Promise.all(el.getAnimations({subtree: true}).map(animation => animation.finished)));
    return sheet(page);
  };
  const edit = async (page, sku) => {
    await link(page, sku).click();
    return opened(page);
  };
  // What a broadcast from another user's change delivers.
  const refresh = async page => {
    const done = page.evaluate(() => new Promise(resolve => addEventListener('turbo:morph', () => setTimeout(resolve, 150), {once: true})));
    await page.evaluate(() => Turbo.renderStreamMessage('<turbo-stream action="refresh"></turbo-stream>'));
    await done;
  };
  // A second person, saving through the same screen.
  const elsewhere = async (sku, onHand) => {
    const page = await open(`/items/${sku}/edit`);
    await sheet(page).getByLabel('On hand').fill(String(onHand));
    await button(sheet(page), 'Save changes').click();
    await page.waitForURL(`${url}/`);
    await page.close();
  };

  async function filtering() {
    const page = await open();
    await audit(page);
    await shot(page, 'desktop');
    assert.equal((await skus(page)).length, 24);

    // A targeted stream morph reinstates the server's pre-enhancement markup,
    // but does not emit the page-level turbo:morph event.
    await page.evaluate(async () => {
      const html = await (await fetch(location.href)).text();
      const table = new DOMParser().parseFromString(html, 'text/html').getElementById('stock-table');
      table.dataset.revision = '2';
      Turbo.renderStreamMessage(`<turbo-stream action="replace" method="morph" target="stock-table"><template>${table.outerHTML}</template></turbo-stream>`);
    });
    await page.locator('#stock-table[data-revision="2"]').waitFor();
    assert(await page.getByText('1–24 of 24').isVisible(), 'the footer remains after a morphing stream');
    for (const width of [1440, 1024]) {
      await page.setViewportSize({width, height: 900});
      const location = await row(page, RESIN).getByText('Cold store').boundingBox();
      assert(location && location.x + location.width <= width, 'the long title leaves room for Location');
    }
    await page.getByText('Storage capacity', {exact: true}).click();
    await page.locator('#space-summary').getByText('of 252 pallet spaces').waitFor();
    await page.evaluate(() => Promise.all(document.getAnimations().filter(a => a.effect.getTiming().iterations !== Infinity).map(a => a.finished)));
    await page.screenshot({path: 'build/readiness/inventory-capacity.png', animations: 'disabled'});
    await page.getByText('Storage capacity', {exact: true}).click();
    await page.setViewportSize({width: 1440, height: 900});

    await page.getByLabel('Item, SKU or supplier').fill('holzwerk');
    await page.keyboard.press('Enter');
    await at(page, {q: 'holzwerk'});
    await page.getByText('2 items matching').waitFor();
    assert.deepEqual((await skus(page)).sort(), [OAK, 'WD-0163'], 'supplier search');

    await page.getByLabel('Item, SKU or supplier').fill('');
    await page.getByLabel('Location').selectOption({label: 'Cold store'});
    await page.getByLabel('Order by').selectOption('free');
    await button(page, 'Apply').click();
    await at(page, {q: '', sort: 'free'});
    await page.getByText('3 items matching').waitFor();
    await page.getByText('Storage capacity', {exact: true}).click();
    await page.locator('#space-summary').getByText('of 24 pallet spaces').waitFor();
    assert.deepEqual(await skus(page), ['AD-0602', RESIN, 'AD-0609'], 'least free stock first');

    await page.getByRole('link', {name: /Needs reorder/}).first().click();
    await at(page, {view: 'reorder', sort: 'free'});
    await page.getByRole('heading', {name: 'Needs reorder'}).waitFor();
    assert.deepEqual(await skus(page), ['AD-0602', RESIN], 'the view keeps filters and order');
    await page.reload();
    assert.deepEqual(await skus(page), ['AD-0602', RESIN]);
    assert.equal(await page.getByLabel('Order by').inputValue(), 'free');

    // Wildcards are text, and an empty result offers a way out.
    await page.getByLabel('Item, SKU or supplier').fill('%');
    await button(page, 'Apply').click();
    await page.getByText('Nothing matches.').waitFor();
    await audit(page);
    await shot(page, 'empty');
    await page.getByRole('link', {name: 'Clear'}).click();
    await at(page, {q: '', location: '', view: 'reorder', sort: 'free'});
    assert.equal((await skus(page)).length, 8);
    await page.close();
  }

  async function editing() {
    const page = await open('/?sort=free');
    // Keyboard only: open, reject, correct, save, and land back on the row.
    await link(page, RESIN).focus();
    await page.keyboard.press('Enter');
    const panel = await opened(page);
    assert(await panel.evaluate(el => el.matches(':modal') && el.contains(document.activeElement)), 'focus moves into the sheet');
    await audit(page);
    await page.screenshot({path: 'build/readiness/inventory-sheet.png', animations: 'disabled'});

    await panel.getByLabel('On hand').fill('1');
    await panel.getByLabel('Storage note').fill('Shelf 4, keep upright');
    const rejected = page.waitForResponse(response => response.request().method() === 'POST');
    await page.keyboard.press('Enter');
    assert.equal((await rejected).status(), 422);
    await panel.getByText('Not saved').waitFor();
    assert.equal(await panel.getByLabel('On hand').inputValue(), '1', 'the rejected value stays');
    assert.equal(await panel.getByLabel('On hand').getAttribute('aria-invalid'), 'true');
    assert.equal(await panel.getByLabel('Storage note').inputValue(), 'Shelf 4, keep upright');
    await audit(page);
    assert.equal(await panel.evaluate(el => getComputedStyle(el).opacity), '1', 'audit the new 422 sheet after its entrance');
    await page.screenshot({path: 'build/readiness/inventory-invalid.png', animations: 'disabled'});

    // A refresh now must not replace the rejected values with the stored record.
    await refresh(page);
    assert.equal(await panel.getByLabel('On hand').inputValue(), '1', 'a refresh keeps the rejected draft');
    await panel.getByText('Not saved').waitFor();

    const before = await row(page, RESIN).elementHandle();
    await panel.getByLabel('On hand').fill('700');
    await page.keyboard.press('Enter');
    await page.getByText(`Saved ${RESIN}`).first().waitFor();
    await panel.waitFor({state: 'detached'});
    await row(page, RESIN).getByText('698', {exact: true}).waitFor();
    assert.equal((await skus(page)).at(-1), 'MS-0204', 'order by free stock is rebuilt');
    assert(await before.evaluate((el, sku) => el.isConnected && el.textContent.includes(sku), RESIN), 'the row element follows its record');
    assert(await link(page, RESIN).evaluate(el => el === document.activeElement), 'focus returns to the edited row');
    assert.equal(new URL(page.url()).search, '?sort=free');
    assert.equal(await page.getByText('1–24 of 24').isVisible(), true, 'the table keeps its footer');
    await audit(page);
    await page.close();
  }

  async function threshold() {
    const page = await open();
    let panel = await edit(page, FELT);
    const auto = panel.getByRole('switch', {name: /Reorder automatically/});
    await auto.focus();
    await page.keyboard.press('Space');
    assert.equal(await panel.getByLabel('Reorder at').isVisible(), false);
    assert.equal(await panel.getByLabel('Reorder at').isDisabled(), true, 'an inactive threshold is not submitted');
    await page.screenshot({path: 'build/readiness/inventory-threshold-off.png', animations: 'disabled'});
    await button(panel, 'Save changes').click();
    await panel.waitFor({state: 'detached'});

    panel = await edit(page, FELT);
    await panel.getByLabel('Reorder at').waitFor({state: 'hidden'});
    await panel.getByRole('switch').click();
    assert.equal(await panel.getByLabel('Reorder at').inputValue(), '50', 'the stored threshold survives');
    await panel.getByLabel('Reorder at').fill('');
    await button(panel, 'Save changes').click();
    await panel.getByText('Reorder at is not a number').first().waitFor();
    await panel.getByLabel('Reorder at').fill('500');
    await button(panel, 'Save changes').click();
    await panel.waitFor({state: 'detached'});
    await row(page, FELT).getByText('Reorder', {exact: true}).waitFor();
    await page.close();
  }

  async function liveRefresh() {
    const page = await open();
    await pick(page, BRICK).check();
    let panel = await edit(page, OAK);
    await panel.getByLabel('Name').fill('Oak panel, draft wording');
    await panel.getByRole('switch').click();
    await elsewhere(PLY, 999);
    await refresh(page);
    await page.locator('tr', {hasText: PLY}).getByText('999').waitFor();
    assert.equal(await panel.getByLabel('Name').inputValue(), 'Oak panel, draft wording', 'the draft survives');
    assert.equal(await panel.getByRole('switch').isChecked(), false);
    assert.equal(await panel.getByLabel('Reorder at').isVisible(), false);

    await button(panel, 'Cancel').click();
    await panel.waitFor({state: 'hidden'});
    assert(await pick(page, BRICK).isChecked(), 'the selection survives');
    await page.getByText('1 selected').waitFor();
    await refresh(page);
    assert.equal(await sheet(page).count(), 0, 'a closed sheet stays closed');
    assert(await pick(page, BRICK).isChecked());

    // Cancel discards: opening again shows the stored record.
    panel = await edit(page, OAK);
    assert.match(await panel.getByLabel('Name').inputValue(), /^Oiled European oak/);
    await page.keyboard.press('Escape');
    await panel.waitFor({state: 'hidden'});
    await page.close();
  }

  async function counting() {
    const page = await open('/?q=MT-');
    await pick(page, 'MT-0402').focus();
    await page.keyboard.press('Space');
    await pick(page, 'MT-0409').check();
    await page.getByText('2 selected').waitFor();
    await audit(page);
    await shot(page, 'selected');
    await button(page, 'Request count').click();
    await page.getByText('Count requested for 2 items').first().waitFor();
    assert.equal(new URL(page.url()).search, '?q=MT-', 'a bulk action keeps the filters');
    await row(page, 'MT-0402').getByText('Count requested').waitFor();
    assert.equal(await pick(page, 'MT-0402').isChecked(), false, 'a finished action clears the selection');
    assert.equal(await button(page, 'Request count').isVisible(), false);

    await page.getByRole('checkbox', {name: /Select all/}).check();
    await button(page, 'Clear request').click();
    await page.getByText('Count cleared for 4 items').first().waitFor();
    assert.equal(await page.getByRole('row').getByText('Count requested').count(), 0);
    await page.close();
  }

  async function phone() {
    const context = await browser.newContext({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, deviceScaleFactor: 2});
    const page = await context.newPage();
    await page.goto(url);
    await audit(page);
    await shot(page, 'phone');
    await page.getByRole('navigation', {name: /shortcuts/}).getByRole('link', {name: /Count requested/}).tap();
    await at(page, {view: 'count'});
    await page.getByRole('heading', {name: 'Count requested'}).waitFor();
    await row(page, BRICK).locator('label').tap();
    await page.getByText('1 selected').waitFor();
    assert.equal(await sheet(page).count(), 0, 'the checkbox does not open the row');
    await page.screenshot({path: 'build/readiness/inventory-phone-selected.png', animations: 'disabled'});
    await link(page, BRICK).tap();
    await opened(page);
    await audit(page);
    await page.screenshot({path: 'build/readiness/inventory-phone-sheet.png', animations: 'disabled'});
    const sizes = await sheet(page).getByRole('button').evaluateAll(list => list.map(el => el.getBoundingClientRect().height));
    assert(sizes.every(height => height >= 44), `touch targets ${sizes}`);
    await sheet(page).getByLabel('On hand').fill('4900');
    await button(sheet(page), 'Save changes').tap();
    await sheet(page).waitFor({state: 'detached'});
    await row(page, BRICK).getByText('4,900').waitFor();

    // The far end of the full list: the action must come to the selection.
    await page.goto(url);
    const last = (await skus(page)).at(-1);
    await row(page, last).locator('label').tap();
    await page.getByText('1 selected').waitFor();
    // Let the browser's tap highlight fade before the picture.
    await page.waitForTimeout(500);
    await row(page, last).scrollIntoViewIfNeeded();
    const action = await button(page, 'Request count').evaluate(el => {
      const box = el.getBoundingClientRect(), hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return {inside: box.top >= 0 && box.bottom <= innerHeight, uncovered: el.contains(hit)};
    });
    await page.screenshot({path: 'build/readiness/inventory-phone-last.png', animations: 'disabled'});
    assert.deepEqual(action, {inside: true, uncovered: true}, 'the bulk action stays in reach');
    await button(page, 'Request count').tap();
    await page.getByText('Count requested for 1 item').first().waitFor();
    await context.close();
  }

  async function dark() {
    const page = await open('/?theme=dark');
    await audit(page);
    await shot(page, 'dark');
    await edit(page, RESIN);
    await audit(page);
    await page.screenshot({path: 'build/readiness/inventory-dark-sheet.png', animations: 'disabled'});
    await page.close();
  }

  async function withoutScripts() {
    const context = await browser.newContext({viewport: {width: 1200, height: 900}, javaScriptEnabled: false});
    const page = await context.newPage();
    await page.goto(url);
    await page.getByLabel('Item, SKU or supplier').fill('terrazzo');
    await button(page, 'Apply').click();
    await link(page, 'MS-0211').click();
    await page.waitForURL('**/items/MS-0211/edit?*');
    // Firefox cannot resolve animation.finished in a script-disabled document.
    await sheet(page).waitFor();
    await page.screenshot({path: 'build/readiness/inventory-no-js.png', animations: 'disabled'});
    await page.getByLabel('Reorder at').waitFor();
    await page.getByLabel('On hand').fill('10');
    await button(page, 'Save changes').click();
    await page.getByText('Not saved').waitFor();
    assert.equal(await page.getByLabel('On hand').inputValue(), '10');
    await page.getByLabel('On hand').fill('120');
    await page.getByRole('switch', {name: /Reorder automatically/}).uncheck();
    await page.getByLabel('Reorder at').fill('999');
    await button(page, 'Save changes').click();
    // Text locators skip noscript, although the browser shows it here.
    const message = page.locator('#notice noscript > *');
    await message.waitFor();
    assert.match(await message.innerText(), /Saved MS-0211/);
    assert.equal(new URL(page.url()).search.includes('q=terrazzo'), true);
    await row(page, 'MS-0211').getByText('24', {exact: true}).waitFor();
    await audit(page, {scripts: false});
    await page.screenshot({path: 'build/readiness/inventory-no-js-saved.png'});
    await link(page, 'MS-0211').click();
    assert.equal(await page.getByLabel('Reorder at').inputValue(), '40', 'ignore inactive thresholds without JS');
    await context.close();
  }

  await filtering();
  await editing();
  await threshold();
  await liveRefresh();
  await counting();
  await phone();
  await dark();
  await withoutScripts();
});
