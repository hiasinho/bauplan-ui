(() => {
  const $ = sel=>document.querySelector(sel), all=sel=>[...document.querySelectorAll(sel)];
  const find=$('#finder'), tuner=$('#tuner'), theme=$('.theme-set'), query=$('#finder input');
  let timer;
  function notify(message){
    clearTimeout(timer);$('.notice').textContent=message;
    timer=setTimeout(()=>$('.notice').textContent='',2400);
  }
  function save(key,val){try{localStorage.setItem('timbre.'+key,val)}catch{}}
  function apply(settings){
    const t={...TimbreTheme.defaults,...settings};
    const css=TimbreTheme.compile(t);
    $('#color').value=t.accent;$('#corners').value=t.radius;$('#base').value=t.surface;$('#face').value=t.font;
    $('#round').textContent=t.radius+'px';
    $(`[name=theme-spacing][value=${t.density}]`).checked=true;
    $(`[name=theme-depth][value=${t.shadow}]`).checked=true;
    all('[data-swatch]').forEach(el=>el.setAttribute('aria-pressed',el.dataset.swatch===t.accent));
    $('#live-theme').textContent=css;
    const preview=$('.theme-output>.snippet code');if(preview)preview.textContent=css;
    save('settings',JSON.stringify(t));
  }
  function update(){apply({accent:$('#color').value,radius:Number($('#corners').value),surface:$('#base').value,font:$('#face').value,density:$('[name=theme-spacing]:checked').value,shadow:$('[name=theme-depth]:checked').value})}
  theme.addEventListener('input',update);
  try{apply(JSON.parse(localStorage.getItem('timbre.settings')))}catch{apply({})}
  function results(){
    const term=query.value.trim().toLowerCase().replace(/[-_]/g,' '), list=$('.results');list.replaceChildren();
    for(const [name,url,category] of window.TimbreIndex){
      if(!`${name} ${category}`.toLowerCase().includes(term))continue;
      const a=document.createElement('a'),small=document.createElement('small');
      a.href=document.body.dataset.root+url;a.textContent=name;small.textContent=category;a.append(small);list.append(a);
    }
    if(!list.children.length)list.textContent='No matches';
  }
  function search(){if($('dialog:modal'))return;tuner?.close();query.value='';results();find.showModal();query.focus()}
  query.addEventListener('input',results);
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'){tuner?.close();$('.top').classList.remove('menu');$('.nav-open').setAttribute('aria-expanded','false')}
    if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();search()}
    if(!find.open)return;
    const items=[query,...all('.results a')],i=items.indexOf(document.activeElement);
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();items[(items.length+i+(e.key==='ArrowDown'?1:-1))%items.length].focus()}
    if(i===0&&e.key==='Enter'){e.preventDefault();items[1]?.click()}
  });
  $('#filter')?.addEventListener('input',e=>{
    const term=e.target.value.toLowerCase().trim().replace(/[_-]/g,' ');
    all('.directory-group').forEach(section=>{
      for(const a of section.querySelectorAll('.links a'))a.hidden=!a.textContent.toLowerCase().includes(term);
      section.hidden=!section.querySelector('a:not([hidden])');
    });$('.none').hidden=!!$('.directory-group:not([hidden])');
  });
  for(const code of all('.sample .snippet code')){
    const parts=code.textContent.split(/("(?:[^"\\]|\\.)*"|\b[a-z_]+(?=:)|\b(?:true|false|null|nil|\d+)\b)/g);
    const nodes=parts.map((v,i)=>{
      if(i%2===0)return document.createTextNode(v);
      const span=document.createElement('span');span.textContent=v;
      span.className=parts[i+1]?.startsWith(':')?'prop':'literal';return span;
    });
    code.replaceChildren(...nodes);
  }
  const current=$('.catalog [aria-current]');
  if(current)current.closest('aside').scrollTop=current.offsetTop-180;
  async function copy(el){
    try{await navigator.clipboard.writeText(el.textContent);notify('Copied to clipboard')}
    catch{const range=document.createRange();range.selectNodeContents(el);getSelection().removeAllRanges();getSelection().addRange(range);notify(document.execCommand('copy')?'Copied to clipboard':'Selected · press Ctrl or ⌘ C')}
  }
  document.addEventListener('click',e=>{
    const b=e.target.closest('button');
    if(tuner?.open&&!e.target.closest('#tuner,[data-site=tune]'))tuner.close();
    if(e.target===find){const r=find.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)find.close()}
    if(!b)return;
    if(b.dataset.swatch){$('#color').value=b.dataset.swatch;update()}
    if(b.dataset.lang){
      const box=b.closest('.snippet');box.querySelectorAll('pre').forEach((el,i)=>el.hidden=i!==+b.dataset.lang);
      box.querySelectorAll('[data-lang]').forEach(el=>el.setAttribute('aria-pressed',el===b));
    }
    switch(b.dataset.site){
      case 'navigation':b.setAttribute('aria-expanded',$('.top').classList.toggle('menu'));break;
      case 'search':search();break;
      case 'mode':{const body=document.body;body.dataset.theme=body.dataset.theme==='dark'?'light':'dark';save('mode',body.dataset.theme);break}
      case 'copy':copy(b.closest('.snippet').querySelector('pre:not([hidden]) code'));break;
      case 'reset':apply({});break;
      case 'theme-apply':notify('Preview saved for this session');break;
      case 'close':b.closest('dialog').close();break;
      case 'tune':if(tuner)tuner.open?tuner.close():tuner.show();break;
      case 'export':{
        const a=document.createElement('a');a.download='timbre-theme.css';a.href=URL.createObjectURL(new Blob([$('#live-theme').textContent],{type:'text/css'}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);break;
      }
    }
    if(b.dataset.cmd==='copy-notes'){copy(b.closest('[role=tabpanel]').querySelector('p'));return}
    if(b.closest('.mount')&&b.matches('button.tmb-btn,button.tmb-media-row')&&!b.closest('.tmb-dialog,.tmb-overlay')&&!b.hasAttribute('popovertarget')&&!b.hasAttribute('data-site')&&!b.hasAttribute('aria-expanded')&&![...b.attributes].some(a=>a.name.startsWith('data-tmb-'))){
      if(b.hasAttribute('aria-pressed'))b.setAttribute('aria-pressed',b.getAttribute('aria-pressed')!=='true');
      const n=b.closest('.tmb-data')?.querySelectorAll('[data-tmb-pick]:checked').length;
      notify((b.title||b.textContent.trim())+(n?' · '+n+' selected':'')+' · example action');
    }
  });
  document.addEventListener('timbre:select',e=>{if(e.detail?.value)notify('Selected: '+e.detail.value)});
  window.TimbreNotice=notify;
})();
