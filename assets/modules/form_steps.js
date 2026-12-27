// One native form. Only the panels change visibility; their controls keep their
// values, form owners and constraint validation, even in a previous step.
(() => {
  const key = Symbol.for('bauplan_ui.form_steps.v1');
  if (document[key]) return;
  document[key] = true;

  const ROOT = '.bpu [data-bpu-steps]';
  // Calendar and pagination buttons use data-bpu-step too.
  const PANEL = ROOT + ' > [data-bpu-step]';
  const panels = root => [...root.querySelectorAll(':scope > [data-bpu-step]')];
  // A named control can shadow the form's own "elements" property.
  const fields = form => Array.from(Reflect.get(HTMLFormElement.prototype, 'elements', form));
  const invalid = el => el.willValidate && !el.validity.valid;
  // Only for a morph that reuses the same identified element. Never carry
  // position across replacements or visits to another form with the same id.
  const positions = new WeakMap();
  function remember(root, steps) {
    if (root.id) positions.set(root, {id: root.id, current: root.dataset.bpuCurrent, index: steps.findIndex(step => !step.hidden)});
  }

  function show(panel) {
    const root = panel.parentElement, steps = panels(root);
    const controls = root.querySelector('[data-bpu-step-controls]');
    const actions = root.querySelector('[data-bpu-step-actions]');
    if (!controls || !actions || steps.length < 2) return;
    // A modal remains in the top layer even if its parent becomes hidden.
    if (steps.some(step => step !== panel && step.querySelector('dialog:modal'))) return;
    for (const step of steps) step.toggleAttribute('hidden', step !== panel);
    controls.removeAttribute('hidden');
    controls.querySelector('[data-bpu-step-back]').toggleAttribute('hidden', panel === steps[0]);
    controls.querySelector('[data-bpu-step-next]').toggleAttribute('hidden', panel === steps.at(-1));
    actions.toggleAttribute('hidden', panel !== steps.at(-1));
    remember(root, steps);
  }

  function initialize(root) {
    const steps = panels(root);
    const error = steps.find(step => step.querySelector('[aria-invalid=true]'));
    const previous = positions.get(root);
    const kept = previous && previous.id === root.id && previous.current === root.dataset.bpuCurrent && steps[previous.index];
    const initial = error || kept || steps[Number(root.dataset.bpuCurrent) - 1] || steps[0];
    if (initial) show(initial);
  }

  function move(root, direction, event) {
    const steps = panels(root), index = steps.findIndex(step => !step.hidden);
    const next = steps[index + direction];
    if (index < 0 || !next) return;
    event.preventDefault();
    if (direction > 0) {
      const form = root.closest('form');
      const field = [...steps[index].querySelectorAll('input,select,textarea,button')]
        .find(el => el.form === form && invalid(el));
      if (field) return field.reportValidity();
    }
    show(next);
    next.querySelector('[data-bpu-step-title]').focus();
  }

  document.addEventListener('click', event => {
    const button = event.target.closest?.('[data-bpu-step-back],[data-bpu-step-next]');
    const root = button?.closest('[data-bpu-step-controls]')?.closest(ROOT);
    if (root && !event.defaultPrevented) move(root, button.hasAttribute('data-bpu-step-next') ? 1 : -1, event);
  });

  // Let comboboxes and other controls consume their own Enter first.
  window.addEventListener('keydown', event => {
    const input = event.target;
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.key !== 'Enter' ||
        !(input instanceof HTMLInputElement) || input.matches(':disabled') ||
        !/^(text|search|email|url|tel|password|number|date|month|week|time|datetime-local|checkbox|radio|range)$/.test(input.type)) return;
    const panel = input.closest(PANEL);
    if (!panel || panel.hidden || input.form !== panel.closest('form')) return;
    // Enter belongs to the nested surface. Don't advance its parent or let
    // implicit submission activate a hidden Save (or a preceding Cancel).
    const surface = input.closest('dialog,[popover]');
    if (surface && panel.contains(surface)) return event.preventDefault();
    const root = panel.parentElement;
    if (panel !== panels(root).at(-1)) return move(root, 1, event);

    // Keep implicit submission native unless an earlier submitter (for
    // example, a separate Preview button with form=) would steal Enter.
    const form = input.form;
    if (!form) return;
    const submit = el => el.type === 'submit' && el.form === form;
    const action = [...root.querySelectorAll('[data-bpu-step-actions] button')].find(submit);
    if (action && action !== fields(form).find(submit)) {
      event.preventDefault();
      action.click(); // A disabled default still blocks submission.
    }
  });

  // A submitter click (including implicit Enter) precedes native validation.
  // An invalid event by itself may just be a silent form.checkValidity() on
  // every keystroke. Never move the user in response to that event alone.
  window.addEventListener('click', event => {
    const button = event.target.closest?.('button,input');
    const form = button?.form;
    if (!form || event.defaultPrevented || !['submit', 'image'].includes(button.type) ||
        form.hasAttribute('novalidate') || button.formNoValidate || button.matches(':disabled')) return;
    if (!document.querySelector(ROOT)) return;
    const first = fields(form).find(invalid);
    const panel = first?.closest(PANEL + '[hidden]');
    if (panel) show(panel);
  });
  window.addEventListener('invalid', event => {
    // Don't ask the browser to present other errors in still-hidden steps.
    if (event.target.closest?.(PANEL + '[hidden]')) event.preventDefault();
  }, true);

  // A 303 back to this URL can morph a new blank form into the old element.
  // A peer refresh, on the other hand, should keep the reader's place.
  document.addEventListener('turbo:submit-end', ({target, detail}) => {
    if (detail.success && detail.fetchResponse?.redirected) {
      target.querySelectorAll(ROOT).forEach(root => positions.delete(root));
    }
  });

  // Reveal before fields.js resolves a focusable control (including grouped fields).
  document.addEventListener('click', event => {
    const link = event.target.closest?.('.bpu .bpu-error-summary a[href^="#"]');
    if (!link || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    let id = link.getAttribute('href').slice(1);
    try { id = decodeURIComponent(id); } catch { /* use the literal fragment */ }
    const panel = document.getElementById(id)?.closest(PANEL + '[hidden]');
    if (panel) show(panel);
  }, true);

  // A Turbo snapshot already contains the user's visible panel. Fresh markup
  // has a hidden navigation wrapper. A morph may reuse the root and current
  // attribute while replacing the error state and all visibility attributes.
  function fresh(root) {
    if (root.querySelector('[data-bpu-step-controls]')?.hidden) initialize(root);
    else remember(root, panels(root));
  }
  function scan(node) {
    if (node.matches?.(ROOT)) fresh(node);
    node.querySelectorAll(ROOT).forEach(fresh);
  }
  // Stream update morphs only children, so listen for the navigation wrapper
  // rather than requiring a morph event on the steps root itself.
  document.addEventListener('turbo:morph-element', event => {
    if (!event.target.matches?.('[data-bpu-step-controls]')) return;
    const root = event.target.closest(ROOT);
    if (root) queueMicrotask(() => fresh(root));
  });
  new MutationObserver(records => {
    for (const record of records) {
      if (record.target.matches?.(ROOT)) initialize(record.target);
      for (const node of record.addedNodes) if (node instanceof Element) scan(node);
    }
  }).observe(document.documentElement, { subtree: true, childList: true, attributeFilter: ['data-bpu-current'] });
  scan(document);
})();
