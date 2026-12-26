// An application controls the content. BauplanUI owns the one button, ARIA and focus.
const {execFileSync} = require('node:child_process');
const assert = require('node:assert/strict');
const Ajv = require('ajv/dist/2020');
const engine = process.env.OPENER_ENGINE || 'chromium';
const {chromium, firefox, webkit} = require('playwright-core');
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
  %i[button bare block].each do |appearance|
    BauplanUI.register_opener :"#{appearance}_note", appearance:, required: {note: :text} do |n|
      span(class: 'site-note') { strong { plain n[:label] }; span { plain n[:note] } }
    end
  end
  BauplanUI.register_opener(:bare_dot, appearance: :bare) { |_| span(class: 'site-dot') }
  long = 'Replace the north window before the plaster arrives and check Donaudampfschifffahrtsgesellschaftskapitaen.'
  gallery = %w[button bare block].map do |appearance|
    note = ->(label, **rest) { {ui: :"#{appearance}_note", label: "#{appearance} #{label}", note: 'North window', **rest} }
    items = [{label: 'Rename'}, {label: 'Archive'}]
    {ui: :card, title: appearance, children: [
      {ui: :popover, id: "#{appearance}-popover", trigger: note.('popover'), children: [
        {ui: :text, text: 'Inside popover'},
        {ui: :dropdown_menu, id: "#{appearance}-nested", trigger: note.('nested'), items:}]},
      {ui: :dialog, id: "#{appearance}-dialog", title: 'Plans', trigger: note.('dialog'), children: content},
      {ui: :dropdown_menu, id: "#{appearance}-menu", trigger: note.('menu'), items:},
      {ui: :drawer, id: "#{appearance}-drawer", title: 'Plans', trigger: note.('drawer', note: long), children: content},
      {ui: :popover, id: "#{appearance}-off", trigger: note.('off', disabled: true), children: content},
      {ui: :cluster, children: [
        {ui: :popover, id: "#{appearance}-row", trigger: note.('row'), children: content},
        {ui: :button, label: "Beside #{appearance}"}]}
    ]}
  end
  gallery << {ui: :popover, id: 'dot', trigger: {ui: :bare_dot, label: 'Dot'}, children: content}
  gallery << {ui: :button_group, id: 'mixed', label: 'Options', children: [
    {ui: :button, label: 'Edit'},
    {ui: :popover, trigger: {ui: :bare_dot, label: 'More'}, children: content}
  ]}
  gallery << {ui: :fieldset, id: 'locked', label: 'Locked review', disabled: true, children: [
    {ui: :hover_card, id: 'locked-hover', trigger: {ui: :bare_dot, label: 'Preview'}, children: content},
    {ui: :context_menu, id: 'locked-menu', trigger: {ui: :bare_dot, label: 'Options'}, items: [{label: 'Open'}]}
  ]}
  puts JSON.generate(tree:, schema: BauplanUI.schema, html: BauplanUI.render(tree),
                     gallery: BauplanUI.render({ui: :form, url: '/plans', method: :post, children: gallery}, scope: 'gallery'),
                     css: BauplanUI.asset('css'), js: BauplanUI.asset('js'))
