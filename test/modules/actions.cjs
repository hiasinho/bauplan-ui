// Real Stimulus bindings and Turbo submissions, isolated HTTPS fixture.
const { chromium } = require('playwright-core');
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const html = execFileSync('bundle',['exec','ruby','-e',`
  require_relative 'lib/bauplan_ui'
  play = {label:'Play', action:'player#play', params:{'track-id'=>'42'}}
  remove = {label:'Delete', href:'/tracks/42', method:'delete', confirm:'Remove track?', frame:'result'}
  nodes = [
    {ui: :button, **play, id:'play'}, {ui: :button, **remove, id:'delete'},
    {ui: :breadcrumb,items:[play,{label:'Now'}]},
    {ui: :card,title:'Main', **play, children:[{ui: :button,label:'Other',action:'player#other'}]},
    {ui: :card,title:'Outer',href:'/never',method:'delete', children:[
      {ui: :item,title:'Locked',description:'Disabled item',disabled:true,href:'/another'},
      {ui: :attachment,name:'Report',meta:'Disabled file',disabled:true,href:'/report'},
      {ui: :item,title:'Remove mix',method:'delete',href:'/never',leading:{ui: :breadcrumb,items:[play]}}
    ]},
    {ui: :dropdown_menu,trigger:{ui: :button,label:'Menu'},items:[remove,play]},
    {ui: :pagination,mode:'pages',pages:5,page:3,action:'player#page'},
    {ui: :button,label:'Load frame',href:'/tracks',frame:'result'},
    {ui: :button,label:'Disabled',action:'player#play',disabled:true}]
  puts BauplanUI.render(ui: :stack,children:nodes)
`],{cwd:root,encoding:'utf8'});
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome'});
  try {
    const p=await browser.newPage(); p.setDefaultTimeout(4000);
    const errors=[], sent=[];
    p.on('pageerror',err=>errors.push(err.message));
    await p.route('https://app.test/**',async route=>{
      const req=route.request(), url=new URL(req.url());
      if(url.pathname==='/') return route.fulfill({contentType:'text/html',body:`<!DOCTYPE html><html lang="en"><head><title>Actions</title><meta name="csrf-token" content="fixture-token"><meta name="csrf-param" content="authenticity_token"></head><body class="bpu" data-controller="player"><form id="parent"><input name="unrelated" value="no">${html}</form><turbo-frame id="result"></turbo-frame></body></html>`});
      sent.push({method:req.method(),params:new URLSearchParams(req.postData()),frame:req.headers()['turbo-frame'],path:url.pathname});
      await route.fulfill({contentType:'text/html',body:`<turbo-frame id="result">${req.method()} ${url.pathname}</turbo-frame>`});
    });
    await p.goto('https://app.test/');
    await p.addStyleTag({path:'build/site/bauplan-ui.css'});
    await p.addScriptTag({path:'node_modules/@hotwired/turbo/dist/turbo.es2017-umd.js'});
    await p.addScriptTag({path:'node_modules/@hotwired/stimulus/dist/stimulus.umd.js'});
    for(let i=0;i<2;i++) await p.addScriptTag({path:'build/site/bauplan-ui.js'});
    await p.evaluate(()=>{
      window.calls=[];
      Stimulus.Application.start().register('player',class extends Stimulus.Controller {
        play(e){calls.push(e.params.trackId)} other(){calls.push('other')} page(e){calls.push(e.params.page)}
      });
    });
    await p.locator('#play').press('Enter');
    await p.locator('.bpu-crumbs button').first().press('Space');
    await p.getByText('Main',{exact:true}).click();
    // A card can contain an independent Rails form. Hint text and whitespace
    // inside that form must not navigate away from the editor.
    await p.evaluate(() => {
      const card = document.querySelector('[data-bpu-surface]').cloneNode(true);
      card.id = 'editor-card';
      const form = document.createElement('form');
      form.innerHTML = '<label>Notes<input></label><p>Visible to the team</p>';
      card.append(form);
      document.body.append(card);
    });
    await p.getByText('Visible to the team').click();
    await p.locator('#editor-card').evaluate(el => el.remove());
    await p.getByText('Disabled item').click();
    await p.getByText('Disabled file').click();
    await p.locator('.bpu-item .bpu-crumbs button').click();
    assert.equal(await p.locator('form[data-bpu-submission]').count(),0);
    await p.getByText('Other',{exact:true}).click();
    await p.locator('[data-bpu-step=next]').click();
    await p.getByText('Menu',{exact:true}).click();
    await p.evaluate(()=>document.addEventListener('bauplan-ui:select',e=>e.preventDefault(),{once:true}));
    await p.locator('.bpu-menu-item').last().click();
    assert(await p.locator('.bpu-menu:popover-open').isVisible());
    await p.locator('.bpu-menu-item').last().click();
    assert.deepEqual(await p.evaluate(()=>calls),[42,42,42,42,'other',4,42]);
    await p.locator('#delete').focus();
    p.once('dialog',d=>d.dismiss());await p.keyboard.press('Space');
    assert.equal(await p.locator('form').count(),1);
    await p.getByText('Load frame',{exact:true}).click();
    await p.waitForFunction(()=>document.querySelector('#result').textContent==='GET /tracks');
    assert.equal(sent.filter(s=>s.method!=='GET').length,0);
    p.once('dialog',d=>d.accept());
    assert(await p.locator('#delete').evaluate(el=>{el.click();el.click();return el.disabled}));
    await p.waitForFunction(()=>!document.querySelector('#delete').disabled);
    await p.waitForFunction(()=>document.querySelector('#result').textContent==='POST /tracks/42');
    const mutations=sent.filter(s=>s.method!=='GET');
    assert.equal(mutations.length,1);const request=mutations[0];
    assert.equal(request.frame,'result');assert.equal(request.params.get('_method'),'delete');
    assert.equal(request.params.get('authenticity_token'),'fixture-token');assert(!request.params.has('unrelated'));
    await p.evaluate(()=>document.dispatchEvent(new Event('turbo:before-cache')));
    assert.equal(await p.locator('form').count(),1);
    assert.deepEqual(errors,[]);
    console.log('PASS: Stimulus, Turbo Frame, confirmation cancel/submit, CSRF, secondary actions and keyboard');
  }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exit(1)});
