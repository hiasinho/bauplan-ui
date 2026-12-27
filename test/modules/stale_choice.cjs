// A real Rails form whose saved or submitted choice is outside the offered records: readable text,
// an unchanged submission, server validation and redisplay, with and without JavaScript.
// ENGINE=firefox|webkit SHOTS=1 node test/modules/stale_choice.cjs
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const engine = process.env.ENGINE || 'chromium';
const shots = process.env.SHOTS && path.resolve(root, process.env.SHOTS_DIR || 'build/29-stale-choice/shots');
const ANN = '0b0e7f4a-1111-4aaa-8bbb-000000000001';
const BEN = '0b0e7f4a-1111-4aaa-8bbb-000000000002';
const ZED = 'deadbeef-2222-4ccc-9ddd-000000000003';
const FALLBACK = JSON.parse(fs.readFileSync(path.join(root, 'lib/bauplan_ui/en.json'))).native_select.unavailable;

const SERVER = String.raw`
ENV["RAILS_ENV"] = "test"
require "tmpdir"
require "rails"
require "active_record/railtie"
require "action_controller/railtie"
require "puma"
require "./lib/bauplan_ui"
root = Dir.mktmpdir("bauplan-ui-stale-")
at_exit { FileUtils.remove_entry(root) }
ENV["DATABASE_URL"] = "sqlite3:#{root}/test.sqlite3"
class Fixture < Rails::Application
  config.load_defaults 8.1
  config.eager_load = false
  config.secret_key_base = SecureRandom.hex(64)
  config.logger = Logger.new($stderr)
  config.log_level = :error
  config.i18n.available_locales = [:en, :de]
end
Fixture.config.root = root
FileUtils.mkdir_p("#{root}/public")
%w[css js].each { |ext| File.write("#{root}/public/bauplan-ui.#{ext}", BauplanUI.asset(ext)) }
Fixture.routes.append do
  resources :rooms, only: %i[edit update show]
  post "keepers/:id/access", to: "rooms#access"
end
Fixture.initialize!
ActiveRecord::Migration.verbose = false
ActiveRecord::Schema.define do
  create_table(:keepers, id: :string) { |t| t.string :name; t.boolean :offered }
  create_table(:badges) { |t| t.string :name; t.boolean :offered }
  create_join_table :badges, :rooms
  create_table(:rooms) { |t| t.string :title; t.string :keeper_id; t.string :deputy_id; t.string :city }
end
class Keeper < ActiveRecord::Base
  scope :offered, -> { where(offered: true).order(:name) }
end
class Badge < ActiveRecord::Base; end
class Room < ActiveRecord::Base
  belongs_to :keeper
  belongs_to :deputy, class_name: "Keeper"
  has_and_belongs_to_many :badges
  validates :title, presence: true
  # Keeping an old assignment is fine. A new one must come from the offered people.
  validate if: :keeper_id_changed? do
    errors.add(:keeper_id, "is not available to you") unless Keeper.offered.exists?(id: keeper_id)
  end
end
Keeper.create!([{id: "${ANN}", name: "Ann Offered", offered: true}, {id: "${BEN}", name: "Ben Offered", offered: true},
                {id: "${ZED}", name: "Zed Hidden", offered: false}])
badges = Badge.create!([{name: "Fragile", offered: true}, {name: "Secret loan", offered: false}, {name: "Secret sale", offered: false}])
2.times { Room.new(title: "North gallery", keeper_id: "${ZED}", deputy_id: "${ZED}", city: "Old harbour", badges: badges).save!(validate: false) }
I18n.backend.store_translations(:de, bauplan_ui: {native_select: {unavailable: "Nicht verfügbar"}})

class RoomsController < ActionController::Base
  helper BauplanUI::Helper
  skip_forgery_protection only: :access
  around_action { |_, action| I18n.with_locale(params[:locale] || :en, &action) }
  before_action(except: :access) { @room = Room.find(params[:id]) }
  PAGE = <<~'ERB'
    <!doctype html><html lang="<%= I18n.locale %>"><head><meta charset="utf-8"><title>Edit room</title>
    <meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,">
    <link rel="stylesheet" href="/bauplan-ui.css"><script defer src="/bauplan-ui.js"></script>
    <style>body{background:var(--paper);margin:0;padding:16px}main{max-width:32rem;margin:auto}</style></head>
    <body class="bpu" data-theme="<%= params[:theme] %>"><main>
    <% wording = params[:named] ? {unavailable_label: "Former keeper, no longer in your team"} : {} %>
    <%= bauplan_ui_form({ui: :stack, children: [
      {ui: :error_summary},
      {ui: :input, attribute: :title, required: false},
      {ui: :native_select, attribute: :keeper_id, options: Keeper.offered, hint: "Only people in your team are listed.", **wording},
      {ui: :combobox, attribute: :deputy_id, options: Keeper.offered},
      {ui: :native_select, attribute: :city, options: %w[Lisbon Porto]},
      {ui: :multi_select, attribute: :badge_ids, options: Badge.where(offered: true)},
      {ui: :button, type: :submit, label: "Save room", variant: :primary}
    ]}, model: @room, url: room_path(@room, params.permit(:theme, :named, :locale))) %>
    </main></body></html>
  ERB
  def edit = render(inline: PAGE)
  def update
    if @room.update(params.require(:room).permit(:title, :keeper_id, :deputy_id, :city, badge_ids: []))
      redirect_to edit_room_path(@room, params.permit(:theme, :named, :locale)), status: :see_other
    else
      render inline: PAGE, status: :unprocessable_content
    end
  end
  def show = render(json: @room.as_json(except: :id).merge(badges: @room.badge_ids.sort))
  def access
    Keeper.find(params[:id]).update!(offered: params[:offered] == "true")
    head :no_content
  end
end
server = Puma::Server.new(Rails.application)
server.add_tcp_listener("127.0.0.1", 0)
server.run
puts "http://127.0.0.1:#{server.connected_ports.first}"
$stdout.flush
$stdin.gets
server.stop(true)
`;

