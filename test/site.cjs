const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const base=path.resolve('build/site');
const urls=Object.keys(require('../contract.json').components).map(id=>'components/'+id.replaceAll('_','-')+'.html');
urls.push('changelog.html','layouts.html','verify.html','forms.html','icons.html','actions.html','docs.html','themes.html','index.html','components.html','compositions.html');
// Served as written, so agents read the same text on Pages as in the gem.
const playbook='docs/APPLICATIONS.md',skill='skills/bauplan-ui/SKILL.md';
const projectDocs=['docs/COMPONENTS.md','stylelint/README.md'];
const text=file=>fs.readFileSync(path.join(base,file),'utf8');
for(const file of [playbook,skill,'AGENT.md','README.md',...projectDocs])assert(fs.readFileSync(path.join(base,file)).equals(fs.readFileSync(file)),file+' is not published verbatim');
for(const file of [playbook,skill,'AGENT.md','README.md','llms.txt',...projectDocs]){
  for(const [,href] of text(file).matchAll(/\]\(([^)\s]+)\)/g)){
    if(/^(https?:|#)/.test(href))continue;
    assert(fs.existsSync(path.resolve(base,path.dirname(file),href.split('#')[0])),file+' links to missing '+href);
  }
}
const history=JSON.parse(text('changelog.json'));
assert.deepEqual(history,require('../site/changelog.json'));
for(const file of ['docs.html','README.md','llms.txt',skill,playbook])
  assert.doesNotMatch(text(file),/migrating\.md|upgrade from|rewriting an existing screen/i,file);
assert.equal(history[0].version,JSON.parse(text('contract.json')).version);
for(const ext of ['html','json'])assert(text('llms.txt').includes('/changelog.'+ext));
const prompt=text('install.txt').trimEnd();
assert(prompt.includes('gem "bauplan_ui", github: "hiasinho/bauplan-ui", tag: "v'+JSON.parse(text('contract.json')).version+'"'));
for(const step of ['bundle install','bundle exec bauplan-ui install',skill,'BauplanUI::Helper','/bauplan-ui/bauplan-ui.css','/bauplan-ui/bauplan-ui.js','bundle exec bauplan-ui doctor','bundle exec bauplan-ui verify','<%= bauplan_ui('])assert(prompt.includes(step),step);
assert(text('en.yml').includes('bauplan_ui:') && text('en.yml').includes('jump_unread:'));
assert(text('verify.html').includes('plugins: [rubocop-bauplan_ui]'));
for(const phrase of ['guide screens', '--kind screen,layout,group','id="rails-layouts"','ui: :app_shell','examples/decision_dialog.rb'])
  assert(text('docs.html').includes(phrase), phrase);
assert(text('verify.html').includes('BauplanUI.lint_html(response.body)'));
assert(text('themes.html').includes('BauplanUITheme.compile(settings)'));
const tokens=JSON.parse(text('tokens.json'));
assert.deepEqual(tokens,JSON.parse(text('contract.json')).component_tokens);
assert(!JSON.parse(text('contract.json')).components.revision_board);
assert(text('llms.txt').includes('/tokens.json') && text('llms.txt').includes('/docs/COMPONENTS.md'));
for(const key of Object.keys(tokens))assert(text('themes.html').includes('<code>'+key+'</code>'),key);
assert(text('forms.html').includes('turbo_stream_action_tag'));
assert(text('forms.html').includes('Action Cable'));
assert(text('verify.html').includes('checkFocus(page)'));
assert(text('docs.html').includes('dialog_data:'));
assert(prompt.includes('data-bpu-fields'));
assert(text('llms.txt').includes('forms.html#native'));
for (const part of ['id="openers"', 'appearance: :bare', 'render_phlex PlanCard.new', 'numbering guide'])
  assert(text('docs.html').includes(part), part);
for(const link of [playbook,skill,'install.txt','en.yml','verify.html#rubocop','contract/form.json','contract/conditional.json'])assert(text('llms.txt').includes('https://hiasinho.github.io/bauplan-ui/'+link),'llms.txt misses '+link);
(async()=>{
  const b=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome'});
  const origin='https://bauplan-ui.test/';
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
          if(process.env.VISUAL && (name.startsWith('components/') || name==='forms.html') && [390,1440].includes(width)){
            const theme=width===390?'dark':'light';
            await p.evaluate(theme=>{document.body.dataset.theme=theme},theme);
            await p.locator(name==='forms.html'?'.form-lab':'#preview .preview').screenshot({
              path:path.join('build','visual',theme,path.basename(name,'.html')+'.png'),animations:'disabled'
            });
          }
        }
      }
      await p.close();
    }));
    // A small viewport does not match (pointer:coarse) on a desktop browser.
    // Keep a separate set of phone captures so desktop-pointer comparisons
    // against older releases remain meaningful.
    await Promise.all(Array.from({length:3},async(_,i)=>{
      const p=await b.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,reducedMotion:'reduce'});
      await local(p);
      p.on('pageerror',err=>failures.push([p.url(),err.message]));
      for(let j=i;j<urls.length;j+=3){
        const name=urls[j];
        await p.goto(origin+name);
        await p.evaluate(()=>{document.body.dataset.theme='dark';return document.fonts.ready});
        for(const width of [320,390]){
          await p.setViewportSize({width,height:844});
          const metrics=await p.evaluate(()=>[matchMedia('(pointer:coarse)').matches,document.documentElement.scrollWidth]);
          if(!metrics[0]||metrics[1]>width+1)failures.push([name,'touch at '+width,metrics]);
        }
        if(process.env.VISUAL && name.startsWith('components/')){
          await p.locator('#preview .preview').screenshot({path:path.join('build','touch',path.basename(name,'.html')+'.png'),animations:'disabled'});
        }
      }
      await p.close();
    }));
    if(failures.length){console.error(JSON.stringify(failures,null,2));throw Error(failures.length+' docs issues')}
    const p=await b.newPage();p.setDefaultTimeout(3000);
    await local(p);
    await p.goto(origin+'index.html');
    for(const width of [791,961,1121,1171,1280]){
      await p.setViewportSize({width,height:800});
      assert(await p.locator('.top-inner').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'crowded header at '+width);
    }
    await p.locator('.release').press('Enter');
    await p.waitForURL('**/changelog.html');
    assert.equal(await p.locator('.top nav [aria-current]').textContent(),'Changelog');
    assert.deepEqual(await p.locator('.revision').evaluateAll(entries=>entries.map(el=>({
      version:el.id.slice(1),date:el.querySelector('time').dateTime,title:el.querySelector('h2').textContent,
      changes:Object.fromEntries([...el.querySelectorAll('[data-change]')].map(group=>[
        group.dataset.change,[...group.querySelectorAll('li')].map(li=>li.textContent)
      ]))
    }))),JSON.parse(JSON.stringify(history).replaceAll('`','')));
    for(const {version} of history){
      const entry=p.locator(`[id="v${version}"]`);
      assert.equal(await entry.locator('header a').first().getAttribute('href'),'#v'+version);
      assert.equal(await entry.locator('header .text-link').getAttribute('href'),'https://github.com/hiasinho/bauplan-ui/releases/tag/v'+version);
    }
    const filter=p.getByLabel('Filter by change type');
    for(const type of ['added','changed','fixed','removed']){
      await filter.selectOption(type);
      const n=history.filter(entry=>entry.changes[type]).length;
      assert(n>0);
      assert.equal(await p.locator('.revision:visible').count(),n);
      assert.equal(await p.locator('[data-change]:visible').count(),n);
      assert.equal(await p.locator(`[data-change="${type}"]:visible`).count(),n);
    }
    await p.keyboard.press('Control+k');
    await p.fill('#finder input','render_phlex');
    await p.keyboard.press('Enter');
    await p.waitForURL('**/changelog.html#v2.5.0');
    assert(!await p.locator('#finder').isVisible());
    assert.equal(await filter.inputValue(),'all');
    assert(await p.locator('[id="v2.5.0"]').isVisible());
    const plain=await b.newPage({javaScriptEnabled:false,viewport:{width:320,height:760}});
    await local(plain);
    await plain.goto(origin+'changelog.html#v1.2.1');
    assert.equal(await plain.locator('.revision:visible').count(),history.length);
    assert(!await plain.locator('#change-filter').isVisible());
    await plain.close();
    await p.goto(origin+'themes.html#project');
    const lanes=p.locator('#project .bpu-revisions-lane');
    assert.equal(await lanes.count(),3);
    await p.emulateMedia({forcedColors:'active'});
    assert(await lanes.evaluateAll(els=>els.every(el=>parseFloat(getComputedStyle(el).borderWidth)>0)));
    await p.emulateMedia({forcedColors:'none'});
    const notes=p.getByRole('button',{name:'Read notes'});
    await notes.press('Enter');
    await p.getByRole('dialog',{name:'Review notes'}).waitFor();
    await p.keyboard.press('Escape');
    assert(await notes.evaluate(el=>document.activeElement===el));
    await p.setViewportSize({width:320,height:680});
    await p.locator('#tokens details').evaluateAll(groups=>groups.forEach(el=>el.open=true));
    assert(await p.evaluate(()=>document.documentElement.scrollWidth===innerWidth));
    assert.equal(await p.locator('#tokens dt').count(),Object.keys(tokens).length);
    await p.goto(origin+'components/pagination.html');
    const pager=p.locator('#preview .bpu-pages');
    for(const width of [1280,390,320]){
      await p.setViewportSize({width,height:800});
      assert.equal(await pager.locator('.bpu-pages-list').isVisible(),width>800);
      assert(await pager.evaluate(n=>n.offsetWidth>200 && n.scrollWidth<=n.clientWidth+1));
      await pager.locator('[data-bpu-step=next]').click();
      assert.equal(await pager.locator('[aria-current=page]').innerText(),'7');
      assert.match(await pager.innerText(),/151–175/);
      await pager.locator('[data-bpu-step=prev]').click();
    }
    await p.setViewportSize({width:1280,height:800});
    const million=p.locator('nav[aria-label="Event pages"]');
    await million.locator('[data-bpu-step=next]').click();
    assert.equal(await million.locator('[aria-current=page]').innerText(),'499999');
    const revisions=p.locator('nav[aria-label="Revision pages"]');
    await revisions.locator('[data-bpu-step=next]').click();
    assert.match(await revisions.innerText(),/21–30/);
    for (const [component,selector] of [['separator','hr.bpu-separator'],['marker','.bpu-marker'],['grid','.bpu-grid']]){
      await p.goto(origin+'components/'+component+'.html');
      assert(await p.locator(selector).first().evaluate(n=>n.offsetWidth>260),component+' collapsed');
    }
    await p.goto(origin+'components/button-group.html');
    assert(await p.locator('[data-orientation=vertical] [data-square]').first().evaluate(n=>n.offsetWidth===n.offsetHeight));
    assert(await p.locator('.bpu-button-group[data-full]').first().evaluate(n=>[...n.querySelectorAll('.bpu-btn-body')].every(b=>b.offsetHeight<26)));
    await p.goto(origin+'components/grid.html');
    assert(await p.locator('.bpu-grid > .bpu-panel').first().evaluate(n=>n.offsetTop===n.nextElementSibling.offsetTop && n.querySelector('.bpu-badge').offsetWidth<n.offsetWidth*0.7));
    await p.goto(origin+'components/alert-dialog.html');
    await p.evaluate(()=>document.body.dataset.theme='dark');
    await p.locator('#preview [data-bpu-opener]').click();
    assert(await p.locator('dialog[open]').evaluate(n=>parseFloat(getComputedStyle(n,'::backdrop').backgroundColor.match(/[\d.]+/)[0])<64));
    await p.keyboard.press('Escape');
    await p.setViewportSize({width:390,height:844});
    await p.goto(origin+'components/questionnaire.html');
    assert(await p.locator('.bpu-q-prompt + .bpu-q-options:visible').first().evaluate(n=>n.getBoundingClientRect().top-n.previousElementSibling.getBoundingClientRect().bottom>=5));
    await p.goto(origin+'components/message-scroller.html');
    assert(await p.locator('#preview .bpu-scroller-jump').evaluate(n=>n.getBoundingClientRect().top>=n.previousElementSibling.getBoundingClientRect().bottom));
    await p.goto(origin+'components/data-table.html');
    assert(await p.locator('#preview .bpu-data-steps').evaluate(n=>n.firstElementChild.offsetTop===n.lastElementChild.offsetTop&&n.offsetWidth<100));
    await p.setViewportSize({width:1280,height:800});
    await p.goto(origin+'forms.html');
    const visitName = p.locator('#visit_name');
    const fieldHeight = () => visitName.evaluate(input=>input.offsetHeight);
    const styled = await fieldHeight();
    await visitName.fill('Roof garden');
    await p.selectOption('#visit_zone',{label:'Edinburgh'});
    assert.equal(await p.locator('#visit-value').textContent(),'Europe/London');
    await p.locator('#field-style').press('Space');
    assert(await fieldHeight()<styled);
    assert.equal(await visitName.inputValue(),'Roof garden');
    assert.equal(await p.locator('#visit_zone').evaluate(select=>select.selectedOptions[0].text),'Edinburgh');
    await p.selectOption('#visit_zone',{label:'Tokyo'});
    assert.equal(await p.locator('#visit-value').textContent(),'Asia/Tokyo');
    await p.locator('#field-style').press('Space');
    assert.equal(await fieldHeight(),styled);
    await p.fill('#project_name','Atrium <east>');
    await p.locator('#project_public').press('Space');
    await p.click('#project_tag_ids-trigger');
    await p.getByText('Landscape',{exact:true}).click();
    await p.keyboard.press('Escape');
    await p.click('#project-preview [type=submit]');
    assert.deepEqual(JSON.parse(await p.locator('.form-lab .params code').textContent()),{
      name:'Atrium <east>',status:'draft',tag_ids:['','3','8'],public:'0'
    });
    await p.goto(origin+'actions.html');
    assert(await p.locator('.sample > .snippet').evaluateAll(nodes=>nodes.length>0&&nodes.every(n=>getComputedStyle(n).margin==='0px')));
    await p.goto(origin+'verify.html');
    await p.locator('#repair summary').focus();
    await p.keyboard.press('Enter');
    assert(await p.locator('#repair .snippet').first().isVisible());
    assert.equal(JSON.parse(fs.readFileSync(path.join(base,'schema.json'))).$schema, 'https://json-schema.org/draft/2020-12/schema');
    // Relative links keep working from disk and under the Pages subpath.
    await p.goto(origin+'docs.html');
    for(const file of [playbook,skill])assert(await p.locator(`article a[href="${file}"]`).count(),'docs.html does not link '+file);
    await p.goto(origin+'components/form.html');
    assert(await p.locator('article a[href="../forms.html"]').count());
    assert.match(await p.locator('article').innerText(),/contract form --compact/);
    for(const [term,file] of [['playbook',playbook],['agent skill',skill],['changelog','changelog.html'],['v2.4.0','changelog.html#v2.4.0']]){
      await p.keyboard.press('Control+k');await p.fill('#finder input',term);
      assert.equal(await p.locator('.results a').first().getAttribute('href'),'../'+file);
      await p.keyboard.press('Escape');
    }
    await p.goto(origin+'forms.html');
    assert.match(await p.locator('#independent ~ .snippet').first().innerText(),/ui: :conditional/);
    assert.match(await p.locator('article').innerText(),/does not store drafts across reload/);
    assert(await p.locator('#steps').count());
    assert.match(await p.locator('article').innerText(),/focus_errors: true/);
    await p.goto(origin+'components/form-steps.html');
    const flow=p.locator('#preview form');
    assert(await flow.count());
    assert.equal(JSON.parse(await p.locator('#preview pre code').last().textContent()).children[0].ui,'form_steps');
    assert.equal(await flow.locator('[data-bpu-step-title]:visible').count(),1);
    await p.goto(origin+'components/conditional.html');
    const visit=p.locator('#preview .bpu-conditional');
    assert(await visit.isVisible());
    await p.locator('#preview #site-visit').press('Space');
    assert(!await visit.isVisible()&&await visit.evaluate(n=>n.disabled));
    await p.goto(origin+'icons.html');await p.fill('#icon-search','chevron left');
    assert(await p.locator('[data-glyph=chevron-left]').isVisible());
    assert(!await p.locator('[data-glyph=trash]').isVisible());
    await p.goto(origin+'index.html');
    const install=p.getByRole('button',{name:'Copy install prompt'});
    const captureClipboard=()=>p.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copied=text}}}));
    await captureClipboard();
    await install.press('Enter');
    assert.equal(await p.evaluate(()=>window.copied),prompt);
    assert.match(await p.locator('.notice').textContent(),/Install prompt copied/);
    await p.evaluate(()=>{navigator.clipboard.writeText=async()=>{throw new Error('Clipboard blocked')}});
    await install.click();
    await p.waitForURL('**/docs.html#install-prompt');
    const snippet=p.locator('#install-prompt ~ .snippet').first();
    assert.equal(await snippet.locator('code').textContent(),prompt);
    await p.setViewportSize({width:320,height:800});
    assert(await snippet.locator('pre').evaluate(el=>el.scrollWidth<=el.clientWidth));
    await captureClipboard();
    await snippet.getByRole('button',{name:'Copy'}).click();
    assert.equal(await p.evaluate(()=>window.copied),prompt);
    await p.setViewportSize({width:1280,height:800});
    await p.goto(origin+'index.html');
    const hero=p.locator('.model img');
    assert.equal(await hero.getAttribute('src'),'mark.webp');
    await hero.evaluate(img=>img.decode());
    const height=await hero.evaluate(img=>img.clientHeight);
    for(const drawing of ['model','plan','elevation','mark']){
      const button=p.locator('[data-drawing='+drawing+']');
      await button.press('Enter');
      await p.locator('.model img').evaluate(img=>img.decode());
      assert.equal(await button.getAttribute('aria-pressed'),'true');
      assert.equal(await hero.getAttribute('src'),drawing+'.webp');
      assert.equal(await hero.evaluate(img=>img.clientHeight),height);
      const subject=drawing==='mark'?'BauplanUI':'West studio';
      assert.equal(await p.locator('.model figcaption span').textContent(),subject);
      assert((await hero.getAttribute('alt')).includes(subject));
      assert.equal(await p.locator('.model button[aria-pressed=true]').count(),1);
    }
    const bookmark=p.locator('[data-site=bookmark]');
    for(const pressed of ['true','false']){
      await bookmark.click();
      assert.equal(await bookmark.getAttribute('aria-pressed'),pressed);
    }
    await p.click('[data-site=invite]');await p.fill('#invite input','new@example.org');await p.click('#invite [type=submit]');assert.equal(await p.locator('[data-sample=team] .bpu-person').count(),4);
    await p.click('[data-sample-tab="2"]');assert(await p.locator('[data-sample-view="2"]').isVisible());
    await p.keyboard.press('Control+k');await p.fill('#finder input','combobox');await p.keyboard.press('Enter');await p.waitForURL('**/combobox.html');
    await p.click('article [data-site=tune]');await p.fill('#corners','0');await p.keyboard.press('Escape');
    await p.click('[data-site=mode]');assert.equal(await p.locator('body').getAttribute('data-theme'),'dark');
    console.log(`PASS: ${urls.length} static pages, JSON examples, links, unique IDs, 5 viewport sizes, two touch widths, home interactions and search${process.env.FAST?'':', axe WCAG A/AA'}`);
  }finally{await b.close()}
})().catch(err=>{console.error(err);process.exit(1)});
