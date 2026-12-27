// ENGINE=chromium|firefox|webkit SHOTS=1 node test/modules/native_fields.cjs
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const engine = process.env.ENGINE || 'chromium';
const shots = path.join(root, 'build/27-native-fields', engine);

// Real form_with errors, checkbox fallback, multiple select sentinel and submitters,
// interleaved with ordinary HTML and controls owned by the BauplanUI renderer.
const {html, css} = JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-e', `
  require 'action_view'
  require 'action_controller'
  require 'active_model'
  require_relative 'lib/bauplan_ui'
  class Plan
    include ActiveModel::Model
    attr_accessor :name
    validates :name, presence: true
  end
  plan = Plan.new
  plan.valid?
  ActionView::Helpers::FormHelper.form_with_generates_ids = true
  components = %w[input input_group input_otp textarea native_select checkbox switch radio_group
    toggle segments multi_select file_upload date_picker calendar slider questionnaire]
  template = <<~ERB
    <%= form_with model: plan, url: '/plans', local: true, data: {bpu_fields: true} do |f| %>
      <%= bauplan_ui ui: :stack, id: 'editor', scope: 'editor' do %>
        <div><%= f.label :name, 'Drawing reference' %><%= f.text_field :name, placeholder: 'Required' %></div>
        <label>Contact <input type="email" aria-invalid="true" value="studio@"></label>
        <div><label for="reference">AtriumStructuralReviewAndAcousticCoordinationPackageRevision2026</label>
          <input id="reference" value="A-101"></div>
        <label>Due <%= f.date_field :due, value: '2027-01-30' %></label>
        <label>Revision <%= f.number_field :revision, disabled: true, value: 3 %></label>
        <label>Drawing <%= f.file_field :drawing %></label>
        <label>Level <%= f.select :level, ['Ground', 'First'] %></label>
        <div><%= f.label :rooms %><%= f.select :rooms, ['Hall', 'Studio', 'Library'], {}, multiple: true, size: 3 %></div>
        <label>Notes <%= f.text_area :notes, rows: 3, placeholder: 'Mark up changes' %></label>
        <div><%= f.check_box :share %><%= f.label :share, 'Share plans' %>
          <label><input type="radio" name="format" value="pdf" checked> PDF</label></div>
        <div><%= f.submit 'Save' %> <%= f.button 'Submit for review' %> <button disabled>Locked</button></div>
      <% end %>
      <%= bauplan_ui ui: :stack, id: 'mixed', scope: 'mixed' do %>
        <% components.each do |name| %>
          <%= bauplan_ui BauplanUI.example(name), scope: name %>
        <% end %>
        <%= bauplan_ui ui: :button, label: 'Archive', type: :submit, variant: :danger %>
      <% end %>
      <section id="exceptions">
        <div data-bpu-fields="false"><div class="field_with_errors"><label>External <input></label></div>
          <textarea></textarea><button type="submit">Send</button></div>
        <input data-bpu-fields="false" type="email"><input type="text" hidden><input aria-hidden="true">
        <input type="color"><input type="range"><input type="button"><input type="reset">
        <button type="button">Browse</button><button type="button" popovertarget="picker">Pick</button>
        <input type="checkbox" role="switch"><input role="combobox"><select is="custom-picker"></select>
      </section>
      <section data-bpu-fields="false"><div data-bpu-fields><input id="resumed"></div></section>
      <section popover id="picker">
        <label>City <select size="3"><option value="UK">London</option><option value="UK">Edinburgh</option><option>Tokyo</option></select></label>
      </section>
    <% end %>
  ERB
  view = ActionView::Base.with_empty_template_cache.empty
  view.extend(BauplanUI::Helper)
  form = view.render(inline: template, locals: {plan: plan, components: components})
  puts JSON.generate(html: form, css: BauplanUI.asset('css'))
