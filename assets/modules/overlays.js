// Native dialogs own modal focus. Manual popovers retain their parent theme and
// form association in the top layer. All interaction is delegated for Turbo.
(() => {
  const key = Symbol.for('bauplan_ui.overlays.v1');
  if (document[key]) return;
  document[key] = true;

  const on = (name, fn, capture = false) => document.addEventListener(name, fn, capture);
  const opener = '.bpu .bpu-overlay > [data-bpu-opener]';
  const owner = el => el.closest('.bpu-overlay');
  const kind = root => root.dataset.bpuOverlay;
  const trigger = root => root.querySelector(':scope > [data-bpu-opener]');
  const panel = root => root.lastElementChild;
  const floats = new Map(), previews = new Map(), notices = new Map();
  const expanded = (root, value) => {
    const button = trigger(root);
    if (button?.hasAttribute('aria-expanded')) button.setAttribute('aria-expanded', String(value));
  };
  // The server may render a modal with a bare open attribute, which a browser
  // shows without a backdrop or focus trap. Promote it once; :modal marks it done.
  const opened = '.bpu .bpu-modal[open], .bpu .bpu-dialog > dialog[open]';
  // The control that asked for a server-opened modal, and the one a removed modal leaves behind.
  const returns = new WeakMap();
  let orphan;
  const origin = element => ({ element, body: document.body });
  function returnTarget(source) {
    if (!source) return;
    const { element, body } = source;
    if (element.isConnected) return element;
    // A Turbo Stream can replace the record's row before clearing its editor.
    // Follow only a unique, stable opener in the same page, never a row index.
    if (body !== document.body || !element.id || !element.matches('a[href]')) return;
    const matches = body.querySelectorAll('#' + CSS.escape(element.id));
    const next = matches[0];
    if (matches.length === 1 && next.localName === element.localName &&
        next.getAttribute('href') === element.getAttribute('href') &&
        !next.matches(':disabled,[aria-disabled=true]')) return next;
  }
  const lost = () => !document.activeElement || document.activeElement === document.body;
  const reveal = new ResizeObserver(entries => entries.forEach(entry => promote(entry.target)));
  // Keep the question readable in a short viewport. The text area only
  // needs a tab stop when a keyboard user has to scroll it.
  const questions = new ResizeObserver(entries => {
    for (const {target} of entries) {
      if (target.scrollHeight > target.clientHeight) target.tabIndex = 0;
      else target.removeAttribute('tabindex');
    }
  });
  // CSS keeps a sheet's footer in view. One that takes more than a quarter of the sheet, with stacked
  // or enlarged labels, scrolls with the content instead. Whenever the layout changes, a focused control
  // that was in view stays in view. If the reader had scrolled away from it, the position stays.
  const views = new WeakMap();
  const sheets = new ResizeObserver(entries => {
    const changed = new Set();
    for (const {target} of entries) {
      const box = target.closest('.bpu-sheet');
      if (box?.isConnected && box.open) changed.add(box);
      else sheets.unobserve(target);
    }
    requestAnimationFrame(() => changed.forEach(fit));
  });
  function scrollerOf(box) {
    const body = box.querySelector(':scope > .bpu-sheet-body');
    return body && getComputedStyle(body).overflowY === 'auto' ? body : box;
  }
  function track(box) {
    const view = views.get(box), scroller = scrollerOf(box);
    // A region that just stopped scrolling reports its reset, not a move by the reader.
    if (!view || scroller !== view.scroller || scroller.scrollTop === view.top) return;
    const {scrollTop: top, scrollHeight: height} = scroller, adjusted = height !== view.height;
    Object.assign(view, {top, height});
    if (adjusted) return; // The browser anchored or clamped content that changed its size.
    const el = document.activeElement, rect = el.getBoundingClientRect();
    const port = (scroller.contains(el) ? scroller : box).getBoundingClientRect();
    view.shown = rect.bottom > port.top && rect.top < port.bottom;
  }
  function fit(box) {
    const view = views.get(box);
    if (!view || !box.open) return;
    const foot = box.querySelector(':scope > .bpu-sheet-body + .bpu-panel-foot');
    box.toggleAttribute('data-bpu-flow', !!foot && foot.offsetHeight * 4 > box.clientHeight);
    const scroller = scrollerOf(box);
    if (view.scroller && view.scroller !== scroller) scroller.scrollTop = view.top;
    const el = document.activeElement;
    if (view.shown && el.closest('[popover],dialog') === box) el.scrollIntoView({block: 'nearest'});
    Object.assign(view, {scroller, top: scroller.scrollTop, height: scroller.scrollHeight});
  }
  // The content is observed too: text can grow while the sheet and its footer keep their size.
  function watch(box) {
    const body = box.querySelector(':scope > .bpu-sheet-body');
    for (const el of [box, ...box.children, ...body?.children || []]) sheets.observe(el, {box: 'border-box'});
    fit(box);
  }
  function openSheet(box) {
    const body = box.querySelector(':scope > .bpu-sheet-body');
    // Chromium can start on the scrolling body instead of the first control in it.
    if (body && document.activeElement === body) body.querySelector('[data-bpu-overlay-dismiss]').focus();
    views.set(box, {shown: true});
    watch(box);
  }
  on('scroll', ({target}) => {
    if (target.matches?.('.bpu .bpu-sheet, .bpu .bpu-sheet-body')) track(target.closest('.bpu-sheet'));
  }, true);
  function showModal(box) {
    if (box.matches('[role=alertdialog]')) {
      // WebKit can otherwise focus the dialog itself on a second opening
      // from another modal. Let native focus placement choose Cancel.
      box.querySelector('[data-bpu-overlay-dismiss]')?.setAttribute('autofocus', '');
      const question = box.querySelector(':scope > .bpu-stack');
      if (question) {
        question.scrollTop = 0;
        questions.observe(question);
      }
    }
    box.showModal();
  }
  function promote(box) {
    if (!box.isConnected || !box.hasAttribute('open') || box.matches(':modal')) return reveal.unobserve(box);
    // Inside a closed tab, accordion or panel it would block the page unseen. Wait until it shows.
    if (!box.getClientRects().length || box.checkVisibility?.() === false) return reveal.observe(box);
    reveal.unobserve(box);
    // Autofocus may already be inside, and a redisplay drops focus with the old modal.
    const from = lost() || box.contains(document.activeElement) ? orphan : origin(document.activeElement);
    if (from) returns.set(box, from);
    box.removeAttribute('open');
    showModal(box);
    if (box.matches('.bpu-modal')) expanded(owner(box), true);
  }
  // The browser returns focus only to an element it saw before the modal opened
  // and that still exists. Otherwise use the remembered opener, then the trigger.
  function refocus(box) {
    const from = returnTarget(returns.get(box));
    returns.delete(box);
    if (!box.isConnected || document.querySelector(':modal')) return;
    // With nothing to return to, some engines leave focus on a control inside the closed panel.
    if (box.contains(document.activeElement)) document.activeElement.blur();
    else if (!lost()) return;
    for (const target of [from, box.parentElement.querySelector(':scope > button:not(:disabled)')]) {
      target?.focus({ preventScroll: true });
      if (!lost()) return;
    }
  }
  const emit = (root, name, detail = {}) => root.dispatchEvent(new CustomEvent('bauplan-ui:' + name,
    { bubbles: true, cancelable: true, detail }));

  function position(root, point) {
    const box = panel(root), rect = point || trigger(root).getBoundingClientRect();
    const { width, height } = box.getBoundingClientRect();
    const { clientWidth, clientHeight } = document.documentElement;
    const edge = 8, gap = point ? 0 : 6;
    const align = root.dataset.bpuAlign || (box.matches('.bpu-menu') ? 'start' : 'center');
    const end = (align === 'end') !== root.matches(':dir(rtl)');
    const x = align === 'center' ? rect.left + (rect.width - width) / 2 : end ? rect.right - width : rect.left;
    const below = clientHeight - rect.bottom;
    const top = below < height + gap + edge && rect.top > below;
    const y = top ? rect.top - height - gap : rect.bottom + gap;
    box.style.left = Math.max(edge, Math.min(x, clientWidth - width - edge)) + 'px';
    box.style.top = Math.max(edge, Math.min(y, clientHeight - height - edge)) + 'px';
  }

  const resize = new ResizeObserver(() => {
    floats.forEach((state, root) => position(root, state.point));
    stackNotices();
  });
  function cancelPreview(root) {
    clearTimeout(previews.get(root));
    previews.delete(root);
  }
  let restoring;
  function hide(root, restore = false) {
    cancelPreview(root);
    const state = floats.get(root);
    if (!state) return;
    floats.delete(root);
    resize.unobserve(state.box);
    // Native top-layer descendants do not disappear with a manual popover.
    state.box.querySelectorAll('[popover="auto"]:popover-open').forEach(child => child.hidePopover());
    floats.forEach((_, child) => { if (root.contains(child)) hide(child); });
    expanded(root, false);
    restoring = root;
    if (state.box.matches(':popover-open')) state.box.hidePopover();
    if (restore) trigger(root)?.focus({ preventScroll: true });
    restoring = null;
  }
  function outside(target) {
    floats.forEach((_, root) => { if (!root.contains(target)) hide(root); });
  }
  function show(root, {point, last, preview} = {}) {
    const box = panel(root);
    cancelPreview(root);
    if (!box?.isConnected || !trigger(root)?.matches(':enabled')) return;
    outside(root);
    expanded(root, true);
    if (box.matches('.bpu-modal')) {
      if (box.matches('.bpu-command')) {
        const input = box.querySelector('.bpu-command-input');
        input.value = '';
        filter(input);
      }
      if (!box.open) showModal(box);
      return;
    }
    floats.set(root, { box, point, preview });
    if (!box.matches(':popover-open')) box.showPopover();
    position(root, point);
    resize.observe(box);
    if (box.matches('.bpu-menu')) {
      box.querySelectorAll('.bpu-menu-item')[last ? box.children.length - 1 : 0]?.focus();
    } else if (!preview) box.focus({preventScroll: true});
  }
  function hover(root, enter) {
    if (!root || !['tooltip', 'hover_card'].includes(kind(root))) return;
    cancelPreview(root);
    if (enter && !floats.has(root)) {
      previews.set(root, setTimeout(() => {
        cancelPreview(root);
        // A passing pointer must not steal a keyboard user's open menu.
        if (Array.from(floats.keys()).every(el => el.contains(root) || !el.contains(document.activeElement))) {
          show(root, {preview: true});
        }
      }, 260));
    } else if (!enter && floats.get(root)?.preview) {
      previews.set(root, setTimeout(() => {
        cancelPreview(root);
        if (!root.contains(document.activeElement)) hide(root);
      }, 180));
    }
  }

  // Keep the command input focused while the active option moves.
  const available = box => Array.from(box.querySelectorAll('.bpu-menu-item:not([hidden]):not([aria-disabled])'));
  function highlight(box, item) {
    box.querySelector('[aria-selected=true]')?.setAttribute('aria-selected', 'false');
    const input = box.querySelector('.bpu-command-input');
    if (!item) return input.removeAttribute('aria-activedescendant');
    input.setAttribute('aria-activedescendant', item.id);
    item.setAttribute('aria-selected', 'true');
    item.scrollIntoView({block: 'nearest'});
  }
  function filter(input) {
    const query = input.value.toLocaleLowerCase().trim().split(/\s+/);
    const box = input.closest('.bpu-command');
    box.querySelectorAll('.bpu-menu-item').forEach(item => {
      const match = Array.from(item.children, el => el.textContent).join(' ').toLocaleLowerCase();
      item.hidden = !query.every(word => match.includes(word));
    });
    box.querySelector('.bpu-command-empty').hidden = !!box.querySelector('.bpu-menu-item:not([hidden])');
    highlight(box, available(box)[0]);
  }
  on('input', e => { if (e.target.matches('.bpu .bpu-command-input')) filter(e.target); });

  // Preserve the remaining timeout during hover, keyboard use and background tabs.
  function stackNotices() {
    let bottom = 16;
    notices.forEach((_, box) => {
      box.style.bottom = bottom + 'px';
      bottom += box.offsetHeight + 10;
    });
  }
  function timeNotice(box, paused) {
    const timer = notices.get(box);
    if (!timer || !timer.remaining) return;
    if (timer.id) {
      clearTimeout(timer.id);
      timer.remaining = Math.max(1, timer.remaining - (performance.now() - timer.start));
      timer.id = null;
    }
    if (paused || document.hidden || box.matches(':hover,:focus-within')) return;
    timer.start = performance.now();
    timer.id = setTimeout(() => dismiss(box), timer.remaining);
  }
  function dismiss(box) {
    clearTimeout(notices.get(box)?.id);
    notices.delete(box);
    resize.unobserve(box);
    const root = owner(box);
    if (box.contains(document.activeElement)) trigger(root)?.focus();
    if (box.matches(':popover-open')) box.hidePopover();
    const live = root?.querySelector('.bpu-toast-live');
    if (live) live.textContent = '';
    stackNotices();
  }
  function notify(box) {
    if (notices.has(box)) dismiss(box);
    box.showPopover();
    notices.set(box, {remaining: Number(box.dataset.bpuDuration)});
    resize.observe(box);
    stackNotices();
    const text = Array.from(box.querySelector('.bpu-stack').children, el => el.textContent).join(' ');
    box.previousElementSibling.textContent = text;
    timeNotice(box);
  }
  on('visibilitychange', () => notices.forEach((_, box) => timeNotice(box)));
  on('focusout', e => {
    const toast = e.target.closest('.bpu .bpu-toast');
    if (toast) queueMicrotask(() => timeNotice(toast));
  });

  // Propose the next state before changing it. An accepted click sees the
  // new value, and a later server render can replace it like any other prop.
  function select(root, item) {
    const detail = {value: item.dataset.bpuValue};
    const checkbox = item.matches('[role=menuitemcheckbox]');
    const checked = item.getAttribute('aria-checked') !== 'true';
    if (checkbox) detail.checked = checked;
    if (!emit(root, 'select', detail)) return false;
    if (checkbox) item.setAttribute('aria-checked', String(checked));
    return true;
  }
  let spaceItem;
  // Cancellation has to precede a Stimulus listener on the target itself.
  on('click', e => {
    const item = e.target.closest('.bpu .bpu-menu-item, .bpu [data-bpu-confirm]');
    if (!item || e.defaultPrevented) return;
    const root = owner(item);
    // Enter in a field clicks its form's first submitter, even one in a closed menu.
    // Nobody chose that item: leave the native submission alone and announce no selection.
    if (root && item.matches('.bpu-menu-item[type=submit]') && !panel(root).matches(':popover-open')) return;
    const allowed = root && !item.hasAttribute('aria-disabled') &&
      (item.hasAttribute('data-bpu-confirm') ? emit(root, 'confirm') : select(root, item));
    if (!allowed) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);
  on('click', e => {
    const button = e.target.closest(opener);
    const root = e.target.closest('.bpu .bpu-overlay');
    if (!root || e.defaultPrevented) return;
    const box = panel(root);
    if (button) {
      if (button.matches(':disabled')) return;
      if (button.hasAttribute('commandfor')) e.preventDefault();
      if (kind(root) === 'toast') return notify(box);
      if (kind(root) === 'tooltip') return show(root, {preview: true});
      if (floats.has(root) && !floats.get(root).preview) return hide(root, true);
      return show(root);
    }
    if (e.target.closest('[data-bpu-overlay-dismiss]')) {
      e.preventDefault();
      return kind(root) === 'toast' ? dismiss(box) : box.close();
    }
    const accept = e.target.closest('[data-bpu-confirm]');
    if (accept) {
      if (accept.hasAttribute('commandfor')) e.preventDefault();
      box.close('confirm');
      return;
    }
    if (e.target.closest('.bpu-toast-link')) return dismiss(box);
    const item = e.target.closest('.bpu-menu-item');
    if (item) {
      if (box.matches('.bpu-modal')) return box.close();
      if (item === spaceItem && item.matches('[role=menuitemcheckbox]')) return;
      // Let the browser remember the visible trigger, not a hidden menu item.
      hide(root, true);
      if (!item.dataset.bpuDialog) return;
      const target = document.getElementById(item.dataset.bpuDialog);
      if (!target?.matches('.bpu .bpu-dialog, .bpu [data-bpu-overlay=alert_dialog]')) return;
      const dialog = target.querySelector(':scope > dialog:not([open])');
      if (!dialog) return;
      // A triggerless wrapper uses display:contents. Check its first real box
      // before making the document inert behind a potentially invisible dialog.
      let container = target;
      while (container && getComputedStyle(container).display === 'contents') container = container.parentElement;
      if (!container?.getClientRects().length || container.checkVisibility?.({visibilityProperty: true}) === false ||
          getComputedStyle(dialog).visibility !== 'visible') return;
      // Leave any floating layer that also contains the target open. Otherwise
      // return to the outermost opener that will still be visible on Escape.
      let from = trigger(root);
      for (const parent of floats.keys()) {
        if (parent.contains(root) && !parent.contains(target)) {
          from = trigger(parent);
          hide(parent, true);
          break;
        }
      }
      // showModal dismisses an enclosing phone drawer when the dialog lives outside it.
      const drawer = from.closest('.bpu-sidebar-panel:popover-open');
      if (drawer && !drawer.contains(target)) {
        from = drawer.parentElement.querySelector(':scope > .bpu-sidebar-main > .bpu-sidebar-bar > [data-bpu-toggle=drawer]') || from;
      }
      returns.set(dialog, origin(from));
      expanded(target, true);
      return showModal(dialog);
    }
    if (e.target === box && box.matches('.bpu-modal:not([role=alertdialog])')) {
      const rect = box.getBoundingClientRect();
      if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) box.close();
    }
  });
  on('close', e => {
    if (e.target.matches('.bpu dialog') && !e.target.open) {
      if (e.target.matches('.bpu-modal')) expanded(owner(e.target), false);
      const question = e.target.querySelector(':scope[role=alertdialog] > .bpu-stack');
      if (question) questions.unobserve(question);
      floats.forEach((_, child) => { if (e.target.contains(child)) hide(child); });
      notices.forEach((_, box) => { if (e.target.contains(box)) dismiss(box); });
      // A calendar or column menu opened by the browser would stay open, unseen.
      e.target.querySelectorAll('[popover]:popover-open').forEach(el => el.hidePopover());
      refocus(e.target);
    }
  }, true);
  on('turbo:before-morph-attribute', e => {
    if (e.defaultPrevented) return; // A preserved draft keeps the dialog around it open.
    const {attributeName: name, mutationType} = e.detail, el = e.target;
    if (!el.matches?.('.bpu *')) return;
    // A refresh that no longer renders the modal open has to close it, not strip
    // the attribute: that would skip the close event and the focus return.
    if (name === 'open' && mutationType === 'remove' && el.matches(opened) && el.matches(':modal')) {
      e.preventDefault();
      return el.close();
    }
    // The server cannot know the measured footer mode.
    if (name === 'data-bpu-flow') return e.preventDefault();
    // The server never renders a float open, so its place and its trigger's state are ours to keep.
    const float = name === 'style' ? el : name === 'aria-expanded' && document.getElementById(el.getAttribute('aria-controls'));
    if (float && float.matches('[popover]:popover-open')) e.preventDefault();
  });
  for (const name of ['turbo:morph', 'turbo:morph-element']) on(name, () => { reposition(); stackNotices(); });
  on('contextmenu', e => {
    const button = e.target.closest(opener);
    if (!button || kind(owner(button)) !== 'context_menu' || button.matches(':disabled')) return;
    e.preventDefault();
    const {clientX: left, clientY: top} = e;
    show(owner(button), { point: {left, top, right: left, bottom: top, width: 0} });
  });

  // The drawer follows the finger. A long pull or a short flick dismisses it,
  // anything else settles back.
  let drag;
  function release(e) {
    const {box, start, time} = drag;
    drag = null;
    box.removeAttribute('data-bpu-dragging');
    box.style.translate = '';
    if (!e) return;
    const pull = e.clientY - start;
    if (pull > 60 || (pull > 24 && pull / (e.timeStamp - time) > .5)) box.close();
  }
  on('pointerdown', e => {
    outside(e.target);
    if (e.target.matches('.bpu .bpu-drawer-handle')) {
      e.target.setPointerCapture(e.pointerId);
      drag = {box: e.target.closest('.bpu-drawer'), start: e.clientY, id: e.pointerId, time: e.timeStamp};
    }
  }, true);
  on('pointermove', e => {
    if (drag?.id !== e.pointerId) return;
    drag.box.setAttribute('data-bpu-dragging', '');
    drag.box.style.translate = '0 ' + Math.max(0, e.clientY - drag.start) + 'px';
  });
  on('pointerup', e => { if (drag?.id === e.pointerId) release(e); });
  on('pointercancel', e => { if (drag?.id === e.pointerId) release(); });
  for (const name of ['pointerover', 'pointerout']) {
    on(name, e => {
      if (e.pointerType === 'touch') return;
      const enter = name === 'pointerover';
      const root = e.target.closest('.bpu .bpu-overlay');
      if (root && !root.contains(e.relatedTarget)) hover(root, enter);
      const toast = e.target.closest('.bpu .bpu-toast');
      if (toast && !toast.contains(e.relatedTarget)) timeNotice(toast, enter);
    });
  }
  // A native drawer or panel can close independently of a manual menu inside.
  on('beforetoggle', e => {
    if (e.newState === 'closed' && e.target.matches('.bpu :is(.bpu-sidebar-panel,.bpu-popover)[popover=auto]')) {
      floats.forEach((_, root) => { if (e.target.contains(root)) hide(root); });
    }
  }, true);
  on('focusin', e => {
    outside(e.target);
    // Auto popovers light-dismiss on pointer input but not when Tab leaves.
    // Keep a pointer click on the native invoker from toggling it back open.
    for (const box of document.querySelectorAll('.bpu .bpu-popover[popover=auto]:popover-open')) {
      if (box.contains(e.target) || (e.target.popoverTargetElement === box && !e.target.matches(':focus-visible'))) continue;
      box.hidePopover();
    }
    const view = views.get(e.target.closest('.bpu-sheet'));
    if (view) view.shown = true;
    const toast = e.target.closest('.bpu .bpu-toast');
    if (toast) timeNotice(toast, true);
    if (!e.target.matches(opener)) return;
    const root = owner(e.target);
    if (root !== restoring && ['hover_card', 'tooltip'].includes(kind(root)) && !floats.has(root) && e.target.matches(':focus-visible')) {
      show(root, {preview: true});
    }
    if (kind(root) === 'menubar') {
      root.parentElement.querySelectorAll('.bpu-menu-trigger').forEach(b => b.tabIndex = b === e.target ? 0 : -1);
    }
  });

  function navigate(items, current, key) {
    const index = items.indexOf(current);
    if (key === 'Home') return items[0];
    if (key === 'End') return items.at(-1);
    const step = key === 'ArrowDown' ? 1 : -1;
    return items[(index + step + items.length) % items.length];
  }
  const typeahead = new WeakMap();
  on('keydown', e => {
    if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    let key = e.key;
    if (key === 'Escape' && e.target.closest('.bpu .bpu-toast')) {
      e.preventDefault();
      return dismiss(e.target.closest('.bpu-toast'));
    }
    if (key === 'Escape' && floats.size) {
      // An enclosing popover must survive Escape inside a nested modal.
      const modal = e.target.closest('dialog[open]');
      const last = Array.from(floats.keys()).at(-1);
      if (modal && !modal.contains(last)) return;
      // Let the browser dismiss the innermost calendar/column menu first.
      if (panel(last).querySelector('[popover="auto"]:popover-open')) return;
      e.preventDefault();
      return hide(last, panel(last).contains(document.activeElement));
    }
    const root = e.target.closest('.bpu .bpu-overlay');
    if (!root) return;
    const box = panel(root);
    const open = floats.has(root);
    const vertical = ['ArrowUp','ArrowDown'].includes(key);
    const edge = ['Home','End'].includes(key);
    if (e.target.matches('.bpu-command-input')) {
      const current = box.querySelector('[aria-selected=true]');
      if (key === 'Enter') { e.preventDefault(); current?.click(); }
      if (vertical || edge) {
        e.preventDefault();
        highlight(box, navigate(available(box), current, key));
      }
      return;
    }
    if (!box.matches('.bpu-menu')) return;
    const button = trigger(root);
    if (kind(root) === 'menubar' && (['ArrowLeft','ArrowRight'].includes(key) || (edge && !open))) {
      e.preventDefault();
      if (!edge) key = (key === 'ArrowRight') !== root.matches(':dir(rtl)') ? 'ArrowDown' : 'ArrowUp';
      const next = navigate(Array.from(root.parentElement.querySelectorAll('.bpu-menu-trigger')), button, key);
      next.focus();
      if (open) show(owner(next));
      return;
    }
    const context = kind(root) === 'context_menu' && (key === 'ContextMenu' || (e.shiftKey && key === 'F10'));
    if (e.target === button && (vertical || context)) {
      e.preventDefault();
      return show(root, {last: key === 'ArrowUp'});
    }
    if (!open) return;
    if (key === 'Tab') return hide(root, true);
    if (key === ' ') {
      e.preventDefault();
      if (e.repeat) return;
      // Space toggles a checkbox in place. Enter and pointer activation dismiss.
      spaceItem = e.target;
      e.target.click();
      spaceItem = null;
      return;
    }
    const items = Array.from(box.children);
    if (vertical || edge) {
      e.preventDefault();
      navigate(items, e.target, key)?.focus();
    } else if (key.length === 1) {
      const old = typeahead.get(box);
      const text = ((old && e.timeStamp - old.time < 600 ? old.text : '') + key).toLocaleLowerCase();
      typeahead.set(box, {time: e.timeStamp, text});
      const index = items.indexOf(e.target) + 1;
      items.slice(index).concat(items.slice(0, index)).find(item =>
        item.querySelector('.bpu-item-label').textContent.toLocaleLowerCase().startsWith(text))?.focus();
    }
  });

  function reposition() { floats.forEach((state, root) => position(root, state.point)); }
  window.addEventListener('resize', reposition);
  on('scroll', reposition, true);

  const autoToast = '.bpu .bpu-overlay > .bpu-toast-live:first-child + .bpu-toast:not([data-bpu-delivered])';
  function flash(box) {
    // Turbo clones attributes when caching a snapshot. Don't replay old flashes.
    box.dataset.bpuDelivered = 'true';
    notify(box);
  }
  function mount(el) {
    if (!el.isConnected || el.nodeType !== 1) return;
    if (el.matches(autoToast)) flash(el);
    el.querySelectorAll(autoToast).forEach(flash);
    if (el.matches(opened)) promote(el);
    el.querySelectorAll(opened).forEach(promote);
  }
  // A morph changes the attribute on a live element instead of inserting one.
  function settle(box) {
    if (!box.matches('.bpu .bpu-modal, .bpu .bpu-dialog > dialog')) return;
    if (box.matches(':modal[open]')) {
      // WebKit can leave the enclosing modal's controls tabbable behind this one.
      // Refresh inherited inertness, without trapping Tab or leaving the opener inert on close.
      const outer = box.parentElement.closest('dialog:modal');
      if (outer?.matches(opened) && !outer.inert) {
        outer.inert = true;
        outer.inert = false;
      }
      if (box.matches('.bpu-sheet')) openSheet(box);
    }
    if (box.hasAttribute('open')) return promote(box);
    if (box.matches('.bpu-modal')) expanded(owner(box), false);
    if (!box.matches(':modal')) return;
    // Removing the attribute leaves the modal in the top layer and the page inert.
    box.setAttribute('open', '');
    box.close();
  }
  const observer = new MutationObserver(changes => {
    floats.forEach(({box}, root) => { if (!box.isConnected || box !== panel(root) || !trigger(root)) hide(root); });
    notices.forEach((_, box) => { if (!box.isConnected) dismiss(box); });
    previews.forEach((_, root) => { if (!root.isConnected) cancelPreview(root); });
    // A removed modal hands its opener to the one that replaces it, or focus goes back there.
    changes.forEach(change => change.removedNodes.forEach(node => {
      if (node.nodeType !== 1 || node.isConnected) return;
      for (const box of [node, ...node.querySelectorAll('dialog[open]')]) {
        if (box.hasAttribute('open')) orphan = returns.get(box) || orphan;
      }
    }));
    changes.forEach(change => {
      if (change.type === 'attributes') settle(change.target);
      else {
        change.addedNodes.forEach(mount);
        // A morph can add, remove or replace the footer and the body around the content.
        const box = change.target.closest?.('.bpu-sheet');
        if (views.has(box) && [box, box.firstElementChild].includes(change.target)) watch(box);
      }
    });
    const source = orphan;
    orphan = null;
    if (source && lost() && !document.querySelector(':modal')) {
      // Turbo applies a stream's explicit autofocus at its next repaint.
      // Let that destination win before falling back to the edit link.
      requestAnimationFrame(() => {
        if (lost() && !document.querySelector(':modal')) returnTarget(source)?.focus();
      });
    }
  });
  function start() {
    observer.observe(document.documentElement, {subtree: true, childList: true, attributeFilter: ['open']});
    document.querySelectorAll(autoToast).forEach(flash);
    document.querySelectorAll(opened).forEach(promote);
  }
  if (document.readyState === 'loading') on('DOMContentLoaded', start, {once:true});
  else start();
  on('turbo:before-cache', () => {
    if (drag) release();
    previews.forEach((_, root) => cancelPreview(root));
    floats.forEach((_, root) => hide(root));
    notices.forEach((_, box) => dismiss(box));
    document.querySelectorAll('.bpu .bpu-modal[open]').forEach(box => {
      expanded(owner(box), false);
      box.close();
    });
  });
})();
