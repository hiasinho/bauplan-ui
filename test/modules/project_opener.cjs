// An application controls the content. BauplanUI owns the one button, ARIA and focus.
const {execFileSync} = require('node:child_process');
const assert = require('node:assert/strict');
const Ajv = require('ajv/dist/2020');
const {chromium} = require('playwright-core');
const fixture = JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-Ilib', '-rbauplan_ui', '-e', `
  BauplanUI.register_opener :floor_marker, required: {floor: :text},
    description: 'Floor plan reference',
    example: {ui: :floor_marker, label: 'Floor notes', floor: 'B2'} do |n|
    strong { plain n[:floor] }
    span { plain n[:label] }
  end
  marker = BauplanUI.example(:floor_marker)
  content = [{ui: :text, text: 'Replace the north window.'}]
  popup = {ui: :popover, trigger: marker, children: content}
  dialog = {ui: :dialog, title: 'Plans', trigger: marker.merge('label'=>'Open plans'), children: content}
  tree = {ui: :form, url: '/plans', method: :post, children: [popup, dialog]}
  raise unless BauplanUI.diagnose(tree).empty?
  raise unless BauplanUI.diagnose(popup.merge(trigger: marker.merge('type'=>'submit'))).any?
  raise unless BauplanUI.contract('floor_marker', compact: true)[:opener]
  puts JSON.generate(tree:, schema: BauplanUI.schema, html: BauplanUI.render(tree),
                     css: BauplanUI.asset('css'), js: BauplanUI.asset('js'))
`], {encoding: 'utf8', maxBuffer: 4 * 1024 * 1024}));
const validate = new Ajv({strict: true}).compile(fixture.schema);
assert(validate(fixture.tree));
assert(!validate({...fixture.tree.children[0], trigger: {ui:'floor_marker', label:'Open'}}));

(async () => {
  const b = await chromium.launch({executablePath: process.env.CHROME || '/usr/bin/google-chrome'});
  try {
    for (const phone of [false, true]) {
      const p = await b.newPage({viewport: {width: phone ? 360 : 900, height: 480}, hasTouch: phone});
      p.setDefaultTimeout(3000);
      await p.setContent('<!doctype html><body class="bpu" data-theme="' + (phone ? 'dark' : 'light') + '">' + fixture.html);
      await p.addStyleTag({content: fixture.css});
      await p.addScriptTag({content: fixture.js});
      for (const label of ['Floor notes', 'Open plans']) {
        const button = p.getByRole('button', {name: label});
        assert.equal(await button.getAttribute('type'), 'button');
        if (phone) await button.locator('strong').tap();
        else await button.press('Enter');
        await p.getByRole('dialog').getByText('Replace the north window.').waitFor();
        if (process.env.SHOTS) await p.screenshot({animations: 'disabled', path: 'build/readiness/opener-' + (phone ? 'phone-' : 'desktop-') + label.split(' ')[0] + '.png'});
        await p.keyboard.press('Escape');
        await p.getByRole('dialog').waitFor({state: 'hidden'});
        if (!phone) await button.and(p.locator(':focus')).waitFor();
      }
    }
  } finally { await b.close(); }
})().catch(err => {console.error(err); process.exitCode = 1;});
