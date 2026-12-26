// Exercise the same Rails submitter in a Turbo Frame and with JavaScript disabled.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { chromium } = require('playwright-core');
const root = path.resolve(__dirname, '../..');
const fixture = JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-e', `
  require "active_model"
  require "action_view"
  require "action_view/helpers"
  require_relative "lib/bauplan_ui"
  class Release
    include ActiveModel::Model
    attr_accessor :title, :notes, :version, :edition
  end
  view = ActionView::Base.with_empty_template_cache.empty
  record = Release.new(title: "Blue Hour", notes: "Studio", version: 0, edition: "original")
  forms = %w[title notes edition].to_h do |target|
    html = view.render(inline: <<~ERB, locals: {record: record, target: target})
      <%= form_with model: record, url: "/releases", method: :patch, builder: BauplanUI::FormBuilder, class: "bpu-stack" do |f| %>
        <%= f.input :title, autofocus: target == "title" %>
        <%= f.bauplan_ui ui: :hidden_field, attribute: :version %>
        <%= f.bauplan_ui ui: :hidden_field, name: "source", value: "A & B" %>
        <%= f.bauplan_ui ui: :hidden_field, name: "ignored", value: "no", disabled: true %>
        <%= f.textarea :notes, autofocus: target == "notes", label: "Recording notes and production credits for the international release" %>
        <%= f.native_select :edition, options: %w[original live], autofocus: target == "edition" %>
        <%= f.submit "Preview", formaction: "/releases/preview", data: {turbo_submits_with: "Preparing"} %>
        <%= f.submit "Save" %>
      <% end %>
    ERB
    [target, html]
  end
  puts JSON.generate({ forms: forms, css: BauplanUI.asset("css"), js: BauplanUI.asset("js") })
`], { cwd: root, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 }));

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
  try {
    for (const turbo of [false, true]) {
      const page = await browser.newPage({ javaScriptEnabled: turbo, viewport: { width: turbo ? 1200 : 320, height: 760 } });
      page.setDefaultTimeout(4000);
      const posts = [];
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.route('https://forms.test/**', route => {
        const request = route.request();
        const url = new URL(request.url());
        if (request.method() === 'POST') {
          posts.push({ path: url.pathname, frame: request.headers()['turbo-frame'], data: new URLSearchParams(request.postData()) });
          return route.fulfill({ contentType: 'text/html', body: '<turbo-frame id="editor"><p>Received</p></turbo-frame>' });
        }
        const form = fixture.forms[url.pathname.slice(1)];
        return route.fulfill({ contentType: 'text/html', body: `<!doctype html><html lang="en"><title>Release</title>
          <style>${fixture.css}</style><body class="bpu" data-theme="${turbo ? 'light' : 'dark'}">
          <turbo-frame id="editor">${form}</turbo-frame></body></html>` });
      });
      for (const target of ['title', 'notes', 'edition']) {
        await page.goto('https://forms.test/' + target);
        if (turbo) {
          await page.addScriptTag({ path: path.join(root, 'node_modules/@hotwired/turbo/dist/turbo.es2017-umd.js') });
          await page.addScriptTag({ content: fixture.js });
        }
        await page.locator('#release_' + target + ':focus').waitFor();
        assert.equal(await page.locator('[autofocus]').count(), 1);
        assert.equal(await page.locator('#release_version').isVisible(), false);
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        if (target === 'title') {
          await page.keyboard.press('Tab');
          await page.locator('#release_notes:focus').waitFor();
        }
        const preview = target !== 'edition';
        await page.getByRole('button', { name: preview ? 'Preview' : 'Save' }).click();
        await page.getByText('Received').waitFor();
        assert.equal(posts.length, 1);
        const { path: destination, frame, data } = posts.pop();
        assert.equal(destination, preview ? '/releases/preview' : '/releases');
        assert.equal(frame, turbo ? 'editor' : undefined);
        assert.equal(data.get('_method'), 'patch');
        assert.equal(data.get('commit'), preview ? 'Preview' : 'Save');
        assert.deepEqual(data.getAll('release[version]'), ['0']);
        assert.equal(data.get('source'), 'A & B');
        assert.equal(data.has('ignored'), false);
      }
      assert.deepEqual(errors, []);
      await page.close();
    }
    console.log('PASS: native autofocus, hidden values and alternate submit actions with and without Turbo');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
