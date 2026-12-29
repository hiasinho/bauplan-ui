// Tabs, flyout placement, compact menus, sidebar state, carousel controls and splitter input.
// Disclosure, popover toggling, dismissal and scrolling stay native.
(() => {
  const key = Symbol.for('bauplan_ui.navigation.v1');
  if (document[key]) return;
  document[key] = true;

  const WATCH = '.bpu-carousel-track,.bpu-resizable-pane,.bpu-sidebar,.bpu-dock-panel,.bpu-tabs-list,.bpu-navmenu';
  const ACTIVE = 'button:is(.bpu-nav-link,.bpu-navmenu-link,.bpu-navmenu-feature,.bpu-navmenu-top:not([popovertarget],[aria-expanded]),.bpu-sidebar-brand)';
  const NARROW = 720;
  const rtl = el => getComputedStyle(el).direction === 'rtl';
  const emit = (el, detail) => el.dispatchEvent(new CustomEvent('bauplan-ui:change', {bubbles: true, detail}));
  const within = (event, selector) => {
    const el = event.target instanceof Element ? event.target.closest(selector) : null;
    return el?.closest('.bpu') ? el : null;
  };

  // Work that changes an observed size waits a frame, so observers never loop.
  const queue = new Map();
  function soon(el, fn) {
    if (!queue.size) requestAnimationFrame(() => {
      const work = [...queue];
      queue.clear();
      for (const [target, run] of work) if (target.isConnected) run(target);
    });
    queue.set(el, fn);
  }

  // Tabs -----------------------------------------------------------------
  const tabsIn = list => [...list.querySelectorAll('[role=tab]')].filter(tab => tab.closest('[role=tablist]') === list);
  function reveal(list, tab) {
    const box = list.getBoundingClientRect(), item = tab.getBoundingClientRect();
    // Clear the faded edge, so the neighbour stays visible as a hint.
    const cue = list.scrollWidth > list.clientWidth + 1 ? Math.min(40, Math.max(0, (box.width - item.width) / 2)) : 0;
    if (item.left < box.left + cue) list.scrollLeft -= box.left + cue - item.left;
    else if (item.right > box.right - cue) list.scrollLeft += item.right - box.right + cue;
  }
  const stacked = list => getComputedStyle(list).flexDirection === 'column';
  function cues(list) {
    if (!list.clientWidth) return;
    const room = list.scrollWidth - list.clientWidth;
    const left = rtl(list) ? room + list.scrollLeft : list.scrollLeft;
    const more = room < 2 || stacked(list) ? '' : left < 2 ? 'right' : left > room - 2 ? 'left' : 'both';
    if (more) list.dataset.bpuMore = more;
    else delete list.dataset.bpuMore;
    // Vertical tabs become a row in a narrow container; arrows and ARIA follow.
    if (stacked(list)) list.setAttribute('aria-orientation', 'vertical');
    else list.removeAttribute('aria-orientation');
  }
  function select(tab, notify = true) {
    if (!tab || tab.disabled) return;
    const list = tab.closest('.bpu-tabs-list'), changed = tab.getAttribute('aria-selected') !== 'true';
    for (const item of tabsIn(list)) {
      const on = item === tab;
      item.setAttribute('aria-selected', String(on));
      item.tabIndex = on ? 0 : -1;
      const panel = document.getElementById(item.getAttribute('aria-controls'));
      if (panel) panel.hidden = !on;
    }
    reveal(list, tab);
    if (notify && changed) emit(list.closest('.bpu-tabs'), {component: 'tabs', value: tab.dataset.bpuValue});
  }

  // Popover flyouts --------------------------------------------------------
  let flyout = null;
  function place() {
    if (!flyout?.isConnected) return flyout = null;
    const list = flyout.matches('.bpu-navmenu-list');
    if (list) flyout.style.maxHeight = '';
    const opener = document.querySelector(`[popovertarget="${CSS.escape(flyout.id)}"]`);
    if (!opener) return;
    const at = opener.getBoundingClientRect();
    const width = document.documentElement.clientWidth, height = document.documentElement.clientHeight;
    // A long menu scrolls beside its button, on the roomier side, instead of covering it.
    if (list) {
      const below = height - at.bottom - 14, room = below >= 260 ? below : Math.max(below, at.top - 14);
      flyout.style.maxHeight = `${Math.max(120, room)}px`;
    }
    const box = {width: flyout.offsetWidth, height: flyout.offsetHeight};
    const wanted = rtl(opener) ? at.right - box.width : at.left;
    const above = at.bottom + 6 + box.height > height - 8 && at.top - 6 - box.height >= 8;
    flyout.style.left = `${Math.max(8, Math.min(wanted, width - box.width - 8))}px`;
    flyout.style.top = `${above ? at.top - 6 - box.height : Math.max(8, Math.min(at.bottom + 6, height - box.height - 8))}px`;
  }
  document.addEventListener('beforetoggle', event => {
    if (!event.target.matches?.('.bpu [data-bpu-flyout]')) return;
    if (event.newState === 'open') {
      flyout = event.target;
      requestAnimationFrame(place);
    } else if (flyout === event.target) flyout = null;
  }, true);
  addEventListener('resize', () => flyout && place());

  // Compact navigation menu ------------------------------------------------
  // The markup is the wide form: a row whose panels are popovers. When the row no
  // longer fits, the list becomes the popover and its panels plain disclosures.
  const topsIn = nav => [...nav.querySelectorAll(':scope > ul > li > .bpu-navmenu-top')];
  const panelOf = top => top.nextElementSibling?.matches('.bpu-navmenu-panel') ? top.nextElementSibling : null;
  function expand(nav, top) {
    for (const item of topsIn(nav)) {
      const panel = panelOf(item);
      if (!panel) continue;
      item.setAttribute('aria-expanded', String(item === top));
      panel.hidden = item !== top;
    }
  }
  function compact(nav, on) {
    const list = nav.querySelector(':scope > .bpu-navmenu-list'), toggle = nav.querySelector(':scope > .bpu-navmenu-toggle');
    const was = nav.dataset.bpuState === 'compact', focus = nav.contains(document.activeElement) ? document.activeElement : null;
    const wide = topsIn(nav).filter(top => panelOf(top)?.popover);
    if (on === was && !(on ? wide.length || !list.popover : list.popover)) return;
    if (on) {
      const open = topsIn(nav).find(top => top.getAttribute('aria-expanded') === 'true');
      for (const top of wide) {
        const panel = panelOf(top);
        if (panel.matches(':popover-open')) panel.hidePopover();
        panel.removeAttribute('style');
        panel.popover = null;
        top.removeAttribute('popovertarget');
        top.setAttribute('aria-controls', panel.id);
      }
      nav.dataset.bpuState = 'compact';
      if (!list.popover) list.popover = 'auto';
      toggle.setAttribute('popovertarget', list.id);
      expand(nav, open || topsIn(nav).find(top => 'bpuInside' in top.dataset));
      if (focus && !was) toggle.focus({preventScroll: true});
    } else {
      if (list.matches(':popover-open')) list.hidePopover();
      delete nav.dataset.bpuState;
      list.popover = null;
      toggle.removeAttribute('popovertarget');
      list.removeAttribute('style');
      for (const top of topsIn(nav)) {
        const panel = panelOf(top);
        if (!panel) continue;
        panel.hidden = false;
        panel.popover = 'auto';
        top.removeAttribute('aria-expanded');
        top.removeAttribute('aria-controls');
        top.setAttribute('popovertarget', panel.id);
      }
      if (focus) {
        const tops = topsIn(nav).filter(top => !top.disabled);
        (tops.find(top => top.parentElement.contains(focus)) || tops[0])?.focus({preventScroll: true});
      }
    }
  }
  const needs = new WeakMap(), caching = new WeakSet();
  function fit(nav) {
    // Turbo clones on the next event-loop tick. A queued resize must not
    // restore compact markup between before-cache and that clone.
    if (caching.has(nav)) return;
    const list = nav.querySelector(':scope > .bpu-navmenu-list');
    if (!list || !nav.getClientRects().length) return;
    const was = nav.dataset.bpuState;
    // An open list keeps its scroll position; its last measurement still holds.
    if (!list.matches(':popover-open') || !needs.has(nav)) {
      nav.dataset.bpuState = 'measure';
      needs.set(nav, Math.ceil(list.getBoundingClientRect().width));
      if (was) nav.dataset.bpuState = was; else delete nav.dataset.bpuState;
    }
    // Ask for that width and see what the parent, a block or a flex row, really gives.
    const need = needs.get(nav), style = nav.getAttribute('style');
    nav.style.width = `${need}px`;
    const room = nav.getBoundingClientRect().width;
    nav.setAttribute('style', style || ''); // Written out first: Chrome otherwise keeps an empty attribute.
    if (style === null) nav.removeAttribute('style');
    compact(nav, room < need - 1 && room < NARROW);
  }

  // Sidebar ----------------------------------------------------------------
  // CSS alone decides when the column fits. The visible toggle tells which form is on.
  const toggles = root => ['drawer', 'rail'].map(kind => root.querySelector(`:scope > .bpu-sidebar-frame > .bpu-sidebar-main > .bpu-sidebar-bar > [data-bpu-toggle=${kind}]`));
  const inline = root => getComputedStyle(toggles(root)[1]).display !== 'none';
  const layouts = new WeakMap();
  let sidebarFocus = null;
  document.addEventListener('focusin', event => {
    sidebarFocus = event.target.closest?.('.bpu-sidebar-panel,.bpu-sidebar-toggle') ? event.target : null;
  });
  function settle(root) {
    if (!root.clientWidth) return;
    const now = inline(root), before = layouts.get(root), [drawer, rail] = toggles(root);
    layouts.set(root, now);
    if (before === undefined || before === now) return;
    const panel = root.querySelector(':scope > .bpu-sidebar-frame > .bpu-sidebar-panel');
    const active = document.activeElement;
    const held = active && active !== document.body ? active : sidebarFocus;
    if (now && panel.matches(':popover-open')) panel.hidePopover();
    // Do not lose keyboard focus with the control that just disappeared.
    if (held === drawer || held === rail) (now ? rail : drawer).focus({preventScroll: true});
    else if (held && panel.contains(held)) {
      // A collapsed rail hides switchers and row actions, including their menus.
      const target = now ? (held.getClientRects().length ? held : rail) : drawer;
      target.focus({preventScroll: true});
    }
  }
  function rail(root, collapsed) {
    root.dataset.bpuCollapsed = String(collapsed);
    toggles(root)[1]?.setAttribute('aria-expanded', String(!collapsed));
    for (const link of root.querySelectorAll(':scope > .bpu-sidebar-frame > .bpu-sidebar-panel > nav .bpu-nav-link')) {
      if (collapsed) link.title = link.querySelector('.bpu-nav-label').textContent;
      else link.removeAttribute('title');
    }
    emit(root, {component: 'sidebar', collapsed});
  }

  // Carousel ---------------------------------------------------------------
  const atStart = (track, slide) => {
    const a = track.getBoundingClientRect(), b = slide.getBoundingClientRect();
    return rtl(track) ? a.right - b.right : b.left - a.left;
  };
  function position(track) {
    const slides = [...track.children];
    const offsets = slides.map(slide => atStart(track, slide));
    const index = offsets.reduce((best, x, i) => Math.abs(x) < Math.abs(offsets[best]) ? i : best, 0);
    const room = track.scrollWidth - track.clientWidth, moved = Math.abs(track.scrollLeft);
    return {slides, index, first: moved < 2, last: moved > room - 2};
  }
  function sync(track) {
    if (!track.clientWidth || !track.children.length) return;
    const root = track.closest('.bpu-carousel'), {slides, index, first, last} = position(track);
    const seen = slides.filter(slide => {
      const x = atStart(track, slide);
      return x > -2 && x + slide.offsetWidth <= track.clientWidth + 2;
    }).length;
    const end = Math.min(slides.length, index + Math.max(1, seen));
    const total = slides.length;
    const label = end > index + 1 ? window.BauplanUI?.message?.(root, 'range', {from: index + 1, to: end, total}) || `${index + 1}–${end} of ${total}`
      : window.BauplanUI?.message?.(root, 'position', {index: index + 1, total}) || `${index + 1} of ${total}`;
    const count = root.querySelector('.bpu-carousel-count');
    if (count.textContent !== label) count.textContent = label;
    for (const [step, off] of [['prev', first], ['next', last]]) {
      const button = root.querySelector(`:scope > .bpu-carousel-head [data-bpu-slide=${step}]`);
      // Never strand keyboard focus on a control that is about to be disabled.
      if (off && document.activeElement === button) track.focus({preventScroll: true});
      button.disabled = off;
    }
  }
  function go(track, index) {
    const slide = track.children[Math.max(0, Math.min(index, track.children.length - 1))];
    const by = atStart(track, slide);
    track.scrollBy({left: rtl(track) ? -by : by});
  }
  document.addEventListener('scroll', event => {
    if (flyout && event.target !== flyout) place();
    const track = event.target;
    if (track.matches?.('.bpu .bpu-carousel-track')) soon(track, sync);
    else if (track.matches?.('.bpu .bpu-tabs-list')) soon(track, cues);
  }, {capture: true, passive: true});

  // Resizable --------------------------------------------------------------
  let drag = null;
  function resize(handle, value, done = true) {
    const min = +handle.getAttribute('aria-valuemin'), max = +handle.getAttribute('aria-valuemax');
    const next = Math.round(Math.max(min, Math.min(max, value)) * 10) / 10;
    handle.setAttribute('aria-valuenow', next);
    handle.parentElement.style.setProperty('--split', next);
    if (done) emit(handle.closest('.bpu-resizable'), {component: 'resizable', size: next});
  }
  document.addEventListener('pointerdown', event => {
    const handle = within(event, '.bpu-resizable-handle:not([aria-disabled])');
    if (!handle || event.button) return;
    event.preventDefault();
    handle.focus({preventScroll: true});
    handle.setPointerCapture(event.pointerId);
    handle.dataset.bpuDragging = '';
    drag = {handle, id: event.pointerId, from: handle.getAttribute('aria-valuenow')};
  });
  document.addEventListener('pointermove', event => {
    if (event.pointerId !== drag?.id) return;
    const {handle} = drag, box = handle.parentElement.getBoundingClientRect();
    const vertical = handle.getAttribute('aria-orientation') === 'horizontal';
    const part = vertical ? (event.clientY - box.top) / box.height : (event.clientX - box.left) / box.width;
    resize(handle, 100 * (!vertical && rtl(handle) ? 1 - part : part), false);
  });
  function drop(cancel) {
    if (!drag) return;
    const {handle, from} = drag;
    drag = null;
    delete handle.dataset.bpuDragging;
    if (cancel) resize(handle, +from, false);
    else if (handle.getAttribute('aria-valuenow') !== from) resize(handle, +handle.getAttribute('aria-valuenow'));
  }
  document.addEventListener('pointerup', event => event.pointerId === drag?.id && drop(false));
  document.addEventListener('pointercancel', event => event.pointerId === drag?.id && drop(true));
  document.addEventListener('dblclick', event => {
    const handle = within(event, '.bpu-resizable-handle:not([aria-disabled])');
    if (handle) resize(handle, +handle.dataset.bpuInitial);
  });

  // Delegated input ----------------------------------------------------------
  document.addEventListener('click', event => {
    const tab = within(event, '.bpu-tab');
    if (tab) return select(tab);
    const step = within(event, '[data-bpu-slide]');
    if (step) {
      const track = document.getElementById(step.getAttribute('aria-controls'));
      return go(track, position(track).index + (step.dataset.bpuSlide === 'next' ? 1 : -1));
    }
    const toggle = within(event, '[data-bpu-toggle=rail]');
    if (toggle) {
      const root = toggle.closest('.bpu-sidebar');
      return rail(root, root.dataset.bpuCollapsed !== 'true');
    }
    const summary = within(event, '.bpu-sidebar-panel > nav summary.bpu-nav-link');
    const root = summary?.closest('.bpu-sidebar');
    if (root?.dataset.bpuCollapsed === 'true' && inline(root)) {
      event.preventDefault();
      summary.parentElement.open = true;
      return rail(root, false);
    }
    const top = within(event, '.bpu-navmenu-top[aria-expanded]');
    if (top) {
      expand(top.closest('.bpu-navmenu'), top.getAttribute('aria-expanded') === 'true' ? null : top);
      return place();
    }
    if (within(event, `a[href],${ACTIVE}`)) event.target.closest(':is([data-bpu-flyout],.bpu-sidebar-panel):popover-open')?.hidePopover();
  });

  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Escape' && drag) { event.preventDefault(); return drop(true); }
    const el = event.target;
    if (!(el instanceof Element) || !el.closest('.bpu')) return;
    const flip = () => rtl(el) ? -1 : 1;

    if (el.matches('.bpu-tab')) {
      const list = el.closest('.bpu-tabs-list'), vertical = stacked(list);
      const tabs = tabsIn(list).filter(tab => !tab.disabled), at = tabs.indexOf(el);
      const step = vertical ? {ArrowDown: 1, ArrowUp: -1}[event.key] : ({ArrowRight: 1, ArrowLeft: -1}[event.key] || 0) * flip();
      const next = event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs.at(-1) : step ? tabs.at((at + step) % tabs.length) : null;
      if (!next) return;
      event.preventDefault();
      next.focus();
      if (list.dataset.bpuActivation === 'automatic' && next.getAttribute('aria-selected') !== 'true') next.click(); // A real click also runs the tab's action.
      else reveal(list, next);
    } else if (el.matches('.bpu-navmenu-toggle') || el.closest('.bpu-navmenu[data-bpu-state=compact] > .bpu-navmenu-list')) {
      // One vertical menu: Up, Down, Home and End move through what is shown.
      const list = el.closest('.bpu-navmenu').querySelector('.bpu-navmenu-list'), open = list.matches(':popover-open');
      if (event.key === 'ArrowDown' && !open) el.click();
      else if (!open || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const items = [...list.querySelectorAll('a[href],button:not(:disabled)')].filter(item => item.getClientRects().length);
      const at = items.indexOf(el);
      const to = event.key === 'Home' ? 0 : event.key === 'End' ? -1 : event.key === 'ArrowDown' ? (at + 1) % items.length : at < 0 ? -1 : at - 1;
      items.at(to)?.focus();
    } else if (el.matches('.bpu-navmenu-top')) {
      const tops = [...el.closest('.bpu-navmenu-list').querySelectorAll('.bpu-navmenu-top:not(:disabled)')];
      const step = ({ArrowRight: 1, ArrowLeft: -1}[event.key] || 0) * flip();
      if (step) { event.preventDefault(); tops.at((tops.indexOf(el) + step) % tops.length).focus(); }
      else if (event.key === 'ArrowDown' && el.hasAttribute('popovertarget')) {
        event.preventDefault();
        const panel = document.getElementById(el.getAttribute('popovertarget'));
        if (!panel.matches(':popover-open')) el.click();
        panel.querySelector('a[href],button:not(:disabled)')?.focus({preventScroll: true});
      }
    } else if (el.matches('.bpu-carousel-track')) {
      const at = position(el).index;
      const to = event.key === 'Home' ? 0 : event.key === 'End' ? el.children.length - 1 : {ArrowRight: at + flip(), ArrowLeft: at - flip()}[event.key];
      if (to === undefined) return;
      event.preventDefault();
      go(el, to);
    } else if (el.matches('.bpu-resizable-handle:not([aria-disabled])')) {
      const now = +el.getAttribute('aria-valuenow'), amount = event.shiftKey ? 10 : 2;
      const vertical = el.getAttribute('aria-orientation') === 'horizontal';
      const step = vertical ? {ArrowDown: 1, ArrowUp: -1}[event.key] : ({ArrowRight: 1, ArrowLeft: -1}[event.key] || 0) * flip();
      const to = event.key === 'Home' ? +el.getAttribute('aria-valuemin') : event.key === 'End' ? +el.getAttribute('aria-valuemax') : step ? now + step * amount : null;
      if (to === null) return;
      event.preventDefault();
      resize(el, to);
    }
  });

  // Lifecycle ----------------------------------------------------------------
  // Size observation covers first paint, container changes and hidden-to-visible.
  const sizes = new ResizeObserver(entries => {
    for (const {target} of entries) {
      if (target.matches('.bpu-carousel-track')) sync(target);
      else if (target.matches('.bpu-tabs-list')) {
        const on = tabsIn(target).find(tab => tab.getAttribute('aria-selected') === 'true');
        if (on) reveal(target, on);
        soon(target, cues);
      } else if (target.matches('.bpu-resizable-pane')) {
        // Only panes that really scroll earn a tab stop.
        if (target.scrollHeight > target.clientHeight + 1 || target.scrollWidth > target.clientWidth + 1) target.tabIndex = 0;
        else target.removeAttribute('tabindex');
      } else if (target.matches('.bpu-sidebar')) settle(target);
      else if (target.matches('.bpu-dock-panel')) {
        // When the sticky companion stacks, keep its active field in view.
        const active = document.activeElement;
        if (target.contains(active) && !active.closest('[popover]:popover-open,dialog:modal')) {
          active.scrollIntoView({block: 'nearest', inline: 'nearest'});
        }
      }
      // A menu may also be observed through its parent, which is what limits it.
      if (target.matches('.bpu-navmenu')) soon(target, fit);
      target.querySelectorAll(':scope > .bpu-navmenu').forEach(nav => soon(nav, fit));
    }
  });
  const each = (node, fn) => {
    if (!(node instanceof Element)) return;
    if (node.matches(WATCH)) fn(node);
    node.querySelectorAll(WATCH).forEach(fn);
  };
  const watch = el => {
    sizes.observe(el);
    if (!el.matches('.bpu-navmenu')) return;
    fit(el); // Before first paint where possible, so the row does not flash.
    if (el.parentElement) sizes.observe(el.parentElement);
  };
  const nodes = new MutationObserver(records => {
    for (const record of records) {
      record.removedNodes.forEach(node => each(node, el => el.isConnected || sizes.unobserve(el)));
      record.addedNodes.forEach(node => each(node, el => el.isConnected && watch(el)));
    }
  });
  each(document.documentElement, watch);
  nodes.observe(document.documentElement, {childList: true, subtree: true});

  document.addEventListener('turbo:before-cache', () => {
    drop(true);
    document.querySelectorAll('.bpu :is([data-bpu-flyout],.bpu-sidebar-panel):popover-open').forEach(el => el.hidePopover());
    document.querySelectorAll('.bpu .bpu-navmenu').forEach(nav => {
      caching.add(nav);
      compact(nav, false);
    });
  });
  function resumeMenus() {
    document.querySelectorAll('.bpu .bpu-navmenu').forEach(nav => {
      caching.delete(nav);
      fit(nav);
    });
  }
  document.addEventListener('turbo:render', resumeMenus);
  document.addEventListener('turbo:load', resumeMenus);
  // The server owns initial state; the browser owns it afterwards. Morphs keep the
  // reader's place, while Turbo replace (or a new id) resets it.
  const OWNED = [
    ['.bpu-tab', ['aria-selected', 'tabindex']], ['.bpu-tabs-list', ['data-bpu-more', 'aria-orientation']], ['.bpu-tabs-panel', ['hidden']],
    ['.bpu-disclosure,.bpu-collapsible > details,.bpu-sidebar-panel details', ['open']],
    ['.bpu-sidebar', ['data-bpu-collapsed']], ['.bpu-sidebar-toggle', ['aria-expanded']], ['.bpu-sidebar-panel .bpu-nav-link', ['title']],
    ['.bpu-resizable-frame', ['style']], ['.bpu-resizable-handle', ['aria-valuenow']], ['.bpu-resizable-pane', ['tabindex']],
    ['.bpu-carousel-step', ['disabled']], ['[data-bpu-flyout]', ['style']],
    ['.bpu-navmenu', ['data-bpu-state']], ['.bpu-navmenu[data-bpu-state=compact] > .bpu-navmenu-list', ['popover']],
    ['.bpu-navmenu[data-bpu-state=compact] > .bpu-navmenu-toggle', ['popovertarget']],
    ['.bpu-navmenu[data-bpu-state=compact] .bpu-navmenu-top', ['popovertarget', 'aria-controls', 'aria-expanded']],
    ['.bpu-navmenu[data-bpu-state=compact] .bpu-navmenu-panel', ['popover', 'hidden']]
  ];
  document.addEventListener('turbo:before-morph-attribute', event => {
    const {attributeName} = event.detail;
    if (OWNED.some(([selector, names]) => names.includes(attributeName) && event.target.matches(selector))) event.preventDefault();
  });
  document.addEventListener('turbo:morph', () => {
    // Reconcile when the server added, removed or disabled the selected tab.
    document.querySelectorAll('.bpu .bpu-tabs-list').forEach(list => {
      const tabs = tabsIn(list).filter(tab => !tab.disabled);
      select(tabs.find(tab => tab.getAttribute('aria-selected') === 'true') || tabs[0], false);
    });
    document.querySelectorAll('.bpu .bpu-tabs-list').forEach(cues);
    resumeMenus();
    document.querySelectorAll('.bpu .bpu-carousel-track').forEach(sync);
  });
})();
