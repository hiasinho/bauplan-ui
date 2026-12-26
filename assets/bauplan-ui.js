// Read templates from the current control on every call, including after a Turbo morph.
(() => {
  function plural(forms, locale, count) {
    if (count === 0 && forms.zero != null) return forms.zero;
    if ((count === 0 || count === 1) && forms[count] != null) return forms[count];
    let category;
    try { category = new Intl.PluralRules(forms.locale || locale || 'en').select(count); }
    catch { category = count === 1 ? 'one' : 'other'; }
    return forms[category] ?? forms.other ?? forms.fallback?.[count === 1 ? 'one' : 'other'];
  }

  (window.BauplanUI ??= {}).message ??= (el, key, values = {}) => {
    const selector = '[data-bpu-i18n]';
    for (let root = el?.closest(selector); root; root = root.parentElement?.closest(selector)) {
      let data;
      try { data = JSON.parse(root.dataset.bpuI18n); }
      catch { continue; }
      if (!data?.messages || !Object.hasOwn(data.messages, key)) continue;
      let template = data.messages[key];
      if (template && typeof template === 'object') template = plural(template, data.locale, values.count);
      if (typeof template === 'string') {
        return template.replace(/%\{(\w+)\}/g, (token, name) => Object.hasOwn(values, name) ? values[name] : token);
      }
    }
    return '';
  };
})();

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
