const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const base=path.resolve('build/site');
const urls=Object.keys(require('../contract.json').components).map(id=>'components/'+id.replaceAll('_','-')+'.html');
urls.push('docs.html','themes.html','index.html','components.html','compositions.html');
(async()=>{
  const b=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome'});
  const origin='https://timbre.test/';
  async function local(p){
    await p.route(origin+'**',route=>{
      const file=path.resolve(base,new URL(route.request().url()).pathname.slice(1));
      if(!file.startsWith(base+path.sep)||!fs.existsSync(file))return route.abort();
      return route.fulfill({path:file});
    });
  }
  try {
    const failures=[];
    await Promise.all(Array.from({length:4},async(_,i)=>{
      const p=await b.newPage({reducedMotion:'reduce'});
      p.setDefaultTimeout(5000);await local(p);
      const report=msg=>failures.push([p.url().split('/').pop(),msg]);
      p.on('pageerror',err=>report(err.message));
      p.on('requestfailed',r=>report('failed: '+r.url().slice(0,100)));
      for(let j=i;j<urls.length;j+=4){
        const name=urls[j];
        await p.setViewportSize({width:1330,height:900});
        await p.goto(origin+name);
        await p.evaluate(()=>document.fonts.ready);
        const links=await p.evaluate(()=>[...document.links].map(el=>el.href).filter(url=>url.startsWith(location.origin)));
        for(const link of links)if(!fs.existsSync(path.resolve(base,new URL(link).pathname.slice(1))))report('bad link: '+link);
        const collisions=await p.evaluate(()=>{const ids=[...document.querySelectorAll('[id]')].map(e=>e.id);return ids.filter((id,i)=>ids.indexOf(id)!==i)});
        if(collisions.length)report({collisions});
        if(name.startsWith('components/')){
          const box=p.locator('#preview .sample');assert(await box.isVisible(),name);
          await box.locator('[data-lang="1"]').click();
          assert(JSON.parse(await box.locator('pre:visible code').last().textContent()).ui);
        }
        if(!process.env.FAST){
          await p.addScriptTag({path:require.resolve('axe-core/axe.min.js')});
          const issues=await p.evaluate(async()=>(await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})).violations.map(v=>[v.id,v.nodes.slice(0,2).map(n=>n.target[0]),v.nodes[0].failureSummary]));
          if(issues.length) report(issues);
        }
        for(const width of [320,390,800,1024,1440]){
          await p.setViewportSize({width,height:800});
          const delta=await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
          if(delta>1)report('overflow '+width+': '+delta+'px');
        }
      }
      await p.close();
    }));
    if(failures.length){console.error(JSON.stringify(failures,null,2));throw Error(failures.length+' docs issues')}
    const p=await b.newPage();p.setDefaultTimeout(3000);
    await local(p);await p.goto(origin+'index.html');
    await p.click('[data-site=start]');await p.waitForSelector('[data-site=start].is-on');await p.click('[data-site=pause]');
    await p.click('[data-site=invite]');await p.fill('#invite input','new@example.org');await p.click('#invite [type=submit]');assert.equal(await p.locator('[data-sample=team] .tmb-person').count(),4);
    await p.click('[data-sample-tab="2"]');assert(await p.locator('[data-sample-view="2"]').isVisible());
    await p.keyboard.press('Control+k');await p.fill('#finder input','combobox');await p.keyboard.press('Enter');await p.waitForURL('**/combobox.html');
    await p.click('article [data-site=tune]');await p.fill('#corners','0');await p.keyboard.press('Escape');
    await p.click('[data-site=mode]');assert.equal(await p.locator('body').getAttribute('data-theme'),'dark');
    console.log(`PASS: ${urls.length} static pages, JSON examples, links, unique IDs, 5 viewport sizes, home interactions and search${process.env.FAST?'':', axe WCAG A/AA'}`);
  }finally{await b.close()}
})().catch(err=>{console.error(err);process.exit(1)});
