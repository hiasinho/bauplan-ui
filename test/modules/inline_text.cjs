const {chromium} = require('playwright-core');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const Ajv2020 = require('ajv/dist/2020');
const root = path.join(__dirname, '../..');
const shots = path.join(root, 'build/inline-text');

const fixture = String.raw`
require "json"
require_relative "lib/bauplan_ui"
require_relative "lib/bauplan_ui/schema"
def runs(href, lead = "Read ", label = "the plan") = [lead, {strong: "Atrium "}, {em: "today"}, ", then ", {label: label, href: href}, "."]
LONG = "Atriumhouse-structural-review-and-acoustic-coordination-package-revision-2026-12-final"
nested = {ui: :card, id: "outer", title: "Design review", href: "#outer", description: runs("#outer-desc"), children: [
  {ui: :text, id: "body-text", text: runs("#body-link")},
  {ui: :item, id: "linked", title: "Atrium notes", href: "#linked", description: runs("#linked-desc")},
  {ui: :item, id: "driven", title: "Canal notes", action: "probe#open", description: runs("#driven-desc")},
  {ui: :item, id: "plain", title: "Court notes", href: "#plain", description: ["Only ", {strong: "bold"}, " and ", {em: "soft"}]}
]}
others = [
  *%w[title heading muted caption number].map { |role| {ui: :text, role: role, text: runs("#role-#{role}")} },
  *%w[neutral accent positive warning danger].map { |tone| {ui: :alert, title: "Notice", tone: tone, description: runs("#alert-#{tone}")} },
  {ui: :empty, title: "No drawings", description: runs("#empty")},
  {ui: :description_list, variant: "panel", items: [{term: "Room", value: runs("#value"), detail: runs("#detail")}]},
  {ui: :message, author: "Maya Chen", text: runs("#message")},
  {ui: :message, author: "You", role: "user", text: runs("#message-user")},
  *%w[subtle solid outline].product(%w[neutral accent positive warning danger]).map { |variant, tone|
    {ui: :bubble, variant: variant, tone: tone, text: runs("#bubble-#{variant}-#{tone}")} }
]
long = [
  {ui: :text, text: runs("#long-text", "Open ", LONG)},
  {ui: :item, title: "Long reference", href: "#long-item", description: [{strong: LONG}, " ", {label: LONG, href: "#long-item-desc"}]},
  {ui: :alert, title: "Long", description: [{em: LONG}, " ", {label: LONG, href: "#long-alert"}]},
  {ui: :empty, title: "Long", description: [{label: LONG, href: "#long-empty"}]},
  {ui: :card, title: "Long", description: [{label: LONG, href: "#long-card"}], children: [{ui: :text, text: "Body"}]},
  {ui: :description_list, items: [{term: "Package", value: [{label: LONG, href: "#long-value"}], detail: [{strong: LONG}]}]},
  {ui: :message, author: "Maya Chen", role: "user", text: [{label: LONG, href: "#long-message"}]},
  {ui: :bubble, text: [{strong: LONG}]}
]
html = ->(list, prefix) { list.each_with_index.map { |node, i| BauplanUI.render(node, scope: "#{prefix}#{i}") }.join }
schemas = %w[text empty item alert card description_list message bubble].to_h { |name| [name, BauplanUI.schema(name)] }
puts JSON.generate(css: BauplanUI.asset("css"), js: BauplanUI.asset("js"), schemas: schemas,
  nested: html.([nested], "n"), others: html.(others, "o"), long: html.(long, "l"))`;

