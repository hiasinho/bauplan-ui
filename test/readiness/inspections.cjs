const assert = require('node:assert/strict');
const {run} = require('./harness.cjs');

run('inspections', async ({browser, url, audit, shot}) => {
  const controls = page => {
    const dialog = page.getByRole('dialog', {name: 'Edit inspection'});
    return {
      dialog,
      trigger: page.getByRole('button', {name: 'Inspection', exact: true}),
      edit: page.getByRole('menuitem', {name: 'Edit inspection'}),
      release: dialog.getByRole('radio', {name: 'Release'}),
      hold: dialog.getByRole('radio', {name: 'Hold for repair'}),
      trade: dialog.getByLabel('Trade', {exact: true}),
      note: dialog.getByRole('textbox', {name: 'Note'}),
      save: dialog.getByRole('button', {name: 'Save inspection'})
    };
  };
  const rejected = async (page, submit) => {
    const response = page.waitForResponse(r => r.url() === url + '/inspection' && r.request().method() === 'POST');
    await submit();
    assert.equal((await response).status(), 422);
    await page.getByText('Trade must be assigned for a repair').waitFor();
    const {hold, trade} = controls(page);
    assert(await hold.isChecked());
    assert.equal(await trade.inputValue(), '');
    assert.equal(await trade.getAttribute('aria-invalid'), 'true');
    assert.match(await page.locator('#saved-inspection').innerText(), /Released for installation/);
  };
  const persisted = async (page, text) => {
    await page.getByText('Inspection saved', {exact: true}).waitFor();
    await page.reload();
    assert.match(await page.locator('#saved-inspection').innerText(), text);
  };

  // A walk-through checklist is local to the menu. The decision goes to Rails.
  const page = await browser.newPage();
  await page.goto(url);
  const {trigger, edit, dialog, release, trade, note, save} = controls(page);
  await audit(page);
  await shot(page, 'desktop');
  await trigger.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Space');
  const seal = page.getByRole('menuitemcheckbox', {name: 'Seal checked'});
  assert.equal(await seal.getAttribute('data-check'), 'seal');
  assert(await seal.isChecked());
  assert(!await page.getByRole('menuitemcheckbox', {name: 'Drain checked'}).isChecked());
  // Measure contrast only after the menu has faded in.
  await page.getByRole('menu').evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
  await audit(page);
  await shot(page, 'menu');
  await page.keyboard.press('Home');
  assert(await edit.evaluate(el => el === document.activeElement));
  await page.keyboard.press('Enter');
  await dialog.waitFor();
  assert(await dialog.evaluate(el => el.matches(':modal') && el.contains(document.activeElement)));
  await page.keyboard.press('Escape');
  await dialog.waitFor({state: 'hidden'});
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-haspopup') === 'menu');
  assert(await trigger.evaluate(el => el === document.activeElement), 'return to the visible menu trigger');

  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await dialog.waitFor();
  assert(!await trade.isVisible());
  assert(await trade.isDisabled());
  await release.press('ArrowDown');
  await trade.waitFor();
  assert.equal(await trade.inputValue(), '');
  const draft = 'Reset gasket at west jamb.';
  await note.fill(draft);
  await rejected(page, () => save.press('Enter'));
  assert.equal(await note.inputValue(), draft);
  await audit(page);
  await shot(page, 'invalid');
  await trade.selectOption('Glazing');
  await save.press('Enter');
  await persisted(page, /On hold · Glazing\s+Reset gasket at west jamb\./);
  await page.close();

  const phone = await browser.newPage({viewport: {width: 360, height: 780}, hasTouch: true, colorScheme: 'dark'});
  await phone.goto(url + '/?theme=dark');
  const touch = controls(phone);
  await touch.trigger.tap();
  await touch.edit.tap();
  await touch.trade.waitFor();
  assert.equal(await touch.trade.inputValue(), 'Glazing');
  await audit(phone);
  await shot(phone, 'phone-dark');
  await touch.release.tap();
  assert(await touch.trade.isDisabled());
  await touch.note.fill('Gasket replaced.');
  await touch.save.tap();
  await persisted(phone, /Released for installation\s+Gasket replaced\./);
  await phone.close();

  const native = await browser.newPage({javaScriptEnabled: false});
  await native.goto(url);
  const plain = controls(native);
  const link = native.getByRole('link', {name: 'Edit inspection'});
  await link.click();
  assert.equal(await plain.trade.inputValue(), 'Glazing');
  await plain.hold.check();
  await plain.trade.selectOption('');
  await rejected(native, () => plain.save.click());
  await audit(native, {scripts: false});
  await shot(native, 'no-js-invalid');
  await plain.release.check();
  await plain.trade.selectOption('Metalwork');
  await plain.note.fill('Ready for installation.');
  await plain.save.click();
  await persisted(native, /Released for installation\s+Ready for installation\./);
  await link.click();
  assert.equal(await plain.trade.inputValue(), 'Glazing', 'server ignored the inactive trade');
  await native.close();
});
