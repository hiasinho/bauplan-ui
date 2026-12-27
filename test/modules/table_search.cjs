// ENGINE=webkit node test/modules/table_search.cjs
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const engine = process.env.ENGINE || 'chromium';
const fixture = JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-Ilib', '-rbauplan_ui', '-e', `
  def members(scoped)
    columns = [{key: "name", label: "Name"}, {key: "role", label: "Role", filter: true},
               {key: "actions", label: "Actions", sortable: false}]
    columns[1][:searchable] = false if scoped
    rows = [["Ari Wolf", "owner"], ["Nia Salazar-Bernhardt", "member"]].map.with_index do |(name, role), i|
      email = name.split.first.downcase + "@example.com"
      identity = {value: "ref-#{i}", content: {ui: :stack, gap: :xs, children: [
        {ui: :text, text: name}, {ui: :text, text: email, role: :muted},
        {ui: :stack, hidden: true, children: [{ui: :text, text: "Archived"},
          {ui: :native_select, label: "Backup", options: [{value: "test", label: "Unlisted"}]}]}
      ]}}
      choice = {value: role, content: {ui: :native_select, label: "Permission for #{name}", hidden_label: true,
        name: "role", value: role, options: [{value: "owner", label: "Studio director"},
          {value: "admin", label: "Administrator"}, {value: "member", label: "Member"}]}}
      actions = {value: "account", content: {ui: :stack, children: [
        {ui: :badge, label: "Active"},
        {ui: :link, label: "Edit", href: "/members/#{i}"},
        {ui: :alert_dialog, title: "Remove #{name}?", description: "Access will be revoked.",
         trigger: {ui: :button, label: "Remove"}, confirm: "Remove member", tone: :danger}
      ]}}
      if scoped
        identity[:search_text] = "#{name} #{email}"
        choice[:search_text] = "Ignored"
        actions[:search_text] = ""
      end
      [identity, choice, actions]
    end
    id = scoped ? "scoped" : "default"
    BauplanUI.render({ui: :data_table, id: id, label: "Members", presentation: :adaptive,
      placeholder: scoped ? "Search by name or email" : "Search members", page_size: scoped ? 5 : 1,
      columns: columns, rows: rows}, scope: id)
  end
  records = [
    {ui: :item, title: "Garden court", href: "/plans"},
    {ui: :item, title: "Studio floor", badge: {ui: :badge, label: "Approved"}, action: "plan#show"},
    {ui: :attachment, name: "Elevation.pdf", href: "/file"},
    {ui: :person, label: "Unit 4", detail: "12 Mill Lane"},
    {ui: :text, text: ["Court", {strong: "yard"}]}
  ]
  files = BauplanUI.render({ui: :data_table, id: "files", label: "Documents",
    columns: [{key: "record", label: "Drawing"}],
    rows: records.map.with_index { |content, i| [{value: i.to_s, content: content}] }}, scope: "files")
  puts JSON.generate(html: members(false) + members(true) + files, css: BauplanUI.asset("css"), js: BauplanUI.asset("js"))