const data = JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-e', fixture], {cwd: root, encoding: 'utf8', maxBuffer: 1e8}));
const page_html = (body, theme) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Inline text</title>
<style>${data.css} body{background:var(--canvas);margin:0} main{display:grid;gap:14px;padding:14px;max-width:720px;margin:auto;grid-template-columns:minmax(0,1fr)}</style>
</head><body class="bpu" data-theme="${theme}"><main><h1 class="bpu-sr">Inline text</h1>${body}</main></body></html>`;
const INLINE_TARGETS = ['.bpu-text', '.bpu-empty-desc', '.bpu-item-desc', '.bpu-alert-desc', '.bpu-panel-head p',
  '.bpu-dl-value', '.bpu-dl-detail', '.bpu-bubble-text'];
const INLINE_LINKS = INLINE_TARGETS.map(s => `${s} a`).join(',');
const INLINE_RUNS = INLINE_TARGETS.flatMap(s => ['a', 'strong', 'em'].map(tag => `${s} ${tag}`)).join(',');

function checkSchemas() {
  const link = {label: 'Plan', href: '/plans'};
  const good = ['Plain', ['Read ', link], [{strong: 'A'}, ' ', {em: 'B'}]];
  const bad = ['', [], [['x']], [{html: 'x'}], [{strong: 'a', em: 'b'}], [{label: 'x'}],
    [{label: 'x', href: 'javascript:x'}], [{...link, target: '_blank'}], {strong: 'bare'}, [1], ['  '], [{strong: ' '}]];
  const card = v => ({ui: 'card', title: 't', description: v, children: []});
  const nodes = {
    text: v => ({ui: 'text', text: v}),
    empty: v => ({ui: 'empty', title: 't', description: v}),
    item: v => ({ui: 'item', title: 't', description: v}),
    alert: v => ({ui: 'alert', title: 't', description: v}),
    card,
    description_list: v => ({ui: 'description_list', items: [{term: 't', value: v, detail: v}]}),
    message: v => ({ui: 'message', author: 'a', text: v}),
    bubble: v => ({ui: 'bubble', text: v}),
  };
  for (const [name, build] of Object.entries(nodes)) {
    const ajv = new Ajv2020({strict: true, allErrors: true});
    const validate = ajv.compile(data.schemas[name]);
    for (const value of good) assert.ok(validate(build(value)), `${name} schema rejects ${JSON.stringify(value)}: ${ajv.errorsText(validate.errors)}`);
    for (const value of bad) assert.ok(!validate(build(value)), `${name} schema accepts ${JSON.stringify(value)}`);
  }
}

async function open(browser, body, options = {}, script = true) {
  const context = await browser.newContext({viewport: {width: 1000, height: 900}, reducedMotion: 'reduce', ...options});
  const page = await context.newPage();
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const theme = options.colorScheme || 'light';
  await page.setContent(page_html(body, theme));
  // The system preference alone does not switch BauplanUI; prove the theme applied.
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).colorScheme), theme);
  if (script) await page.addScriptTag({content: data.js});
  return {context, page, errors};
}

(async () => {
  fs.mkdirSync(shots, {recursive: true});
  const failures = [];
  // Independent checks all run, so one defect does not hide the next.
  const check = async (name, run) => {
    try { await run(); } catch (error) { failures.push(`${name}: ${error.message}`); }
  };
  await check('schema', checkSchemas);
  const browser = await chromium.launch({executablePath: process.env.CHROME || '/usr/bin/google-chrome'});
  try {
    await check('navigation', async () => {
      const {context, page, errors} = await open(browser, data.nested);
      await page.evaluate(() => {
        window.hits = []; window.opened = [];
        window.open = url => { window.opened.push(url); return null; };
        document.addEventListener('click', event => {
          const control = event.target.closest('a,button');
          if (!control) return;
          window.hits.push(control.getAttribute('href') || control.dataset.action);
          if (control.matches('a')) event.preventDefault();
        });
      });
      const hits = () => page.evaluate(() => window.hits.splice(0));
      for (const href of ['#outer-desc', '#body-link', '#linked-desc', '#driven-desc']) {
        await page.locator(`a[href="${href}"]`).click();
        assert.deepEqual(await hits(), [href], `${href} must activate only itself`);
      }
      await page.locator('#linked a.bpu-item-link').click();
      assert.deepEqual(await hits(), ['#linked']);
      await page.locator('#linked .bpu-item-desc em').click();
      assert.deepEqual(await hits(), ['#linked'], 'plain description text belongs to its item');
      await page.locator('#driven .bpu-item-desc strong').click();
      assert.deepEqual(await hits(), ['click->probe#open']);
      await page.locator('#plain .bpu-item-desc strong').click();
      assert.deepEqual(await hits(), ['#plain']);
      await page.locator('#body-text em').click();
      assert.deepEqual(await hits(), ['#outer'], 'plain card text belongs to the card');

      await page.locator('a[href="#linked-desc"]').click({modifiers: ['Control']});
      assert.deepEqual(await page.evaluate(() => window.opened), [], 'the surface handler must leave modified link clicks alone');
      assert.deepEqual(await hits(), ['#linked-desc']);

      await page.evaluate(() => document.activeElement.blur());
      await page.mouse.click(1, 1);
      const order = [];
      for (let i = 0; i < 8; i++) {
        await page.keyboard.press('Tab');
        order.push(await page.evaluate(() => document.activeElement.getAttribute('href') || document.activeElement.dataset.action));
      }
      assert.deepEqual(order, ['#outer', '#outer-desc', '#body-link', '#linked', '#linked-desc', 'click->probe#open', '#driven-desc', '#plain']);

      await hits();
      const link = page.locator('a[href="#linked-desc"]');
      await link.focus();
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      const ring = await link.evaluate(el => [el.matches(':focus-visible'), getComputedStyle(el).outlineStyle]);
      assert.equal(ring[0], true);
      assert.notEqual(ring[1], 'none', 'inline links need a visible focus ring');
      await page.keyboard.press('Enter');
      assert.deepEqual(await hits(), ['#linked-desc']);
      assert.deepEqual(errors, []);
      await context.close();
    });

    await check('no script', async () => {
      const {context, page} = await open(browser, data.nested, {javaScriptEnabled: false}, false);
      await page.locator('a[href="#linked-desc"]').click();
      assert.equal(new URL(page.url()).hash, '#linked-desc');
      await context.close();
    });

    for (const scheme of ['light', 'dark']) {
      await check(`${scheme} accessibility`, async () => {
        const {context, page} = await open(browser, data.nested + data.others, {colorScheme: scheme});
        const plain = await page.locator(INLINE_LINKS).evaluateAll(links => links
          .filter(a => !getComputedStyle(a).textDecorationLine.includes('underline')).map(a => a.getAttribute('href')));
        assert.deepEqual(plain, [], 'inline links must not rely on colour alone');
        await page.addScriptTag({path: require.resolve('axe-core/axe.min.js')});
        const violations = await page.evaluate(async () => (await axe.run(document, {runOnly: {type: 'rule',
          values: ['color-contrast', 'link-in-text-block', 'nested-interactive', 'link-name']}})).violations
          .map(v => [v.id, v.nodes.map(n => n.target.join(' ')).slice(0, 8), v.nodes[0].failureSummary]));
        assert.deepEqual(violations, []);
        await page.screenshot({path: path.join(shots, `desktop-${scheme}.png`), fullPage: true});
        await context.close();
      });
    }

    for (const [width, scheme] of [[390, 'dark'], [320, 'light'], [320, 'dark'], [1000, 'light']]) {
      await check(`long labels ${width}px ${scheme}`, async () => {
        const phone = width < 700;
        const {context, page} = await open(browser, data.long,
          {viewport: {width, height: 844}, colorScheme: scheme, hasTouch: phone, isMobile: phone});
        await page.screenshot({path: path.join(shots, `long-${width}-${scheme}.png`), fullPage: true});
        const spill = await page.evaluate(targets => {
          const out = [];
          const view = document.documentElement.clientWidth;
          if (document.documentElement.scrollWidth > view) out.push(`page scrolls: ${document.documentElement.scrollWidth}`);
          const runs = document.querySelectorAll(targets);
          if (runs.length < 10) out.push(`expected inline runs, found ${runs.length}`);
          for (const run of runs) {
            const box = run.closest('.bpu-item, .bpu-alert, .bpu-empty, .bpu-panel, .bpu-bubble, .bpu-dl-item, .bpu-text');
            const limit = box.getBoundingClientRect();
            for (const rect of run.getClientRects()) {
              if (rect.left < limit.left - 1 || rect.right > limit.right + 1 || rect.right > view + 1) {
                out.push(`${box.className}: ${run.tagName} spans ${Math.round(rect.left)}-${Math.round(rect.right)} of ${Math.round(limit.left)}-${Math.round(limit.right)}`);
                break;
              }
            }
          }
          return out;
        }, INLINE_RUNS);
        assert.deepEqual(spill, []);
        await context.close();
      });
    }

    await check('mobile dark capture', async () => {
      const {context, page} = await open(browser, data.nested + data.others,
        {viewport: {width: 390, height: 844}, colorScheme: 'dark', hasTouch: true, isMobile: true});
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
      await page.screenshot({path: path.join(shots, 'mobile-dark.png'), fullPage: true});
      await page.locator('a[href="#linked-desc"]').focus();
      await page.locator('#outer').screenshot({path: path.join(shots, 'mobile-dark-focus.png')});
      await context.close();
    });
  } finally {
    await browser.close();
  }
  if (failures.length) {
    console.error(`FAIL: ${failures.length} inline text check(s)\n- ${failures.join('\n- ')}`);
    process.exit(1);
  }
  console.log('PASS: inline text schema, isolated nested navigation, keyboard, no-JS, light/dark contrast and long labels; screenshots in build/inline-text/');
})();
