const assert = require('node:assert/strict');
const {run} = require('./harness.cjs');

const WORDS = {
  en: {
    review: (drawing, lead) => `Review ${drawing} with ${lead}`,
    actions: 'Drawing actions', details: 'Drawing details', close: 'Close', archive: 'Archive drawing',
    question: 'Archive this drawing?', consequence: 'It leaves the active register. The drawing and its history are kept.',
    keep: 'Keep drawing', confirm: 'Archive', archived: 'Archived', back: 'Back to drawing',
    stale: 'This drawing was already archived.'
  },
  de: {
    review: (drawing, lead) => `Mit ${lead} ${drawing} prüfen`,
    actions: 'Planaktionen', details: 'Plandetails', close: 'Schließen', archive: 'Plan archivieren',
    question: 'Diesen Plan archivieren?', consequence: 'Er verlässt das aktive Verzeichnis. Plan und Verlauf bleiben erhalten.',
    keep: 'Plan behalten', confirm: 'Archivieren', archived: 'Archiviert', back: 'Zurück zum Plan',
    stale: 'Dieser Plan wurde bereits archiviert.'
  }
};

const focused = locator => locator.evaluate(el => new Promise(resolve => {
  const end = performance.now() + 2000;
  (function check() {
    if (el === document.activeElement || performance.now() > end) return resolve(el === document.activeElement);
    requestAnimationFrame(check);
  })();
}));

const controls = (page, words) => {
  const button = name => page.getByRole('button', {name, exact: true});
  const dialog = page.getByRole('alertdialog', {name: words.question});
  return {
    dialog,
    actions: button(words.actions),
    item: page.getByRole('menuitem', {name: words.archive}),
    keep: dialog.getByRole('button', {name: words.keep, exact: true}),
    confirm: dialog.getByRole('button', {name: words.confirm, exact: true}),
    details: button(words.details),
    detailsDialog: page.getByRole('dialog', {name: words.details}),
    archived: page.getByText(words.archived, {exact: true})
  };
};

// The sentence keeps the translator's order; its marked parts stay real elements.
async function sentence(page, words, drawing, lead) {
  const text = page.locator('.bpu-text').filter({hasText: words.review(drawing, lead)});
  assert.equal((await text.innerText()).trim(), words.review(drawing, lead));
  assert.equal(await text.locator('strong').innerText(), drawing);
  assert.equal(await text.getByRole('link', {name: lead}).count(), 1);
}

async function ask(page, words) {
  const {actions, item, dialog, keep} = controls(page, words);
  await actions.press('ArrowDown');
  assert(await focused(item));
  await page.keyboard.press('Enter');
  await dialog.waitFor();
  assert(await dialog.evaluate(el => el.matches(':modal')));
  assert(await focused(keep), 'the safe choice has initial focus');
  await dialog.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
}

