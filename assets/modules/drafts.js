// BauplanUI drafts: a form marked data-preserve-draft="true" keeps unsaved input while Turbo morphs the
// page or its frame for an unrelated refresh. Everything the server sends on purpose still wins: a rejected
// save, a stream, a replaced frame, a successful submission. State lives on the form (data-bpu-draft).
(() => {
  const key = Symbol.for('bauplan_ui.drafts.v1');
  if (document[key]) return;
  document[key] = true;

  const on = (type, handler, options) => document.addEventListener(type, handler, options);
  const FORM = 'form[data-preserve-draft=true]';
  const marked = el => el instanceof Element && el.matches(FORM);
  const forms = root => [...root.querySelectorAll(FORM)];

  // edited: unsaved input. submitting: sent, outcome unknown. saved: accepted, the server owns it again.
  const STATE = 'data-bpu-draft';
  const touched = event => {
    const form = event.target.form || event.target.closest?.('form');
    if (marked(form)) form.setAttribute(STATE, 'edited');
  };
  on('input', touched);
  on('change', touched);
  on('reset', event => {
    if (marked(event.target)) setTimeout(() => { if (!event.defaultPrevented) event.target.removeAttribute(STATE); });
  });
  on('turbo:submit-start', event => {
    if (marked(event.target) && unsaved(event.target)) event.target.setAttribute(STATE, 'submitting');
  });
  // Success saves the form, except through a formaction that answers in place: that may be a preview, so only
  // a redirect counts. data-preserve-draft on the submit button says it outright: true keeps, false settles.
  const settles = ({ success, fetchResponse, formSubmission: { submitter } }) => {
    const keep = submitter?.getAttribute('data-preserve-draft');
    return success && (keep ? keep !== 'true' : !submitter?.hasAttribute('formaction') || !!fetchResponse?.redirected);
  };
  // Input typed while the request was running has already put the form back to edited.
  on('turbo:submit-end', event => {
    if (marked(event.target) && event.target.getAttribute(STATE) === 'submitting') {
      event.target.setAttribute(STATE, settles(event.detail) ? 'saved' : 'edited');
    }
  });

  // A rejected save is unsaved input that arrives in new markup, recognizable by its errors.
  const rejected = form => !!form.querySelector('[aria-invalid=true],.bpu-error-summary');
  // Closing the dialog around the fields abandons the draft.
  const abandoned = form => {
    const fields = [...form.querySelectorAll('input:not([type=hidden]),select,textarea')];
    return fields.length > 0 && fields.every(el => el.closest('dialog:not([open])'));
  };
  const unsaved = form => {
    const state = form.getAttribute(STATE);
    return (state ? state !== 'saved' : rejected(form)) && !abandoned(form);
  };
  const dismissed = new WeakSet();
  on('close', event => { if (event.target instanceof HTMLDialogElement) dismissed.add(event.target); }, true);

  // The id and action name the record. Without exactly one counterpart nothing is held back: a draft must
  // never end up in front of another record.
  const identity = form => JSON.stringify([form.getAttribute('id'), form.getAttribute('action')]);
  const only = (list, name) => {
    const found = list.filter(form => identity(form) === name);
    return found.length === 1 ? found[0] : null;
  };
  // A page renders a frame that loads its own content as empty or with a src. It says nothing about the form inside.
  const placeholderFor = (form, next) => {
    for (let frame = form.closest('turbo-frame[id]'); frame; frame = frame.parentElement.closest('turbo-frame[id]')) {
      const other = next.querySelector(`turbo-frame[id="${CSS.escape(frame.id)}"]`);
      if (other) return other.hasAttribute('src') || !other.childElementCount ? frame : null;
    }
    return null;
  };

  // Set only while Turbo morphs for a refresh, which is synchronous. Morphing streams run outside of it.
  let refresh = null, sequence = 0;
  function begin(current, next) {
    const mine = forms(current), theirs = forms(next), aliases = [];
    refresh = { kept: new Set(), frames: new Set(), drafts: [] };
    for (const form of mine) {
      const name = identity(form), match = only(mine, name) && only(theirs, name);
      const draft = unsaved(form);
      if (match) {
        // A shared id lets the morph follow the form through reordered or inserted siblings.
        if (!form.hasAttribute('id')) {
          aliases.push(form, match);
          sequence += 1;
          for (const el of [form, match]) el.setAttribute('id', `bpu-draft-form-${sequence}`);
        }
        if (draft && !rejected(match)) refresh.kept.add(form);
      }
      const frame = !match && draft && placeholderFor(form, next);
      if (frame) refresh.frames.add(frame);
      if (frame || refresh.kept.has(form)) refresh.drafts.push(form);
    }
    return () => {
      aliases.forEach(form => form.removeAttribute('id'));
      refresh = null;
    };
  }
  on('turbo:before-render', event => {
    const { render, renderMethod } = event.detail;
    if (renderMethod !== 'morph' || !render) return;
    event.detail.render = (current, next) => {
      const end = begin(current, next);
      try { return render(current, next); } finally { end(); }
    };
  });
  on('turbo:before-frame-morph', event => {
    const { currentElement: frame, newElement } = event.detail, end = begin(frame, newElement);
    // The microtask runs once the synchronous morph is done.
    queueMicrotask(() => {
      end();
      // Turbo then focuses the frame's first autofocus field, away from the one being used.
      if (!forms(frame).some(form => unsaved(form) || form.contains(document.activeElement))) return;
      const fields = [...frame.querySelectorAll('[autofocus]')];
      fields.forEach(el => el.removeAttribute('autofocus'));
      frame.addEventListener('turbo:frame-render', () => fields.forEach(el => el.setAttribute('autofocus', '')), { once: true });
    });
  });

  on('turbo:before-morph-element', event => {
    if (!refresh) return;
    const { target } = event;
    // Controls outside the form can belong to it through their form attribute.
    if (refresh.kept.has(target) || refresh.frames.has(target) || (event.detail.newElement && refresh.kept.has(target.form))) {
      event.preventDefault();
    }
  });
  // Around a draft, an open dialog or disclosure stays open. One the user closed is not opened again.
  on('turbo:before-morph-attribute', event => {
    const { attributeName: name } = event.detail, { target } = event;
    if (!refresh || (name !== 'open' && name !== 'aria-expanded')) return;
    const box = name === 'open' ? target : document.getElementById(target.getAttribute('aria-controls'));
    if (!box) return;
    const keep = box.open ? refresh.drafts.some(form => box.contains(form))
      : dismissed.has(box) && (box.closest(FORM) || box.querySelector(FORM));
    if (keep) event.preventDefault();
  }, true);
})();
