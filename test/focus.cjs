// ENGINE=chromium|firefox|webkit node test/focus.cjs
const assert = require('node:assert/strict');
const engine = process.env.ENGINE || 'chromium';
const browserType = require('playwright-core')[engine];

// The Watch regression: at 880px tall, Note occupies y=789..827. Tab reaches
// it without scrolling because it is inside the viewport, but Save covers it.
const fixture = `<!doctype html><meta name="viewport" content="width=device-width">
<style>
  :root { color-scheme: light dark; font: 16px system-ui }
  body { margin: 0 }
  main { width: min(90%, 32rem); margin: auto; height: calc(100vh - 53px);
    display: flex; flex-direction: column; justify-content: space-between }
  main { padding-bottom: 16px }
  section { padding-top: 24px }
  main input { display: block; width: 100%; box-sizing: border-box; height: 38px; font: inherit }
  footer { position: sticky; bottom: 0; height: 80px; background: Canvas;
    box-shadow: 0 -1px GrayText; display: flex; justify-content: end; align-items: center }
  button { margin: 1rem; padding: .5rem 1rem; font: inherit }
  :focus { outline: 3px solid dodgerblue; outline-offset: 2px }
  dialog { width: 22ch; font: 16px monospace }
  dialog input { pointer-events: none }
</style>
<main><section><h1>Watch</h1><label>Room<input value="West studio"></label></section>
  <label>Note<input id="note" value="Review door clearance"></label></main>
<footer><button>Save</button></footer>
<dialog><button id="open"><span id="icon">Details</span></button>
  <p>Review drawings: <a id="link" href="#plans">West wing</a></p>
  <label><input id="notify" type="checkbox"> Notify the studio when drawings are revised</label>
</dialog>`;

async function run(browser, checkFocus, phone, colorScheme) {
  const viewport = phone ? {width: 390, height: 844} : {width: 1024, height: 880};
  const page = await browser.newPage({viewport, colorScheme, hasTouch: phone, isMobile: phone && engine !== 'firefox'});
  const shot = state => page.screenshot({path: `build/27-focus/${engine}/${viewport.width}-${colorScheme}-${state}.png`});
  await page.setContent(fixture);
  assert.deepEqual(await checkFocus(page), {ok: false, reason: 'missing'});
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  const covered = await checkFocus(page);
  assert.equal(covered.target, 'input#note');
  assert.equal(covered.rect.y, viewport.height - 91);
  assert.equal(covered.center.y, viewport.height - 72);
  assert.equal(covered.hit, 'footer');
  assert.equal(covered.reason, 'obscured');
  assert.equal(covered.ok, false);
  await shot('covered');

  // Scrolling into the clear must be the test author's decision, not the probe's.
  await page.evaluate(() => scrollTo(0, 43));
  const clear = await checkFocus(page.locator('main'));
  assert.equal(clear.ok, true, JSON.stringify(clear));
  assert.deepEqual(await page.evaluate(() => [scrollY, document.activeElement.id]), [43, 'note']);
  assert.equal((await checkFocus(page.locator('footer'))).reason, 'outside-scope');
  await shot('clear');

  const note = page.locator('#note');
  const shift = x => note.evaluate((el, x) => { el.style.transform = 'translateX(' + x + ')'; }, x);
  await shift('-51vw');
  const clipped = await checkFocus(page);
  assert.equal(clipped.ok, false);
  assert.equal(clipped.reason, 'clipped');
  await shift('calc(-50vw + 50% - 2px)');
  assert.equal((await checkFocus(page)).ok, true);
  await shift('0');

  await page.locator('dialog').evaluate(el => el.showModal());
  const nested = await checkFocus(page);
  assert.equal(nested.hit, 'span#icon');
  assert.equal(nested.ok, true);
  const link = page.locator('#link');
  await link.focus();
  assert(await link.evaluate(el => el.getClientRects().length > 1));
  assert.equal((await checkFocus(link)).ok, true);
  await page.locator('#notify').focus();
  const toggle = await checkFocus(page);
  assert.equal(toggle.hit, 'label');
  assert.equal(toggle.ok, true);
  await shot('dialog');
  await page.close();
}

(async () => {
  const {checkFocus} = await import('../tools/focus.mjs');
  const browser = await browserType.launch(engine === 'chromium' ? {executablePath: process.env.CHROME || '/usr/bin/google-chrome'} : {});
  try {
    for (const phone of [false, true]) for (const scheme of ['light', 'dark']) await run(browser, checkFocus, phone, scheme);
    console.log(`Focus checks passed (${engine})`);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
