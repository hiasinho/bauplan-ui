// An opted-in form may hand focus to its own validation summary on an HTML 422.
// This is a response to a submit, not a reaction to the appearance of an error.
(() => {
  const key = Symbol.for('bauplan_ui.rejection.v1');
  if (document[key]) return;
  document[key] = true;

  const on = (type, handler) => document.addEventListener(type, handler, true);
  const formSelector = 'form[id][data-focus-errors="true"]';
  const summarySelector = '.bpu-error-summary[autofocus]';
  const marker = 'data-bpu-rejection';
  let pending = null, sequence = 0;
  const cancel = () => {
    clearTimeout(pending?.expiry);
    pending = null;
  };
  on('turbo:frame-missing', ({target}) => {
    if (pending?.frame === target.id) cancel();
  });

  // Track intent before Turbo can pause a request. Disabling a clicked submitter
  // may leave focus on the body, but entering another control supersedes a save.
  for (const type of ['input', 'change', 'pointerdown', 'keydown', 'turbo:visit', 'turbo:before-cache']) on(type, cancel);
  on('focusin', ({ target }) => {
    // A replacement server-open sheet initially focuses its dismiss button.
    if (pending?.render && !pending.form.isConnected && target.matches('.bpu-sheet-body,[data-bpu-overlay-dismiss]') &&
        target.closest('dialog:modal')?.querySelector(`[${marker}="${pending.render}"]`)) return;
    cancel();
  });
  on('submit', ({ target }) => {
    cancel();
    const id = target instanceof HTMLFormElement && target.matches(formSelector) && target.getAttribute('id');
    if (id) pending = { form: target, id };
  });
  on('turbo:before-fetch-request', ({ target, detail }) => {
    if (target === pending?.form && !pending.options) {
      pending.options = detail.fetchOptions;
      pending.frame = detail.fetchOptions.headers['Turbo-Frame'];
    }
  });
  on('turbo:before-fetch-response', event => {
    if (!pending) return;
    if (event.target === pending.form) pending.responseEvent = event;
    else if (event.target === document.documentElement && !pending.frame) cancel();
  });
  on('turbo:submit-end', ({ target, detail }) => {
    if (target !== pending?.form || !pending.options) return;
    const { formSubmission, fetchResponse, success } = detail;
    if (formSubmission.fetchRequest.fetchOptions !== pending.options) return;
    const event = pending.responseEvent;
    if (success !== false || fetchResponse?.statusCode !== 422 || event?.defaultPrevented ||
        event?.detail.fetchResponse !== fetchResponse ||
        !/^(text\/html|application\/xhtml\+xml)\b/i.test(fetchResponse.contentType)) return cancel();
    pending.response = fetchResponse;
    // Turbo may skip rendering altogether (e.g. an empty HTML response).
    // An abandoned response must not hold its form or own a future render.
    pending.expiry = setTimeout(cancel, 10000);
  });

  function reveal(request, summary, token) {
    requestAnimationFrame(() => {
      if (pending !== request || request.render !== token) return;
      cancel();
      if (!summary.isConnected || !summary.matches(summarySelector) ||
          summary.closest(formSelector)?.getAttribute('id') !== request.id) return;
      summary.focus({ preventScroll: true });
      if (document.activeElement === summary) summary.scrollIntoView({ block: 'center', behavior: 'instant' });
    });
  }

  function beforeRender({ target, detail }) {
    const frame = detail.newFrame;
    const next = frame || detail.newBody;
    const current = frame ? target : document.body;
    // Unlike turbo:frame-render, turbo:render carries no FetchResponse. Only
    // consider the first page render after the exact submission ends, with
    // no intervening visit or page response.
    if (!frame && (pending?.frame || pending?.render)) cancel();
    const request = pending?.response && (!frame || target.id === pending.frame) ? pending : null;
    // Turbo 8 page morphs skip autofocus. Frame renders and page replacements
    // instead autofocus the first match, even on a peer refresh. Defer only
    // opted-in summaries, and follow the actual returned node through the morph.
    if (!current.querySelector(formSelector)) {
      if (request) cancel();
      return;
    }
    const token = String(++sequence);
    let marked = false;
    for (const form of next.querySelectorAll(formSelector)) {
      const id = form.getAttribute('id');
      const old = document.getElementById(id);
      if (!id || (old && (!old.matches(formSelector) || !current.contains(old)))) continue;
      const summary = form.querySelector(summarySelector);
      if (!summary) continue;
      summary.setAttribute(marker, token);
      summary.removeAttribute('autofocus');
      marked = true;
      if (request && request.form === old && request.id === id) request.render = token;
    }
    if (request && request.render !== token) cancel();
    if (!marked) return;

    const rendered = frame ? 'turbo:frame-render' : 'turbo:render';
    target.addEventListener(rendered, function finish(event) {
      if (event.target !== target) return;
      target.removeEventListener(rendered, finish);
      // PageRenderer finishes autofocus and Navigator can scroll to the top
      // after turbo:render. Restore the attributes after autofocus, reveal on
      // the next paint, and never override a more recent user action.
      queueMicrotask(() => {
        const root = frame ? target : document.body;
        let found = false;
        for (const summary of root.querySelectorAll(`[${marker}="${token}"]`)) {
          summary.removeAttribute(marker);
          summary.setAttribute('autofocus', '');
          if (request?.render === token && (!frame || event.detail.fetchResponse === request.response) &&
              summary.closest(formSelector)?.getAttribute('id') === request.id) {
            found = true;
            reveal(request, summary, token);
          }
        }
        if (!found && request && pending === request && request.render === token) cancel();
      });
    });
  }
  on('turbo:before-render', beforeRender);
  on('turbo:before-frame-render', beforeRender);
})();
