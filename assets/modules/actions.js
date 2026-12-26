// Actions are delegated so Turbo replacements need no registration. GET and
// Stimulus clicks are native. Non-GET actions never put a URL on an anchor.
(() => {
  const key = Symbol.for('timbre.actions.v1');
  if (document[key]) return;
  document[key] = true;
  const interactive = 'a,button,input,select,textarea,label,summary,details,dialog,[popover],audio,video,[contenteditable],[tabindex],[role=button],[role=link],[role=checkbox],[aria-disabled=true],[data-action]';
  function surface(event) {
    if (event.defaultPrevented || !(event.target instanceof Element)) return;
    const host = event.target.closest('.tmb [data-tmb-surface]');
    if (!host) return;
    const control = event.target.closest(interactive);
    if (control && control !== host && host.contains(control)) return;
    const primary = [...host.querySelectorAll('[data-tmb-primary]')].find(el => el.closest('[data-tmb-surface]') === host);
    if (!primary || primary.disabled || !getSelection()?.isCollapsed) return;
    if (event.button === 1 || event.metaKey || event.ctrlKey || event.shiftKey) {
      if (primary.href) { event.preventDefault(); window.open(primary.href, '_blank', 'noopener'); }
    } else if (event.button === 0 && !event.altKey) primary.click();
  }
  document.addEventListener('click', surface);
  document.addEventListener('auxclick', surface);

  function field(form, name, value) {
    const input = document.createElement('input');
    Object.assign(input, {type: 'hidden', name, value});
    form.append(input);
  }
  const pending = new Map();
  // Allow menu selection cancellation and host click handlers to run first.
  window.addEventListener('click', event => {
    const button = event.target.closest?.('.tmb button[data-tmb-method]');
    if (!button || button.matches(':disabled') || event.defaultPrevented) return;
    event.preventDefault();
    const {tmbUrl: url, tmbMethod: method, tmbQuestion: question, tmbFrame: frame} = button.dataset;
    if (!['post','patch','put','delete'].includes(method) || !url?.startsWith('/') || new URL(url, document.baseURI).origin !== location.origin) return;
    if (question && !window.confirm(question)) return;
    const form = document.createElement('form');
    form.hidden = true;
    form.method = 'post';
    form.action = url;
    form.dataset.tmbSubmission = '';
    const owner = button.closest('turbo-frame');
    const target = frame || owner?.getAttribute('target') || owner?.id;
    if (target) form.dataset.turboFrame = target;
    if (button.closest('[data-turbo]')?.dataset.turbo === 'false') form.dataset.turbo = 'false';
    if (method !== 'post') field(form, '_method', method);
    const token = document.querySelector('meta[name=csrf-token]')?.content;
    if (token) field(form, document.querySelector('meta[name=csrf-param]')?.content || 'authenticity_token', token);
    document.body.append(form);
    // Lock just this activation, not surrounding forms or sibling controls.
    button.disabled = true;
    const finish = () => {
      if (!pending.delete(form)) return;
      button.disabled = false;
      form.remove();
    };
    pending.set(form, finish);
    let managed = false;
    form.addEventListener('turbo:submit-start', () => { managed = true; }, {once:true});
    form.addEventListener('turbo:submit-end', finish, {once:true});
    try {
      form.requestSubmit();
    } finally {
      // Give Turbo time to claim it. Canceled and native submissions have no submit-end.
      setTimeout(() => { if (!managed) finish(); }, 1000);
    }
  });
  const clean = () => pending.forEach(finish => finish());
  document.addEventListener('turbo:before-cache', clean);
  window.addEventListener('pageshow', clean);
})();
