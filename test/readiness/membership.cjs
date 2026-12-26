const assert = require('node:assert/strict');
const {run} = require('./harness.cjs');

const status = (page, text) => page.locator('#save-status').getByText(text, {exact: true}).waitFor();
const name = page => page.getByRole('textbox', {name: 'Name'});
const zone = page => page.getByRole('combobox', {name: 'Time zone'});
const emails = page => page.getByRole('switch', {name: 'Email me about project activity'});
const often = page => page.getByRole('combobox', {name: 'How often'});
const member = (page, id) => page.locator(`#member-${id}`);
const open = (page, label) => page.locator('summary', {hasText: label}).click();
const preferences = response => new URL(response.url()).pathname === '/preferences';

// Run a gesture and return the autosave request it caused.
async function saving(page, gesture) {
  const response = page.waitForResponse(preferences);
  await gesture();
  return (await response).request();
}

// Every word of a long name or address is on screen: no ellipsis, clamp or clipping.
const readable = async (page, id, ...texts) => {
  for (const text of texts) {
    const clipped = await member(page, id).getByText(text, {exact: true}).evaluate(element => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const boxes = [...range.getClientRects()];
      let cut = getComputedStyle(element).textOverflow === 'ellipsis' || element.scrollWidth > element.clientWidth + 1;
      for (let box = element; box && box !== document.body; box = box.parentElement) {
        const style = getComputedStyle(box), edge = box.getBoundingClientRect();
        if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
        cut ||= boxes.some(r => r.left < edge.left - 1 || r.right > edge.right + 1 || r.bottom > edge.bottom + 1);
      }
      return cut || boxes.some(r => r.left < 0 || r.right > innerWidth);
    });
    assert(!clipped, `${text} is clipped at ${page.viewportSize().width}px`);
  }
};

// A forged request carrying a real CSRF token: what hiding a button cannot stop.
const forge = (page, path, method, body = {}) => page.evaluate(async ({path, method, body}) => {
  const token = document.querySelector('meta[name=csrf-token]').content;
  const data = new URLSearchParams({authenticity_token: token, _method: method, ...body});
  return (await fetch(path, {method: 'POST', body: data, redirect: 'manual', headers: {Accept: 'text/html'}})).status;
}, {path, method, body});

