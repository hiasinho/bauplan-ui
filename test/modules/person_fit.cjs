// ENGINE=chromium|firefox|webkit SHOTS=1 node test/modules/person_fit.cjs
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const {chromium, firefox, webkit} = require('playwright-core');

const engine = process.env.ENGINE || 'chromium';
const root = path.resolve(__dirname, '../..');
const shotsDir = process.env.SHOTS_DIR || path.join(root, 'build/28-person-fit/shots', engine);

const fixture = JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-Ilib', '-rbauplan_ui', '-e', `
  require 'json'
  cat = BauplanUI.catalog
  long_name = 'Alexandria Bartholomew-Konstantinopoulos'
  long_email = 'alexandria.bartholomew-konstantinopoulos+studio-review@architecture-partners.example.org'
  unbroken = 'Donaudampfschifffahrtsgesellschaftskapitaen'
  unbroken_email = 'verylongunbrokenlocalpartwithoutspacesorhyphens@sub.architecture-workshop.example.org'
  role = ->(id, label, val = 'editor') { {ui: :select, id: id, label: label, hidden_label: true, value: val, options: {'owner' => 'Owner', 'editor' => 'Can edit', 'viewer' => 'Can view'}} }

  main_tree = {ui: :stack, gap: :lg, children: [
    {ui: :card, id: 'card-team', title: 'Project access', children: [{ui: :stack, gap: :lg, dividers: true, children: [
      {ui: :person, id: 'p-ordinary', label: 'Maya Chen', detail: 'maya@studio.example', actions: [role.('sel-maya', 'Role for Maya Chen')]},
      {ui: :person, id: 'p-long-select', label: long_name, detail: long_email, tone: :accent, actions: [role.('sel-alex', 'Role for Alexandria', 'owner')]},
      {ui: :person, id: 'p-unbroken-btn', label: unbroken, detail: unbroken_email, tone: :positive,
       actions: [{ui: :button, id: 'btn-manage', label: 'Manage permissions', size: :sm, variant: :outline}]},
      {ui: :person, id: 'p-multi', label: long_name, detail: unbroken_email,
       actions: [role.('sel-multi', 'Role for multi'), {ui: :button, id: 'btn-remove', label: 'Remove', size: :sm, variant: :danger}]},
      {ui: :person, id: 'p-surface', label: 'Elena Papadopoulos-Vandenberg', detail: 'elena.papadopoulos-vandenberg@workshop-consortium.example.org',
       href: '#profile-elena', actions: [{ui: :dropdown_menu, id: 'menu-elena',
         trigger: {ui: :button, id: 'btn-menu-elena', label: 'Actions for Elena', icon: 'ellipsis', icon_only: true, size: :sm, variant: :ghost},
         items: [{label: 'View profile', href: '#elena'}, {label: 'Resend invite', action: 'team#resend'}]}]}
    ]}]},
    {ui: :table, id: 'tbl-adaptive', label: 'Review assignments', presentation: :adaptive,
     headers: [{label: 'Member', priority: :primary}, {label: 'Reviewer', priority: :secondary}, {label: 'Status', priority: :detail}, {label: 'Owner', align: :end}],
     rows: [
       [{ui: :person, label: 'Maya Chen', detail: 'maya@studio.example'},
        {ui: :person, label: 'Leo Kim', detail: 'leo@studio.example', actions: [{ui: :button, label: 'Notify', size: :sm, variant: :outline}]},
        {ui: :badge, label: 'Ready', tone: :positive, dot: true},
        {ui: :person, label: 'June Park', detail: 'Lead'}],
       [{ui: :person, label: long_name, detail: long_email, tone: :accent},
        {ui: :person, label: unbroken, detail: unbroken_email, tone: :warning, actions: [role.('sel-tbl', 'Reviewer role')]},
        {ui: :badge, label: 'Needs review', tone: :warning, dot: true},
        {ui: :person, label: 'Constantinople-Architekturgemeinschaft', detail: 'long.owner.address@partners.example.org'}]
     ]},
    {ui: :data_table, id: 'dt-adaptive', label: 'Studio directory', presentation: :adaptive, select_name: 'members[]', row_key: 'id', column_menu: true,
     columns: [{key: 'id', label: 'Member', priority: :primary}, {key: 'sponsor', label: 'Sponsor', priority: :secondary}, {key: 'role', label: 'Access', priority: :detail}],
     rows: [
       {label: 'Open Maya Chen', href: '#maya', cells: [
         {value: 'Maya Chen', content: {ui: :person, label: 'Maya Chen', detail: 'maya@studio.example'}},
         {value: 'Leo Kim', content: {ui: :person, label: 'Leo Kim', detail: 'Model maker'}}, {value: 'Editor'}]},
       {label: "Open #{long_name}", href: '#alex', cells: [
         {value: long_name, content: {ui: :person, label: long_name, detail: long_email, tone: :accent}},
         {value: unbroken, content: {ui: :person, label: unbroken, detail: unbroken_email, actions: [{ui: :button, label: 'Reassign', size: :sm, variant: :outline}]}},
         {value: 'Owner'}]}
     ]},
    {ui: :card, id: 'card-catalog', title: 'Catalog checks', children: [
      cat['split']['example'],
      {ui: :split, children: [{ui: :person, label: long_name, detail: long_email, tone: :accent}, {ui: :badge, label: 'Invited', tone: :warning, dot: true}]},
      cat['person']['example'], cat['person']['variants']['Role'].merge('id' => 'cat-role'),
      cat['hover_card']['example'].merge('id' => 'cat-hover'), cat['sheet']['example'].merge('id' => 'cat-sheet')
    ]},
    cat['table']['example'].merge('id' => 'tbl-scroll'),
    {ui: :index, id: 'idx-people', title: 'Directory index', headers: ['Member', 'Studio', 'Action'], rows: [
      [{ui: :person, label: 'Maya Chen', detail: 'maya@studio.example'}, {ui: :text, text: 'West studio'}, {ui: :button, label: 'Open', size: :sm}],
      [{ui: :person, label: long_name, detail: long_email}, {ui: :text, text: 'North wing'}, {ui: :button, label: 'Open', size: :sm}]
    ]}
  ]}

  embedded_shell = {ui: :app_shell, id: 'emb-shell', mode: :embedded, label: 'Studio nav', brand: {title: 'West studio'},
    groups: [{links: [{label: 'Projects', href: '#p', icon: 'folder', primary: true, current: true}, {label: 'Team', href: '#t', icon: 'users', primary: true}]}],
    footer: [{ui: :person, label: long_name, detail: long_email}],
    main: [{ui: :stack, gap: :md, children: [
      {ui: :card, title: 'Embedded pane', children: [
        {ui: :person, label: long_name, detail: long_email, actions: [{ui: :button, label: 'Manage', size: :sm, variant: :outline}]},
        {ui: :person, label: 'Maya Chen', detail: 'maya@studio.example', actions: [role.('sel-emb', 'Role')]}
      ]},
      {ui: :table, id: 'tbl-emb', label: 'Embedded adaptive', presentation: :adaptive,
       headers: [{label: 'Assignee', priority: :primary}, {label: 'Status'}],
       rows: [[{ui: :person, label: unbroken, detail: unbroken_email, actions: [{ui: :button, label: 'Ping', size: :sm}]}, {ui: :badge, label: 'Pending', tone: :warning}]]}
    ]}]}

  rtl_tree = {ui: :stack, gap: :md, children: [
    {ui: :card, id: 'card-rtl', title: 'فريق المشروع', children: [{ui: :stack, gap: :md, dividers: true, children: [
      {ui: :person, label: 'مايا تشن المهندسة المعمارية الرئيسية للاستوديو', detail: 'maya.architect.lead+arabic-studio@architecture-partners.example.org', actions: [role.('sel-rtl', 'الدور')]},
      {ui: :person, label: 'عبدالرحمن الدوسري', detail: 'abdulrahman@studio.example', actions: [{ui: :button, label: 'إدارة الصلاحيات', size: :sm, variant: :outline}]}
    ]}]},
    {ui: :table, id: 'tbl-rtl', label: 'المراجعون', presentation: :adaptive, headers: [{label: 'العضو', priority: :primary}, {label: 'الحالة', align: :end}],
     rows: [[{ui: :person, label: 'مايا تشن المهندسة المعمارية الرئيسية', detail: unbroken_email, actions: [{ui: :button, label: 'إشعار', size: :sm}]}, {ui: :badge, label: 'جاهز', tone: :positive}]]}
  ]}

  [main_tree, embedded_shell, rtl_tree].each { |t| d = BauplanUI.diagnose(t); raise d.inspect unless d.empty? }
  strip = ->(html) { html.gsub(%r{<img[^>]*src="/people/[^"]*"[^>]*>}, '') }
  puts JSON.generate(main: strip.(BauplanUI.render(main_tree, scope: 'main')), embedded: strip.(BauplanUI.render(embedded_shell, scope: 'emb')),
    rtl: strip.(BauplanUI.render(rtl_tree, scope: 'rtl')), css: BauplanUI.asset('css'), js: BauplanUI.asset('js'))
`], {cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024}));

async function openPage(browser, body, {width, height = 900, phone = false, theme = 'light', dir = 'ltr', extraStyle = ''}) {
  const ctx = await browser.newContext({viewport: {width, height}, hasTouch: phone, isMobile: phone && engine !== 'firefox', reducedMotion: 'reduce'});
  const page = await ctx.newPage();
  page.setDefaultTimeout(5000);
  page.errors = [];
  page.on('pageerror', e => page.errors.push(e.message));
  await page.setContent(`<!doctype html><html lang="${dir === 'rtl' ? 'ar' : 'en'}" dir="${dir}"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
    <title>Person fit</title><style>${fixture.css}\nbody{margin:0;padding:16px;background:var(--canvas)}${extraStyle}</style>
    <body class="bpu" data-theme="${theme}" dir="${dir}"><main>${body}</main></body></html>`);
  await page.addScriptTag({content: fixture.js});
  return page;
}

async function shot(page, name) {
  if (!process.env.SHOTS) return;
  fs.mkdirSync(shotsDir, {recursive: true});
  await page.screenshot({path: path.join(shotsDir, `${name}.png`), animations: 'disabled', fullPage: true});
}

async function audit(page, label, rtl = false) {
  const {count, issues} = await page.evaluate(rtl => {
    const out = [];
    const hit = (a, b) => a.width > 0 && a.height > 0 && b.width > 0 && b.height > 0 &&
      a.left < b.right - 1.5 && a.right > b.left + 1.5 && a.top < b.bottom - 1.5 && a.bottom > b.top + 1.5;
    if (document.documentElement.scrollWidth > innerWidth + 1) out.push(`page overflow ${document.documentElement.scrollWidth} > ${innerWidth}`);
    for (const sc of document.querySelectorAll('.bpu-table[data-bpu-presentation=adaptive] > .bpu-scroll')) {
      if (sc.offsetParent && sc.scrollWidth > sc.clientWidth + 1) out.push(`${sc.parentElement.id} overflow ${sc.scrollWidth} > ${sc.clientWidth}`);
    }
    const list = [...document.querySelectorAll('.bpu-person')].filter(el => el.offsetParent !== null);
    list.forEach((p, i) => {
      const id = p.id || `person#${i}`, pr = p.getBoundingClientRect(), par = p.parentElement.getBoundingClientRect();
      if (pr.left < par.left - 2 || pr.right > par.right + 2) out.push(`${id}: overflows parent`);
      const av = p.querySelector(':scope > .bpu-avatar'), tx = p.querySelector(':scope > .bpu-avatar + div');
      const ar = av.getBoundingClientRect(), tr = tx.getBoundingClientRect();
      if (ar.bottom <= tr.top + 1 || hit(ar, tr)) out.push(`${id}: avatar/text misalignment`);
      if (rtl ? ar.left < tr.right - 2 : tr.left < ar.right - 2) out.push(`${id}: direction order broken`);
      const wrapped = [...tx.children].some(n => n.getBoundingClientRect().height > parseFloat(getComputedStyle(n).lineHeight) * 1.4);
      const floor = Math.min(pr.width - ar.width - 14, 108);
      if (wrapped && tr.width < floor - 2) out.push(`${id}: squeezed text ${Math.round(tr.width)} < ${Math.round(floor)}`);
      for (const n of tx.querySelectorAll(':scope > strong, :scope > small')) {
        const cs = getComputedStyle(n);
        if (cs.textOverflow === 'ellipsis' || cs.overflowX === 'hidden' || n.scrollWidth > n.clientWidth + 1.5) out.push(`${id}: ${n.tagName} clipped`);
      }
      for (const ch of [...p.children].filter(c => c !== av && c !== tx && !c.classList.contains('bpu-sr'))) {
        const cr = ch.getBoundingClientRect();
        if ((cr.width || cr.height) && (cr.left < pr.left - 2 || cr.right > pr.right + 2 || hit(cr, tr) || hit(cr, av))) out.push(`${id}: action bounds/overlap`);
      }
      const lbl = p.parentElement.querySelector(':scope > [data-bpu-cell-label]');
      if (lbl && getComputedStyle(lbl).display !== 'none' && hit(lbl.getBoundingClientRect(), pr)) out.push(`${id}: label overlaps person`);
    });
    return {count: list.length, issues: out};
  }, rtl);
  assert(count > 0 && issues.length === 0, `${label}: ${JSON.stringify(issues)}`);
}

