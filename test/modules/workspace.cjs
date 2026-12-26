// Exercise a single living tree. Re-rendering at each breakpoint can hide focus and state loss.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const base = path.resolve('build/site');
const origin = 'https://bauplan-ui.test/';

(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROME || '/usr/bin/google-chrome'});
  try {
    const page = await browser.newPage({viewport: {width: 1440, height: 980}, reducedMotion: 'reduce'});
    page.setDefaultTimeout(4000);
    await page.route(origin+'**', r => {
      const file = path.resolve(base, new URL(r.request().url()).pathname.slice(1));
      return file.startsWith(base+path.sep) && fs.existsSync(file) ? r.fulfill({path:file}) : r.abort();
    });
    const shot = async name => {
      if (process.env.VISUAL) await page.screenshot({path:`build/workspace/${name}.png`, fullPage:false});
    };
    await page.goto(origin+'layouts.html');
    await page.evaluate(() => document.fonts.ready);
    const stage = page.locator('.layout-stage');
    const range = page.locator('#available');
    const resize = width => range.evaluate((el, width) => {
      el.value = width;
      el.dispatchEvent(new Event('input',{bubbles:true}));
    }, width);
    const search = stage.locator('.bpu-data input[type=search]').first();
    const drawer = stage.locator('[data-bpu-toggle=drawer]');
    await shot('desktop');
    const columns = () => stage.locator('.bpu-grid').first().evaluate(grid => getComputedStyle(grid).gridTemplateColumns.split(' ').length);
    assert(!await drawer.isVisible());
    assert.equal(await columns(), 3);
    await search.fill('Atrium house');
    await search.focus();
    for (const width of [768, 390, 320, 993, 994, 1024]) {
      await resize(width);
      assert.equal(await drawer.isVisible(), width < 994);
      assert.equal(await columns(), width < 400 ? 1 : 3);
      assert.equal(await search.inputValue(), 'Atrium house');
      assert(await search.evaluate(el=>el === document.activeElement));
      assert(await stage.getByText('Atrium house', {exact:true}).isVisible());
      assert(await stage.locator('.mount').evaluate((m,w)=>m.clientWidth===w && m.scrollWidth<=w+1,width));
      await shot(`filtered-${width}`);
    }
    await search.fill('');
    await range.focus();
    await page.keyboard.press('End');
    await page.setViewportSize({width:390,height:844});
    await page.evaluate(()=>document.body.dataset.theme='dark');
    await page.waitForFunction(()=>Number(document.querySelector('#available').value)<390);
    await shot('phone');
    await stage.getByRole('button',{name:'Edit session'}).click();
    await stage.locator('dialog[open]').waitFor();
    await page.keyboard.press('Escape');
    await stage.locator('dialog[open]').waitFor({state:'hidden'});
    await page.setViewportSize({width:1440,height:980});
    for (const [component, selector, threshold] of [['columns','.bpu-regions',688], ['settings-layout','.bpu-setting',544]]) {
      await page.goto(origin+'components/'+component+'.html');
      const host=page.locator('#preview .mount');
      for(const width of [threshold,threshold-1,300]) {
        await host.evaluate((e,w)=>e.style.width=w+'px',width);
        assert.equal(await host.locator(selector).first().evaluate(e=>e.children[0].offsetTop === e.children[1].offsetTop),width>=threshold,component+' at '+width);
        assert(await host.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
      }
    }
    const examples = require('../../contract.json').components;
    const cases = [
      {ui:'cluster',children:[{ui:'card',children:[examples.settings_layout.example]}]},
      {ui:'stack',align:'center',children:[{ui:'card',children:[examples.columns.example]}]},
      {ui:'filter_bar',label:'Filters',filters:[examples.input_group.example,examples.select.example]},
      {ui:'filter_bar',label:'Filters',filters:[{ui:'field',label:'Vertragsverlängerungsdatum'},{ui:'field',label:'Status'}]}
    ];
    const html = require('node:child_process').execFileSync('bundle',['exec','ruby','-r./lib/bauplan_ui','-e',
      'JSON.parse(STDIN.read).each_with_index { |tree,i| puts %(<section>#{BauplanUI.render(tree, scope: "nested-#{i}")}</section>) }'],
      {input:JSON.stringify(cases),encoding:'utf8'});
    await page.evaluate(markup=>{document.body.innerHTML=markup},html);
    for(const width of [320,336,390,800]) {
      await page.setViewportSize({width,height:1100});
      const actual = await page.evaluate(()=>({
        widths:[...document.querySelectorAll('section > .bpu-stack .bpu-columns,.bpu-settings-layout')].map(e=>e.clientWidth),
        fields:[...document.querySelectorAll('.bpu-work-bar input')].map(e=>e.clientWidth),
        overflow:[...document.querySelectorAll('section,label:not(.bpu-sr)')].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.outerHTML.slice(0,90))
      }));
      assert.equal(actual.widths.length,2);
      assert(actual.widths.every(w=>w>240),JSON.stringify(actual));
      assert(actual.fields.every(w=>w>72),JSON.stringify(actual));
      assert.deepEqual(actual.overflow,[]);
      if(width===336)await shot('nested-336');
    }
    console.log('PASS: layout lab, state and focus retention, responsive region and setting boundaries');
  } finally { await browser.close(); }
})().catch(err=>{console.error(err); process.exitCode=1});
