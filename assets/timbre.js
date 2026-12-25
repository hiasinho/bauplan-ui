// Progressive enhancement for native dialogs. Safe to evaluate again on Turbo visits.
(() => {
  const key = Symbol.for('timbre.dialogs.v1');
  if (document[key]) return;
  document[key] = true;
  document.addEventListener('click', event => {
    const opener = event.target.closest('.tmb .tmb-dialog > button');
    if (opener) {
      if ('commandForElement' in opener) return;
      event.preventDefault();
      document.getElementById(opener.getAttribute('commandfor'))?.showModal();
    }
    if (event.target.matches('.tmb .tmb-dialog > dialog')) {
      const r = event.target.getBoundingClientRect();
      if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) event.target.close();
    }
    const close = event.target.closest('.tmb [data-tmb-close]');
    if (close && !close.commandForElement) close.closest('dialog')?.close();
  });
  document.addEventListener('turbo:before-cache', () => {
    document.querySelectorAll('.tmb .tmb-dialog > dialog[open]').forEach(dialog => dialog.close());
  });
})();