`], {encoding: 'utf8', maxBuffer: 4 * 1024 * 1024}));
const shots = process.env.SHOTS_DIR || 'build/readiness/' + engine;
const validate = new Ajv({strict: true}).compile(fixture.schema);
assert(validate(fixture.tree));
assert(!validate({...fixture.tree.children[0], trigger: {ui:'floor_marker', label:'Open'}}));

// The project styles its own content; every size and state of the control comes from the library.
const projectCss = `.site-note { display:grid; gap:2px; padding:8px 10px; border-inline-start:3px solid var(--bpu-accent) }
  .site-dot { display:block; width:10px; height:10px; border-radius:50%; background:var(--bpu-accent) }`;

async function appearances(b, phone) {
  const theme = phone ? 'dark' : 'light';
  const context = await b.newContext({viewport: {width: phone ? 360 : 1000, height: 900}, hasTouch: phone, isMobile: phone && engine !== 'firefox'});
  const p = await context.newPage();
  p.setDefaultTimeout(3000);
  await p.setContent('<!doctype html><meta name="viewport" content="width=device-width"><body class="bpu" data-theme="' + theme + '">' + fixture.gallery);
  await p.addStyleTag({content: fixture.css + projectCss});
  await p.addScriptTag({content: fixture.js});
  await p.evaluate(() => {
    window.submits = 0;
    document.querySelector('form').addEventListener('submit', e => { e.preventDefault(); window.submits++; });
  });
  assert.equal(await p.evaluate(() => matchMedia('(pointer:coarse)').matches), phone);
  const shot = name => process.env.SHOTS && p.screenshot({animations: 'disabled', fullPage: true,
    path: `${shots}/opener-appearance-${phone ? 'phone' : 'desktop'}-${name}.png`});
  const button = id => p.locator(`#${id} > button`);
  const floor = phone ? 44 : 24;
  await shot('rest');

  const measure = id => button(id).evaluate(el => {
    const box = el.getBoundingClientRect(), wrap = el.parentElement.getBoundingClientRect(), style = getComputedStyle(el);
    const body = el.firstElementChild.getBoundingClientRect();
    const area = el.parentElement.parentElement, pad = getComputedStyle(area);
    return {width: box.width, height: box.height, wrap: [wrap.width, wrap.height], body: [body.width, body.height],
      available: area.clientWidth - parseFloat(pad.paddingLeft) - parseFloat(pad.paddingRight),
      chrome: [style.borderTopWidth, style.paddingLeft, style.backgroundColor, style.boxShadow]};
  });
  const near = (a, e, message) => assert(Math.abs(a - e) <= 1, `${theme} ${message}: ${a} is not ${e}`);
  const none = ['0px', '0px', 'rgba(0, 0, 0, 0)', 'none'];
  for (const part of ['popover', 'dialog', 'menu', 'drawer', 'row']) {
    const bare = await measure('bare-' + part), block = await measure('block-' + part);
    assert.deepEqual(bare.chrome, none);
    assert.deepEqual(block.chrome, none);
    near(bare.wrap[0], bare.width, part + ' bare wrapper fits button');
    near(bare.width, bare.body[0], part + ' bare fits its content');
    if (part !== 'drawer') assert(bare.width < bare.available / 2, part + ' bare does not stretch');
    near(block.width, block.available, part + ' block fills');
    near(block.body[0], block.width, part + ' block content fills');
    for (const box of [bare, block]) {
      near(box.wrap[1], box.height, part + ' wrapper adds no height');
      near(box.height, Math.max(floor, box.body[1]), part + ' height');
    }
  }
  const dot = await measure('dot');
  assert.deepEqual([dot.width, dot.height], [floor, floor], 'small content still gives a usable target');
  const center = async selector => p.locator(selector).evaluate(el => {
    const rect = el.getBoundingClientRect();
    return [rect.x + rect.width / 2, rect.y + rect.height / 2];
  });
  const point = await center('#dot .site-dot'), hit = await center('#dot button');
  near(point[0], hit[0], 'dot centered horizontally');
  near(point[1], hit[1], 'dot centered vertically');
  near((await center('#mixed > button'))[1], (await center('#mixed .site-dot'))[1], 'mixed controls aligned');
  assert(await p.locator('#mixed > button').evaluate(el => parseFloat(getComputedStyle(el).borderTopRightRadius) > 0));
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'long words wrap');

  for (const appearance of ['bare', 'block']) {
    const id = part => `${appearance}-${part}`;
    const press = async target => phone ? target.tap() : target.click();
    for (const [part, role] of [['popover', 'dialog'], ['dialog', 'dialog'], ['menu', 'menu'], ['drawer', 'dialog']]) {
      const popup = p.locator(`#${id(part)} > [role=${role}], #${id(part)} > dialog`);
      const open = [() => press(button(id(part)).locator('strong'))];
      if (!phone) open.push(() => button(id(part)).press('Enter'), () => button(id(part)).press('Space'));
      for (const act of open) {
        await act();
        await popup.waitFor();
        await p.keyboard.press('Escape');
        await popup.waitFor({state: 'hidden'});
        await button(id(part)).and(p.locator(':focus')).waitFor();
      }
    }
    // A chromeless opener inside a chromeless opener's popover.
    await press(button(id('popover')));
    await press(button(id('nested')));
    await p.locator(`#${id('nested')} > [role=menu]`).waitFor();
    assert.equal(await button(id('popover')).getAttribute('aria-expanded'), 'true');
    await shot(appearance + '-nested');
    await p.keyboard.press('Escape');
    await button(id('nested')).and(p.locator(':focus')).waitFor();
    await p.keyboard.press('Escape');
    await button(id('popover')).and(p.locator(':focus')).waitFor();

    assert.equal(await button(id('off')).isDisabled(), true);
    await button(id('off')).click({force: true});
    assert.equal(await p.locator(`#${id('off')} > [role=dialog]`).isVisible(), false);

    // Reach the opener with Tab, skipping the disabled one, and check the drawn ring.
    await button(id('drawer')).focus();
    await p.keyboard.press('Tab');
    await button(id('row')).and(p.locator(':focus-visible')).waitFor();
    const ring = await button(id('row')).evaluate(el => {
      const s = getComputedStyle(el), probe = document.createElement('i');
      probe.style.color = 'var(--focus)';
      el.parentElement.append(probe);
      const focus = getComputedStyle(probe).color;
      probe.remove();
      return [s.outlineStyle, s.outlineWidth, s.outlineOffset, s.outlineColor === focus];
    });
    assert.deepEqual(ring, ['solid', '2px', '2px', true]);
    await shot(appearance + '-focus');
  }
  if (!phone) {
    // A fieldset disables buttons without setting their own disabled property.
    const hover = button('locked-hover');
    assert(await hover.isDisabled());
    await p.clock.install();
    await hover.hover();
    await p.clock.fastForward(500);
    assert.equal(await hover.getAttribute('aria-expanded'), 'false');
    const menu = button('locked-menu');
    const rightClick = el => el.dispatchEvent(new MouseEvent('contextmenu', {bubbles: true, cancelable: true}));
    assert(await menu.evaluate(rightClick), 'a disabled menu must not consume the native context menu');
    assert.equal(await menu.getAttribute('aria-expanded'), 'false');
    await p.locator('#locked').evaluate(el => { el.disabled = false; });
    assert.equal(await menu.evaluate(rightClick), false);
    await p.locator('#locked-menu [role=menu]').waitFor();
    await p.keyboard.press('Escape');
  }
  assert.equal(await p.evaluate(() => window.submits), 0, 'openers never submit the surrounding form');
  await context.close();
}

(async () => {
  const b = await ({chromium, firefox, webkit})[engine].launch(engine === 'chromium'
    ? {executablePath: process.env.CHROME || '/usr/bin/google-chrome'} : {});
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
        if (process.env.SHOTS) await p.screenshot({animations: 'disabled', path: shots + '/opener-' + (phone ? 'phone-' : 'desktop-') + label.split(' ')[0] + '.png'});
        await p.keyboard.press('Escape');
        await p.getByRole('dialog').waitFor({state: 'hidden'});
        if (!phone) await button.and(p.locator(':focus')).waitFor();
      }
    }
    for (const phone of [false, true]) await appearances(b, phone);
  } finally { await b.close(); }
})().catch(err => {console.error(err); process.exitCode = 1;});
