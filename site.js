(() => {
  const $ = sel=>document.querySelector(sel), all=sel=>[...document.querySelectorAll(sel)];
  const find=$('#finder'), tuner=$('#tuner'), theme=$('.theme-set'), query=$('#finder input');
  let timer;
  function notify(message){
    clearTimeout(timer);$('.notice').textContent=message;
    timer=setTimeout(()=>$('.notice').textContent='',2400);
  }
  function save(key,val){try{localStorage.setItem('bauplan_ui.'+key,val)}catch{}}
  function apply(settings){
    const t={...BauplanUITheme.defaults,...settings};
    const css=BauplanUITheme.compile(t);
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
  try{apply(JSON.parse(localStorage.getItem('bauplan_ui.settings')))}catch{apply({})}
  function results(){
    const term=query.value.trim().toLowerCase().replace(/[-_]/g,' '), list=$('.results');list.replaceChildren();
    for(const [name,url,category,keywords=''] of window.BauplanUIIndex){
      if(!`${name} ${category} ${keywords}`.toLowerCase().replace(/[-_]/g,' ').includes(term))continue;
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
  // A version link can point into the current document. Close the modal
  // before the browser follows it, even when no new page will load.
  find.addEventListener('click',e=>{if(e.target.closest('.results a'))find.close()});
  const changeFilter=$('#change-filter');
  if(changeFilter){
    const select=changeFilter.querySelector('select');
    function filterChanges(){
      let count=0;
      for(const entry of all('.revision')){
        for(const group of entry.querySelectorAll('[data-change]'))
          group.hidden=select.value!=='all' && group.dataset.change!==select.value;
        entry.hidden=!entry.querySelector('[data-change]:not([hidden])');
        if(!entry.hidden)count++;
      }
      $('.history-tools [role=status]').textContent=count+(count===1?' release':' releases');
    }
    function showAllChanges(){
      select.value='all';
      filterChanges();
    }
    changeFilter.hidden=false;
    select.addEventListener('change',filterChanges);
    find.addEventListener('click',e=>{if(e.target.closest('a[href^="changelog.html#"]'))showAllChanges()});
    window.addEventListener('hashchange',()=>{
      const entry=document.getElementById(location.hash.slice(1));
      if(entry?.matches('.revision[hidden]')){
        showAllChanges();
        entry.scrollIntoView();
      }
    });
    showAllChanges();
  }
  const space=$('#available'), stage=$('.layout-stage');
  if(space && stage){
    const mount=stage.querySelector('.mount');
    let preferred=Number(space.max);
    function size(){
      const limit=Math.floor(stage.getBoundingClientRect().width);
      space.min=Math.min(280,limit);
      space.max=limit;
      space.value=Math.min(preferred,limit);
      mount.style.width=space.value+'px';
      $('#measured').textContent=space.value+'px';
      space.setAttribute('aria-valuetext',space.value+' pixels');
    }
    space.addEventListener('input',()=>{preferred=Number(space.value);size()});
    new ResizeObserver(size).observe(stage);
    size();
  }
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
    const glyph=e.target.closest('[data-glyph]');
    if(glyph)return copy(glyph.querySelector('span'));
    const page=e.target.closest('.bpu-pages a[href^="#preview"], .bpu-pages button[data-page]');
    if(page&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey){
      const host=page.closest('.preview'), number=page.dataset.page||page.hash?.slice(9)||page.dataset.bpuStep;
      const state=host?.querySelector('template[data-page="'+number+'"]')||host?.querySelector('template[data-middle]');
      if(state){
        e.preventDefault();
        const mount=host.querySelector('.mount');
        const view=state.content.cloneNode(true);
        if(state.hasAttribute('data-middle')){
          const delta=Number(number)-Number(state.dataset.page);
          const links=[...view.querySelectorAll('a[href]')];
          const numbers=links.filter(a=>!a.dataset.bpuStep);
          for(const a of links){
            if(a===numbers[0]||a===numbers.at(-1))continue;
            const target=Number(a.hash.slice(9))+delta;
            a.hash='preview-'+target;
            if(!a.dataset.bpuStep){a.textContent=target;a.setAttribute('aria-label','Page '+target)}
          }
          const count=view.querySelector('.bpu-pages-compact');
          count.textContent=count.textContent.replace(state.dataset.page,number);
        }
        mount.replaceChildren(view);
        const step=page.dataset.bpuStep;
        const focus=(step&&mount.querySelector(':is(a[href],button:enabled)[data-bpu-step="'+step+'"]'))||mount.querySelector('.bpu-pages-list:not(:has([disabled])) [aria-current=page]')||mount.querySelector('a[href],button:enabled');
        focus?.focus({preventScroll:true});
        if(/^\d+$/.test(number)){
          for(const k of host.closest('.sample').querySelectorAll('code .prop')){
            const prop=k.textContent.replaceAll('"','');
            if(prop==='page'||prop==='summary'){
              const value=k.nextElementSibling;
              if(value)value.textContent=prop==='page'?number:JSON.stringify(state.dataset.summary);
            }
          }
        }
        notify(state.dataset.summary||mount.querySelector('p')?.textContent||'Page '+number);
        return;
      }
    }
    const hook=e.target.closest('.mount [data-action^="click->"]');
    if(hook){notify(hook.dataset.action.slice(7)+' · preview');return}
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
        const a=document.createElement('a');a.download='bauplan-ui-theme.css';a.href=URL.createObjectURL(new Blob([$('#live-theme').textContent],{type:'text/css'}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);break;
      }
    }
    if(b.dataset.cmd==='copy-notes'){copy(b.closest('[role=tabpanel]').querySelector('p'));return}
    if(b.closest('.mount')&&b.matches('button.bpu-btn,button.bpu-media-row')&&!b.closest('.bpu-dialog,.bpu-overlay')&&!b.hasAttribute('popovertarget')&&!b.hasAttribute('data-site')&&!b.hasAttribute('aria-expanded')&&![...b.attributes].some(a=>a.name.startsWith('data-bpu-'))){
      if(b.hasAttribute('aria-pressed'))b.setAttribute('aria-pressed',b.getAttribute('aria-pressed')!=='true');
      const n=b.closest('.bpu-data')?.querySelectorAll('[data-bpu-pick]:checked').length;
      notify((b.title||b.textContent.trim())+(n?' · '+n+' selected':'')+' · example action');
    }
  });
  document.addEventListener('bauplan-ui:select',e=>{if(e.detail?.value)notify('Selected: '+e.detail.value)});
  const visit = $('#visit-preview');
  if (visit) {
    const style = $('#field-style');
    const sync = () => {
      visit.toggleAttribute('data-bpu-fields', style.checked);
      $('#visit-value').textContent = new FormData(visit).get('visit[zone]');
    };
    style.addEventListener('change', sync);
    visit.addEventListener('change', sync);
    sync();
  }
  const project = $('#project-preview');
  if (project) {
    // Reproduce Rails' last scalar wins and [] array conventions for this fixture.
    const preview = () => {
      const data = new FormData(project), values = {};
      for (const [name, value] of data) {
        const match = name.match(/^project\[(\w+)\](\[\])?$/);
        if (match) values[match[1]] = match[2] ? data.getAll(name) : value;
      }
      $('.form-lab .params code').textContent = JSON.stringify(values, null, 2);
    };
    project.addEventListener('submit', event => {
      event.preventDefault();
      preview();
      notify('Parameters updated · no request sent');
    });
    preview();
  }
  // Sandbox request examples on the public documentation site.
  document.addEventListener('submit',e=>{
    if(!e.target.matches('[data-bpu-submission], .sample form'))return;
    e.preventDefault();
    const verb=new FormData(e.target).get('_method')||e.target.method;
    notify(verb.toUpperCase()+' '+new URL(e.target.action).pathname+' · preview');
  });
  $('#icon-search')?.addEventListener('input',e=>{
    const term=e.target.value.toLowerCase().trim().replace(/\s+/g,'-');
    for(const button of all('[data-glyph]'))button.hidden=!button.dataset.glyph.includes(term);
    $('#no-icons').hidden=!!$('[data-glyph]:not([hidden])');
  });
  window.BauplanUINotice=notify;
})();
