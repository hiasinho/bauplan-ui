// BauplanUI forms: combobox list, OTP slots, slider fill, character counts, password reveal.
// State lives in the DOM (values, aria-*), never in closures, so Turbo visits, morphs and
// stream inserts need no registration. Safe to evaluate more than once.
(() => {
  const key = Symbol.for('bauplan_ui.forms.v1');
  if (document[key]) return;
  document[key] = true;

  const on = (type, handler, options) => document.addEventListener(type, handler, options);
  const up = (target, selector) => target instanceof Element ? target.closest('.bpu ' + selector) : null;
  const all = (selector, root = document) => root.querySelectorAll('.bpu ' + selector);
  const write = (el, text) => { if (el && el.textContent !== text) el.textContent = text; };
  const flag = (el, name, state) => { if (el.hasAttribute(name) !== state) el.toggleAttribute(name, state); };
  const fold = text => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  // Translations travel on the control's root; the English argument covers markup without them.
  const say = (el, name, values, english) => window.BauplanUI?.message?.(el, name, values) || english;

  // Slider: Firefox paints progress natively; elsewhere the track gradient reads --bpu-ratio.
  const paintSlider = range => {
    const min = Number(range.min || 0), max = Number(range.max || 100);
    const ratio = String(max > min ? (Number(range.value) - min) / (max - min) : 0);
    if (range.style.getPropertyValue('--bpu-ratio') !== ratio) range.style.setProperty('--bpu-ratio', ratio);
    const root = range.closest('.bpu-slider');
    write(root.querySelector('[data-bpu-value]'), range.value);
    const unit = range.dataset.bpuUnit;
    if (!unit) return;
    const text = say(root, 'value_text', { value: range.value, unit }, `${range.value} ${unit}`);
    if (range.getAttribute('aria-valuetext') !== text) range.setAttribute('aria-valuetext', text);
  };

  const paintCount = control => {
    const counter = control.closest('.bpu-field')?.querySelector('[data-bpu-count]');
    if (counter) write(counter, `${control.value.length}/${counter.dataset.bpuCount}`);
  };

  // OTP: one real input (paste, autofill and submission stay native) painted into slots.
  // Turbo clones on the next tick. A queued refresh or blur must not
  // re-enable the slots in the meantime, even when the input still has focus.
  const caching = new WeakSet();
  const paintOtp = root => {
    if (caching.has(root)) return;
    const input = root.querySelector('input'), slots = root.querySelectorAll('.bpu-otp-slot');
    const focused = document.activeElement === input, at = Math.min(input.value.length, slots.length - 1);
    slots.forEach((slot, i) => {
      write(slot, input.value[i] || '');
      flag(slot, 'data-active', focused && i === at);
    });
    flag(root, 'data-bpu-ready', true);
  };
  const cleanOtp = root => {
    const input = root.querySelector('input');
    const junk = root.dataset.mode === 'numeric' ? /\D/g : /[^a-z0-9]/gi;
    const next = input.value.replace(junk, '').toUpperCase().slice(0, input.maxLength);
    if (next !== input.value) input.value = next;
    return input;
  };

  // Combobox (ARIA 1.2, list autocomplete, selection restricted to the options).
  const combo = root => ({
    input: root.querySelector('[role=combobox]'), hidden: root.querySelector('input[type=hidden]'),
    pop: root.querySelector('.bpu-combobox-pop'), list: root.querySelector('[role=listbox]'),
    empty: root.querySelector('.bpu-combobox-empty'), options: [...root.querySelectorAll('[role=option]')]
  });
  const isOpen = root => root.querySelector('[role=combobox]').getAttribute('aria-expanded') === 'true';
  const usable = option => !option.hidden && option.getAttribute('aria-disabled') !== 'true';
  const place = root => {
    const { pop } = combo(root), box = root.getBoundingClientRect();
    pop.style.setProperty('--bpu-x', `${box.left}px`);
    pop.style.setProperty('--bpu-w', `${box.width}px`);
    const height = pop.offsetHeight, below = innerHeight - box.bottom - 12;
    const above = below < height && box.top > below;
    pop.style.setProperty('--bpu-y', `${above ? Math.max(8, box.top - height - 6) : box.bottom + 6}px`);
  };
  const activate = (root, option) => {
    const { input, options } = combo(root);
    options.forEach(o => flag(o, 'data-active', o === option));
    if (option) {
      input.setAttribute('aria-activedescendant', option.id);
      option.scrollIntoView({ block: 'nearest' });
    } else input.removeAttribute('aria-activedescendant');
  };
  const filter = (root, query) => {
    const { list, empty, options } = combo(root), needle = fold(query);
    options.forEach(o => { o.hidden = !!needle && !fold(o.textContent).includes(needle); });
    list.querySelectorAll('[role=group]').forEach(g => { g.hidden = !g.querySelector('[role=option]:not([hidden])'); });
    const none = !options.some(o => !o.hidden);
    list.hidden = none;
    empty.hidden = !none;
    const selected = options.find(o => o.getAttribute('aria-selected') === 'true' && usable(o));
    activate(root, needle ? options.find(usable) : selected);
  };
  const openCombo = (root, query = '') => {
    const { input, pop } = combo(root);
    if (input.disabled || input.readOnly) return;
    document.querySelectorAll('.bpu [data-bpu-combobox]').forEach(other => { if (other !== root && isOpen(other)) closeCombo(other); });
    filter(root, query);
    if (!isOpen(root)) {
      pop.showPopover();
      input.setAttribute('aria-expanded', 'true');
    }
    place(root);
    const active = root.querySelector('[data-active]');
    if (active) active.scrollIntoView({ block: 'nearest' });
  };
  const closeCombo = (root, revert = true) => {
    const { input, hidden, pop, options } = combo(root);
    if (isOpen(root)) {
      if (pop.matches(':popover-open')) pop.hidePopover();
      input.setAttribute('aria-expanded', 'false');
    }
    activate(root, null);
    if (revert) {
      const chosen = options.find(o => o.dataset.value === hidden.value);
      const label = hidden.value && chosen ? chosen.dataset.label : '';
      if (input.value !== label) input.value = label;
    }
  };
  const commit = (root, value) => {
    const { hidden, options } = combo(root), changed = hidden.value !== value;
    hidden.value = value;
    options.forEach(o => o.setAttribute('aria-selected', String(!!value && o.dataset.value === value)));
    closeCombo(root);
    if (changed) hidden.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const step = (root, delta) => {
    const options = combo(root).options.filter(usable);
    if (!options.length) return;
    const at = options.indexOf(root.querySelector('[data-active]'));
    activate(root, options[at < 0 ? (delta > 0 ? 0 : options.length - 1) : (at + delta + options.length) % options.length]);
  };

  const refresh = () => {
    all('.bpu-slider input[type=range]').forEach(paintSlider);
    all('[data-bpu-otp]').forEach(paintOtp);
    all('.bpu-field :is(input,textarea)[maxlength]').forEach(paintCount);
  };
  let queued = false;
  const schedule = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; refresh(); });
  };

  on('input', event => {
    const target = event.target;
    if (up(target, '.bpu-slider')) paintSlider(target);
    const otp = up(target, '[data-bpu-otp]');
    if (otp) {
      const input = cleanOtp(otp);
      paintOtp(otp);
      if (input.value.length === input.maxLength) {
        // Keep the 1.0 spelling as an alias; new listeners use the shared prefix.
        const value = input.value;
        for (const name of ['bauplan-ui:otp-complete','bpu:otp-complete']) {
          input.dispatchEvent(new CustomEvent(name, { bubbles: true, detail: { value } }));
        }
        if (otp.dataset.bpuOtp === 'submit' && input.form) input.form.requestSubmit();
      }
    }
    if (target.matches?.('.bpu .bpu-field :is(input,textarea)[maxlength]')) paintCount(target);
    const box = up(target, '[data-bpu-combobox]');
    if (box && target.matches('[role=combobox]')) openCombo(box, target.value);
  });

  on('click', event => {
    const reveal = up(event.target, '[data-bpu-reveal]');
    if (reveal) {
      const input = reveal.closest('.bpu-input-group').querySelector('input');
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      reveal.setAttribute('aria-pressed', String(show));
    }
    const box = up(event.target, '[data-bpu-combobox]');
    if (!box) return;
    const option = event.target.closest('[role=option]');
    const { input } = combo(box);
    if (option) {
      if (usable(option)) commit(box, option.dataset.value);
      input.focus();
    } else if (event.target.closest('.bpu-combobox-toggle')) {
      isOpen(box) ? closeCombo(box) : openCombo(box);
      input.focus();
    } else if (event.target === input && !isOpen(box)) openCombo(box);
  });

  // Keep focus in the text input while the pointer works the list.
  on('mousedown', event => {
    if (up(event.target, '.bpu-combobox-pop') || up(event.target, '.bpu-combobox-toggle')) event.preventDefault();
  });
  on('pointermove', event => {
    const option = up(event.target, '.bpu-combobox-option');
    if (option && usable(option) && !option.hasAttribute('data-active')) {
      const root = option.closest('[data-bpu-combobox]');
      root.querySelectorAll('[data-active]').forEach(o => o.removeAttribute('data-active'));
      option.setAttribute('data-active', '');
      combo(root).input.setAttribute('aria-activedescendant', option.id);
    }
  });

  on('keydown', event => {
    const target = event.target;
    const group = up(target, '[data-bpu-roving]');
    if (group && target.matches('input')) {
      const items = [...group.querySelectorAll('input:not(:disabled)')], at = items.indexOf(target);
      const rtl = getComputedStyle(group).direction === 'rtl';
      const move = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1, ArrowDown: 1, ArrowUp: -1 }[event.key];
      const next = event.key === 'Home' ? items[0] : event.key === 'End' ? items.at(-1) : move ? items[(at + move + items.length) % items.length] : null;
      if (next) { event.preventDefault(); next.focus(); }
      return;
    }
    const box = up(target, '[data-bpu-combobox]');
    if (!box || !target.matches('[role=combobox]') || event.isComposing) return;
    const open = isOpen(box), active = box.querySelector('[data-active]');
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) {
        openCombo(box);
        if (!event.altKey && !box.querySelector('[data-active]')) step(box, event.key === 'ArrowDown' ? 1 : -1);
      } else step(box, event.key === 'ArrowDown' ? 1 : -1);
    } else if (event.key === 'Enter' && open) {
      event.preventDefault();
      if (active) commit(box, active.dataset.value);
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      closeCombo(box);
    } else if ((event.key === 'Home' || event.key === 'End') && open && active) {
      event.preventDefault();
      const options = combo(box).options.filter(usable);
      activate(box, event.key === 'Home' ? options[0] : options.at(-1));
    }
  });

  on('focusin', event => {
    const otp = up(event.target, '[data-bpu-otp]');
    if (otp) {
      const input = otp.querySelector('input');
      input.setSelectionRange(input.value.length, input.value.length);
      paintOtp(otp);
    }
  });
  on('focusout', event => {
    const otp = up(event.target, '[data-bpu-otp]');
    if (otp) requestAnimationFrame(() => otp.isConnected && paintOtp(otp));
    const box = up(event.target, '[data-bpu-combobox]');
    if (box && !box.contains(event.relatedTarget)) {
      // Clearing the text clears the value; any other unfinished text falls back to the selection.
      if (!combo(box).input.value.trim() && combo(box).hidden.value) commit(box, '');
      else closeCombo(box);
    }
  });

  // The hidden input is the only source of change; the search text is not a value.
  on('change', event => {
    if (event.target.matches?.('.bpu [data-bpu-combobox] [role=combobox]')) event.stopImmediatePropagation();
  }, true);

  const reposition = event => {
    document.querySelectorAll('.bpu [data-bpu-combobox]').forEach(root => {
      if (isOpen(root) && !(event.target instanceof Element && event.target.closest('.bpu-combobox-pop'))) place(root);
    });
  };
  on('scroll', reposition, { capture: true, passive: true });
  addEventListener('resize', reposition, { passive: true });

  // Native reset restores text inputs but not the hidden combobox value.
  on('reset', event => {
    const form = event.target;
    setTimeout(() => {
      if (!form.isConnected) return;
      form.querySelectorAll('.bpu [data-bpu-combobox]').forEach(root => {
        const { hidden, options } = combo(root);
        hidden.value = hidden.dataset.bpuDefault || '';
        options.forEach(o => o.setAttribute('aria-selected', String(!!hidden.value && o.dataset.value === hidden.value)));
        closeCombo(root);
      });
      refresh();
    });
  });

  // Leave snapshots in their server-rendered state: closed lists, masked passwords.
  const settle = () => {
    document.querySelectorAll('.bpu [data-bpu-combobox]').forEach(root => closeCombo(root));
    document.querySelectorAll('.bpu [data-bpu-reveal][aria-pressed=true]').forEach(button => {
      button.closest('.bpu-input-group').querySelector('input').type = 'password';
      button.setAttribute('aria-pressed', 'false');
    });
    all('[data-bpu-otp]').forEach(root => {
      caching.add(root);
      root.removeAttribute('data-bpu-ready');
    });
  };
  on('turbo:before-cache', settle);
  addEventListener('pagehide', settle);

  // One observer covers first paint, Turbo renders, frames, streams and morphs.
  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
  const resume = () => {
    all('[data-bpu-otp]').forEach(root => caching.delete(root));
    schedule();
  };
  on('turbo:render', resume);
  on('turbo:load', resume);
  addEventListener('pageshow', resume);
  if (document.readyState === 'loading') on('DOMContentLoaded', refresh, { once: true });
  else refresh();
})();
