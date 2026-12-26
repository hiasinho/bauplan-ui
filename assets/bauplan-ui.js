// Progressive enhancement for native dialogs. Safe to evaluate again on Turbo visits.
(() => {
  const key = Symbol.for('bauplan_ui.dialogs.v1');
  if (document[key]) return;
  document[key] = true;
  document.addEventListener('click', event => {
    const opener = event.target.closest('.bpu .bpu-dialog > button');
    if (opener) {
      if ('commandForElement' in opener) return;
      event.preventDefault();
      document.getElementById(opener.getAttribute('commandfor'))?.showModal();
    }
    if (event.target.matches('.bpu .bpu-dialog > dialog')) {
      const r = event.target.getBoundingClientRect();
      if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) event.target.close();
    }
    const close = event.target.closest('.bpu [data-bpu-close]');
    if (close && !close.commandForElement) close.closest('dialog')?.close();
  });
  document.addEventListener('turbo:before-cache', () => {
    document.querySelectorAll('.bpu .bpu-dialog > dialog[open]').forEach(dialog => dialog.close());
  });
})();
