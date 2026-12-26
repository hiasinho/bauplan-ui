// BauplanUI drafts: a form marked data-preserve-draft="true" keeps unsaved input while Turbo morphs the
// page or its frame for an unrelated refresh. Background morph streams must explicitly opt in too.
// Ordinary streams, rejected saves and removal remain authoritative.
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
  // Only requests built from the current edit can settle it. A new edit invalidates
  // the whole group, including requests paused before turbo:submit-start.
  const requests = new WeakMap(), resets = new WeakMap(), lastInput = new WeakMap();
  // Input and change may report the same edit, either immediately (choices)
  // or on blur (text). A choice's value alone need not identify the edit.
  const snapshot = field => {
    if (field instanceof HTMLSelectElement) {
      return JSON.stringify([...field.selectedOptions].map(option => [option.index, option.value]));
    }
    if (field instanceof HTMLTextAreaElement) return field.value;
    if (!(field instanceof HTMLInputElement) || field.type === 'file') return;
    if (field.type === 'checkbox' || field.type === 'radio') return JSON.stringify([field.checked, field.value]);
    return field.value;
  };
  const touched = event => {
    const form = event.target.form || event.target.closest?.('form');
    if (marked(form)) {
      const field = event.target;
      const value = snapshot(field);
      if (value !== undefined) {
        const previous = lastInput.get(field);
        if (event.type === 'input') lastInput.set(field, value);
        else {
          lastInput.delete(field);
          if (previous === value) return;
        }
      }
      resets.delete(form);
      requests.delete(form);
      form.setAttribute(STATE, 'edited');
    }
  };
  // Capture before a form-level autosave calls requestSubmit().
  on('input', touched, true);
  on('change', touched, true);
  on('reset', event => {
    const form = event.target;
    if (!marked(form)) return;
    resets.set(form, event);
    setTimeout(() => {
      if (resets.get(form) !== event) return;
      resets.delete(form);
      if (event.defaultPrevented) return;
      requests.delete(form);
      form.removeAttribute(STATE);
      for (const field of form.elements) lastInput.delete(field);
    });
  }, true);
  // A morph can reuse the same form for a different server revision. Skipped
  // forms do not receive this event and keep their in-flight submissions.
  on('turbo:morph-element', ({ target }) => {
    requests.delete(target);
    resets.delete(target);
    lastInput.delete(target);
  });
  // Turbo serializes on submit, before confirmation. A standalone FormData
  // snapshot must never associate an older confirmation with a later edit.
  on('submit', event => {
    const form = event.target;
    if (!marked(form)) return;
    if (!requests.has(form)) requests.set(form, { pending: new WeakSet(), active: new Set() });
    requests.get(form).submit = event;
  }, true);
  on('formdata', ({ target, formData }) => {
    const group = requests.get(target);
    // Only keep the serialization made during a submit that can await
    // confirmation. Turbo appends the submitter to this same FormData.
    if (group?.submit.eventPhase && (target.hasAttribute('data-turbo-confirm') ||
        group.submit.submitter?.hasAttribute('data-turbo-confirm'))) group.confirmation = formData;
  }, true);
  on('turbo:before-fetch-request', ({ target, detail }) => {
    const group = requests.get(target);
    if (!group) return;
    const { fetchOptions, url } = detail;
    // Normally Turbo builds the request inside submit. A late confirmation
    // can instead arrive after a second submit (even one vetoed locally).
    // Only associate it if it carries this edit's serialized values.
    if (!group.submit.eventPhase) {
      const data = group.confirmation;
      if (!data) return;
      if (fetchOptions.body !== data) {
        const sent = fetchOptions.body ?? url.searchParams;
        const expected = new URLSearchParams([...data].filter(([, value]) => !(value instanceof File)));
        if (!(sent instanceof URLSearchParams) || sent.toString() !== expected.toString()) return;
      }
    }
    group.pending.add(fetchOptions);
  }, true);
  on('turbo:submit-start', ({ target, detail }) => {
    const group = requests.get(target);
    if (!group || !marked(target) || !unsaved(target)) return;
    const { formSubmission } = detail;
    if (!group.pending.delete(formSubmission.fetchRequest.fetchOptions)) return;
    group.active.add(formSubmission);
    target.setAttribute(STATE, 'submitting');
  });
  // Success saves the form, except through a formaction that answers in place: that may be a preview, so only
  // a redirect counts. data-preserve-draft on the submit button says it outright: true keeps, false settles.
  const settles = ({ success, fetchResponse, formSubmission: { submitter } }) => {
    const keep = submitter?.getAttribute('data-preserve-draft');
    return success && (keep ? keep !== 'true' : !submitter?.hasAttribute('formaction') || !!fetchResponse?.redirected);
  };
  // A cancelled or failed request must not disarm another save still in flight.
  on('turbo:submit-end', ({ target, detail }) => {
    const group = requests.get(target);
    if (!group?.active.delete(detail.formSubmission)) return;
    if (!marked(target) || target.getAttribute(STATE) !== 'submitting') return;
    if (settles(detail)) {
      requests.delete(target);
      target.setAttribute(STATE, 'saved');
    } else if (!group.active.size) target.setAttribute(STATE, 'edited');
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

  // Turbo performs the morph synchronously. Restrict protection to this one render.
  let refresh = null, sequence = 0;
  function begin(current, next, streamAction = null) {
    const mine = forms(current), theirs = forms(next), aliases = [];
    if (streamAction === 'replace' && marked(current)) mine.unshift(current);
    refresh = { kept: new Set(), frames: new Set(), drafts: [] };
    for (const form of mine) {
      // A partial stream cannot prove that an anonymous form is unique across the page.
      if (streamAction && (!form.id || !form.getAttribute('action'))) continue;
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
      const frame = !streamAction && !match && draft && placeholderFor(form, next);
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

  on('turbo:before-stream-render', event => {
    const { newStream, render } = event.detail;
    if (newStream?.getAttribute('data-preserve-draft') !== 'true' || !render) return;
    const action = newStream.getAttribute('action');
    if (newStream.getAttribute('method') !== 'morph' || !['replace', 'update'].includes(action)) return;
    event.detail.render = stream => {
      // Recheck identity and dirtiness at render time: a save may have settled since arrival.
      const targets = stream.targetElements;
      if (targets.length !== 1) return render(stream);
      const end = begin(targets[0], stream.templateElement.content, action);
      try { return render(stream); } finally { end(); }
    };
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
