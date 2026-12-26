// node test/modules/i18n_navigation.cjs   (SHOTS=1 keeps screenshots under build/i18n-navigation)
const {chromium} = require('playwright-core');
const {execFileSync} = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const root = path.join(__dirname, '../..'), read = file => fs.readFileSync(path.join(root, file), 'utf8');

// Long German and French words, to catch layouts that only fit the English ones.
const rendered = JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-e', `
  require "json"
  require "i18n"
  require "./lib/bauplan_ui"
  I18n.available_locales = %i[en de fr]
  I18n.backend.store_translations(:de, bauplan_ui: {
    accordion: {unavailable: "Nicht verfügbar"},
    pagination: {label: "Seiten", previous: "Vorherige Seite", next: "Nächste Seite", skipped: "Übersprungene Seiten", page: "Seite %{page}", position: "Seite %{page} von insgesamt %{total}"},
    carousel: {roledescription: "Karussell", slide: "Folie", previous: "Vorige Folie", next: "Nächste Folie", slides: "Folien: %{label}",
      position: "Raum %{index} von insgesamt %{total}", range: "Räume %{from}–%{to} von insgesamt %{total}", named_slide: "%{label}, %{index} von %{total}"}})
  I18n.backend.store_translations(:fr, bauplan_ui: {carousel: {position: "%{index} sur %{total}", range: "%{from} à %{to} sur %{total}"}})
  room = ->(i) { {label: "Room #{i}", children: [{ui: :card, title: "Room #{i}", children: [{ui: :text, text: "Daylight study"}]}]} }
  nodes = {
    carousel: {ui: :carousel, label: "Gallery rooms and courtyards", show: "3", slides: (1..5).map(&room)},
    pages: {ui: :pagination, mode: "pages", page: 6, pages: 24, href: "/sheets?page={page}"},
    crumbs: {ui: :breadcrumb, max: 2, items: (1..5).map { |i| {label: "Level #{i}", href: "/#{i}"} }},
    accordion: {ui: :accordion, items: [{title: "Archive", disabled: true, children: [{ui: :text, text: "Closed"}]}]}
  }
  puts JSON.generate(%i[en de fr].to_h { |locale|
    [locale, I18n.with_locale(locale) { nodes.to_h { |name, node| [name, BauplanUI.render(node, scope: "#{locale}-#{name}")] } }]
  })
