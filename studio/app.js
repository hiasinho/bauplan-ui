const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
let page='gallery',screen='register',filename='contract',toastTimer;
const pages=Object.fromEntries($$('.nav [data-page]').map(b=>[b.dataset.page,b.textContent]));
pages.gallery=$('h1').textContent;
function toast(msg){clearTimeout(toastTimer);$('.toast').textContent=msg;toastTimer=setTimeout(()=>$('.toast').textContent='',2600)}
function navigate(name){
  page=name;$('#custom').close();$('h1').textContent=pages[name];
  $$('main>section').forEach(el=>el.hidden=el.id!==page);
  $$('.nav button').forEach(b=>b.dataset.page===page?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current'));
  window.scrollTo(0,0);
}
function showScreen(name){screen=name;for(const p of ['register','settings']){$('#'+p).hidden=p!==name;$(`[data-cmd="${p}"]`).setAttribute('aria-pressed',p===name)}}
function download(name,data,type='application/json'){
  const a=document.createElement('a');a.href=URL.createObjectURL(data instanceof Blob?data:new Blob([data],{type}));a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
}
async function copy(text,btn){
  try{await navigator.clipboard.writeText(text)}catch{
    const area=document.createElement('textarea');area.value=text;($('#code').open?$('#code'):document.body).append(area);area.select();const ok=document.execCommand('copy');area.remove();btn.focus();
    if(!ok){const r=document.createRange();r.selectNodeContents($('#code pre'));getSelection().removeAllRanges();getSelection().addRange(r);if(!$('#code').open)window.prompt('Copy link',text);return}
  }
  const label=btn.querySelector('.bpu-btn-body span');const prev=label.textContent;label.textContent='Copied!';setTimeout(()=>label.textContent=prev,1500);
}
function showCode(title,value,kit=false){
  filename=kit?'contract':title.toLowerCase().replace(/\W+/g,'-');$('#code h2').textContent=title;
  $('[data-cmd=source]').hidden=!DEMO.source||(!kit&&title!=='Studio gallery');
  $('#code').setAttribute('aria-label', title);
  $('#guide').innerHTML=kit?`<p>Read <code>AGENT.md</code> in the source ZIP. Combine components with <code>BauplanUI.compose</code>. Run <code>bin/bauplan-ui check screen.json</code> to validate your screen.</p><h3>Render in ERB</h3><pre>&lt;%= bauplan_ui(ui: :button, label: &quot;Publish&quot;,\n               icon: :upload, variant: :primary) %&gt;</pre><h3>Component contract · ${Object.keys(DEMO.contract.components).length} components</h3>`:title==='Studio gallery'?'<p>This example uses the recipes in <code>studio/nodes.rb</code> from the source kit.</p>':'';
  $('#code>pre').textContent=JSON.stringify(value,null,2);$('#code').showModal();$('#code').scrollTop=0;$('#code>pre').scrollTop=0;
}
function search(){
  const term=$('#query').value.trim().toLowerCase();const found=$('#find-results');found.replaceChildren();
  const targets=[...Object.entries(pages).map(([id,title])=>[title,id]),...$$('.demo-card').map(a=>[a.dataset.name,a.closest('section[id]').id,a]),['Workspace settings','showcases',$('#settings')],['Project register','showcases',$('#register')],...['Project viewer','Share project','Walkthrough','Export project','Next reviews'].map((name,i)=>[name,'gallery',$(['[data-example=viewer]','[data-example=share]','[data-example=walkthrough]','[data-example=export]','#gallery [data-example=projects]'][i])])];
  for(const [name,id,el] of targets){
    if(!name.toLowerCase().includes(term)&&!el?.textContent.toLowerCase().includes(term))continue;
    const b=document.createElement('button');b.textContent=name;const sub=document.createElement('small');sub.textContent=el?pages[id]:'Page';b.append(sub);
    b.onclick=()=>{$('#find').close();navigate(id);if(id==='showcases'&&el)showScreen(el.id);if(el){el.scrollIntoView({block:'center'});el.classList.add('blink');setTimeout(()=>el.classList.remove('blink'),1500)}};found.append(b);
  }
  if(!found.children.length)found.textContent='No matches';
}
function openFind(){if(document.querySelector('dialog[open]:not(#custom)'))return;$('#custom').close();$('#query').value='';search();$('#find').showModal();$('#query').focus()}
$('#query').oninput=search;
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&$('#custom').open)$('#custom').close();
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();openFind()}
  if($('#find').open){const entries=[$('#query'),...$$('#find-results button')];let i=entries.indexOf(document.activeElement);if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();entries[(i+(e.key==='ArrowDown'?1:-1)+entries.length)%entries.length].focus()}
    if(e.key==='Enter'&&i===0){e.preventDefault();entries[1]?.click()}}
});
function theme(){
  const t={accent:$('#accent').value,radius:+$('#radius').value,density:$('[name=density]:checked').value,shadow:$('[name=shadow]:checked').value,surface:$('#surface').value,font:$('#font').value};
  $('#theme-css').textContent=BauplanUITheme.compile(t);$('#accent-value').value=t.accent.toUpperCase();$('#radius-value').value=t.radius+'px';
  $$('[data-swatch]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.swatch===t.accent));
}
$('#custom').addEventListener('input',theme);theme();
const dark=()=>document.body.dataset.theme==='dark';
function toggleTheme(){document.body.dataset.theme=dark()?'light':'dark';const b=$('[data-cmd=dark]');b.title=dark()?'Light mode':'Dark mode';b.querySelector('.bpu-sr').textContent=b.title;b.querySelector('svg').outerHTML=DEMO.icons[dark()?'sun':'moon']}
for(const form of $$('[data-example=share] form'))form.onsubmit=e=>{
  e.preventDefault();const email=form.elements.invite.value.trim();const list=form.nextElementSibling;
  if([...list.querySelectorAll('small')].some(s=>s.textContent.toLowerCase()===email.toLowerCase()))return toast('Already on this project');
  const node=$('#invite-template').content.firstElementChild.cloneNode(true),user=email.split('@')[0];node.querySelector('strong').textContent=user;node.querySelector('small').textContent=email;
  const avatar=node.querySelector('.bpu-avatar');avatar.textContent=user.charAt(0).toUpperCase();avatar.setAttribute('aria-label',user);
  const id='invite-'+Math.random().toString(36).slice(2);node.querySelector('select').id=id;node.querySelector('label').htmlFor=id;node.querySelector('label').textContent='Role for '+user;
  list.append(node);form.reset();toast('Added to this demo · no email sent');
};
$('#settings').onsubmit=e=>{
  e.preventDefault();for(const el of $$('#settings input'))el.defaultValue=el.value;
  const scale=$('#settings [name=scale]');for(const o of scale.options)o.defaultSelected=o.selected;
  $('[data-example=export] select').value=scale.value;toast('Saved for this session');
};
document.addEventListener('input',e=>{
  if(e.target.dataset.cmd==='filter'){
    const q=e.target.value.toLowerCase();const table=e.target.closest('.bpu-index');const rows=table.querySelectorAll('tbody tr');let count=0;
    for(const row of rows){row.hidden=!row.cells[0].textContent.toLowerCase().includes(q);if(!row.hidden)count++}
    table.querySelector('[data-empty]')?.remove();if(!count){const empty=document.createElement('div');empty.dataset.empty='';empty.className='bpu-state';empty.textContent='No matching projects';table.append(empty)}
  }
});
document.addEventListener('change',e=>{
  const el=e.target,cmd=el.dataset.cmd;
  if(cmd==='period'){
    const t=document.createElement('template');t.innerHTML=DEMO.metrics[el.value];const root=el.closest('.bpu-metric');const chart=t.content.firstElementChild;
    chart.querySelector('linearGradient').id=root.querySelector('linearGradient').id;chart.querySelector('path[fill^="url"]').setAttribute('fill',`url(#${chart.querySelector('linearGradient').id})`);
    for(const sel of [':scope>.bpu-cluster','.bpu-chart','.bpu-axis'])root.querySelector(sel).replaceWith(chart.querySelector(sel));
  }
  if(cmd==='role'){if(el.value==='remove'){el.closest('.bpu-person').remove();toast('Removed from this demo')}else toast('Role updated')}
  if(cmd==='access')toast('Demo access: '+el.selectedOptions[0].textContent);
  if(['repeat','shuffle-setting'].includes(cmd))walkthrough.act(cmd);
});
document.addEventListener('click',e=>{
  const b=e.target.closest('button');if($('#custom').open&&!e.target.closest('#custom,[data-cmd=custom],a[download]'))$('#custom').close();
  if(e.target.matches('dialog.overlay')){const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)e.target.close()}
  if(!b)return;
  const {cmd,page:next,swatch,project}=b.dataset;
  if(next)navigate(next);
  if(swatch){$('#accent').value=swatch;theme()}
  if(project!==undefined){$('#projects').close();walkthrough.change(+project)}
  if(cmd?.startsWith('open-')){walkthrough.change(+cmd.slice(5));navigate('gallery')}
  switch(cmd){
    case 'dark':toggleTheme();break;
    case 'find':openFind();break;
    case 'close':b.closest('dialog').close();break;
    case 'custom':$('#custom').open?$('#custom').close():$('#custom').show();break;
    case 'theme-reset':for(const el of $$('#custom input')){if(el.type==='radio')el.checked=el.defaultChecked;else el.value=el.defaultValue}{const d=DEMO.contract.theme.defaults;for(const key of ['surface','font','accent','radius'])$('#'+key).value=d[key]}theme();break;
    case 'theme-export':download('bauplan-ui-theme.css',$('#theme-css').textContent,'text/css');break;
    case 'kit':showCode('Agent kit',DEMO.contract,true);break;
    case 'inspect':{const name=b.closest('[data-name]').dataset.name;showCode(name,DEMO.specs[name]);break}
    case 'inspect-screen':{
      const name=page==='gallery'?'Studio gallery':page==='showcases'?(screen==='settings'?'Workspace settings':'Index'):null;
      const data=name?DEMO.specs[name]:$$('#'+page+' .demo-card').map(c=>DEMO.specs[c.dataset.name]);
      showCode(name||pages[page],data);break}
    case 'source':download(`bauplan-ui-${DEMO.contract.version}.zip`,Uint8Array.from(atob(DEMO.source),ch=>ch.charCodeAt(0)),'application/zip');break;
    case 'download':download('bauplan-ui-'+filename+'.json',$('#code>pre').textContent);break;
    case 'copy':copy($('#code>pre').textContent,b);break;
    case 'copy-link':copy(location.href,b);break;
    case 'register':case 'settings':showScreen(cmd);break;
    case 'create':{const panel=b.closest('section'),input=panel.querySelector('input');if(!input.value.trim()){input.focus();toast('Name your project first');break}panel.querySelector('h2').textContent=input.value;toast('Project created in this demo');break}
    case 'archive':b.closest('dialog').close();b.closest('.bpu-panel').parentElement.closest('.bpu-panel').querySelector('h2').textContent='Project archived';toast('Archived in this demo');break;
    case 'retry':{const s=b.closest('.bpu-panel').querySelector('.bpu-state');s.textContent='Upload complete';s.setAttribute('role','status');b.closest('footer').remove();break}
    case 'export':{
      const file=walkthrough.file($('[name=format]:checked').value,$('[data-example=export] select').value,$('[data-example=export] [role=switch]').checked);
      download(file.name,file.data,file.type);toast('Exported '+file.name);break}
    default:if(cmd)walkthrough.act(cmd);else if(b.closest('#primitives'))toast('You pressed '+(b.title||b.textContent.trim())+'.');
  }
});
