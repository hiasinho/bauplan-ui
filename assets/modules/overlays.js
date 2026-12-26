// Native dialogs own modal focus. Manual popovers retain their parent theme and
// form association in the top layer. All interaction is delegated for Turbo.
(() => {
  const key = Symbol.for('timbre.overlays.v1');
  if (document[key]) return;
  document[key] = true;

  const on = (name, fn, capture = false) => document.addEventListener(name, fn, capture);
  const opener = '.tmb .tmb-overlay > [data-tmb-opener]';
  const owner = el => el.closest('.tmb-overlay');
  const kind = root => root.dataset.tmbOverlay;
  const trigger = root => root.querySelector(':scope > [data-tmb-opener]');
  const panel = root => root.lastElementChild;
  const floats = new Map(), previews = new Map(), notices = new Map();
  const expanded = (root, value) => {
    const button = trigger(root);
    if (button?.hasAttribute('aria-expanded')) button.setAttribute('aria-expanded', String(value));
  };
  const emit = (root, name, detail = {}) => root.dispatchEvent(new CustomEvent('timbre:' + name,
    { bubbles: true, cancelable: true, detail }));

  function position(root, point) {
    const box = panel(root), rect = point || trigger(root).getBoundingClientRect();
    const { width, height } = box.getBoundingClientRect();
    const { clientWidth, clientHeight } = document.documentElement;
    const edge = 8, gap = point ? 0 : 6;
    const align = root.dataset.tmbAlign || (box.matches('.tmb-menu') ? 'start' : 'center');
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
    if (!box?.isConnected || !trigger(root) || trigger(root).disabled) return;
    outside(root);
    expanded(root, true);
    if (box.matches('.tmb-modal')) {
      if (box.matches('.tmb-command')) {
        const input = box.querySelector('.tmb-command-input');
        input.value = '';
        filter(input);
      }
      if (!box.open) box.showModal();
      return;
    }
    floats.set(root, { box, point, preview });
    if (!box.matches(':popover-open')) box.showPopover();
    position(root, point);
    resize.observe(box);
    if (box.matches('.tmb-menu')) {
      box.querySelectorAll('.tmb-menu-item')[last ? box.children.length - 1 : 0]?.focus();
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
  const available = box => Array.from(box.querySelectorAll('.tmb-menu-item:not([hidden]):not([aria-disabled])'));
  function highlight(box, item) {
    box.querySelector('[aria-selected=true]')?.setAttribute('aria-selected', 'false');
    const input = box.querySelector('.tmb-command-input');
    if (!item) return input.removeAttribute('aria-activedescendant');
    input.setAttribute('aria-activedescendant', item.id);
    item.setAttribute('aria-selected', 'true');
    item.scrollIntoView({block: 'nearest'});
  }
  function filter(input) {
    const query = input.value.toLocaleLowerCase().trim().split(/\s+/);
    const box = input.closest('.tmb-command');
    box.querySelectorAll('.tmb-menu-item').forEach(item => {
      const match = Array.from(item.children, el => el.textContent).join(' ').toLocaleLowerCase();
      item.hidden = !query.every(word => match.includes(word));
    });
    box.querySelector('.tmb-command-empty').hidden = !!box.querySelector('.tmb-menu-item:not([hidden])');
    highlight(box, available(box)[0]);
  }
  on('input', e => { if (e.target.matches('.tmb .tmb-command-input')) filter(e.target); });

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
    const live = root?.querySelector('.tmb-toast-live');
    if (live) live.textContent = '';
    stackNotices();
  }
  function notify(box) {
    if (notices.has(box)) dismiss(box);
    box.showPopover();
    notices.set(box, {remaining: Number(box.dataset.tmbDuration)});
    resize.observe(box);
    stackNotices();
    const text = Array.from(box.querySelector('.tmb-stack').children, el => el.textContent).join(' ');
    box.previousElementSibling.textContent = text;
    timeNotice(box);
  }
  on('visibilitychange', () => notices.forEach((_, box) => timeNotice(box)));
  on('focusout', e => {
    const toast = e.target.closest('.tmb .tmb-toast');
    if (toast) queueMicrotask(() => timeNotice(toast));
  });

  // Cancellation has to precede a Stimulus listener on the target itself.
  on('click', e => {
    const item = e.target.closest('.tmb .tmb-menu-item, .tmb [data-tmb-confirm]');
    if (!item || e.defaultPrevented) return;
    const root = owner(item);
    const allowed = root && !item.hasAttribute('aria-disabled') &&
      (item.hasAttribute('data-tmb-confirm') ? emit(root, 'confirm') : emit(root, 'select', {value: item.dataset.tmbValue}));
    if (!allowed) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);
  on('click', e => {
    const button = e.target.closest(opener);
    const root = e.target.closest('.tmb .tmb-overlay');
    if (!root || e.defaultPrevented) return;
    const box = panel(root);
    if (button) {
      if (button.hasAttribute('commandfor')) e.preventDefault();
      if (kind(root) === 'toast') return notify(box);
      if (kind(root) === 'tooltip') return show(root, {preview: true});
      if (floats.has(root) && !floats.get(root).preview) return hide(root, true);
      return show(root);
    }
    if (e.target.closest('[data-tmb-overlay-dismiss]')) {
      e.preventDefault();
      return kind(root) === 'toast' ? dismiss(box) : box.close();
    }
    const accept = e.target.closest('[data-tmb-confirm]');
    if (accept) {
      if (accept.hasAttribute('commandfor')) e.preventDefault();
      box.close('confirm');
      return;
    }
    if (e.target.closest('.tmb-toast-link')) return dismiss(box);
    const item = e.target.closest('.tmb-menu-item');
    if (item) {
      return box.matches('.tmb-modal') ? box.close() : hide(root, true);
    }
    if (e.target === box && box.matches('.tmb-modal:not([role=alertdialog])')) {
      const rect = box.getBoundingClientRect();
      if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) box.close();
    }
  });
  on('close', e => {
    if (e.target.matches('.tmb dialog') && !e.target.open) {
      if (e.target.matches('.tmb-modal')) expanded(owner(e.target), false);
      floats.forEach((_, child) => { if (e.target.contains(child)) hide(child); });
      notices.forEach((_, box) => { if (e.target.contains(box)) dismiss(box); });
    }
  }, true);
  on('contextmenu', e => {
    const button = e.target.closest(opener);
    if (!button || kind(owner(button)) !== 'context_menu' || button.disabled) return;
    e.preventDefault();
    const {clientX: left, clientY: top} = e;
    show(owner(button), { point: {left, top, right: left, bottom: top, width: 0} });
  });

  let drag;
  on('pointerdown', e => {
    outside(e.target);
    if (e.target.matches('.tmb .tmb-drawer-handle')) {
      e.target.setPointerCapture(e.pointerId);
      drag = {target: e.target, start: e.clientY, id: e.pointerId};
    }
  }, true);
  on('pointerup', e => {
    if (drag?.id !== e.pointerId) return;
    if (e.clientY - drag.start > 60) drag.target.closest('.tmb-drawer')?.close();
    drag = null;
  });
  on('pointercancel', () => { drag = null; });
  for (const name of ['pointerover', 'pointerout']) {
    on(name, e => {
      if (e.pointerType === 'touch') return;
      const enter = name === 'pointerover';
      const root = e.target.closest('.tmb .tmb-overlay');
      if (root && !root.contains(e.relatedTarget)) hover(root, enter);
      const toast = e.target.closest('.tmb .tmb-toast');
      if (toast && !toast.contains(e.relatedTarget)) timeNotice(toast, enter);
    });
  }
  on('focusin', e => {
    outside(e.target);
    const toast = e.target.closest('.tmb .tmb-toast');
    if (toast) timeNotice(toast, true);
    if (!e.target.matches(opener)) return;
    const root = owner(e.target);
    if (root !== restoring && ['hover_card', 'tooltip'].includes(kind(root)) && !floats.has(root) && e.target.matches(':focus-visible')) {
      show(root, {preview: true});
    }
    if (kind(root) === 'menubar') {
      root.parentElement.querySelectorAll('.tmb-menu-trigger').forEach(b => b.tabIndex = b === e.target ? 0 : -1);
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
    if (key === 'Escape' && e.target.closest('.tmb .tmb-toast')) {
      e.preventDefault();
      return dismiss(e.target.closest('.tmb-toast'));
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
    const root = e.target.closest('.tmb .tmb-overlay');
    if (!root) return;
    const box = panel(root);
    const open = floats.has(root);
    const vertical = ['ArrowUp','ArrowDown'].includes(key);
    const edge = ['Home','End'].includes(key);
    if (e.target.matches('.tmb-command-input')) {
      const current = box.querySelector('[aria-selected=true]');
      if (key === 'Enter') { e.preventDefault(); current?.click(); }
      if (vertical || edge) {
        e.preventDefault();
        highlight(box, navigate(available(box), current, key));
      }
      return;
    }
    if (!box.matches('.tmb-menu')) return;
    const button = trigger(root);
    if (kind(root) === 'menubar' && (['ArrowLeft','ArrowRight'].includes(key) || (edge && !open))) {
      e.preventDefault();
      if (!edge) key = (key === 'ArrowRight') !== root.matches(':dir(rtl)') ? 'ArrowDown' : 'ArrowUp';
      const next = navigate(Array.from(root.parentElement.querySelectorAll('.tmb-menu-trigger')), button, key);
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
    if (key === ' ') { e.preventDefault(); return e.target.click(); }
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
        item.querySelector('.tmb-item-label').textContent.toLocaleLowerCase().startsWith(text))?.focus();
    }
  });

  function reposition() { floats.forEach((state, root) => position(root, state.point)); }
  window.addEventListener('resize', reposition);
  on('scroll', reposition, true);

  const autoToast = '.tmb .tmb-overlay > .tmb-toast-live:first-child + .tmb-toast:not([data-tmb-delivered])';
  function flash(box) {
    // Turbo clones attributes when caching a snapshot. Don't replay old flashes.
    box.dataset.tmbDelivered = 'true';
    notify(box);
  }
  function mount(el) {
    if (!el.isConnected || el.nodeType !== 1) return;
    if (el.matches(autoToast)) flash(el);
    el.querySelectorAll(autoToast).forEach(flash);
  }
  const observer = new MutationObserver(changes => {
    floats.forEach(({box}, root) => { if (!box.isConnected || box !== panel(root) || !trigger(root)) hide(root); });
    notices.forEach((_, box) => { if (!box.isConnected) dismiss(box); });
    previews.forEach((_, root) => { if (!root.isConnected) cancelPreview(root); });
    changes.forEach(change => change.addedNodes.forEach(mount));
  });
  function start() {
    observer.observe(document.documentElement, {subtree: true, childList: true});
    document.querySelectorAll(autoToast).forEach(flash);
  }
  if (document.readyState === 'loading') on('DOMContentLoaded', start, {once:true});
  else start();
  on('turbo:before-cache', () => {
    drag = null;
    previews.forEach((_, root) => cancelPreview(root));
    floats.forEach((_, root) => hide(root));
    notices.forEach((_, box) => dismiss(box));
    document.querySelectorAll('.tmb .tmb-modal[open]').forEach(box => {
      expanded(owner(box), false);
      box.close();
    });
  });
})();
