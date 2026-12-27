// BauplanUI fields: multi-select search and summary, selected-file list, error summary focus.
// State lives in the DOM (checked boxes, input.files, popover state), never in closures, so Turbo
// visits, morphs and stream inserts need no registration. Safe to evaluate more than once.
(() => {
  const key = Symbol.for('bauplan_ui.fields.v1');
  if (document[key]) return;
  document[key] = true;

  const on = (type, handler, options) => document.addEventListener(type, handler, options);
  const up = (target, selector) => target instanceof Element ? target.closest('.bpu ' + selector) : null;
  const all = selector => document.querySelectorAll('.bpu ' + selector);
  const write = (el, text) => { if (el && el.textContent !== text) el.textContent = text; };
  const flag = (el, name, state) => { if (el && el.hasAttribute(name) !== state) el.toggleAttribute(name, state); };
  const fold = text => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const live = el => !el.matches(':disabled');
  const announce = el => ['input', 'change'].forEach(type => el.dispatchEvent(new Event(type, { bubbles: true })));
  // Translations travel on the control's root; the English argument covers markup without them.
  const say = (el, name, values, english) => window.BauplanUI?.message?.(el, name, values) || english;

  // Multi-select: real checkboxes. The script paints the summary, filters and places the popover.
  const MULTI = '[data-bpu-multi-select]';
  const multi = root => ({
    trigger: root.querySelector('.bpu-multi-select-trigger'), value: root.querySelector('.bpu-multi-select-value'),
    badge: root.querySelector('.bpu-multi-select-count'), panel: root.querySelector('.bpu-multi-select-panel'),
    search: root.querySelector('.bpu-multi-select-search input'), list: root.querySelector('.bpu-multi-select-list'),
    empty: root.querySelector('.bpu-multi-select-empty'), totals: root.querySelectorAll('[data-bpu-selected]'),
    clear: root.querySelector('[data-bpu-clear]'), boxes: [...root.querySelectorAll('.bpu-multi-select-list input[type=checkbox]')]
  });
  const isOpen = panel => panel.matches('[popover]:popover-open');
  // The number stays visible; the words may sit before or after it. The trigger's badge has no slot
  // before the number, so a phrase that starts with words is read after it.
  const paintTotal = (root, number, count) => {
    const phrase = say(root, 'selected', { count: Number(count) }, `${count} selected`);
    const at = phrase.indexOf(count), before = number.previousElementSibling;
    write(before, at < 0 ? '' : phrase.slice(0, at));
    write(number, count);
    write(number.nextElementSibling, at < 0 || (at && !before) ? (before ? ` ${phrase}` : ` (${phrase})`) : phrase.slice(at + count.length));
  };
  const paintMulti = root => {
    const { value, badge, totals, clear, boxes } = multi(root);
    const checked = boxes.filter(box => box.checked), count = String(checked.length);
    if (value) {
      const separator = say(root, 'list_separator', {}, ', ');
      write(value, checked.length ? checked.map(box => box.dataset.bpuLabel).join(separator) : value.dataset.bpuPlaceholder);
      flag(value, 'data-bpu-empty', !checked.length);
      flag(badge, 'hidden', !checked.length);
    }
    totals.forEach(total => paintTotal(root, total, count));
    const clearable = checked.some(live);
    if (clear.disabled === clearable) clear.disabled = !clearable;
    // "At least one" has no native constraint: the first usable box carries it for the group.
    const anchor = boxes.find(live), missing = root.hasAttribute('data-bpu-required') && !checked.some(live);
    boxes.forEach(box => {
      const message = box === anchor && missing ? say(root, 'required', {}, 'Select at least one option.') : '';
      if (box.validationMessage !== message) box.setCustomValidity(message);
    });
    flag(root, 'data-bpu-ready', true);
  };
  const filterMulti = (root, query) => {
    const { list, empty } = multi(root), needle = fold(query);
    const options = [...list.querySelectorAll('.bpu-multi-select-option')];
    options.forEach(option => {
      const match = !needle || fold(option.querySelector('input').dataset.bpuLabel).includes(needle) ||
        fold(option.querySelector('small')?.textContent || '').includes(needle);
      flag(option, 'hidden', !match);
    });
    list.querySelectorAll('[role=group]').forEach(group => flag(group, 'hidden', !group.querySelector('.bpu-multi-select-option:not([hidden])')));
    const none = options.every(option => option.hidden);
    flag(list, 'hidden', none);
    flag(empty, 'hidden', !none);
  };
  const resetSearch = root => {
    const { search } = multi(root);
    if (search && search.value) search.value = '';
    filterMulti(root, '');
  };
  // Fixed to the trigger on whichever side has room; the panel scrolls inside the space left.
  const place = root => {
    const { trigger, panel } = multi(root);
    if (!trigger) return;
    const box = trigger.getBoundingClientRect(), edge = 8, gap = 6;
    const width = Math.min(Math.max(box.width, 240), innerWidth - edge * 2);
    const below = innerHeight - box.bottom - gap - edge, above = box.top - gap - edge;
    const flip = below < 220 && above > below;
    const set = (name, value) => { if (panel.style.getPropertyValue(name) !== value) panel.style.setProperty(name, value); };
    set('--bpu-x', `${Math.max(edge, Math.min(box.left, innerWidth - width - edge))}px`);
    set('--bpu-w', `${width}px`);
    set('--bpu-y', flip ? 'auto' : `${box.bottom + gap}px`);
    set('--bpu-b', flip ? `${innerHeight - box.top + gap}px` : 'auto');
    set('--bpu-max', `${Math.max(140, flip ? above : below)}px`);
  };
  const visibleBoxes = root => multi(root).boxes.filter(box => live(box) && !box.closest('[hidden]'));

  // File upload: input.files is the state; the list is a view of it.
  const UPLOAD = '[data-bpu-upload]';
  const upload = root => ({
    input: root.querySelector('input[type=file]'), zone: root.querySelector('.bpu-file-drop'),
    list: root.querySelector('.bpu-file-list'), row: root.querySelector('template'),
    kept: root.querySelector('.bpu-file-kept')
  });
  const stamp = file => `${file.name}/${file.size}/${file.lastModified}`;
  // The decimal mark follows the root's locale; an unknown tag falls back to a point.
  const decimal = (root, value) => {
    try {
      const { locale } = JSON.parse(root.dataset.bpuI18n);
      return value.toLocaleString(locale, { numberingSystem: 'latn', minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false });
    } catch { return value.toFixed(1); }
  };
  const size = (root, bytes) => {
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let at = 0, value = bytes;
    while (value >= 1000 && at < units.length - 1) { value /= 1024; at += 1; }
    const number = at && value < 100 ? decimal(root, value) : String(Math.round(value));
    return say(root, `size_${units[at].toLowerCase()}`, { size: number }, `${number} ${units[at]}`);
  };
  const paintUpload = root => {
    const { input, list, row, kept } = upload(root);
    const files = [...input.files], want = files.map(stamp);
    const have = [...list.children].map(item => item.dataset.bpuFile);
    if (want.length !== have.length || want.some((mark, i) => mark !== have[i])) {
      list.replaceChildren(...files.map((file, i) => {
        const item = row.content.firstElementChild.cloneNode(true), remove = item.querySelector('[data-bpu-file-remove]');
        item.dataset.bpuFile = want[i];
        const label = item.querySelector('.bpu-file-name');
        label.textContent = label.title = file.name; // the title keeps a truncated name readable
        item.querySelector('.bpu-file-size').textContent = size(root, file.size);
        const name = say(root, 'remove_file', { name: file.name }, `Remove ${file.name}`);
        remove.title = name;
        remove.querySelector('.bpu-sr').textContent = name;
        item.querySelector('progress').setAttribute('aria-label', say(root, 'uploading', { name: file.name }, `Uploading ${file.name}`));
        return item;
      }));
    }
    if (kept) {
      kept.hidden = !input.multiple && files.length > 0; // a new single file replaces the saved one
      if (root.hasAttribute('data-bpu-required')) input.required = !kept.querySelector('input:checked');
    }
    flag(root, 'data-bpu-ready', true);
  };
  // Active Storage puts each signed ID in a hidden input before the file input. Drop them whenever the same
  // files can be sent again, or a retry would attach every finished file twice.
  const DIRECT = ':is(.bpu-file-drop,.bpu-input) > input[type=file][data-direct-upload-url]';
  const releaseUploads = input => {
    const sent = input.parentElement.querySelectorAll('input[type=hidden]');
    if (!sent.length) return false;
    sent.forEach(el => el.remove());
    input.disabled = false; // Rails disabled it to submit the IDs instead
    return true;
  };
  const paintProgress = (event, value, failed = false) => {
    const root = up(event.target, UPLOAD);
    if (!root) return;
    const { input, list } = upload(root), item = list.children[[...input.files].indexOf(event.detail.file)];
    if (!item) return;
    const bar = item.querySelector('progress');
    bar.hidden = failed;
    bar.value = value;
    item.querySelector('.bpu-file-error').hidden = !failed;
  };
  on('direct-upload:initialize', event => paintProgress(event, 0));
  on('direct-upload:progress', event => paintProgress(event, event.detail.progress));
  // Any failure stops the submit, so every upload in the form starts over next time.
  on('direct-upload:error', event => {
    if (up(event.target, UPLOAD)) event.preventDefault(); // the row reports it instead of alert()
    const form = event.target.form;
    form?.querySelectorAll('.bpu ' + DIRECT).forEach(releaseUploads);
    form?.querySelectorAll('.bpu .bpu-file-list progress').forEach(bar => { bar.hidden = true; });
    paintProgress(event, 0, true);
  });
  // Morphing keeps chosen files. Once uploaded, the server's markup already lists them.
  on('turbo:before-morph-element', event => {
    if (!(event.target instanceof Element) || !event.target.matches('.bpu :is(.bpu-file-upload,.bpu-input)')) return;
    const input = event.target.querySelector(DIRECT);
    if (input && releaseUploads(input)) input.value = '';
  });
  const assign = (input, files) => {
    try {
      const next = new DataTransfer();
      files.forEach(file => next.items.add(file));
      input.files = next.files;
    } catch { // No DataTransfer constructor: the only possible change is to clear.
      if (files.length) return false;
      input.value = '';
    }
    announce(input);
    return true;
  };
  const carriesFiles = event => [...(event.dataTransfer?.types || [])].includes('Files');

  // Error summary: move focus into the named field, including grouped controls that cannot take it themselves.
  const CONTROLS = 'input:not([type=hidden]),select,textarea,button';
  const fieldFor = target => {
    if (target.matches(CONTROLS)) return live(target) ? target : null;
    const controls = [...target.querySelectorAll(CONTROLS)].filter(el => live(el) && el.getClientRects().length);
    const first = controls[0];
    if (first?.type !== 'radio') return first || null;
    return controls.find(el => el.type === 'radio' && el.name === first.name && el.checked) || first;
  };

  const refresh = () => {
    all(MULTI).forEach(paintMulti);
    all(UPLOAD).forEach(paintUpload);
    // A reset or Turbo update can change the height of an earlier inline
    // list without scrolling the page or resizing the window.
    if ('showPopover' in HTMLElement.prototype) {
      all(MULTI + ' .bpu-multi-select-panel:popover-open').forEach(panel => place(panel.closest(MULTI)));
    }
  };
  let queued = null;
  const schedule = () => {
    if (queued !== null) return;
    queued = requestAnimationFrame(() => { queued = null; refresh(); });
  };
  const observer = new MutationObserver(schedule);

  on('change', event => {
    const root = up(event.target, MULTI);
    if (root && event.target.matches('input[type=checkbox]')) paintMulti(root);
    const files = up(event.target, UPLOAD);
    if (files) paintUpload(files);
  });

  on('input', event => {
    const root = up(event.target, MULTI);
    if (root && event.target.matches('.bpu-multi-select-search input')) filterMulti(root, event.target.value);
  });
  // The search text is not a value: only the checkboxes report change.
  on('change', event => {
    if (event.target.matches?.('.bpu .bpu-multi-select-search input')) event.stopImmediatePropagation();
  }, true);

  on('click', event => {
    const clear = up(event.target, '[data-bpu-clear]');
    if (clear) {
      const root = clear.closest(MULTI), { search, trigger, boxes } = multi(root);
      (search || boxes.find(live) || trigger)?.focus(); // before the button disables itself
      boxes.filter(box => box.checked && live(box)).forEach(box => { box.checked = false; announce(box); });
      resetSearch(root);
      paintMulti(root);
      return;
    }
    const remove = up(event.target, '[data-bpu-file-remove]');
    if (remove) {
      const root = remove.closest(UPLOAD), { input, list } = upload(root);
      if (!live(input)) return; // uploading
      const at = [...list.children].indexOf(remove.closest('.bpu-file-item'));
      if (!assign(input, [...input.files].filter((_, i) => i !== at))) assign(input, []);
      paintUpload(root);
      const next = list.children[Math.min(at, list.children.length - 1)];
      (next ? next.querySelector('[data-bpu-file-remove]') : input).focus();
      return;
    }
    const link = up(event.target, '.bpu-error-summary a[href^="#"]');
    if (link && !event.defaultPrevented && !event.button && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      let id = link.getAttribute('href').slice(1);
      try { id = decodeURIComponent(id); } catch { /* keep the raw fragment */ }
      const target = document.getElementById(id), control = target && fieldFor(target);
      if (!control) return; // let the browser follow the fragment
      event.preventDefault();
      control.focus({ preventScroll: true });
      (control.closest('.bpu-field,.bpu-slider,fieldset,.bpu-choice') || control).scrollIntoView({ block: 'center' });
    }
  });

  // beforetoggle and toggle do not bubble: capture them. Place before the first paint, focus after it.
  on('beforetoggle', event => {
    const root = up(event.target, MULTI);
    if (!root || !event.target.matches('.bpu-multi-select-panel')) return;
    if (event.newState === 'open') {
      resetSearch(root);
      place(root);
    }
  }, true);
  on('toggle', event => {
    const root = up(event.target, MULTI);
    if (!root || !event.target.matches('.bpu-multi-select-panel')) return;
    const { search, panel, trigger } = multi(root);
    if (event.newState === 'open') {
      place(root);
      if (!panel.contains(document.activeElement)) (search || visibleBoxes(root)[0] || trigger).focus({ preventScroll: true });
    } else resetSearch(root);
  }, true);

  on('keydown', event => {
    const root = up(event.target, MULTI);
    if (!root || event.isComposing) return;
    const target = event.target, { trigger, panel, search } = multi(root);
    // Escape clears an active query first, even after moving to an option.
    if (event.key === 'Escape' && search?.value) {
      event.preventDefault();
      resetSearch(root);
      return;
    }
    if (target === trigger) {
      if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && !isOpen(panel)) {
        event.preventDefault();
        panel.showPopover({ source: trigger });
      }
      return;
    }
    if (!panel.contains(target) || !target.matches('input')) return;
    const boxes = visibleBoxes(root), at = boxes.indexOf(target);
    const go = el => { if (el) { event.preventDefault(); el.focus(); el.closest('label')?.scrollIntoView({ block: 'nearest' }); } };
    if (target === search) {
      if (event.key === 'ArrowDown') go(boxes[0]);
      else if (event.key === 'Enter') event.preventDefault(); // never submit the form from the search box
      return;
    }
    if (event.key === 'ArrowDown') go(boxes[at + 1]);
    else if (event.key === 'ArrowUp') go(at > 0 ? boxes[at - 1] : search);
    else if (event.key === 'Home') go(boxes[0]);
    else if (event.key === 'End') go(boxes.at(-1));
    else if (event.key === 'Enter' && panel.hasAttribute('popover')) {
      // Inside the popover Enter picks, like every other listbox; it must not submit the form behind it.
      event.preventDefault();
      target.click();
    } else if (search && event.key.length === 1 && event.key !== ' ' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      search.focus(); // typing on an option continues in the search box, which receives this key
    }
  });

  // Tabbing out of an open panel closes it; pointer dismissal is native light dismiss.
  on('focusout', event => {
    const root = up(event.target, MULTI);
    if (!root || !event.relatedTarget || root.contains(event.relatedTarget)) return;
    // A native dialog temporarily takes focus between a tap on the label
    // and its forwarded checkbox click. Outside taps still light-dismiss.
    if (event.relatedTarget === root.closest('dialog')) return;
    const { panel } = multi(root);
    if (isOpen(panel)) panel.hidePopover();
  });

  // A required group inside a closed popover cannot show its validation message: open it first.
  on('invalid', event => {
    // A hidden step can be checked without presenting native error UI.
    if (event.defaultPrevented) return;
    const root = up(event.target, MULTI);
    if (!root) return;
    const { panel, trigger } = multi(root);
    // Let the first invalid control keep focus. Opening a later popover
    // would immediately dismiss it again and leave an unfocusable target.
    const first = event.target.form && Array.from(Reflect.get(HTMLFormElement.prototype, 'elements', event.target.form))
      .find(el => el.willValidate && !el.validity.valid);
    if (first && first !== event.target) {
      event.preventDefault();
      return;
    }
    if (panel.hasAttribute('popover') && !isOpen(panel)) {
      // Give native dismissal a return target even when validation (not
      // the trigger) opened the panel. The browser then focuses the invalid box.
      trigger.focus({ preventScroll: true });
      panel.showPopover({ source: trigger });
    }
  }, true);

  const reposition = event => {
    all(MULTI).forEach(root => {
      const { panel } = multi(root);
      if (isOpen(panel) && !(event.target instanceof Element && panel.contains(event.target))) place(root);
    });
  };
  on('scroll', reposition, { capture: true, passive: true });
  addEventListener('resize', reposition, { passive: true });

  // Drop anywhere on the zone. The script assigns the files so a single input takes one file
  // and the usual input and change events fire.
  const dragOver = event => {
    const zone = up(event.target, '.bpu-file-drop');
    if (!zone || !carriesFiles(event)) return;
    event.preventDefault();
    const usable = live(zone.querySelector('input[type=file]'));
    event.dataTransfer.dropEffect = usable ? 'copy' : 'none';
    flag(zone, 'data-bpu-drag', usable);
  };
  on('dragenter', dragOver);
  on('dragover', dragOver);
  on('dragleave', event => {
    const zone = up(event.target, '.bpu-file-drop');
    if (zone && !zone.contains(event.relatedTarget)) flag(zone, 'data-bpu-drag', false);
  });
  on('drop', event => {
    const zone = up(event.target, '.bpu-file-drop');
    if (!zone || !carriesFiles(event)) return;
    event.preventDefault();
    flag(zone, 'data-bpu-drag', false);
    const input = zone.querySelector('input[type=file]'), files = [...event.dataTransfer.files];
    if (live(input) && files.length) assign(input, input.multiple ? files : files.slice(0, 1));
  });
  on('dragend', () => all('.bpu-file-drop[data-bpu-drag]').forEach(zone => zone.removeAttribute('data-bpu-drag')));

  // Native reset restores checkboxes and empties file inputs without firing change.
  on('reset', event => {
    const form = event.target;
    setTimeout(() => {
      if (!form.isConnected || event.defaultPrevented) return;
      all(MULTI).forEach(root => { if (root.form === form) resetSearch(root); });
      refresh();
    });
  });

  // Leave snapshots in their server-rendered shape: closed panels, no filter, no script-built rows.
  const settle = () => {
    if (queued !== null) cancelAnimationFrame(queued);
    queued = null;
    all(MULTI).forEach(root => {
      const { panel } = multi(root);
      if (isOpen(panel)) panel.hidePopover();
      resetSearch(root);
      root.removeAttribute('data-bpu-ready');
    });
    all(UPLOAD).forEach(root => {
      const { list, kept } = upload(root);
      list.replaceChildren();
      if (kept) kept.hidden = false;
      root.removeAttribute('data-bpu-ready');
      root.querySelector('[data-bpu-drag]')?.removeAttribute('data-bpu-drag');
    });
    all(DIRECT).forEach(releaseUploads);
    observer.takeRecords(); // these edits are for the snapshot: do not repaint the page being left
  };
  on('turbo:before-cache', settle);

  // One observer covers first paint, Turbo renders, frames, streams and morphs. The attribute filter
  // catches a morph that strips the ready flag without touching any child.
  observer.observe(document.documentElement, { childList: true, subtree: true, attributeFilter: ['data-bpu-ready'] });
  ['turbo:load', 'turbo:render', 'turbo:frame-render', 'turbo:morph', 'turbo:morph-element'].forEach(type => on(type, schedule));
  addEventListener('pageshow', event => {
    if (event.persisted) all(DIRECT).forEach(releaseUploads);
    schedule();
  });
  if (document.readyState === 'loading') on('DOMContentLoaded', refresh, { once: true });
  else refresh();
})();