(async () => {
  const browser = await ({chromium, firefox, webkit})[engine].launch(
    engine === 'chromium' ? {executablePath: process.env.CHROME || '/usr/bin/google-chrome'} : {}
  );
  try {
    for (const v of [
      {name: 'desktop-light', width: 1100, phone: false, theme: 'light'},
      {name: 'desktop-dark', width: 1100, phone: false, theme: 'dark'},
      {name: 'phone-light', width: 360, phone: true, theme: 'light'},
      {name: 'phone-dark', width: 360, phone: true, theme: 'dark'},
    ]) {
      const page = await openPage(browser, fixture.main, v);
      await audit(page, v.name);
      if (!v.phone) {
        assert(await page.locator('#p-ordinary').evaluate(el => {
          const av = el.querySelector('.bpu-avatar').getBoundingClientRect(), sel = el.querySelector('select').getBoundingClientRect();
          const s = el.querySelector('strong'), m = el.querySelector('small');
          return Math.abs((av.top + av.height / 2) - (sel.top + sel.height / 2)) < 12 &&
            s.getBoundingClientRect().height < parseFloat(getComputedStyle(s).lineHeight) * 1.4 &&
            m.getBoundingClientRect().height < parseFloat(getComputedStyle(m).lineHeight) * 1.4;
        }), `${v.name}: ordinary person stays compact`);
      } else {
        assert(await page.locator('#cat-role').evaluate(el => {
          const av = el.querySelector('.bpu-avatar').getBoundingClientRect(), sel = el.querySelector('select').getBoundingClientRect();
          return Math.abs((av.top + av.height / 2) - (sel.top + sel.height / 2)) < 14;
        }), `${v.name}: ordinary Role variant stays compact on phone`);
        assert(await page.locator('#p-unbroken-btn').evaluate(el => {
          const s = el.querySelector('strong'), m = el.querySelector('small');
          return s.getBoundingClientRect().height > parseFloat(getComputedStyle(s).lineHeight) * 1.4 &&
            m.getBoundingClientRect().height > parseFloat(getComputedStyle(m).lineHeight) * 1.4;
        }), `${v.name}: long unbroken identity wraps`);
        assert(await page.locator('#tbl-scroll .bpu-person').first().evaluate(el => el.getBoundingClientRect().width >= 180));
        if (engine === 'chromium') {
          const tm = await page.evaluate(() => ({
            coarse: matchMedia('(pointer: coarse)').matches,
            selH: document.querySelector('#sel-maya').getBoundingClientRect().height,
            selFS: parseFloat(getComputedStyle(document.querySelector('#sel-maya')).fontSize),
            btnH: document.querySelector('#btn-manage').getBoundingClientRect().height
          }));
          assert(tm.coarse && tm.selH >= 43.5 && tm.selFS >= 16 && tm.btnH >= 43.5, JSON.stringify(tm));
          await page.addScriptTag({path: require.resolve('axe-core/axe.min.js')});
          const viol = await page.evaluate(async () => (await axe.run(document, {runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']})).violations.map(x => [x.id, x.nodes[0].target]));
          assert.deepEqual(viol, [], `${v.name} axe`);
        }
      }
      await shot(page, v.name);
      if (v.theme === 'light') {
        const press = loc => v.phone ? loc.tap() : loc.click();
        await page.locator('#p-surface > a[data-bpu-primary]').focus();
        await page.keyboard.press('Tab');
        await page.keyboard.press('Shift+Tab');
        assert(await page.locator('#p-surface').evaluate(el => document.activeElement === el.querySelector(':scope > a[data-bpu-primary]') && getComputedStyle(el).outlineStyle === 'solid'));
        await press(page.locator('#btn-menu-elena'));
        await page.locator('#menu-elena [role=menu]').waitFor({state: 'visible'});
        await shot(page, `${v.name}-open-menu`);
        await page.keyboard.press('Escape');
        await press(page.locator('#cat-sheet').getByRole('button', {name: 'Project team'}));
        await page.locator('#cat-sheet dialog').waitFor({state: 'visible'});
        await audit(page, `${v.name}-sheet`);
        await page.keyboard.press('Escape');
        await press(page.locator('#cat-hover').getByRole('button', {name: 'Maya Chen'}));
        await page.locator('#cat-hover [popover]:popover-open').waitFor({state: 'visible'});
        await audit(page, `${v.name}-hover`);
        await page.keyboard.press('Escape');
      }
      if (v.name === 'desktop-light') {
        for (const w of [676, 480, 320]) {
          await page.setViewportSize({width: w, height: 900});
          await audit(page, `sweep-${w}`);
          if (w === 676 || w === 480) await shot(page, `sweep-${w}`);
        }
      }
      assert.deepEqual(page.errors, []);
      await page.context().close();
    }

    // Embedded narrow views, 200% zoom, and RTL.
    const emb = await openPage(browser, `<div style="display:grid;gap:20px"><div style="width:320px;height:520px;overflow:hidden">${fixture.embedded}</div><div style="width:260px">${fixture.main.match(/<section[^>]*id="card-team"[\s\S]*?<\/section>/)[0]}</div></div>`, {width: 900});
    await audit(emb, 'embedded');
    await shot(emb, 'embedded');
    assert.deepEqual(emb.errors, []);
    await emb.context().close();

    for (const w of [550, 360]) {
      const zp = await openPage(browser, fixture.main, {width: w, phone: w <= 360, extraStyle: 'html{font-size:200%}'});
      await audit(zp, `zoom-${w}`);
      if (w === 550) await shot(zp, 'zoom-200');
      assert.deepEqual(zp.errors, []);
      await zp.context().close();
    }

    for (const [name, width, phone, theme] of [['rtl-desktop', 900, false, 'light'], ['rtl-phone-light', 360, true, 'light'], ['rtl-phone-dark', 360, true, 'dark']]) {
      const rp = await openPage(browser, fixture.rtl, {width, phone, theme, dir: 'rtl'});
      await audit(rp, name, true);
      if (name === 'rtl-phone-light') await shot(rp, name);
      assert.deepEqual(rp.errors, []);
      await rp.context().close();
    }
    console.log(`person fit ok (${engine})`);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