`], {cwd: root, encoding: 'utf8', maxBuffer: 1e8}));
const css = ['assets/bauplan-ui.css', 'assets/patterns.css', ...fs.readdirSync(path.join(root, 'assets/modules')).filter(f => f.endsWith('.css')).sort().map(f => `assets/modules/${f}`)].map(read).join('\n');
const js = ['assets/bauplan-ui.js', 'assets/modules/actions.js', 'assets/modules/navigation.js'].map(read).join('\n;');
const host = (locale, name) => `<div lang="${locale}" data-demo="${locale}-${name}">${rendered[locale][name]}</div>`;
const page = locales => `<!doctype html><html lang="en"><meta charset="utf-8"><title>Navigation translations</title><meta name="viewport" content="width=device-width"><style>${css} body{margin:0;background:var(--canvas)} main{padding:20px;display:grid;grid-template-columns:minmax(0,1fr);gap:28px;max-width:1040px;margin:auto}</style>
<body class="bpu"><main>${locales.flatMap(locale => Object.keys(rendered[locale]).map(name => host(locale, name))).join('')}</main></body></html>`;
const SHOTS = process.env.SHOTS === '1' ? path.join(root, 'build/i18n-navigation') : null;

(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROME || '/usr/bin/google-chrome'});
  try {
    const context = await browser.newContext({reducedMotion: 'reduce', viewport: {width: 1100, height: 900}});
    const p = await context.newPage(), errors = [];
    p.setDefaultTimeout(4000);
    p.on('pageerror', e => errors.push(e.message));
    await p.setContent(page(['en', 'de', 'fr']));
    await p.addScriptTag({content: js});
    const count = locale => p.locator(`[data-demo="${locale}-carousel"] [role=status]`);
    const reads = async (locale, text) => {
      await p.waitForFunction(([l, t]) => document.querySelector(`[data-demo="${l}-carousel"] [role=status]`).textContent === t, [locale, text])
        .catch(async () => assert.equal(await count(locale).textContent(), text));
    };

    // Each carousel reads its own root, so three languages coexist on one page.
    await reads('en', '1–3 of 5');
    await reads('de', 'Räume 1–3 von insgesamt 5');
    await reads('fr', '1 à 3 sur 5');
    await p.getByRole('button', {name: 'Nächste Folie'}).click();
    await reads('de', 'Räume 2–4 von insgesamt 5');
    assert.equal(await count('en').textContent(), '1–3 of 5');

    // A cached fragment from before translation support has no templates.
    await p.locator('[data-demo="en-carousel"] .bpu-carousel').evaluate(el => el.removeAttribute('data-bpu-i18n'));

    // One visible slide uses the single position template.
    await p.setViewportSize({width: 320, height: 800});
    for (const locale of ['en', 'de', 'fr']) await p.locator(`[data-demo="${locale}-carousel"] .bpu-carousel-track`).evaluate(e => e.scrollLeft = 0);
    await reads('en', '1 of 5');
    await reads('de', 'Raum 1 von insgesamt 5');
    await reads('fr', '1 sur 5');

    // A morph that swaps the server's locale updates the next browser message.
    await p.evaluate(() => {
      const from = document.querySelector('[data-demo="fr-carousel"] .bpu-carousel');
      document.querySelector('[data-demo="de-carousel"] .bpu-carousel').dataset.bpuI18n = from.dataset.bpuI18n;
      document.dispatchEvent(new Event('turbo:morph'));
    });
    await reads('de', '1 sur 5');
    await p.setContent(page(['en', 'de']));
    await p.addScriptTag({content: js});

    for (const theme of ['light', 'dark']) {
      await p.evaluate(t => document.body.dataset.theme = t, theme);
      for (const width of [320, 375, 380, 560, 768, 1100]) {
        await p.setViewportSize({width, height: 900});
        await reads('de', width < 500 ? 'Raum 1 von insgesamt 5' : await count('de').textContent());
        const faults = await p.evaluate(() => {
          const out = [];
          const wide = document.documentElement.scrollWidth - innerWidth;
          if (wide > 0) out.push(`page overflows ${wide}px`);
          for (const host of document.querySelectorAll('[data-demo$=-carousel],[data-demo$=-pages]')) {
            const edge = host.getBoundingClientRect();
            const seen = [...host.querySelectorAll('.bpu-carousel-head > *,.bpu-pages-row .bpu-page,.bpu-pages-compact')].filter(e => e.offsetWidth);
            for (const e of seen) {
              const r = e.getBoundingClientRect();
              if (r.left < edge.left - 1 || r.right > edge.right + 1) out.push(`${host.dataset.demo}: ${e.className} leaves its component`);
              if (e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 1) out.push(`${host.dataset.demo}: ${e.className} clips "${e.textContent}"`);
            }
            // Translated counts and words wrap; they must not squeeze their neighbours into letter stacks.
            const title = host.querySelector('.bpu-carousel-head strong'), position = host.querySelector('.bpu-pages-compact');
            if (title && title.offsetWidth < 80) out.push(`${host.dataset.demo}: title squeezed to ${title.offsetWidth}px`);
            if (position && position.offsetHeight > 65) out.push(`${host.dataset.demo}: page position stacks ${position.offsetHeight}px high`);
            const boxes = seen.map(e => e.getBoundingClientRect());
            if (boxes.some((a, i) => boxes.some((b, j) => j > i && a.left < b.right - .5 && b.left < a.right - .5 && a.top < b.bottom - .5 && b.top < a.bottom - .5))) out.push(`${host.dataset.demo}: controls overlap`);
          }
          return out;
        });
        assert.deepEqual(faults, [], `${theme} at ${width}`);
        if (SHOTS && [320, 1100].includes(width)) {
          fs.mkdirSync(SHOTS, {recursive: true});
          await p.screenshot({path: `${SHOTS}/${theme}-${width}.png`, fullPage: true});
        }
      }
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
  console.log('Navigation translations: per-root messages, morph and long labels pass');
})().catch(error => { console.error(error); process.exit(1); });