`], {encoding: 'utf8', maxBuffer: 4 * 1024 * 1024}));

async function check(browser, phone) {
  const page = await browser.newPage({viewport: {width: phone ? 360 : 1000, height: 800},
    hasTouch: phone, isMobile: phone && engine !== 'firefox', reducedMotion: 'reduce'});
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('https://members.test/**', route => route.fulfill({contentType: 'text/html; charset=utf-8', body:
    `<!doctype html><meta name="viewport" content="width=device-width"><style>${fixture.css}</style>
     <body class="bpu" dir="${phone ? 'rtl' : 'ltr'}" data-theme="${phone ? 'dark' : 'light'}">${fixture.html}</body>`}));
  await page.goto('https://members.test/');
  const defaults = page.locator('#default'), scoped = page.locator('#scoped');
  const names = table => table.locator('tbody tr td:first-child p:first-child:visible').allTextContents();
  const ari = 'Ari Wolf', nia = 'Nia Salazar-Bernhardt';
  const search = async (table, query, expected) => {
    await table.getByRole('searchbox').fill(query);
    assert.deepEqual(await names(table), expected, query);
  };

  // Before enhancement the table is complete, including the native controls.
  assert.deepEqual(await names(defaults), [ari, nia]);
  assert.equal(await page.getByRole('searchbox').count(), 0);
  assert.equal(await scoped.getByLabel('Permission for Ari Wolf').inputValue(), 'owner');
  await page.addScriptTag({path: 'node_modules/@hotwired/turbo/dist/turbo.es2017-umd.js'});
  await page.addScriptTag({content: fixture.js});
  assert.deepEqual(await names(defaults), [ari]);
  const files = page.locator('#files');
  for (const [term, expected] of [['garden', 'Garden court'], ['studio', 'Studio floor'],
    ['elevation', 'Elevation.pdf'], ['412', null], ['courtyard', 'Courtyard']]) {
    await files.getByRole('searchbox').fill(term);
    const matches = files.locator('tbody tr:visible');
    assert.equal(await matches.count(), expected ? 1 : 0, term);
    if (expected) assert((await matches.textContent()).includes(expected), term);
  }
  const role = defaults.getByLabel('Permission for Ari Wolf');
  assert(await role.evaluate(el => el.offsetWidth >= 132), 'leave room for the selected value');
  await search(defaults, 'admin', []);
  await search(defaults, 'NIA@ bernhardt', [nia]); // previously both filtered out and off-page
  await defaults.getByRole('button', {name: 'Remove', exact: true}).press('Enter');
  const dialog = defaults.getByRole('alertdialog');
  await dialog.getByRole('button', {name: 'Cancel'}).click();
  await dialog.waitFor({state: 'hidden'});
  for (const word of ['revoked', 'remove', 'edit', 'permission', 'admin', 'archived', 'unlisted']) {
    await search(defaults, word, []);
  }
  await search(defaults, 'member', [nia]); // not the other row's confirm label
  await search(defaults, 'owner', [ari]);
  await search(defaults, 'director', [ari]);
  await search(defaults, 'ref-1 active', [nia]);

  for (const word of ['owner', 'director', 'ignored', 'account', 'active', 'ref-0']) await search(scoped, word, []);
  await search(scoped, 'WOLF', [ari]);
  await scoped.getByLabel('Permission for Ari Wolf').selectOption('admin');
  await search(scoped, 'admin', []);
  await search(scoped, '@example', [ari, nia]);
  await scoped.getByRole('button', {name: 'Role', exact: true}).click();
  assert.deepEqual(await names(scoped), [nia, ari]);
  await scoped.getByLabel('Filter by Role').selectOption('member');
  assert.deepEqual(await names(scoped), [nia]);
  await search(scoped, 'ari@', []);
  await search(scoped, 'nia@', [nia]);
  await scoped.getByRole('button', {name: 'Reset'}).click();
  assert.deepEqual(await names(scoped), [nia, ari]);

  // A morphing stream can change only search_text without replacing the row.
  await search(scoped, 'new-address', []);
  await scoped.locator('tbody tr:first-child td:first-child').evaluate(async cell => {
    cell.id = 'identity';
    const updated = cell.cloneNode(true);
    updated.dataset.bpuSearchText = 'new-address@example.com';
    Turbo.renderStreamMessage(`<turbo-stream target="identity" action="replace" method="morph">
      <template>${updated.outerHTML}</template></turbo-stream>`);
    await document.querySelector('turbo-stream').render();
  });
  assert.deepEqual(await names(scoped), [nia]);
  await search(scoped, 'nia@', []);
  assert.deepEqual(errors, []);
  await page.close();
}

(async () => {
  const browser = await require('playwright-core')[engine].launch(engine === 'chromium'
    ? {executablePath: process.env.CHROME || '/usr/bin/google-chrome'} : {});
  try {
    await check(browser, false);
    await check(browser, true);
    console.log(`Table search passed (${engine})`);
  } finally { await browser.close(); }
})();
