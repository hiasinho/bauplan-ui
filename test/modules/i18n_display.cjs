const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');

function fixture() {
  const ruby = `
    require "i18n"
    require_relative "lib/bauplan_ui"
    I18n.available_locales = [:en, :de]
    I18n.backend.store_translations(:de, bauplan_ui: {
      code_block: {copy: "Kopieren", copied: "Kopiert", copied_live: "In Zwischenablage kopiert"},
      message_scroller: {latest: "Neueste", jump_latest: "Zur letzten Nachricht"},
      questionnaire: {next: "Weiter", step: "Schritt %{step} von %{total}",
        answered: {one: "Von %{total}: %{count} Antwort", other: "Von %{total}: %{count} Antworten"}}
    })
    questions = ["Raum", "Etage"].map { |q| {id: q, prompt: q, options: {a: "A", b: "B"}} }
    survey = {ui: :questionnaire, title: "Auswahl", questions: questions}
    tree = {ui: :stack, children: [
      {ui: :item, title: "Plan", action: "plan#open", description: [{strong: "A"}, " ", {label: "Details", href: "#details"}]},
      {ui: :code_block, code: "1 + 1"},
      survey.merge(mode: "stepped"), survey.merge(name: "list"),
      {ui: :message_scroller, label: "Chat", height: "sm", unread_count: 2,
        children: Array.new(12) { {ui: :message, author: "Ana", text: "Plan A"} }}
    ]}
    html = I18n.with_locale(:de) { BauplanUI.render(tree) }
    puts JSON.generate(html: html, css: BauplanUI.asset("css"), js: BauplanUI.asset("js"))
  `;
  return JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-e', ruby], {
    cwd: path.resolve(__dirname, '../..'), maxBuffer: 8 * 1024 * 1024
  }));
}

(async () => {
  const { html, css, js } = fixture();
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
  try {
    const page = await browser.newPage({ reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.setDefaultTimeout(4000);
    await page.setContent(`<!doctype html><style>${css}</style><body class="bpu">${html}</body>`);
    await page.addScriptTag({ content: js });
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => {} } });
      window.primaryClicks = 0;
      document.querySelector('.bpu-item-link').addEventListener('click', () => window.primaryClicks++);
    });

    await page.locator('.bpu-item-desc strong').click();
    assert.equal(await page.evaluate(() => window.primaryClicks), 1);
    await page.getByRole('link', { name: 'Details' }).click();
    assert.equal(await page.evaluate(() => window.primaryClicks), 1);
    assert.equal(await page.evaluate(() => location.hash), '#details');

    const copy = page.locator('[data-bpu-copy]');
    assert.equal(await copy.textContent(), 'Kopieren');
    await copy.click();
    assert.equal(await copy.textContent(), 'Kopiert');
    const live = page.locator('[data-bpu-copy-live]');
    assert.equal(await live.textContent(), 'In Zwischenablage kopiert');
    await page.evaluate(() => document.dispatchEvent(new Event('turbo:before-cache')));
    assert.equal(await copy.textContent(), 'Kopieren');
    assert.equal(await live.textContent(), '');

    const status = page.locator('[data-bpu-q-status]');
    assert.equal(await status.first().textContent(), 'Schritt 1 von 2');
    await page.getByRole('button', { name: 'Weiter' }).click();
    assert.equal(await status.first().textContent(), 'Schritt 2 von 2');
    const list = page.locator('[data-bpu-mode="list"]');
    assert.equal(await status.last().textContent(), 'Von 2: 0 Antworten');
    await list.locator('label').first().click();
    assert.equal(await status.last().textContent(), 'Von 2: 1 Antwort');
    await list.locator('label').last().click();
    assert.equal(await status.last().textContent(), 'Von 2: 2 Antworten');

    const jump = page.locator('[data-bpu-scroller-jump]');
    await jump.click();
    await page.keyboard.press('Home');
    await jump.waitFor({ state: 'visible' });
    assert.equal(await jump.textContent(), 'Neueste');
    assert.equal(await jump.getAttribute('aria-label'), 'Zur letzten Nachricht');
    // Older cached fragments must still have readable labels after interaction.
    await page.evaluate(() => document.querySelectorAll('[data-bpu-i18n]').forEach(el => el.removeAttribute('data-bpu-i18n')));
    await copy.click();
    assert.equal(await copy.textContent(), 'Copied');
    assert.equal(await live.textContent(), 'Copied to clipboard');
    await page.evaluate(() => document.dispatchEvent(new Event('turbo:before-cache')));
    assert.equal(await copy.textContent(), 'Copy');
    assert.deepEqual(errors, []);
    console.log('PASS: localized display controls, inline item action and link');
  } finally {
    await browser.close();
  }
})().catch(err => { console.error(err); process.exit(1); });