run('membership', async ({browser, url, shot, audit}) => {
  // Reduced motion keeps full-page captures from catching a disclosure mid-transition.
  const page = await browser.newPage({viewport: {width: 1280, height: 900}, reducedMotion: 'reduce'});
  // One route for the whole run: unrouting mid-flight can strand the next request in Chromium.
  let fault;
  await page.route('**/preferences', route => fault ? fault(route) : route.continue());
  await page.goto(url);
  await status(page, 'Changes save as you make them.');
  assert.equal(await page.getByRole('button', {name: 'Save preferences'}).count(), 0);
  await audit(page);
  await page.getByText('63% allocated', {exact: true}).waitFor();
  await shot(page, 'desktop');

  // Long names and addresses stay readable on the narrowest phones.
  for (const width of [390, 320]) {
    const narrow = await browser.newPage({viewport: {width, height: 800}, hasTouch: true, isMobile: true});
    await narrow.goto(url);
    await readable(narrow, 3, 'Bartholomew Okonkwo-Villanueva de la Cruz', 'bartholomew.okonkwo-villanueva@fernhill.example');
    await readable(narrow, 5, 'Inês Duarte', 'ines.duarte+structural-review@consulting-partners.example');
    await audit(narrow);
    await shot(narrow, `narrow-${width}`);
    await narrow.close();
  }

  // Name saves on blur, not on each keystroke.
  let writes = 0;
  page.on('request', request => { if (request.method() !== 'GET') writes += 1; });
  await name(page).fill('Noor H. Lindqvist');
  assert.equal(writes, 0);
  await saving(page, () => name(page).press('Tab'));
  await status(page, 'Saved');
  await member(page, 1).getByText('Noor H. Lindqvist', {exact: true}).waitFor();
  assert(await zone(page).evaluate(e => e === document.activeElement), 'saving must not move focus');
  await saving(page, () => zone(page).selectOption('Africa/Nairobi'));
  await status(page, 'Saved');
  await page.reload();
  assert.equal(await name(page).inputValue(), 'Noor H. Lindqvist');
  assert.equal(await zone(page).inputValue(), 'Africa/Nairobi');

  // Dependent fields hide and disable; hidden values are neither sent nor lost.
  await saving(page, () => often(page).selectOption('weekly'));
  await status(page, 'Saved');
  await saving(page, () => page.getByRole('combobox', {name: 'Send on'}).selectOption('thursday'));
  await status(page, 'Saved');
  await shot(page, 'weekly');
  const off = await saving(page, () => emails(page).click());
  await status(page, 'Saved');
  assert(!off.postData().includes('digest'), 'disabled fields are not submitted');
  assert(!await often(page).isVisible());
  await audit(page);
  await shot(page, 'emails-off');
  await page.reload();
  assert(!await emails(page).isChecked());
  assert(!await often(page).isVisible());
  await saving(page, () => emails(page).click());
  await status(page, 'Saved');
  assert.equal(await often(page).inputValue(), 'weekly');
  assert.equal(await page.getByRole('combobox', {name: 'Send on'}).inputValue(), 'thursday');

  // Invalid: say why beside the field, keep what was typed, recover in place.
  await name(page).fill('   ');
  await saving(page, () => name(page).press('Tab'));
  await status(page, 'Not saved');
  await page.getByText('Name can\'t be blank').waitFor();
  assert.equal(await name(page).getAttribute('aria-invalid'), 'true');
  assert(await zone(page).evaluate(e => e === document.activeElement), 'an error must not trap focus');
  await audit(page);
  await shot(page, 'invalid');
  await name(page).fill('Noor Haddad-Lindqvist');
  await saving(page, () => name(page).press('Tab'));
  await status(page, 'Saved');
  assert.equal(await page.getByText('Name can\'t be blank').count(), 0);
  assert.equal(await name(page).getAttribute('aria-invalid'), null);

  // Unreachable and failing servers leave the screen in place and offer a retry.
  for (const failure of [route => route.abort(), route => route.fulfill({status: 500, contentType: 'text/html', body: '<h1>Boom</h1>'})]) {
    fault = failure;
    const value = await zone(page).inputValue() === 'Europe/Berlin' ? 'Asia/Tokyo' : 'Europe/Berlin';
    await zone(page).selectOption(value);
    await status(page, 'We couldn’t reach the studio.');
    assert.equal(await zone(page).inputValue(), value);
    await audit(page);
    await shot(page, 'offline');
    fault = null;
    await saving(page, () => page.getByRole('button', {name: 'Try again'}).click());
    await status(page, 'Saved');
    await page.reload();
    assert.equal(await zone(page).inputValue(), value);
  }

  // A slow save shows progress and does not overwrite what is being typed meanwhile.
  let release;
  const held = new Promise(resolve => { release = resolve; });
  fault = async route => { await held; await route.continue(); };
  await zone(page).selectOption('Europe/London');
  await status(page, 'Saving…');
  await shot(page, 'saving');
  await name(page).fill('Noor, still typing');
  await saving(page, () => release());
  await status(page, 'Saved');
  assert.equal(await name(page).inputValue(), 'Noor, still typing');
  fault = null;
  await saving(page, () => name(page).press('Tab'));
  await status(page, 'Saved');

  // An unsaved draft survives the refresh that follows an unrelated team change.
  fault = route => route.abort();
  await name(page).fill('Noor, not yet saved');
  await name(page).press('Tab');
  await status(page, 'We couldn’t reach the studio.');
  await open(page, 'Manage Marek');
  await page.getByRole('combobox', {name: 'Role for Marek'}).selectOption('owner');
  await member(page, 2).getByRole('button', {name: 'Update role'}).click();
  await page.getByText('Marek Zielinski is now an owner.').waitFor();
  assert.equal(await name(page).inputValue(), 'Noor, not yet saved');
  fault = null;
  await saving(page, () => page.getByRole('button', {name: 'Try again'}).click());
  await status(page, 'Saved');

  // Team changes are ordinary forms that redirect back with a confirmation.
  await open(page, 'Manage Priya');
  await page.getByRole('combobox', {name: 'Role for Priya'}).selectOption('viewer');
  await audit(page);
  await shot(page, 'manage');
  await member(page, 4).getByRole('button', {name: 'Update role'}).click();
  await page.getByText('Priya Raman is now a viewer.').waitFor();
  await member(page, 4).getByText('Viewer', {exact: true}).first().waitFor();
  // The refresh after a team change comes back with autosave still in charge.
  await status(page, 'Changes save as you make them.');
  assert.equal(await page.getByRole('button', {name: 'Save preferences'}).count(), 0);

  await open(page, 'Manage Inês');
  assert(!await page.getByRole('button', {name: 'Cancel Inês’s invitation'}).isVisible(), 'removal takes a second step');
  await open(page, 'Cancel invitation…');
  await shot(page, 'confirm-remove');
  await audit(page);
  await page.getByRole('button', {name: 'Cancel Inês’s invitation'}).click();
  await page.getByText('Invitation for Inês Duarte cancelled.').waitFor();
  assert.equal(await member(page, 5).count(), 0);
  await page.getByText('4 people').waitFor();
  await page.getByText('50% allocated', {exact: true}).waitFor();
  await shot(page, 'team-changed');

  // Forged requests: never yourself, never a role through preferences.
  assert.equal(await forge(page, '/members/1', 'delete'), 422);
  assert.equal(await forge(page, '/members/1', 'patch', {role: 'viewer'}), 422);
  assert.equal(await forge(page, '/members/4', 'patch', {role: 'superadmin'}), 422);
  await forge(page, '/preferences', 'patch', {'member[role]': 'viewer', 'member[studio_id]': '99'});
  await page.goto(url);
  await member(page, 1).getByText('Owner', {exact: true}).first().waitFor();
  await member(page, 4).getByText('Viewer', {exact: true}).first().waitFor();

  // Someone who is not an owner sees the team and cannot change it.
  const editor = await browser.newContext({viewport: {width: 1280, height: 900}});
  await editor.addCookies([{name: 'member_id', value: '3', url}]);
  const other = await editor.newPage();
  await other.goto(url);
  await other.getByText('Only owners can change roles or remove people.').waitFor();
  assert.equal(await other.locator('summary').count(), 0);
  assert.equal(await forge(other, '/members/4', 'delete'), 403);
  assert.equal(await forge(other, '/members/3', 'patch', {role: 'owner'}), 403);
  await other.reload();
  assert.equal(await member(other, 4).count(), 1);
  await member(other, 3).getByText('Editor', {exact: true}).first().waitFor();
  await audit(other);
  await shot(other, 'editor');

  // Touch, narrow and dark.
  const phone = await browser.newPage({viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true, reducedMotion: 'reduce'});
  await phone.goto(url + '/?theme=dark');
  await audit(phone);
  await shot(phone, 'phone');
  await phone.locator('summary', {hasText: 'Manage Bartholomew'}).tap();
  await phone.locator('summary', {hasText: 'Remove from studio…'}).filter({visible: true}).tap();
  await audit(phone);
  await shot(phone, 'phone-manage');

  // Keyboard alone reaches and opens the disclosures.
  await page.goto(url);
  const marek = page.locator('summary', {hasText: 'Manage Marek'});
  for (let i = 0; i < 20 && !await marek.evaluate(e => e === document.activeElement); i += 1) await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await page.getByRole('combobox', {name: 'Role for Marek'}).waitFor();
  await shot(page, 'keyboard');

  // The same screen without JavaScript.
  const plain = await browser.newContext({javaScriptEnabled: false, viewport: {width: 390, height: 844}});
  const basic = await plain.newPage();
  await basic.goto(url);
  assert(await often(basic).isVisible(), 'dependent fields stay reachable');
  await name(basic).fill('n'.repeat(81));
  await basic.getByRole('button', {name: 'Save preferences'}).click();
  await basic.getByText('Name is too long (maximum is 80 characters)').waitFor();
  assert.equal(await name(basic).inputValue(), 'n'.repeat(81));
  await shot(basic, 'no-js-invalid');
  await name(basic).fill('Noor without scripts');
  await zone(basic).selectOption('Asia/Kolkata');
  const storedDigest = await often(basic).inputValue();
  await emails(basic).uncheck();
  await often(basic).selectOption(storedDigest === 'weekly' ? 'daily' : 'weekly');
  await basic.getByRole('button', {name: 'Save preferences'}).click();
  await basic.getByText('Preferences saved.').waitFor();
  assert.equal(await name(basic).inputValue(), 'Noor without scripts');
  assert.equal(await zone(basic).inputValue(), 'Asia/Kolkata');
  assert.equal(await often(basic).inputValue(), storedDigest, 'ignore inactive mail settings without JS');

  await open(basic, 'Manage Bartholomew');
  await basic.getByRole('combobox', {name: 'Role for Bartholomew'}).selectOption('owner');
  await member(basic, 3).getByRole('button', {name: 'Update role'}).click();
  await basic.getByText('Bartholomew Okonkwo-Villanueva de la Cruz is now an owner.').waitFor();
  await open(basic, 'Manage Priya');
  await member(basic, 4).locator('summary', {hasText: 'Remove from studio…'}).click();
  await basic.getByRole('button', {name: 'Remove Priya'}).click();
  await basic.getByText('Priya Raman was removed from the studio.').waitFor();
  assert.equal(await member(basic, 4).count(), 0);
  await audit(basic, {scripts: false});
  await shot(basic, 'no-js');
});
