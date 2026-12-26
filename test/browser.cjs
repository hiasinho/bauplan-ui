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
    await cmd('play');assert.equal(await p.locator('[data-cmd=play]').getAttribute('title'),'Pause');
    await cmd('skip-forward');assert.equal(await p.locator('[data-example=now] h2').textContent(),'Blue Meridian');
    await cmd('play');await cmd('repeat-2');assert(await p.isChecked('[data-cmd=repeat]'));
    await cmd('queue');assert.equal(await p.locator('#queue [data-track]').count(),3);await p.keyboard.press('Escape');
    await p.selectOption('#gallery [data-cmd=period]','month');assert.equal(await p.textContent('#gallery .tmb-metric .tmb-text'),'486,208');
    await p.fill('[name=invite]','sam@example.org');await click('[data-example=share] form button');assert.equal(await p.locator('#gallery .tmb-person').count(),4);
    await p.selectOption('#gallery .tmb-person:last-child select','remove');assert.equal(await p.locator('#gallery .tmb-person').count(),3);
    await cmd('custom');await p.fill('#accent','#ffee00');await p.fill('#radius','0');await p.selectOption('#surface','cool');
    await click('#custom [name=density][value=compact]+span');
    assert.equal(await p.locator('#gallery .tmb-panel').first().evaluate(el=>getComputedStyle(el).borderRadius),'0px');
    const [theme]=await Promise.all([p.waitForEvent('download'),cmd('theme-export')]);
    assert.match(fs.readFileSync(await theme.path(),'utf8'),/--control:32px/);
    await cmd('theme-reset');await click('#custom [data-cmd=close]');
    const [audio]=await Promise.all([p.waitForEvent('download'),cmd('export')]);assert.equal(fs.readFileSync(await audio.path()).subarray(0,4).toString(),'RIFF');
    await cmd('kit');const kit=JSON.parse(await p.textContent('#code>pre'));assert(kit.components.dialog);await p.keyboard.press('Escape');
    await p.keyboard.press('Control+k');await p.fill('#query','Badges');await p.keyboard.press('Enter');assert(await p.isVisible('#primitives'));
    await click('#primitives [data-cmd=inspect]');assert.equal(JSON.parse(await p.textContent('#code>pre')).ui,'cluster');await p.keyboard.press('Escape');
    await navigate('components');
    // Simulate a repeated asset evaluation, caching a page and replacing a Turbo fragment.
    await p.addScriptTag({path:'assets/timbre.js'});
    const open='.tmb-dialog > button';await click(open);await click('dialog[open] [data-tmb-close]:not([data-square])');
    assert(await p.locator(open).evaluate(e=>e===document.activeElement));
    await click(open);await p.evaluate(()=>{document.dispatchEvent(new Event('turbo:before-cache'));const el=document.querySelector('.tmb-dialog');el.replaceWith(el.cloneNode(true));document.dispatchEvent(new Event('turbo:morph'))});
    assert(!await p.isVisible('.tmb-dialog dialog'));await click(open);await p.keyboard.press('Escape');assert(!await p.isVisible('.tmb-dialog dialog'));
    await navigate('showcases');await p.fill('#tracks [data-cmd=filter]','blue');assert.equal(await p.locator('#tracks tbody tr:visible').count(),1);
    await cmd('settings');await p.fill('#settings input[name=display_name]','Updated');await cmd('save-profile');await p.fill('#settings input[name=display_name]','Another');await cmd('reset-profile');assert.equal(await p.inputValue('#settings input[name=display_name]'),'Updated');
    const extreme=await p.evaluate(()=>{
      const problems=[];
      for(const accent of ['#ffff00','#000000','#ffffff','#1747ad','#ff5526'])for(const surface of ['cool','warm','neutral'])for(const mode of ['dark','light']){
        document.body.dataset.theme=mode;document.querySelector('#theme-css').textContent=TimbreTheme.compile({accent,surface});
        const cs=getComputedStyle(document.body),val=n=>cs.getPropertyValue('--'+n).trim();
        if(TimbreTheme.contrast(val('accent'),val('on-accent'))<4.5||TimbreTheme.contrast(val('signal'),val('paper'))<3)problems.push([mode,accent,surface]);
      }return problems;
    });assert.deepEqual(extreme,[]);
    const grid=await p.evaluate(()=>{const el=document.createElement('div');el.className='tmb-grid';document.body.appendChild(el);for(let i=0;i<5;i++)el.appendChild(document.createElement('span'));const errors=[];for(const density of ['compact','standard','comfortable'])for(const columns of [2,3,4])for(const gap of ['none','xs','sm','md','lg','xl']){Object.assign(el.dataset,{columns,gap,density});if(getComputedStyle(el).gridTemplateColumns.split(' ').length!==columns)errors.push([density,columns,gap])}return errors});assert.deepEqual(grid,[]);
    assert.deepEqual(errors,[]);console.log('PASS: responsive layouts, WCAG axe scans, dialog/Turbo lifecycle, controls, search, downloads, theme contrast, 54 layout variants');
  }finally{await b.close()}
})().catch(err=>{console.error(err);process.exit(1)});
