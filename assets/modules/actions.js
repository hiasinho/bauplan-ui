// Actions are delegated so Turbo replacements need no registration. GET and
// Stimulus clicks are native. Non-GET actions never put a URL on an anchor.
(() => {
  const key = Symbol.for('bauplan_ui.actions.v1');
  if (document[key]) return;
  document[key] = true;
  // window.BauplanUI.config.confirm may be set before or after this file loads.
  (window.BauplanUI ??= {}).config ??= {};
  const interactive = 'a,button,form,input,select,textarea,label,summary,details,dialog,[popover],audio,video,[contenteditable],[tabindex],[role=button],[role=link],[role=checkbox],[aria-disabled=true],[data-action]';
  function surface(event) {
    if (event.defaultPrevented || !(event.target instanceof Element)) return;
    const host = event.target.closest('.bpu [data-bpu-surface]');
    if (!host) return;
    const control = event.target.closest(interactive);
    if (control && control !== host && host.contains(control)) return;
    const primary = [...host.querySelectorAll('[data-bpu-primary]')].find(el => el.closest('[data-bpu-surface]') === host);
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
  // BauplanUI's own handler, then the one Turbo already uses, then the browser's.
  // All share Turbo's signature: (message, form, submitter) => boolean or promise.
  function ask(question, form, button) {
    const custom = [window.BauplanUI?.config?.confirm, window.Turbo?.config?.forms?.confirm].find(fn => typeof fn === 'function');
    return custom ? custom(question, form, button) : window.confirm(question);
  }
  const report = error => (window.reportError || console.error)(error);
  const asking = new Map();
  const pending = new Map();
  // Focus can return to the body even after the user has moved on. Observe
  // intent in capture, including clicks on non-focusable content and Tab.
  let intent = 0;
  for (const type of ['focusin', 'pointerdown', 'keydown', 'click', 'turbo:visit', 'turbo:before-cache', 'pagehide', 'pageshow', 'popstate']) {
    window.addEventListener(type, () => intent++, true);
  }
  // Allow menu selection cancellation and host click handlers to run first.
  window.addEventListener('click', event => {
    const button = event.target.closest?.('.bpu button[data-bpu-method]');
    if (!button || button.matches(':disabled') || event.defaultPrevented) return;
    event.preventDefault();
    const {bpuUrl: url, bpuMethod: method, bpuQuestion: question, bpuFrame: frame} = button.dataset;
    if (!['post','patch','put','delete'].includes(method) || !url?.startsWith('/') || new URL(url, document.baseURI).origin !== location.origin) return;
    // Everything is read now: a morph may reuse this button for another record,
    // or a toast may remove it, while the question is still open.
    const form = document.createElement('form');
    form.hidden = true;
    form.method = 'post';
    form.action = url;
    form.dataset.bpuSubmission = '';
    const owner = button.closest('turbo-frame');
    const target = frame || owner?.getAttribute('target') || owner?.id;
    if (target) form.dataset.turboFrame = target;
    if (button.closest('[data-turbo]')?.dataset.turbo === 'false') form.dataset.turbo = 'false';
    if (method !== 'post') field(form, '_method', method);
    const sameAction = () => button.dataset.bpuMethod === method && button.dataset.bpuUrl === url &&
      button.dataset.bpuFrame === frame && button.dataset.bpuQuestion === question && button.closest('turbo-frame') === owner;
    if (!question) return send(button, form, sameAction);

    // One open question per request, even if the button is replaced meanwhile.
    // A new page body abandons its questions, so a late answer sends nothing.
    const request = `${method} ${url}`;
    const page = document.body;
    if (asking.get(request)?.page === page) return;
    const ticket = {page};
    asking.set(request, ticket);
    const settle = answer => {
      if (asking.get(request) !== ticket) return;
      asking.delete(request);
      // The page may have disabled the action in the meantime.
      if (answer && document.body === page && !button.matches(':disabled')) send(button, form, sameAction);
    };
    // A failed question is never consent. Report it and allow another attempt.
    const fail = error => { settle(false); report(error); };
    let answer;
    try { answer = ask(question, form, button); } catch (error) { return fail(error); }
    if (typeof answer?.then === 'function') Promise.resolve(answer).then(settle).catch(fail);
    else settle(answer);
  });
  async function restoreFocus(button, ticket, sameAction, response) {
    if (ticket !== intent || !response || response.redirected) return;
    if (response.statusCode !== 204) {
      if (!response.contentType?.startsWith('text/vnd.turbo-stream.html')) return;
      // submit-end can precede even the stream body. Let Turbo render it and
      // honor autofocus before checking the original node, never a lookalike.
      try { await response.responseHTML; } catch { return; }
      await new Promise(requestAnimationFrame);
    }
    requestAnimationFrame(() => {
      if (ticket !== intent || document.activeElement !== document.body || !button.isConnected || !sameAction()) return;
      if (!button.matches('.bpu button:enabled') || button.closest('[inert],[hidden],[aria-hidden=true],[aria-disabled=true],dialog:not([open]),[popover]:not(:popover-open)')) return;
      button.focus({preventScroll: true});
    });
  }
  function send(button, form, sameAction) {
    // The token may have rotated while the question was open.
    const token = document.querySelector('meta[name=csrf-token]')?.content;
    if (token) field(form, document.querySelector('meta[name=csrf-param]')?.content || 'authenticity_token', token);
    document.body.append(form);
    // Lock just this activation, not surrounding forms or sibling controls.
    const ticket = document.activeElement === button ? intent : null;
    button.disabled = true;
    const finish = event => {
      if (!pending.delete(form)) return;
      const lost = button.disabled && document.activeElement === document.body;
      button.disabled = false;
      form.remove();
      if (lost) restoreFocus(button, ticket, sameAction, event?.detail?.fetchResponse);
    };
    pending.set(form, finish);
    let managed = false, submission;
    const claim = () => { managed = true; };
    form.addEventListener('submit', event => { submission = event; }, {once:true});
    // A host may pause Turbo's request here, long before submit-start.
    form.addEventListener('turbo:before-fetch-request', claim, {once:true});
    form.addEventListener('turbo:submit-start', claim, {once:true});
    form.addEventListener('turbo:submit-end', finish, {once:true});
    try {
      form.requestSubmit();
    } finally {
      // Canceled submissions have no submit-end, so give Turbo time to claim it.
      // A native one normally leaves the page. Hold the lock for a slow response,
      // but release it eventually because a download or 204 stays here.
      const native = submission && !submission.defaultPrevented;
      setTimeout(() => { if (!managed) finish(); }, native ? 10000 : 1000);
    }
  }
  const clean = () => pending.forEach(finish => finish());
  document.addEventListener('turbo:before-cache', clean);
  window.addEventListener('pageshow', clean);
})();
