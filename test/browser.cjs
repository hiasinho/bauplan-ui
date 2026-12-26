const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const fs=require('node:fs');
(async()=>{
  const b=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome'});
  try {
    const p=await b.newPage({reducedMotion:'reduce'}), errors=[];
    p.on('pageerror',e=>{errors.push(e.message);console.error(e)});
    p.setDefaultTimeout(3000);
    await p.goto('file://'+process.cwd()+'/build/index.html');
    const click=sel=>p.locator(sel).first().click(), cmd=name=>click(`[data-cmd="${name}"]`);
    const navigate=id=>click(`.nav [data-page=${id}]`);
    await p.addScriptTag({path:require.resolve('axe-core/axe.min.js')});
    for(const mode of ['light','dark']){
      if(mode==='dark')await cmd('dark');
      for(const id of ['gallery','primitives','components','showcases']){
        await navigate(id);
        assert.equal(await p.textContent('.toast'), '', 'page navigation should not announce a demo button press');
        const violations=await p.evaluate(async()=>(await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})).violations.map(v=>[v.id,v.nodes.slice(0,3).map(n=>n.target[0]),v.nodes[0].failureSummary]));
        if(violations.length) errors.push({mode,id,violations});
        for(const width of [320,375,660,680,768,960,1060,1250]){
          await p.setViewportSize({width,height:900});
          assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`${id} overflows at ${width}`);
        }
      }
    }
    await cmd('dark');await navigate('gallery');
    const title=()=>p.locator('[data-example=now] h2').textContent();
    await cmd('play');assert.equal(await p.locator('[data-cmd=play]').getAttribute('title'),'Pause walkthrough');
    assert.equal(await p.locator('.bpu-plan').getAttribute('data-view'),'plan','a walkthrough should show the floor plan');
    await cmd('skip-forward');assert.equal(await title(),'Garden court');
    assert.match(await p.locator('.bpu-plan svg').getAttribute('aria-label'),/^Floor plan of Garden court/);
    await cmd('play');await cmd('repeat-2');assert(await p.isChecked('[data-cmd=repeat]'));
    await p.fill('.bpu-walk input','2');assert.equal(await p.textContent('.bpu-walk span'),'Courtyard · 49 m²');
    assert.equal(await p.locator('.bpu-room[data-current] text').textContent(),'3');
    await cmd('plan');assert(await p.isVisible('.bpu-plan img'));
    await cmd('projects');assert.equal(await p.locator('#projects [data-project]').count(),3);await p.keyboard.press('Escape');
    await click('#gallery [data-project]');assert.equal(await title(),'Glass pavilion');
    await p.selectOption('#gallery [data-cmd=period]','month');assert.equal(await p.textContent('#gallery .bpu-metric .bpu-text'),'212');
    await p.fill('[name=invite]','sam@example.org');await click('[data-example=share] form button');assert.equal(await p.locator('#gallery .bpu-person').count(),4);
    await p.selectOption('#gallery .bpu-person:last-child select','remove');assert.equal(await p.locator('#gallery .bpu-person').count(),3);
    await cmd('custom');await p.fill('#accent','#ffee00');await p.fill('#radius','0');await p.selectOption('#surface','cool');
    await click('#custom [name=density][value=compact]+span');
    assert.equal(await p.locator('#gallery .bpu-panel').first().evaluate(el=>getComputedStyle(el).borderRadius),'0px');
    const [theme]=await Promise.all([p.waitForEvent('download'),cmd('theme-export')]);
    assert.match(fs.readFileSync(await theme.path(),'utf8'),/--control:32px/);
    await cmd('theme-reset');await click('#custom [data-cmd=close]');
    const exported=async(format)=>{
      await click(`[data-example=export] [name=format][value=${format}]+span`);
      const [file]=await Promise.all([p.waitForEvent('download'),cmd('export')]);
      return {name:file.suggestedFilename(),text:fs.readFileSync(await file.path(),'utf8')};
    };
    const plan=await exported('svg');assert.equal(plan.name,'glass-pavilion-plan.svg');assert.match(plan.text,/1:100 at 100% print size · 170 m²/);
    assert(await p.evaluate(svg=>!new DOMParser().parseFromString(svg,'image/svg+xml').querySelector('parsererror'),plan.text),'plan drawing is well-formed');
    const schedule=await exported('csv');assert.equal(schedule.name,'glass-pavilion-schedule.csv');assert.match(schedule.text,/Exhibition hall,12,7,84\r\n/);assert.match(schedule.text,/Total,,,170/);
    await p.selectOption('[data-example=export] select','50');
    const data=JSON.parse((await exported('json')).text);assert.equal(data.scale,'1:50');assert.equal(data.totalArea,170);assert.equal(data.rooms.length,5);
    await cmd('kit');const kit=JSON.parse(await p.textContent('#code>pre'));assert(kit.components.dialog);
    // The release adds a third button when the ZIP is embedded.
    await p.locator('#code [data-cmd=source]').evaluate(el=>el.hidden=false);
    for(const [width,height] of [[390,844],[320,640],[1250,900]]){
      await p.setViewportSize({width,height});
      assert(await p.locator('#code').evaluate(dialog=>{
        const actions=dialog.querySelector('.dialog-actions'), contract=dialog.querySelector(':scope > pre');
        return actions.getBoundingClientRect().bottom<=dialog.getBoundingClientRect().bottom &&
          contract.clientHeight>=55 && dialog.scrollWidth<=dialog.clientWidth;
      }), 'Agent kit must keep actions and a usable code pane visible at '+width);
    }
    await p.keyboard.press('Escape');
    await p.keyboard.press('Control+k');await p.fill('#query','Badges');await p.keyboard.press('Enter');assert(await p.isVisible('#primitives'));
    await click('#primitives [data-cmd=inspect]');assert.equal(JSON.parse(await p.textContent('#code>pre')).ui,'cluster');await p.keyboard.press('Escape');
    await navigate('components');
    // Simulate a repeated asset evaluation, caching a page and replacing a Turbo fragment.
    await p.addScriptTag({path:'assets/bauplan-ui.js'});
    const open='.bpu-dialog > button';await click(open);await click('dialog[open] [data-bpu-close]:not([data-square])');
    assert(await p.locator(open).evaluate(e=>e===document.activeElement));
    await click(open);await p.evaluate(()=>{document.dispatchEvent(new Event('turbo:before-cache'));const el=document.querySelector('.bpu-dialog');el.replaceWith(el.cloneNode(true));document.dispatchEvent(new Event('turbo:morph'))});
    assert(!await p.isVisible('.bpu-dialog dialog'));await click(open);await p.keyboard.press('Escape');assert(!await p.isVisible('.bpu-dialog dialog'));
    await navigate('showcases');await p.fill('#register [data-cmd=filter]','garden');assert.equal(await p.locator('#register tbody tr:visible').count(),1);
    await cmd('settings');await p.fill('#settings input[name=display_name]','Updated');await cmd('save-profile');await p.fill('#settings input[name=display_name]','Another');await cmd('reset-profile');assert.equal(await p.inputValue('#settings input[name=display_name]'),'Updated');
    await p.selectOption('#settings [name=scale]','200');await cmd('save-profile');assert.equal(await p.inputValue('[data-example=export] select'),'200');
    await cmd('register');await p.fill('#register [data-cmd=filter]','');await click('#register [data-cmd=open-0]');assert(await p.isVisible('#gallery'));assert.equal(await title(),'West studio');
    assert.doesNotMatch(await p.evaluate(()=>document.title+document.body.textContent.replace(/const (MEDIA|DEMO)=[\s\S]*$/,'')),/timbre/i);
    const extreme=await p.evaluate(()=>{
      const problems=[];
      for(const accent of ['#ffff00','#000000','#ffffff','#1747ad','#ff5526'])for(const surface of ['cool','warm','neutral'])for(const mode of ['dark','light']){
        document.body.dataset.theme=mode;document.querySelector('#theme-css').textContent=BauplanUITheme.compile({accent,surface});
        const cs=getComputedStyle(document.body),val=n=>cs.getPropertyValue('--'+n).trim();
        if(BauplanUITheme.contrast(val('accent'),val('on-accent'))<4.5||BauplanUITheme.contrast(val('signal'),val('paper'))<3)problems.push([mode,accent,surface]);
      }return problems;
    });assert.deepEqual(extreme,[]);
    const grid=await p.evaluate(()=>{const el=document.createElement('div');el.className='bpu-grid';document.body.appendChild(el);for(let i=0;i<5;i++)el.appendChild(document.createElement('span'));const errors=[];for(const density of ['compact','standard','comfortable'])for(const columns of [2,3,4])for(const gap of ['none','xs','sm','md','lg','xl']){Object.assign(el.dataset,{columns,gap,density});if(getComputedStyle(el).gridTemplateColumns.split(' ').length!==columns)errors.push([density,columns,gap])}return errors});assert.deepEqual(grid,[]);
    assert.deepEqual(errors,[]);console.log('PASS: responsive layouts, WCAG axe scans, dialog/Turbo lifecycle, controls, search, walkthrough and project exports, downloads, theme contrast, 54 layout variants');
  }finally{await b.close()}
})().catch(err=>{console.error(err);process.exit(1)});
