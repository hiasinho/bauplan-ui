// ENGINE=chromium|firefox|webkit SHOTS=1 node test/modules/dock.cjs
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const engine = process.env.ENGINE || 'chromium';
const fixture = JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-Ilib', '-rbauplan_ui', '-e', `
  shell = BauplanUI.example(:app_shell).merge("mode" => "page")
  shell["groups"].first.fetch("links").each { |link| link["primary"] = true }
  node = BauplanUI.example(:dock)
  node["label"] = "Review · WestStudioEntranceAndJoinerySchedule"
  node["main"] += Array.new(25) { |i| {ui: :card, title: "Drawing #{i + 1}", children: [{ui: :text, text: "North elevation"}]} }
  node["panel"] = node["panel"] * 8 + [{ui: :input, label: "Reply"}]
  puts JSON.generate(html: BauplanUI.render(shell.merge("main" => [node])), css: BauplanUI.asset("css"), js: BauplanUI.asset("js"))
`], {encoding: 'utf8'}));

async function check(browser, phone, js = false) {
  const page = await browser.newPage({viewport: {width: phone ? 360 : 1440, height: 800},
    hasTouch: phone, isMobile: phone && engine !== 'firefox', javaScriptEnabled: js});
  page.setDefaultTimeout(4000);
  const shot = state => process.env.SHOTS && page.screenshot({
    path: `${process.env.SHOTS_DIR || 'build/210-dock'}/${engine}-${phone ? 'phone' : 'desktop'}-${state}.png`});
  await page.setContent(`<!doctype html><meta name="viewport" content="width=device-width">
    <style>${fixture.css}</style><body class="bpu" data-theme="${phone ? 'dark' : 'light'}">${fixture.html}`);
  if (js) await page.addScriptTag({content: fixture.js});
  const dock = page.locator('.bpu-dock');
  const panel = dock.locator('details');
  const summary = panel.locator('summary');
  const main = dock.locator('.bpu-dock-layout > .bpu-region');
  const reply = panel.getByLabel('Reply');
  // Firefox disables page-side animation frame callbacks with scripting off.
  const visibleFocus = async target => {
    const deadline = Date.now() + 4000;
    while (!await target.evaluate(el => {
      const r = el.getBoundingClientRect();
      return el === document.activeElement && [r.top + 2, r.bottom - 2].every(y =>
        el.contains(document.elementFromPoint(r.left + r.width / 2, y)));
    })) {
      assert(Date.now() < deadline, `focus obscured on ${target}`);
      await page.waitForTimeout(40);
    }
  };
  const layout = async stacked => {
    const [bounds, a, b] = await Promise.all([dock, panel, main].map(el => el.boundingBox()));
    assert(stacked ? a.y + a.height <= b.y && b.width >= bounds.width - 1
                   : (a.x + a.width <= b.x || b.x + b.width <= a.x) && b.width >= bounds.width * .6);
    assert(await dock.evaluate(el => [el, ...el.querySelectorAll('summary, details[open] [role=region]')]
      .every(box => box.scrollWidth <= box.clientWidth + 1)));
    return b.width;
  };
  const openWidth = await layout(phone);
  await summary.focus();
  if (!phone) await page.evaluate(() => scrollBy(0, 620));
  await visibleFocus(summary);
  await shot('open');
  await page.keyboard.press('Space');
  assert(!await reply.isVisible());
  await visibleFocus(summary); // Closing a sticky panel must not strand focus above the viewport.
  if (!phone) assert(await layout(false) > openWidth);
  await shot('closed');
  if (phone) {
    await summary.tap();
    await reply.tap();
  } else {
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab'); // Scrollable region, then its first control.
    await page.keyboard.press('Tab');
  }
  await visibleFocus(reply);
  await reply.fill('Move the rail');
  await shot('reply');
  if (!phone) {
    if (js) {
      await page.evaluate(() => scrollTo(0, 1250));
      await visibleFocus(reply);
      await page.setViewportSize({width: 720, height: 760});
      await visibleFocus(reply);
      await shot('stacked');
      await page.setViewportSize({width: 1440, height: 800});
      await visibleFocus(reply);
    }
    // Change the available space, not the viewport or the tree.
    for (const width of [767, 768]) {
      await dock.evaluate((el, width) => { el.dir = 'rtl'; el.style.width = width + 'px'; }, width);
      await layout(width < 768);
      if (js) await visibleFocus(reply);
      assert(await reply.evaluate(el => el === document.activeElement));
      assert.equal(await reply.inputValue(), 'Move the rail');
    }
    assert((await panel.boundingBox()).x > (await main.boundingBox()).x);
    await page.setViewportSize({width: 1440, height: 460});
    assert.equal(await panel.evaluate(el => getComputedStyle(el).position), 'static');
  }
  await page.close();
}

(async () => {
  const browser = await require('playwright-core')[engine].launch(engine === 'chromium'
    ? {executablePath: process.env.CHROME || '/usr/bin/google-chrome'} : {});
  try {
    for (const phone of [false, true]) await check(browser, phone);
    await check(browser, false, true);
  } finally { await browser.close(); }
  console.log(`dock ok (${engine})`);
})().catch(error => { console.error(error); process.exitCode = 1; });