run('drawings', async ({browser, url, audit, shot}) => {
  for (const [locale, id, drawing, lead] of [
    ['en', 1, 'Stair core section', 'Noor Haddad'],
    ['de', 2, 'Roof lantern detail', 'Marek Zielinski']
  ]) {
    const words = WORDS[locale];
    const phone = locale === 'de';
    const profile = phone
      ? {viewport: {width: 360, height: 780}, hasTouch: true, colorScheme: 'dark'}
      : {viewport: {width: 1100, height: 800}};
    const page = await browser.newPage(profile);
    const posts = [];
    page.on('request', request => { if (request.method() === 'POST') posts.push(request.url()); });
    const address = `${url}/${locale}/drawings/${id}${phone ? '?theme=dark' : ''}`;
    await page.goto(address);
    const {actions, item, dialog, keep, confirm, details, detailsDialog, archived} = controls(page, words);
    assert.equal(await page.locator('html').getAttribute('lang'), locale);
    await sentence(page, words, drawing, lead);
    await audit(page);
    await shot(page, locale);
    await page.getByRole('link', {name: lead}).click();
    await page.getByRole('heading', {name: lead}).waitFor();
    await page.getByRole('link', {name: words.back, exact: true}).click();
    // The Turbo preview is about to be replaced. Activate the live trigger.
    await page.waitForFunction(() => !document.documentElement.hasAttribute('data-turbo-preview') &&
      !document.documentElement.hasAttribute('aria-busy') && document.querySelector('#details'));
    await actions.waitFor();
    if (phone) assert.equal(await page.locator('body').getAttribute('data-theme'), 'dark');

    // Built-in chrome follows the request locale.
    await details.press('Enter');
    await detailsDialog.waitFor();
    await detailsDialog.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
    await audit(page);
    await shot(page, `${locale}-details`);
    await detailsDialog.getByRole('button', {name: words.close, exact: true}).press('Enter');
    await detailsDialog.waitFor({state: 'hidden'});
    assert(await focused(details));

    // Escape and Cancel both return to the visible menu trigger and send nothing.
    await ask(page, words);
    assert.equal(await dialog.getAttribute('aria-describedby').then(key => page.locator(`#${key}`).innerText()), words.consequence);
    await audit(page);
    await shot(page, `${locale}-confirm`);
    await page.keyboard.press('Escape');
    await dialog.waitFor({state: 'hidden'});
    assert(await focused(actions));
    await ask(page, words);
    await page.keyboard.press('Enter');
    await dialog.waitFor({state: 'hidden'});
    assert(await focused(actions));

    // The application can still veto a confirmation.
    await page.evaluate(() => {
      window.veto = event => event.preventDefault();
      document.addEventListener('bauplan-ui:confirm', window.veto);
    });
    await ask(page, words);
    await confirm.click();
    assert(await dialog.isVisible(), 'a vetoed confirmation stays open');
    await keep.click();
    await dialog.waitFor({state: 'hidden'});
    await page.evaluate(() => document.removeEventListener('bauplan-ui:confirm', window.veto));
    assert.deepEqual(posts, []);

    // A link to the question opens it without answering it.
    await page.goto(`${url}/${locale}/drawings/${id}?confirm=1${phone ? '&theme=dark' : ''}`);
    await dialog.waitFor();
    assert(await dialog.evaluate(el => el.matches(':modal')));
    assert(await focused(keep));
    await page.keyboard.press('Escape');
    await dialog.waitFor({state: 'hidden'});
    assert.deepEqual(posts, []);

    // A second tab goes stale when this one archives.
    const stale = await browser.newPage(profile);
    await stale.goto(address);
    await page.goto(address);
    if (phone) {
      await actions.tap();
      await item.tap();
      await confirm.tap();
    } else {
      await actions.click();
      await item.click();
      await confirm.click();
    }
    await archived.waitFor();
    assert.equal(posts.length, 1);
    await page.reload();
    await archived.waitFor();
    assert.equal(await actions.count(), 0);
    await audit(page);
    if (phone) assert.equal(await page.locator('body').getAttribute('data-theme'), 'dark');
    await shot(page, `${locale}-archived`);

    const refused = stale.waitForResponse(r => r.request().method() === 'POST');
    await ask(stale, words);
    await controls(stale, words).confirm.press('Enter');
    assert.equal((await refused).status(), 422);
    await stale.getByText(words.stale).waitFor();
    assert.equal(await controls(stale, words).archived.count(), 0, 'a refusal must not also show a success notice');
    await audit(stale);
    await shot(stale, `${locale}-refused`);
    await stale.close();
    await page.close();
  }

  // Without JavaScript the same question is an ordinary page and form.
  for (const [locale, id] of [['en', 3], ['de', 3]]) {
    const words = WORDS[locale];
    const context = await browser.newContext({javaScriptEnabled: false, viewport: {width: 390, height: 844}});
    const page = await context.newPage();
    await page.goto(`${url}/${locale}/drawings/${id}`);
    if (locale === 'de') {
      // Archived by the English pass: no action is offered, and the route still refuses.
      await page.getByText(words.archived, {exact: true}).waitFor();
      assert.equal(await page.getByRole('link', {name: words.archive}).count(), 0);
      await page.goto(`${url}/${locale}/drawings/${id}/archive`);
      await page.getByRole('button', {name: words.confirm, exact: true}).click();
      await page.getByText(words.stale).waitFor();
    } else {
      await page.getByRole('link', {name: words.archive}).click();
      await page.getByRole('link', {name: words.keep}).click();
      await page.getByRole('link', {name: words.archive}).click();
      await page.getByRole('button', {name: words.confirm, exact: true}).waitFor();
      await page.waitForLoadState('load');
      await audit(page, {scripts: false});
      await shot(page, 'no-js-confirm');
      await page.getByRole('button', {name: words.confirm, exact: true}).click();
      await page.getByText(words.archived, {exact: true}).waitFor();
      await page.reload();
      await page.getByText(words.archived, {exact: true}).waitFor();
    }
    await context.close();
  }
});
