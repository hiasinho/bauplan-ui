// BauplanUI conditional: hides and disables a fieldset while its source control does not match.
// Everything is derived from the DOM, so values survive closing a section, Turbo visits and morphs.
// Safe to evaluate more than once.
(() => {
  const key = Symbol.for('bauplan_ui.conditional.v1');
  if (document[key]) return;
  document[key] = true;

  const SECTION = '.bpu-conditional[data-bpu-source]';
  const sourceOf = section => document.getElementById(section.dataset.bpuSource);

  // A radio_group id names its fieldset; the radios inside answer for it.
  const GROUP = 'fieldset.bpu-radio-group';
  const radiosIn = group => [...group.querySelectorAll('input[type=radio]')];

  // null means the source cannot answer this predicate.
  const matches = (section, source) => {
    const { bpuChecked: checked, bpuEquals: equals } = section.dataset;
    if (source.matches(GROUP)) {
      const radios = radiosIn(source);
      // No selection is an answer (no match). No choices at all is not.
      if (checked !== undefined || !radios.length) return null;
      return radios.some(radio => radio.checked && radio.value === equals);
    }
    if (!source.matches('input:not([type=file]),select,textarea')) return null;
    const toggle = source.type === 'checkbox' || source.type === 'radio';
    if (checked !== undefined) return toggle ? source.checked === (checked === 'true') : null;
    if (toggle) return null;
    return source.multiple && source.options ? [...source.selectedOptions].some(o => o.value === equals) : source.value === equals;
  };

  // Open when the source matches and can itself be reached through every section around it. A missing
  // or incompatible source, or a cycle, leaves the section open: a mistake must never lock content away.
  const open = (section, seen = new Set()) => {
    const source = sourceOf(section);
    if (!source || section.contains(source)) return true;
    // Visit dependencies before testing their values. Two unchecked sources
    // can otherwise hide one another forever. Propagate a cycle to its callers.
    if (seen.has(section)) return null;
    seen.add(section);
    let reachable = true;
    for (let around = source.parentElement?.closest(SECTION); reachable && around; around = around.parentElement?.closest(SECTION)) {
      reachable = open(around, seen);
    }
    seen.delete(section);
    if (reachable === null) return null;
    return reachable && matches(section, source) !== false;
  };

  const focus = source => {
    // A Turbo refresh can close the section containing the source too.
    // Follow the dependency outwards even if that section hasn't painted yet.
    const seen = new Set();
    while (source && !seen.has(source)) {
      seen.add(source);
      let parent = source.parentElement?.closest(SECTION);
      while (parent && open(parent) !== false) parent = parent.parentElement?.closest(SECTION);
      if (!parent) break;
      source = sourceOf(parent);
    }
    if (!source?.matches(GROUP)) return source?.focus();
    const radios = radiosIn(source).filter(radio => !radio.matches(':disabled'));
    (radios.find(radio => radio.checked) || radios[0])?.focus();
  };

  const apply = (section, show) => {
    if (section.hidden !== show && section.disabled !== show) return;
    if (!show) {
      // Nothing may stay in the top layer, or hold focus, inside a section that is going away.
      section.querySelectorAll('dialog[open]').forEach(dialog => dialog.close());
      if ('showPopover' in HTMLElement.prototype) section.querySelectorAll('[popover]:popover-open').forEach(pop => pop.hidePopover());
      if (section.contains(document.activeElement)) focus(sourceOf(section));
    }
    section.hidden = section.disabled = !show;
    // Multi-selects derive "required" from :disabled; dropping their ready flag makes them repaint.
    section.querySelectorAll('[data-bpu-multi-select]').forEach(el => el.removeAttribute('data-bpu-ready'));
  };

  const refresh = () => {
    const sections = [...document.querySelectorAll('.bpu ' + SECTION)];
    const states = sections.map(section => open(section) !== false);
    sections.forEach((section, i) => apply(section, states[i]));
  };
  let queued = false;
  const schedule = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; refresh(); });
  };
  // At once, so validation and submission see the current state, and again after
  // application listeners that may still change or revert the source.
  const update = () => { refresh(); schedule(); };
  const on = (type, handler) => document.addEventListener(type, handler, true);

  ['input', 'change', 'click', 'submit'].forEach(type => on(type, update));
  // Values are restored after the reset event, not during it.
  on('reset', () => setTimeout(update));
  ['turbo:load', 'turbo:render', 'turbo:frame-render', 'turbo:morph', 'turbo:morph-element'].forEach(type => on(type, schedule));
  addEventListener('pageshow', schedule);
  new MutationObserver(schedule).observe(document.documentElement, {
    childList: true, subtree: true,
    attributeFilter: ['hidden', 'disabled', 'id', 'value', 'checked', 'selected', 'data-bpu-source', 'data-bpu-checked', 'data-bpu-equals']
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', refresh, { once: true });
  else refresh();
})();
