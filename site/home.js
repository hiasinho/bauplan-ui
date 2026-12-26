(() => {
  /* score */
  const $=s=>document.querySelector(s);
  let ctx,src,offset=0,start=0,buffer;
  function toggle(target){
    const running=!!src;
    if(src){offset+=ctx.currentTime-start;src.stop();src.disconnect();src=null}
    if(target==='restart')offset=0;
    if(target==='start'||target==='restart'||target==='play'&&!running){
      try {ctx ||= new AudioContext()} catch {return window.TimbreNotice('Audio unavailable')}
      if(!buffer){buffer=ctx.createBuffer(1,16*ctx.sampleRate,ctx.sampleRate);buffer.copyToChannel(score(ctx.sampleRate,0),0)}
      src=ctx.createBufferSource();src.buffer=buffer;src.loop=true;src.connect(ctx.destination);start=ctx.currentTime;src.start(0,offset%16);
      const attempt=src;
      ctx.resume().catch(()=>{
        if(src!==attempt)return;
        toggle('pause');
        window.TimbreNotice('Audio unavailable');
      });
    }
    const label=src?'Pause track':'Play track',b=$('[data-site=play]');b.title=label;b.querySelector('.tmb-sr').textContent=label;
    b.querySelector('svg').replaceWith($(src?'#pause-glyph':'#play-glyph').content.cloneNode(true));
    $('[data-site=start]').classList.toggle('is-on',!!src);
    window.TimbreNotice(src?'Playing · Golden Hour':'Paused · Golden Hour');
  }
  document.addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.dataset.sampleTab!==undefined){
      document.querySelectorAll('[data-sample-tab]').forEach(t=>t.setAttribute('aria-pressed',t===b));
      document.querySelectorAll('[data-sample-view]').forEach(view=>view.hidden=view.dataset.sampleView!==b.dataset.sampleTab);
    }
    switch(b.dataset.site){
      case 'start':case 'pause':case 'play':case 'restart':toggle(b.dataset.site);break;
      case 'invite':$('#invite').showModal();break;
      case 'scroll':$('#examples').scrollIntoView();break;
    }
  });
  $('#invite form').addEventListener('submit',e=>{
    e.preventDefault();const email=e.target.elements.email.value,team=$('[data-sample=team]');
    if([...team.querySelectorAll('small')].some(s=>s.textContent.toLowerCase()===email.toLowerCase())){$('#invite').close();window.TimbreNotice('Already a collaborator');return}
    const row=team.querySelector('.tmb-person').cloneNode(true),user=email.split('@')[0];row.querySelector('strong').textContent=user;row.querySelector('small').textContent=email;
    row.querySelector('.tmb-avatar').textContent=user[0].toUpperCase();row.querySelector('.tmb-avatar').setAttribute('aria-label',user);
    const id='member-'+team.children.length;row.querySelector('select').id=id;row.querySelector('label').htmlFor=id;row.querySelector('label').textContent='Role for '+user;
    team.append(row);e.target.reset();$('#invite').close();window.TimbreNotice('Added to this demo');
  });
})();
