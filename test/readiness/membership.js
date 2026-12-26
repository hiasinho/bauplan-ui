// Autosave for your own preferences. Without this file the form submits as usual.
(() => {
  const ours = element => element?.id === 'preferences';
  const show = state => {
    const template = document.getElementById(`save-${state}`);
    if (template) document.getElementById('save-status')?.replaceChildren(template.content.cloneNode(true));
  };
  // Runs on each full render; a streamed re-render already arrives without the button.
  const enhance = () => {
    const button = document.getElementById('preferences-save');
    if (!button) return;
    button.remove();
    show('ready');
  };
  enhance();
  document.addEventListener('turbo:load', enhance);
  document.addEventListener('turbo:morph', enhance);
  // A text field reports change on blur or Enter; selects and toggles as they change.
  document.addEventListener('change', event => {
    const form = event.target.form;
    if (!ours(form)) return;
    // Let the server explain what's wrong beside the field instead of trapping focus.
    form.noValidate = true;
    form.requestSubmit();
  });
  document.addEventListener('turbo:submit-start', event => { if (ours(event.target)) show('saving'); });
  // Turbo rethrows a network error after announcing it. Once it's on screen, it's handled.
  const handled = new WeakSet();
  document.addEventListener('turbo:fetch-request-error', event => {
    if (!ours(event.target)) return;
    handled.add(event.detail.error);
    show('failed');
  });
  window.addEventListener('unhandledrejection', event => { if (handled.has(event.reason)) event.preventDefault(); });
  // An error page must not replace the screen someone is typing into.
  document.addEventListener('turbo:before-fetch-response', event => {
    if (!ours(event.target) || event.detail.fetchResponse.contentType?.includes('turbo-stream')) return;
    event.preventDefault();
    show('failed');
  });
})();
