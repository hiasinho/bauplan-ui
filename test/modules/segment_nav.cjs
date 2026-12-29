// ENGINE=chromium|firefox|webkit SHOTS=1 node test/modules/segment_nav.cjs
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const engine = process.env.ENGINE || 'chromium';
const fixture = JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-e', `
  require_relative 'lib/bauplan_ui'
  items = %w[All Pending Approved].each_with_index.map do |label, i|
    {label: label, href: "?project=west&status=#{label.downcase}", icon: %w[layers clock check][i], badge: i == 1 ? "26" : "5"}
  end
  render = ->(label, links) { BauplanUI.render(ui: :segment_nav, label: label, items: links) }
  pages = ->(links) do
    %w[all pending].to_h do |status|
      current = links.map { |item| item.merge(current: item[:label].downcase == status) }
      [status, render.call("Drawing status", current)]
    end
  end
  frames = items.map { |item| item.merge(data: {"turbo-action" => "advance"}) }
  long = items.last.merge(label: "WestStudioStructuralRevisionsV2026", badge: "12345")
  puts JSON.generate(pages: pages.call(items), frames: pages.call(frames), narrow: render.call("Revisions", [items.first, long]),
    css: BauplanUI.asset("css"), js: BauplanUI.asset("js"))
`], {cwd: root, encoding: 'utf8'}));

async function checkFrame(browser) {
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const turbo = path.join(root, 'node_modules/@hotwired/turbo/dist/turbo.es2017-umd.js');
  const base = 'http://drawings.test/plans?project=west&status=';
  const requests = [];
  await page.route('**/*', route => {
    const request = route.request(), url = new URL(request.url());
    if (url.pathname === '/turbo.js') return route.fulfill({contentType: 'text/javascript', path: turbo});
    if (url.pathname !== '/plans') return route.abort();
    const status = url.searchParams.get('status');
    requests.push(request.headers()['turbo-frame']);
    return route.fulfill({contentType: 'text/html', body: `<!doctype html><title>Drawings</title>
      <script src="/turbo.js"></script><body class="bpu"><turbo-frame id="results">
      ${fixture.frames[status]}<p>${status} drawings</p></turbo-frame>`});
  });
  await page.goto(base + 'all');
  await page.getByRole('link', {name: /Pending/}).click();
  await page.getByText('pending drawings').waitFor();
  await page.waitForURL(base + 'pending');
  assert.deepEqual(requests, [undefined, 'results'], 'navigation updates the frame rather than reloading');
  assert.equal(await page.locator('nav [aria-current=page]').getAttribute('href'), '?project=west&status=pending');
  await page.close();
}

(async () => {
  const browser = await require('playwright-core')[engine].launch(engine === 'chromium'
    ? {executablePath: process.env.CHROME || '/usr/bin/google-chrome'} : {});
  try {
    for (const phone of [false, true]) {
      const theme = phone ? 'dark' : 'light';
      const page = await browser.newPage({viewport: {width: phone ? 320 : 980, height: 640},
        javaScriptEnabled: phone, hasTouch: phone, colorScheme: theme});
      page.setDefaultTimeout(5000);
      const visits = [];
      await page.route('**/*', route => {
        const req = route.request(), url = new URL(req.url());
        if (url.pathname === '/app.js') return route.fulfill({contentType: 'text/javascript', body: fixture.js});
        if (!req.isNavigationRequest()) return route.abort();
        visits.push([req.method(), url.search]);
        return route.fulfill({contentType: 'text/html', body: `<!doctype html><meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1">
          <style>${fixture.css}</style><script defer src="/app.js"></script>
          <body class="bpu" data-theme="${theme}"><main style="width:246px;margin:16px">
          ${fixture.pages[url.searchParams.get('status')]}
          <details open dir="rtl" data-density="compact" style="width:172px"><summary>Revisions</summary>
          ${fixture.narrow}</details></main>`});
      });
      const base = 'http://drawings.test/plans?project=west&status=';
      await page.goto(base + 'all');
      const nav = page.getByRole('navigation', {name: 'Drawing status'});
      const pending = nav.getByRole('link', {name: /Pending/});
      const tab = engine === 'webkit' ? 'Alt+Tab' : 'Tab';
      await page.keyboard.press(tab);
      await page.keyboard.press(tab);
      assert(await pending.evaluate(a => a.matches(':focus-visible') && getComputedStyle(a).outlineStyle !== 'none'));
      assert(await pending.evaluate(a => {
        const label = a.querySelector('span');
        return label.offsetHeight < 2 * parseFloat(getComputedStyle(label).lineHeight);
      }), 'A short label should not split to make room for a badge');
      assert(await page.locator('nav, nav a, nav span').evaluateAll(elements =>
        elements.every(el => el.scrollWidth <= el.clientWidth + 1)), 'Links, labels and counts fit their containers');
      if (phone) assert(await page.locator('nav a').evaluateAll(links => links.every(a => a.offsetHeight >= 44)));
      if (process.env.SHOTS) await page.locator('main').screenshot({path: path.join(root, 'build/210-segment-nav', engine, theme + '.png')});
      if (phone) await pending.tap();
      else await page.keyboard.press('Enter');
      await page.waitForURL(base + 'pending');
      await page.reload();
      assert.equal(await nav.locator('[aria-current=page]').getAttribute('href'), '?project=west&status=pending');
      assert.deepEqual(visits, ['all', 'pending', 'pending'].map(status => ['GET', '?project=west&status=' + status]));
      await page.close();
    }
    await checkFrame(browser);
    console.log(`segment_nav: keyboard, native GET, reload, touch and Turbo Frame history passed (${engine})`);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
