(() => {
    function score(rate,i){
    const sample=new Float32Array(rate*16),scale=[[50,57,62,64,69,73,76,81],[45,52,59,61,64,68,71,76],[48,55,60,62,67,70,74,79]][i];
    for(let beat=0;beat<32;beat++){
      const idx=[0,3,5,4,1,6,3,4,0,2,4,7,1,5,4,3][(beat+i*3)%16];
      const freq=440*2**((scale[idx]-69)/12),w=2*Math.PI*freq/rate;
      for(let j=0;j<rate*3;j++){
        const t=j/rate,env=Math.min(1,t*18)*Math.exp(-1.65*t)*Math.min(1,(3-t)*3);
        sample[(j+beat*rate/2)%sample.length]+=env*(.19*Math.sin(w*j)+.045*Math.sin(w*2.002*j)+.05*Math.sin(w*.5*j));
      }
    }
    return sample;
  }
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
