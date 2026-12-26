// The project viewer: a room-by-room walkthrough of each plan, plus drawing, schedule and data exports.
const walkthrough = (()=>{
  const root=document.querySelector('[data-example=viewer]'), q=s=>root.querySelector(s), projects=DEMO.projects;
  const pref=cmd=>document.querySelector(`[data-cmd=${cmd}]`);
  const area=r=>r.w*r.d, total=p=>p.rooms.reduce((n,r)=>n+area(r),0);
  const xml=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  let project=0,room=0,timer=null,repeat=false,shuffle=false;
  const saved=new Set();
  const current=()=>projects[project];
  function view(plan){q('.bpu-plan').dataset.view=plan?'plan':'render';q('[data-cmd=plan]').setAttribute('aria-pressed',plan)}
  function paint(){
    const rooms=current().rooms,r=rooms[room],label=`${r.name} · ${area(r)} m²`,range=q('input');
    range.max=rooms.length-1;range.value=room;range.style.setProperty('--fill',room/(rooms.length-1)*100+'%');range.setAttribute('aria-valuetext',`Room ${room+1} of ${rooms.length}: ${label}`);
    const [name,count]=root.querySelectorAll('.bpu-walk span');name.textContent=label;count.textContent=`${room+1} / ${rooms.length}`;
    root.querySelectorAll('.bpu-room').forEach((g,i)=>g.toggleAttribute('data-current',i===room));
  }
  function playing(on){
    const verb=on?'Pause walkthrough':'Play walkthrough',play=q('[data-cmd=play]');play.title=verb;play.querySelector('.bpu-sr').textContent=verb;
    play.querySelector('svg').outerHTML=DEMO.icons[on?'pause':'play'];
  }
  function stop(){if(!timer)return;clearInterval(timer);timer=null;playing(false)}
  const next=()=>(project+1+(shuffle?Math.floor(Math.random()*(projects.length-1)):0))%projects.length;
  function step(){
    if(room<current().rooms.length-1){room++;paint()}
    else if(repeat){room=0;paint()}
    else if(pref('autoplay').checked)change(next());
    else stop();
  }
  function begin(){
    if(room===current().rooms.length-1){room=0;paint()}
    view(true);timer=setInterval(step,1600);playing(true);
  }
  function row(btn,i){
    const p=projects[i];btn.dataset.project=i;btn.querySelector('img').src=MEDIA[p.cover]||p.cover;btn.querySelector('strong').textContent=p.title;btn.querySelector('small').textContent=`${p.review} · ${p.stage}`;btn.lastElementChild.textContent=p.area;
  }
  function change(i){
    project=i;room=0;const p=current(),plan=q('.bpu-plan'),image=plan.querySelector('img');
    image.src=MEDIA[p.cover]||p.cover;image.alt=p.title+', exterior view';
    const t=document.createElement('template');t.innerHTML=DEMO.plans[i];plan.querySelector('svg').replaceWith(t.content.querySelector('svg'));
    q('h2').textContent=p.title;q('[data-example=now] p').textContent=p.detail;q('[data-cmd=bookmark]').setAttribute('aria-pressed',saved.has(i));
    document.querySelectorAll('#gallery [data-project]').forEach((btn,j)=>row(btn,(i+j+1)%projects.length));
    const summary=document.querySelector('[data-example=summary]');if(summary)summary.textContent=`${p.title} · ${p.rooms.length} rooms · ${p.area}`;
    if(timer){clearInterval(timer);timer=setInterval(step,1600)}
    paint();
  }
  function act(cmd){
    if(cmd==='play')timer?stop():begin();
    if(cmd==='skip-back')change((project+projects.length-1)%projects.length);
    if(cmd==='skip-forward')change(next());
    if(cmd==='plan')view(q('.bpu-plan').dataset.view!=='plan');
    if(cmd==='repeat-2'||cmd==='repeat'){
      repeat=cmd==='repeat'?pref('repeat').checked:!repeat;pref('repeat').checked=repeat;pref('repeat-2').setAttribute('aria-pressed',repeat);
    }
    if(cmd==='shuffle'||cmd==='shuffle-setting'){
      shuffle=cmd==='shuffle-setting'?pref('shuffle-setting').checked:!shuffle;pref('shuffle-setting').checked=shuffle;pref('shuffle').setAttribute('aria-pressed',shuffle);
    }
    if(cmd==='bookmark'){
      if(saved.has(project))saved.delete(project);else saved.add(project);
      pref('bookmark').setAttribute('aria-pressed',saved.has(project));toast(saved.has(project)?'Project bookmarked':'Bookmark removed');
    }
    if(cmd==='projects'){
      const list=document.querySelector('#projects [data-example=projects]');list.replaceChildren();
      projects.forEach((_,i)=>{const copy=document.querySelector('#gallery [data-project]').cloneNode(true);row(copy,(i+project)%projects.length);list.append(copy)});
      document.querySelector('#projects').showModal();
    }
  }
  // Plan drawing in millimetres, so printing at 100% gives the chosen scale.
  function drawing(p,scale,areas){
    const mm=1000/scale,width=Math.max(...p.rooms.map(r=>r.x+r.w)),depth=Math.max(...p.rooms.map(r=>r.y+r.d));
    const w=width*mm,d=depth*mm,page=Math.max(w+36,140),ox=(page-w)/2,oy=14,foot=oy+d+16,height=foot+28;
    const n=v=>+v.toFixed(2);
    const text=(x,y,size,value,extra='')=>`<text x="${n(x)}" y="${n(y)}" font-size="${n(size)}" ${extra}>${xml(value)}</text>`;
    const rooms=p.rooms.map(r=>{
      const x=ox+r.x*mm,y=oy+r.y*mm,size=Math.min(2.6,r.w*mm/(r.name.length*.58)),cx=x+r.w*mm/2,cy=y+r.d*mm/2;
      return `<rect x="${n(x)}" y="${n(y)}" width="${n(r.w*mm)}" height="${n(r.d*mm)}" fill="none" stroke="#17181a" stroke-width=".35"/>`
        +text(cx,cy,size,r.name,'text-anchor="middle"')+(areas?text(cx,cy+size*1.35,size*.82,area(r)+' m²','text-anchor="middle" fill="#55585c"'):'');
    }).join('');
    const tick=(x,y)=>`M${n(x-1)} ${n(y+1)}l2 -2`;
    const bottom=oy+d+7,left=ox-7;
    const dimensions=`<path fill="none" stroke="#55585c" stroke-width=".25" d="M${n(ox)} ${n(bottom)}H${n(ox+w)}${tick(ox,bottom)}${tick(ox+w,bottom)}M${n(left)} ${oy}V${n(oy+d)}${tick(left,oy)}${tick(left,oy+d)}"/>`
      +text(ox+w/2,bottom-1.2,2.6,width+' m','text-anchor="middle"')
      +text(left-1.2,oy+d/2,2.6,depth+' m',`text-anchor="middle" transform="rotate(-90 ${n(left-1.2)} ${n(oy+d/2)})"`);
    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${n(page)}mm" height="${n(height)}mm" viewBox="0 0 ${n(page)} ${n(height)}" font-family="Inter, Arial, sans-serif" fill="#17181a">
<title>${xml(p.title)} floor plan, 1:${scale}</title><rect width="100%" height="100%" fill="#ffffff"/>
${rooms}<rect x="${n(ox)}" y="${oy}" width="${n(w)}" height="${n(d)}" fill="none" stroke="#17181a" stroke-width="1"/>
${dimensions}
<path d="M8 ${n(foot)}H${n(page-8)}" stroke="#17181a" stroke-width=".5"/>
${text(8,foot+8,5,p.title,'font-weight="700"')}
${text(8,foot+14,2.8,`Floor plan · 1:${scale} at 100% print size`+(areas?` · ${total(p)} m²`:''))}
${text(8,foot+19,2.8,'Fictional demo project. Not for construction.','fill="#55585c"')}
<path d="M${n(page-13)} ${n(foot+19)}V${n(foot+7)}m-2.5 4 2.5 -4 2.5 4" fill="none" stroke="#17181a" stroke-width=".5"/>${text(page-13,foot+5,2.8,'N','text-anchor="middle"')}
</svg>
`;
  }
  function file(format,scale,areas){
    const p=current(),slug=p.title.toLowerCase().replace(/\W+/g,'-');
    if(format==='svg')return {name:`${slug}-plan.svg`,type:'image/svg+xml',data:drawing(p,+scale,areas)};
    if(format==='csv'){
      const rows=[['Room','Width (m)','Depth (m)',...(areas?['Area (m²)']:[])],...p.rooms.map(r=>[r.name,r.w,r.d,...(areas?[area(r)]:[])]),...(areas?[['Total','','',total(p)]]:[])];
      // The byte order mark keeps ² and é readable in spreadsheet apps.
      return {name:`${slug}-schedule.csv`,type:'text/csv;charset=utf-8',data:'\ufeff'+rows.map(r=>r.map(v=>/[",\n]/.test(v)?`"${String(v).replace(/"/g,'""')}"`:v).join(',')).join('\r\n')+'\r\n'};
    }
    const data={project:p.title,detail:p.detail,stage:p.stage,nextReview:p.review,scale:'1:'+scale,units:'m',
      rooms:p.rooms.map(r=>({name:r.name,x:r.x,y:r.y,width:r.w,depth:r.d,...(areas?{area:area(r)}:{})})),...(areas?{totalArea:total(p)}:{})};
    return {name:`${slug}.json`,type:'application/json',data:JSON.stringify(data,null,2)+'\n'};
  }
  q('.bpu-walk input').addEventListener('input',e=>{room=+e.target.value;view(true);paint()});
  return {act,change,file};
})();
