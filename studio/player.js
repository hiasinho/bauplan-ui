// An original looping ambient score, synthesized locally for both playback and PCM export.
const player = (()=>{
  const root=document.querySelector('[data-example=player]'), q=s=>root.querySelector(s), tracks=DEMO.tracks;
  const seek=q('input'), rects=root.querySelectorAll('rect'), play=q('[data-cmd=play]');
  const pref=cmd=>document.querySelector(`[data-cmd=${cmd}]`);
  let track=0,position=84,start=0,ctx,source,buffer,repeat=false,shuffle=false;
  const liked=new Set();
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
  const duration=()=>tracks[track].duration.split(':').reduce((n,s)=>n*60+Number(s),0);
  const time=()=>source ? ctx.currentTime-start : position;
  function paint(){
    const t=Math.min(duration(),time());
    seek.value=t/duration()*1000;
    const stamp=`${Math.floor(t/60)}:${String(Math.floor(t%60)).padStart(2,'0')}`;
    q('.tmb-position div+div span').textContent=stamp;
    seek.setAttribute('aria-valuetext',stamp+' of '+tracks[track].duration);
    rects.forEach((rect,i)=>rect.setAttribute('fill',i/rects.length<t/duration()?'var(--signal)':'var(--edge)'));
    if(t>=duration() && source){
      if(repeat) jump(0);
      else if(pref('autoplay').checked) change(next());
      else {stop();position=0;paint()}
    }
  }
  function playing(on){
    const verb=on?'Pause':'Play';play.title=verb;play.querySelector('.tmb-sr').textContent=verb;
    play.querySelector('svg').outerHTML=DEMO.icons[verb.toLowerCase()];
  }
  function begin(){
    try {ctx ||= new AudioContext()} catch {return toast('Audio unavailable')}
    if(!buffer){buffer=ctx.createBuffer(1,16*ctx.sampleRate,ctx.sampleRate);buffer.copyToChannel(score(ctx.sampleRate,track),0)}
    if(position>=duration())position=0;
    source=ctx.createBufferSource();source.buffer=buffer;source.loop=true;source.connect(ctx.destination);
    start=ctx.currentTime-position;source.start(0,position%16);playing(true);
    const attempt=source;
    ctx.resume().catch(()=>{if(source===attempt){stop();toast('Audio unavailable')}});
  }
  function stop(){if(source){position=time();source.stop();source.disconnect();source=null;playing(false)}}
  function jump(pos){const on=!!source;stop();position=pos;if(on)begin();paint()}
  seek.addEventListener('input',()=>jump(+seek.value/1000*duration()));
  const next=()=>(track+1+(shuffle?Math.floor(Math.random()*(tracks.length-1)):0))%tracks.length;
  function row(btn,i){
    const t=tracks[i];btn.dataset.track=i;btn.querySelector('img').src=MEDIA[t.cover];btn.querySelector('strong').textContent=t.title;btn.querySelector('small').textContent=t.artist;btn.lastElementChild.textContent=t.duration;
  }
  function change(i){
    stop();track=i;buffer=null;position=0;
    const t=tracks[track];q('.tmb-art img').src=MEDIA[t.cover];q('h2').textContent=t.title;q('p').textContent=t.artist;
    q('.tmb-position div+div span+span').textContent=t.duration;q('[data-cmd=like]').setAttribute('aria-pressed',liked.has(i));
    document.querySelectorAll('#gallery [data-track]').forEach((btn,j)=>row(btn,(i+j+1)%tracks.length));
    begin();paint();
  }
  function act(cmd){
    if(cmd==='play')source?stop():begin();
    if(cmd==='skip-back')change((track+tracks.length-1)%tracks.length);
    if(cmd==='skip-forward')change(next());
    if(cmd==='repeat-2'||cmd==='repeat'){
      repeat=cmd==='repeat'?pref('repeat').checked:!repeat;pref('repeat').checked=repeat;pref('repeat-2').setAttribute('aria-pressed',repeat);
    }
    if(cmd==='shuffle'||cmd==='shuffle-setting'){
      shuffle=cmd==='shuffle-setting'?pref('shuffle-setting').checked:!shuffle;pref('shuffle-setting').checked=shuffle;pref('shuffle').setAttribute('aria-pressed',shuffle);
    }
    if(cmd==='like'){
      if(liked.has(track))liked.delete(track);else liked.add(track);
      pref('like').setAttribute('aria-pressed',liked.has(track));toast(liked.has(track)?'Added to favorites':'Removed from favorites');
    }
    if(cmd==='queue'){
      const list=document.querySelector('#queue [data-example=queue]');list.replaceChildren();
      tracks.forEach((_,i)=>{const copy=document.querySelector('#gallery [data-track]').cloneNode(true);row(copy,(i+track)%tracks.length);list.append(copy)});
      document.querySelector('#queue').showModal();
    }
  }
  function encode(format,rate,normalize){
    const wav=format==='wav',aiff=format==='aiff',off=wav?44:aiff?54:0,len=rate*duration();
    const buf=new ArrayBuffer(off+2*len),d=new DataView(buf),pcm=score(rate,track);
    const str=(i,s)=>[...s].forEach((c,j)=>d.setUint8(i+j,c.charCodeAt(0)));
    const word=(i,v)=>d.setUint16(i,v,!aiff),long=(i,v)=>d.setUint32(i,v,!aiff);
    if(wav){str(0,'RIFF');long(4,buf.byteLength-8);str(8,'WAVEfmt ');long(16,16);word(20,1);word(22,1);long(24,rate);long(28,rate*2);word(32,2);word(34,16);str(36,'data');long(40,len*2)}
    if(aiff){str(0,'FORM');long(4,buf.byteLength-8);str(8,'AIFFCOMM');long(16,18);word(20,1);long(22,len);word(26,16);let exp=Math.floor(Math.log2(rate));word(28,16383+exp);long(30,rate*2**(31-exp));str(38,'SSND');long(42,len*2+8)}
    let peak=0;for(let v of pcm)peak=Math.max(peak,Math.abs(v));const gain=normalize?32000/peak:32767;
    for(let i=0;i<len;i++)d.setInt16(off+i*2,pcm[i%pcm.length]*gain*Math.min(1,(len-i)/rate),!aiff);
    return new Blob([buf],{type:wav?'audio/wav':aiff?'audio/aiff':'application/octet-stream'});
  }
  paint();setInterval(()=>{if(source)paint()},200);
  return {act,change,encode,title:()=>tracks[track].title};
})();