`], {cwd: root, encoding: 'utf8'}));

async function check(page, theme, touch) {
  const name = `${theme}-${touch ? 'phone' : 'desktop'}`;
  const shot = (state, target = '#editor') => process.env.SHOTS && page.locator(target).screenshot({path: path.join(shots, `${name}-${state}.png`)});
  await page.setContent(`<!doctype html><html dir="${theme === 'dark' ? 'rtl' : 'ltr'}">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <style>${css}body{margin:0}main{background:var(--canvas)}form{max-width:520px;margin:auto}#editor,#mixed,section{padding:12px}#picker{width:240px}</style>
    <body data-bpu-fields><main class="bpu" data-theme="${theme}">${html}<input id="sibling"></main>
    <input id="outside"></body></html>`);
  const form = page.locator('form').first();
  assert.equal(await form.getAttribute('data-bpu-fields'), 'true');
  const untouched = () => page.locator(':is(#exceptions,#mixed) :is(input,label,button,select,textarea),input[type=hidden],#outside')
    .evaluateAll(els => els.map(el => {
      const s = getComputedStyle(el);
      return [el.id, el.type, s.display, s.appearance, s.width, s.height, s.backgroundColor, s.border,
        s.borderRadius, s.padding, s.margin, s.fontSize, s.fontWeight, s.color, s.boxShadow, s.cursor];
    }));
  await form.evaluate(f => f.removeAttribute('data-bpu-fields'));
  await page.keyboard.press('Tab');
  const baseline = await untouched();
  const radius = selector => page.locator(selector).evaluate(el => getComputedStyle(el).borderRadius);
  const plain = await radius('#reference');
  await shot('before');
  await form.evaluate(f => f.setAttribute('data-bpu-fields', 'true'));
  assert.deepEqual(await untouched(), baseline, 'form scope must leave components, opt-outs and special inputs alone');
  assert.equal(await radius('#sibling'), plain);
  assert.notEqual(await radius('#reference'), plain);
  assert.equal(await radius('#resumed'), await radius('#reference'));
  await shot('focus');
  await form.evaluate(f => {
    f.removeAttribute('data-bpu-fields');
    f.closest('.bpu').setAttribute('data-bpu-fields', '');
  });
  assert.equal(await radius('#sibling'), await radius('#reference'));
  assert.deepEqual(await untouched(), baseline, '.bpu scope must preserve the same boundaries');

  for (const [density, size] of [['compact', 32], ['comfortable', 44], ['standard', 38]]) {
    const issues = await page.evaluate(({density, size, touch}) => {
      const errors = [];
      const editor = document.querySelector('#editor');
      editor.dataset.density = density;
      const probe = document.createElement('span');
      editor.append(probe);
      const matches = (color, key) => {
        probe.style.color = 'var(--' + key + ')';
        return color === getComputedStyle(probe).color;
      };
      const height = touch ? 44 : size;
      for (const el of editor.querySelectorAll('input:not([type=hidden]),select,textarea,button')) {
        const s = getComputedStyle(el);
        const choice = ['checkbox', 'radio'].includes(el.type);
        const submit = el.type === 'submit';
        if (el.offsetHeight < (choice ? (touch ? 44 : 17) : height)) errors.push(el.type + ' small target');
        if (choice) continue;
        if (el.offsetWidth > editor.clientWidth - 24) errors.push(el.type + ' overflows');
        if (el.disabled) {
          if (!matches(s.color, 'muted') || s.cursor !== 'not-allowed') errors.push(el.type + ' disabled');
        } else if (submit) {
          if (!matches(s.backgroundColor, 'accent') || !matches(s.color, 'on-accent')) errors.push('submit colors');
        } else if (!matches(s.backgroundColor, 'paper') || (touch && parseFloat(s.fontSize) < 16)) errors.push(el.type + ' editor');
      }
      if (editor.scrollWidth > editor.clientWidth || document.documentElement.scrollWidth > document.documentElement.clientWidth) errors.push('horizontal overflow');
      if (document.querySelector('#reference').offsetHeight !== height) errors.push('wrong density');
      // Empty fields still need a perceivable boundary against the canvas.
      const luminance = color => color.match(/\d+/g).slice(0, 3).map(Number)
        .map(n => n <= 10 ? n / 3294.6 : ((n / 255 + .055) / 1.055) ** 2.4)
        .reduce((sum, n, i) => sum + n * [.2126, .7152, .0722][i], .05);
      const border = luminance(getComputedStyle(document.querySelector('#reference')).borderColor);
      const canvas = luminance(getComputedStyle(document.querySelector('main')).backgroundColor);
      if (Math.max(border / canvas, canvas / border) < 3) errors.push('indistinct field border');
      const file = getComputedStyle(document.querySelector('#plan_drawing'), '::file-selector-button');
      if (parseFloat(file.minHeight) < height - 2) errors.push('file button not centered');
      if (document.querySelector('#plan_rooms').offsetHeight <= height) errors.push('multi select collapsed');
      for (const el of editor.querySelectorAll('.field_with_errors input,[aria-invalid=true]')) {
        if (!matches(getComputedStyle(el).borderTopColor, 'bad')) errors.push(el.type + ' error lost');
      }
      probe.remove();
      const focused = document.activeElement;
      if (focused.id !== 'plan_name' || !focused.matches(':focus-visible') || getComputedStyle(focused).outlineStyle === 'none') errors.push('lost keyboard focus');
      else if (focused.getBoundingClientRect().top - focused.labels[0].getBoundingClientRect().bottom < 4) errors.push('focus ring touches label');
      return errors;
    }, {density, size, touch});
    assert.deepEqual(issues, [], `${name} ${density}: ${issues.join(', ')}`);
  }
  await page.locator('#plan_rooms').selectOption(['Hall', 'Library']);
  const share = page.locator('label[for=plan_share]');
  await (touch ? share.tap() : share.click());
  assert.deepEqual(await form.evaluate(f => {
    const data = new FormData(f);
    return [data.getAll('plan[rooms][]'), data.getAll('plan[share]')];
  }), [['', 'Hall', 'Library'], ['0', '1']]);
  await shot('selected');
  await page.locator('[popovertarget=picker]').click();
  await page.locator('#picker:popover-open').waitFor();
  assert.equal(await radius('#picker select'), await radius('#reference'));
  await page.locator('#picker select').selectOption({label: 'Edinburgh'});
  assert.equal(await page.locator('#picker select').inputValue(), 'UK');
  await shot('open', '#picker');
  if (engine === 'chromium') {
    await page.keyboard.press('Escape');
    await page.emulateMedia({contrast: 'more'});
    assert(await page.locator('#reference').evaluate(el => {
      const s = getComputedStyle(el);
      return s.borderTopWidth === '2px' && s.borderTopColor === s.color;
    }));
    await shot('contrast');
    await page.emulateMedia({forcedColors:'active'});
    assert(await page.locator('#plan_share').evaluate(el => {
      el.setAttribute('aria-invalid', 'true');
      return getComputedStyle(el).outlineStyle === 'dashed';
    }));
    await shot('forced');
    await page.locator('#plan_share').focus();
    assert(await page.locator('#plan_share').evaluate(el =>
      el.matches(':focus-visible') && getComputedStyle(el).outlineStyle === 'solid'));
  }
}

(async () => {
  const browser = await require('playwright-core')[engine].launch(engine === 'chromium'
    ? {executablePath: process.env.CHROME || '/usr/bin/google-chrome'} : {});
  try {
    for (const theme of ['light', 'dark']) for (const touch of [false, true]) {
      const page = await browser.newPage({javaScriptEnabled: false, reducedMotion: 'reduce', colorScheme: theme,
        viewport: {width: touch ? 320 : 1000, height: 900}, hasTouch: touch, isMobile: touch && engine !== 'firefox'});
      page.setDefaultTimeout(5000);
      await check(page, theme, touch);
      await page.close();
    }
  } finally { await browser.close(); }
  console.log(`PASS ${engine}: native Rails fields, mixed controls, opt-outs, RTL, focus and touch`);
})().catch(err => { console.error(err); process.exitCode = 1; });
