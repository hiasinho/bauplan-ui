// "" as a real select choice, using only the platform: what gets submitted, what `required`
// blocks, reset, and Rails redisplay after an invalid POST. JavaScript stays off.
// Run: node test/modules/blank_options.cjs
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { chromium } = require('playwright-core');
const root = path.resolve(__dirname, '../..');

// Renders the form as a controller would: a fresh record first, then one cast from the posted body.
const render = body => execFileSync('bundle', ['exec', 'ruby', '-e', `
  require "uri"
  require "active_model"
  require "action_view"
  require "action_view/helpers"
  require_relative "lib/bauplan_ui"
  class Filing
    include ActiveModel::Model
    include ActiveModel::Attributes
    attribute :title, :string
    attribute :priority, :integer
    attribute :scope, :string
    validates :title, presence: true
  end
  posted = URI.decode_www_form(STDIN.read).filter_map { |key, value| [$1, value] if key =~ /\\Afiling\\[(\\w+)\\]\\z/ }.to_h
  record = Filing.new(posted)
  record.valid? unless posted.empty?
  view = ActionView::Base.with_empty_template_cache.empty
  puts view.render(inline: <<~ERB, locals: {record: record})
    <%= form_with model: record, url: "/filings", builder: BauplanUI::FormBuilder, class: "bpu-stack" do |f| %>
      <%= f.error_summary %>
      <%= f.input :title, required: false %>
      <%= f.native_select :priority, options: [["Low", 1], ["No priority", ""], ["High", 2]] %>
      <%= f.select :scope, options: [["Inherit from project", ""], ["Team", "team"]] %>
      <%= f.bauplan_ui ui: :native_select, name: "kind", id: "kind", label: "Kind", required: true, value: "",
            options: [{value: "", label: "Unsorted"}, {value: "memo", label: "Memo"}] %>
      <%= f.submit "Save" %>
    <% end %>
  ERB
`],
  { cwd: root, encoding: 'utf8', input: body });

const css = execFileSync('bundle', ['exec', 'ruby', '-e', 'require "./lib/bauplan_ui"; print BauplanUI.asset("css")'],
  { cwd: root, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 });

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
  try {
    const page = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 320, height: 760 } });
    page.setDefaultTimeout(4000);
    const posts = [];
    const html = body => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Filing</title>
      <style>${css}</style></head><body class="bpu">${render(body)}</body></html>`;
    await page.route('https://blank.test/**', route => {
      const request = route.request();
      if (request.method() === 'POST') posts.push(new URLSearchParams(request.postData()));
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: html(request.postData() || '') });
    });
    await page.goto('https://blank.test/filings');

    const priority = page.locator('#filing_priority');
    const scope = page.locator('#filing_scope');
    const kind = page.locator('#kind');
    const chosen = select => select.evaluate(el => [el.value, el.selectedOptions[0].textContent]);

    // A new record has no priority, so the offered "" choice shows even though it is not first.
    assert.deepEqual(await chosen(priority), ['', 'No priority']);
    assert.deepEqual(await chosen(scope), ['', 'Inherit from project']);

    // required: the leading "" option counts as missing and blocks submission natively.
    assert.equal(await kind.evaluate(el => el.validity.valueMissing), true);
    await page.getByRole('button', { name: 'Save' }).click();
    assert.equal(posts.length, 0);
    await kind.selectOption('memo');

    await priority.selectOption('2');
    await priority.selectOption({ label: 'No priority' });
    await Promise.all([page.waitForEvent('load'), page.getByRole('button', { name: 'Save' }).click()]);
    assert.equal(posts.length, 1);
    assert.equal(posts[0].get('filing[priority]'), '', 'a blank choice is submitted, not omitted');
    assert.equal(posts[0].get('filing[scope]'), '');

    // The invalid redisplay keeps both blank choices.
    assert.match(await page.locator('.bpu-field [data-error]').textContent(), /blank/);
    assert.deepEqual(await chosen(priority), ['', 'No priority']);
    assert.deepEqual(await chosen(scope), ['', 'Inherit from project']);

    // Reset returns to the redisplayed choice, not to the first option.
    await priority.selectOption('1');
    await priority.evaluate(el => el.form.reset());
    assert.deepEqual(await chosen(priority), ['', 'No priority']);
    console.log('blank options: ok');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exit(1); });