const chosen = select => select.evaluate(el => [el.value, el.selectedOptions[0].textContent, el.selectedOptions[0].disabled]);

async function submit(page, status) {
  const [response] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST'),
    page.getByRole('button', { name: 'Save room' }).click()
  ]);
  assert.equal(response.status(), status);
  await page.waitForLoadState('load');
  return new URLSearchParams(response.request().postData());
}

async function check(browser, url, id, { js, width, theme }) {
  const context = await browser.newContext({ javaScriptEnabled: js, reducedMotion: 'reduce', viewport: { width, height: 900 } });
  const page = await context.newPage(), errors = [];
  page.setDefaultTimeout(6000);
  page.on('pageerror', error => errors.push(error.message));
  const shot = async name => {
    if (!shots) return;
    fs.mkdirSync(shots, { recursive: true });
    await page.screenshot({ path: path.join(shots, `${engine}-${theme}-${width}-${name}.png`), fullPage: true });
  };
  const fits = async () => assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'page overflows');
  const state = async () => (await page.request.get(`${url}/rooms/${id}`)).json();
  const saved = { title: 'North gallery', keeper_id: ZED, deputy_id: ZED, city: 'Old harbour', badges: [1, 2, 3] };
  const edit = `${url}/rooms/${id}/edit?theme=${theme}`;
  await page.goto(edit);
  const keeper = page.locator('#room_keeper_id'), title = page.locator('#room_title');

  // Saved values outside the offered records: readable, selected, enabled, and not identified.
  assert.deepEqual(await chosen(keeper), [ZED, FALLBACK, false]);
  assert.deepEqual(await keeper.locator('option').allTextContents(), ['Ann Offered', 'Ben Offered', FALLBACK]);
  assert.deepEqual(await chosen(page.locator('#room_city')), ['Old harbour', 'Old harbour', false]);
  assert.equal(await page.locator('#room_deputy_id').inputValue(), FALLBACK);
  assert.doesNotMatch(await page.content(), /Zed Hidden|Secret/);
  assert.doesNotMatch(await page.locator('main').evaluate(el => el.textContent), /deadbeef/);
  assert.equal(await page.getByLabel('Keeper').first().getAttribute('id'), 'room_keeper_id');
  await fits();
  await keeper.focus();
  await shot('saved');

  // An unrelated failed edit submits and redisplays every old value, then saves without changing one.
  await title.fill('');
  const posted = await submit(page, 422);
  assert.deepEqual([posted.get('room[keeper_id]'), posted.get('room[deputy_id]'), posted.get('room[city]')], [ZED, ZED, 'Old harbour']);
  assert.deepEqual(posted.getAll('room[badge_ids][]'), ['', '1', '2', '3']);
  assert.deepEqual(await chosen(keeper), [ZED, FALLBACK, false]);
  assert.equal(await keeper.getAttribute('aria-invalid'), null);
  await title.fill('North gallery');
  await submit(page, 303);
  assert.deepEqual(await state(), saved);

  // Ben leaves the offered people after the page loaded. Rails refuses, and the choice stays visible.
  await keeper.selectOption(BEN);
  await page.request.post(`${url}/keepers/${BEN}/access?offered=false`);
  await submit(page, 422);
  await page.request.post(`${url}/keepers/${BEN}/access?offered=true`);
  assert.deepEqual(await chosen(keeper), [BEN, FALLBACK, false]);
  assert.equal(await keeper.getAttribute('aria-invalid'), 'true');
  assert.match(await page.locator('#room_keeper_id-error').textContent(), /not available to you/i);
  assert.doesNotMatch(await page.content(), /Ben Offered/);
  assert.deepEqual(await state(), saved, 'a refused choice is not saved');
  await fits();
  await shot('refused');

  if (js) {
    // The combobox restores the text after an abandoned search, and offers the old value in its list.
    const deputy = page.locator('#room_deputy_id');
    await deputy.fill('Ann');
    await page.keyboard.press('Escape');
    assert.equal(await deputy.inputValue(), FALLBACK);
    await deputy.click();
    assert.equal(await page.locator('.bpu-combobox-option[aria-selected=true]').innerText(), FALLBACK);
    await shot('combobox');
    await page.keyboard.press('Escape');
    // Two hidden badges are separate, named checkboxes: removing one keeps the other.
    await page.locator('#room_badge_ids[data-bpu-ready]').waitFor();
    await page.locator('#room_badge_ids-trigger').click();
    const second = page.getByRole('checkbox', { name: `${FALLBACK} (2)`, exact: true });
    assert(await page.getByRole('checkbox', { name: `${FALLBACK} (1)`, exact: true }).isChecked());
    await shot('badges');
    await second.press('Space');
    await page.keyboard.press('Escape');
  }

  // Choosing an offered person saves it, and the unavailable entry is gone.
  await keeper.selectOption(ANN);
  await submit(page, 303);
  assert.deepEqual(await state(), { ...saved, keeper_id: ANN, badges: js ? [1, 2] : [1, 2, 3] });
  assert.deepEqual(await keeper.locator('option').allTextContents(), ['Ann Offered', 'Ben Offered']);

  // The application's wording and the locale's own.
  await page.request.post(`${url}/keepers/${ANN}/access?offered=false`);
  await page.goto(edit + '&named=1');
  assert.deepEqual(await chosen(keeper), [ANN, 'Former keeper, no longer in your team', false]);
  await fits();
  await shot('named');
  await page.goto(edit + '&locale=de');
  assert.deepEqual(await chosen(keeper), [ANN, 'Nicht verfügbar', false]);
  await page.request.post(`${url}/keepers/${ANN}/access?offered=true`);
  assert.deepEqual(errors, []);
  await context.close();
}

(async () => {
  const server = spawn('bundle', ['exec', 'ruby', '-e', SERVER], { cwd: root, stdio: ['pipe', 'pipe', 'inherit'] });
  const closed = once(server, 'close');
  let browser;
  try {
    const [line] = await Promise.race([once(server.stdout, 'data'), closed]);
    assert(Buffer.isBuffer(line), 'Rails exited before announcing its URL');
    browser = await require('playwright-core')[engine].launch(engine === 'chromium'
      ? { executablePath: process.env.CHROME || '/usr/bin/google-chrome' } : {});
    const url = line.toString().trim();
    await check(browser, url, 1, { js: true, width: 1024, theme: 'light' });
    await check(browser, url, 2, { js: false, width: 320, theme: 'dark' });
    console.log(`PASS: unavailable bound choices stay readable and submit unchanged (${engine})`);
  } finally {
    server.stdin.end();
    await browser?.close();
    await closed;
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
