// node test/modules/i18n_data.cjs [screenshot-directory]. English, French and Polish controls share one page.
const {chromium} = require('playwright-core');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const path = require('node:path');

const fixture = JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-e', String.raw`
  require "i18n"
  require_relative "lib/bauplan_ui"
  I18n.available_locales = [:en, :fr, :pl]
  I18n.backend.store_translations(:fr, date: {
    month_names: [nil, *%w[janvier février mars avril mai juin juillet août septembre octobre novembre décembre]],
    abbr_month_names: [nil, *%w[janv. févr. mars avr. mai juin juil. août sept. oct. nov. déc.]],
    day_names: %w[dimanche lundi mardi mercredi jeudi vendredi samedi], abbr_day_names: %w[dim lun mar mer jeu ven sam]},
    bauplan_ui: {calendar: {day: "%{weekday} %{day} %{month} %{year}", previous_month: "Mois précédent", next_month: "Mois suivant",
      month: "Mois", year: "Année", clear: "Effacer", nothing_scheduled: "Rien de prévu", select_date: "Choisissez une date",
      unavailable: "Date indisponible.", end_before_start: "La fin précède le début."}})
  I18n.backend.store_translations(:pl, date: {
    month_names: [nil, *%w[stycznia lutego marca kwietnia maja czerwca lipca sierpnia września października listopada grudnia]],
    day_names: %w[niedziela poniedziałek wtorek środa czwartek piątek sobota], abbr_day_names: %w[nie pon wto śro czw pią sob]},
    bauplan_ui: {
      calendar: {day: "%{weekday}, %{day} %{month} %{year}",
        title_month_names: [nil, *%w[styczeń luty marzec kwiecień maj czerwiec lipiec sierpień wrzesień październik listopad grudzień]]},
      data_table: {reset: "Wyczyść", next_page: "Następna strona", status: "%{from}–%{to} z %{total}",
        status_filtered: "%{from}–%{to} z %{total} (razem %{all})", pages: "Strona %{page} z %{pages}",
        selected: {one: "%{count} wiersz", few: "%{count} wiersze", many: "%{count} wierszy", other: "%{count} wiersza"}}})
  events = [{date: "2027-07-14", label: "%{day} revue"}]
  cal = {ui: :calendar, label: "Visit", month: "2027-07-01", dropdowns: true, clearable: true, events: events}
  picker = {ui: :date_picker, label: "Stay", mode: :range, month: "2027-07-01", disabled_dates: ["2027-07-20"]}
  table = {ui: :data_table, label: "Plans", page_size: 5, select_name: "ids[]", row_key: "name", bulk_actions: [{ui: :button, label: "Archive"}],
    columns: [{key: "name", label: "Name"}, {key: "due", label: "Due", type: :date}],
    rows: (1..7).map { |i| [{value: "Plan #{i}"}, {value: "2027-07-0#{i}"}] }}
  html = {en: [cal, picker, table], fr: [cal, picker], pl: [cal, table]}.map do |locale, nodes|
    body = I18n.with_locale(locale) { nodes.each_with_index.map { |n, i| BauplanUI.render(n, scope: "#{locale}#{i}") }.join }
    %(<section lang="#{locale}" id="#{locale}">#{body}</section>)
  end.join
  puts JSON.generate(html: html, css: BauplanUI.asset("css"), js: BauplanUI.asset("js"))
`], {cwd: path.resolve(__dirname, '../..'), encoding: 'utf8', maxBuffer: 1e8}));

(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROME || '/usr/bin/google-chrome'});
  try {
    // The browser's own language must not leak into controls rendered in another.
    const page = await browser.newPage({viewport: {width: 1000, height: 900}, reducedMotion: 'reduce', locale: 'de-DE', timezoneId: 'America/Los_Angeles'});
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.setDefaultTimeout(4000);
    await page.setContent(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>Data</title><style>${fixture.css}
      body{margin:0}main{display:grid;gap:24px;padding:16px;grid-template-columns:minmax(0,1fr)}section{display:grid;gap:16px;min-width:0}</style><body class="bpu"><main>${fixture.html}</main>`);

    // Enhancing repaints every day and heading; served and repainted text must agree.
    const served = () => page.$$eval('[data-bpu-cal]', list => list.map(cal => [cal.dataset.bpuCal, cal.querySelector('[data-bpu-title]').textContent,
      cal.querySelector('table').getAttribute('aria-label'), ...[...cal.querySelectorAll('[data-bpu-day]')].map(b => `${b.dataset.bpuDay} ${b.getAttribute('aria-label')}`)]));
    const before = await served();
    await page.addScriptTag({content: fixture.js});
    assert.deepEqual(await served(), before);

    const cal = lang => page.locator(`#${lang} .bpu-calendar`);
    const title = lang => cal(lang).locator('[data-bpu-title]').textContent();
    const day = (lang, date) => cal(lang).locator(`[data-bpu-day="${date}"]`);
    for (const lang of ['en', 'fr', 'pl']) await cal(lang).locator('[data-bpu-step="1"]').click();
    assert.deepEqual([await title('en'), await title('fr'), await title('pl')], ['August 2027', 'août 2027', 'sierpień 2027']);
    assert.equal(await day('en', '2027-08-01').getAttribute('aria-label'), 'Sunday, August 1, 2027');
    assert.equal(await day('fr', '2027-08-01').getAttribute('aria-label'), 'dimanche 1 août 2027');
    assert.equal(await day('pl', '2027-08-01').getAttribute('aria-label'), 'niedziela, 1 sierpnia 2027');
    await cal('fr').getByLabel('Mois', {exact: true}).selectOption('2');
    assert.equal(await cal('fr').locator('table').getAttribute('aria-label'), 'février 2027');
    await cal('fr').getByLabel('Mois', {exact: true}).selectOption('7');
    assert.equal(await day('fr', '2027-07-14').getAttribute('aria-label'), 'mercredi 14 juillet 2027, %{day} revue');

    // Agenda, with machine-readable values untouched
    const agenda = cal('fr').locator('[data-bpu-agenda]');
    await day('fr', '2027-07-15').click();
    assert.equal(await agenda.textContent(), 'Rien de prévu');
    assert.equal(await cal('fr').locator('[data-bpu-date=start]').inputValue(), '2027-07-15');
    await cal('fr').getByRole('button', {name: 'Effacer'}).click();
    assert.equal(await agenda.textContent(), 'Choisissez une date');

    // Typed dates use the picker's own language
    const invalid = (lang, from, to) => page.locator(`#${lang} .bpu-picker`).evaluate((el, dates) => {
      const list = [...el.querySelectorAll('input[type=date]')];
      list.forEach((input, i) => { input.value = dates[i]; });
      document.dispatchEvent(new Event('turbo:morph'));
      return list.map(input => input.validationMessage);
    }, [from, to]);
    assert.deepEqual(await invalid('fr', '2027-07-20', '2027-07-22'), ['Date indisponible.', '']);
    assert.deepEqual(await invalid('fr', '2027-07-23', '2027-07-22'), ['', 'La fin précède le début.']);
    assert.deepEqual(await invalid('en', '2027-07-20', '2027-07-19'), ['This date is unavailable. Choose another date.', 'The end date must be on or after the start date.']);

    // Paging and plural selection counts
    const text = (lang, part) => page.locator(`#${lang} [data-bpu-${part}]`).textContent();
    assert.deepEqual([await text('pl', 'status'), await text('pl', 'pages')], ['1–5 z 7', 'Strona 1 z 2']);
    assert.deepEqual([await text('en', 'status'), await text('en', 'pages')], ['1–5 of 7', 'Page 1 of 2']);
    const pick = n => page.locator('#pl [data-bpu-pick]').nth(n).check({force: true});
    await pick(0); assert.equal(await text('pl', 'selected'), '1 wiersz');
    await pick(1); assert.equal(await text('pl', 'selected'), '2 wiersze');
    for (const n of [2, 3, 4]) await pick(n);
    assert.equal(await text('pl', 'selected'), '5 wierszy');
    await page.locator('#pl [data-bpu-search]').fill('07-07');
    assert.equal(await text('pl', 'status'), '1–1 z 1 (razem 7)');
    await page.locator('#pl [data-bpu-reset]').click();

    // A morph that changes the served language is picked up without a reload.
    await page.evaluate(() => {
      const [from, to] = ['fr', 'en'].map(id => document.querySelector(`#${id} .bpu-calendar [data-bpu-cal]`));
      ['data-bpu-i18n', 'data-bpu-names'].forEach(name => to.setAttribute(name, from.getAttribute(name)));
      document.dispatchEvent(new Event('turbo:morph'));
    });
    assert.equal(await title('en'), 'août 2027');
    // Markup cached before it carried templates still works, in English.
    await page.evaluate(() => {
      const root = document.querySelector('#en .bpu-calendar [data-bpu-cal]');
      ['data-bpu-i18n', 'data-bpu-names'].forEach(name => root.removeAttribute(name));
      document.dispatchEvent(new Event('turbo:morph'));
    });
    assert.equal(await title('en'), 'August 2027');

    for (const [theme, width] of [['light', 1000], ['dark', 320]]) {
      await page.evaluate(v => { document.body.dataset.theme = v; }, theme);
      await page.setViewportSize({width, height: 900});
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `overflow at ${width}`);
      if (process.argv[2]) await page.screenshot({path: `${process.argv[2]}/i18n-data-${theme}-${width}.png`, fullPage: true});
    }
    assert.deepEqual(errors, []);
    console.log('PASS: localized tables, calendars, pickers, plurals, morphs and cached markup');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
