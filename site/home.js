(() => {
  const $=s=>document.querySelector(s);
  const install=$('#install-action');
  install?.replaceWith(install.content);
  document.addEventListener('click',async e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.dataset.drawing){
      const image=$('.model img');
      image.src=b.dataset.drawing+'.webp';
      image.alt=b.dataset.description;
      $('.model figcaption span').textContent=b.dataset.subject;
      document.querySelectorAll('[data-drawing]').forEach(t=>t.setAttribute('aria-pressed',t===b));
    }
    if(b.dataset.sampleTab!==undefined){
      document.querySelectorAll('[data-sample-tab]').forEach(t=>t.setAttribute('aria-pressed',t===b));
      document.querySelectorAll('[data-sample-view]').forEach(view=>view.hidden=view.dataset.sampleView!==b.dataset.sampleTab);
    }
    switch(b.dataset.site){
      case 'install':
        try {
          await navigator.clipboard.writeText(b.dataset.prompt);
          window.BauplanUINotice('Install prompt copied. Paste it into your coding agent.');
        } catch {
          location.href='docs.html#install-prompt';
        }
        break;
      case 'bookmark': {
        const saved=b.getAttribute('aria-pressed')!=='true';
        b.setAttribute('aria-pressed',String(saved));
        window.BauplanUINotice(saved?'West studio bookmarked':'Bookmark removed');
        break;
      }
      case 'invite':$('#invite').showModal();break;

    }
  });
  $('#invite form').addEventListener('submit',e=>{
    e.preventDefault();const email=e.target.elements.email.value,team=$('[data-sample=team]');
    if([...team.querySelectorAll('small')].some(s=>s.textContent.toLowerCase()===email.toLowerCase())){$('#invite').close();window.BauplanUINotice('Already a collaborator');return}
    const row=team.querySelector('.bpu-person').cloneNode(true),user=email.split('@')[0];row.querySelector('strong').textContent=user;row.querySelector('small').textContent=email;
    row.querySelector('.bpu-avatar').textContent=user[0].toUpperCase();row.querySelector('.bpu-avatar').setAttribute('aria-label',user);
    const id='member-'+team.children.length;row.querySelector('select').id=id;row.querySelector('label').htmlFor=id;row.querySelector('label').textContent='Role for '+user;
    team.append(row);e.target.reset();$('#invite').close();window.BauplanUINotice('Added to this demo');
  });
})();
