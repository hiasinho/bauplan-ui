// Real Rails fields in a routed sheet. A contact save must not submit or replace the brief.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {run} = require('./harness.cjs');

function lint(html) {
  const issues = execFileSync('bundle', ['exec', 'ruby', '-r', './lib/bauplan_ui', '-e',
    'puts JSON.generate(BauplanUI.lint_html(STDIN.read))'], {input: html});
  assert.deepEqual(JSON.parse(issues), []);
}

async function submit(page, owner, status) {
  const contact = owner === 'contact';
  const response = page.waitForResponse(r => r.request().method() === 'POST');
  await page.getByRole('button', {name: contact ? 'Add contact' : 'Save brief', exact: true}).click();
  const res = await response;
  assert.equal(res.status(), status, res.url());
  const data = new URLSearchParams(res.request().postData());
  assert(data.get('authenticity_token'));
  assert(data.has(`${owner}[name]`));
  assert(![...data.keys()].some(k => k.startsWith(contact ? 'brief[' : 'contact[')));
  if (!contact) assert.equal(data.get('_method'), 'patch');
  return data;
}

run('briefs', async ({browser, url, audit, shot}) => {
  const {checkFocus} = await import('../../tools/focus.mjs');
  const engine = process.env.READINESS_ENGINE || 'chromium';
  for (const mode of ['desktop', 'phone', 'direct']) {
    const phone = mode === 'phone', scripts = mode !== 'direct';
    const page = await browser.newPage({javaScriptEnabled: scripts, hasTouch: phone,
      isMobile: phone && engine !== 'firefox', viewport: phone ? {width: 390, height: 844} : {width: 1280, height: 800}});
    const inspect = async state => {
      await page.locator('html:not([aria-busy=true])').waitFor();
      await audit(page, {scripts});
      await shot(page, `${engine}-${mode}-${state}`);
    };
    const id = key => page.locator('#' + key);
    const name = id('brief_name'), notes = id('brief_notes'), zone = id('brief_time_zone');
    const contact = id('brief_contact_id'), copy = id('brief_send_copy');
    const open = async () => {
      const edit = id('edit_brief_1');
      if (phone) await edit.tap(); else await edit.press('Enter');
      await name.waitFor();
      if (scripts) await page.locator('#brief_editor dialog:modal').waitFor();
      else assert.equal(new URL(page.url()).pathname, '/briefs/1/edit');
    };
    lint(await (await page.goto(url + (phone ? '/?theme=dark' : '/'))).text());
    await inspect('list');
    await open();
    if (scripts) {
      await page.keyboard.press('Escape');
      await page.locator('#edit_brief_1:focus').waitFor();
      await open();
    }
    await inspect('edit');
    const choices = await zone.locator('option').evaluateAll(options => Object.fromEntries(options.map(o => [o.textContent, o.value])));
    assert.equal(choices.London, 'Europe/London');
    assert.equal(choices.Edinburgh, choices.London);
    assert.equal(choices.Tokyo, 'Asia/Tokyo');
    assert(Object.keys(choices).length > new Set(Object.values(choices)).size);
    assert(await zone.evaluate(el => el.offsetHeight >= 32), 'ordinary Rails select is styled');
    const draft = `Check courtyard clearances & confirm <east> access · ${mode}`;
    await name.fill('West studio retrofit'); // force a server-side uniqueness error
    await zone.selectOption({label: 'Tokyo'});
    if (scripts) {
      await zone.press('Tab');
      await page.locator('#brief_notes:focus').waitFor();
      const focus = await checkFocus(page.locator('dialog'));
      assert(focus.ok, JSON.stringify(focus));
    }
    await notes.fill(draft);
    const checked = await copy.isChecked();
    await copy.click();
    const original = await contact.inputValue();
    const person = `Alex ${mode}`;
    const email = `${mode}@site.example`;
    if (scripts) {
      if (phone) await page.locator('#site_contact summary').tap();
      else {
        await page.locator('#site_contact summary').press('Enter');
        await page.keyboard.press('Tab'); // no delay for a disclosure animation
        assert.equal(await page.evaluate(() => document.activeElement.id), 'contact_name');
      }
      await id('contact_name').fill(person);
      await id('contact_email').fill('bad');
      await submit(page, 'contact', 422);
      await page.locator('#site_contact [role=alert]').waitFor();
      assert.equal(await contact.inputValue(), original);
      assert.equal(await notes.inputValue(), draft);
      await inspect('contact-error');
      await id('contact_email').fill(email);
      await submit(page, 'contact', 200);
      await contact.locator('option:checked').filter({hasText: person}).waitFor({state: 'attached'});
      assert.notEqual(await contact.inputValue(), original);
      await page.locator('#brief_contact_id:focus').waitFor();
      assert.equal(await name.inputValue(), 'West studio retrofit');
      await inspect('contact-added');
    } else {
      const popup = page.waitForEvent('popup');
      await page.getByRole('link', {name:/Add site contact/}).click();
      const tab = await popup;
      await tab.getByLabel('Contact name').fill(person);
      await tab.getByLabel('Email').fill(email);
      await submit(tab, 'contact', 303);
      await tab.getByText(/Contact added/).waitFor();
      await tab.close();
    }
    if (!scripts) {
      await zone.evaluate(el => el.add(new Option('Unlisted zone', 'Pacific/Marquesas', true, true)));
      await submit(page, 'brief', 422);
      await page.locator('[role=alert]').first().waitFor();
      assert.equal(await zone.inputValue(), 'Pacific/Marquesas');
      await zone.selectOption({label: 'Tokyo'});
    }
    const selected = await contact.inputValue();
    const rejected = await submit(page, 'brief', 422);
    assert.equal(rejected.get('brief[contact_id]'), selected);
    await page.locator('[role=alert]').first().waitFor();
    assert.equal(await notes.inputValue(), draft);
    assert.equal(await zone.inputValue(), 'Asia/Tokyo');
    assert.equal(await contact.inputValue(), selected);
    assert.equal(await copy.isChecked(), !checked);
    await inspect('brief-error');
    const title = phone ? 'Courtyard pavilion and west wing · review the timber frame before the site visit' : `Garden court · ${mode}`;
    await name.fill(title);
    await submit(page, 'brief', 303);
    await id('brief_list').getByText(title, {exact:true}).waitFor();
    await id('brief_list').getByText(draft, {exact:true}).waitFor();
    await inspect('saved');
    // A fresh GET avoids Firefox restoring a previous select value on reload.
    await page.goto(url + (phone ? '/?theme=dark' : '/'));
    await id('brief_list').getByText(title, {exact:true}).waitFor();
    await open();
    assert.equal(await contact.inputValue(), selected);
    assert.equal(await notes.inputValue(), draft);
    assert.equal(await copy.isChecked(), !checked);
    assert.equal(await zone.inputValue(), 'Asia/Tokyo');
    assert.equal(await contact.locator('option').filter({hasText:email}).count(), 1);
    if (phone) assert.equal(await page.locator('body').getAttribute('data-theme'), 'dark');
    await page.close();
  }
});
