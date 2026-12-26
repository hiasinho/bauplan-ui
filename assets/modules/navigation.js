// Tabs, flyout placement, compact menus, sidebar state, carousel controls and splitter input.
// Disclosure, popover toggling, dismissal and scrolling stay native.
(() => {
  const key = Symbol.for('timbre.navigation.v1');
  if (document[key]) return;
  document[key] = true;

  const WATCH = '.tmb-carousel-track,.tmb-resizable-pane,.tmb-sidebar,.tmb-tabs-list,.tmb-navmenu';
  const ACTIVE = 'button:is(.tmb-nav-link,.tmb-navmenu-link,.tmb-navmenu-feature,.tmb-navmenu-top:not([popovertarget],[aria-expanded]),.tmb-sidebar-brand)';
  const NARROW = 720;
  const rtl = el => getComputedStyle(el).direction === 'rtl';
  const emit = (el, detail) => el.dispatchEvent(new CustomEvent('timbre:change', {bubbles: true, detail}));
  const within = (event, selector) => {
    const el = event.target instanceof Element ? event.target.closest(selector) : null;
    return el?.closest('.tmb') ? el : null;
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
    if (more) list.dataset.tmbMore = more;
    else delete list.dataset.tmbMore;
    // Vertical tabs become a row in a narrow container; arrows and ARIA follow.
    if (stacked(list)) list.setAttribute('aria-orientation', 'vertical');
    else list.removeAttribute('aria-orientation');
  }
  function select(tab, notify = true) {
    if (!tab || tab.disabled) return;
    const list = tab.closest('.tmb-tabs-list'), changed = tab.getAttribute('aria-selected') !== 'true';
    for (const item of tabsIn(list)) {
      const on = item === tab;
      item.setAttribute('aria-selected', String(on));
      item.tabIndex = on ? 0 : -1;
      const panel = document.getElementById(item.getAttribute('aria-controls'));
      if (panel) panel.hidden = !on;
    }
    reveal(list, tab);
    if (notify && changed) emit(list.closest('.tmb-tabs'), {component: 'tabs', value: tab.dataset.tmbValue});
  }

  // Popover flyouts --------------------------------------------------------
  let flyout = null;
  function place() {
    if (!flyout?.isConnected) return flyout = null;
    const list = flyout.matches('.tmb-navmenu-list');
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
    if (!event.target.matches?.('.tmb [data-tmb-flyout]')) return;
    if (event.newState === 'open') {
      flyout = event.target;
      requestAnimationFrame(place);
    } else if (flyout === event.target) flyout = null;
  }, true);
  addEventListener('resize', () => flyout && place());

  // Compact navigation menu ------------------------------------------------
  // The markup is the wide form: a row whose panels are popovers. When the row no
  // longer fits, the list becomes the popover and its panels plain disclosures.
  const topsIn = nav => [...nav.querySelectorAll(':scope > ul > li > .tmb-navmenu-top')];
  const panelOf = top => top.nextElementSibling?.matches('.tmb-navmenu-panel') ? top.nextElementSibling : null;
  function expand(nav, top) {
    for (const item of topsIn(nav)) {
      const panel = panelOf(item);
      if (!panel) continue;
      item.setAttribute('aria-expanded', String(item === top));
      panel.hidden = item !== top;
    }
  }
  function compact(nav, on) {
    const list = nav.querySelector(':scope > .tmb-navmenu-list'), toggle = nav.querySelector(':scope > .tmb-navmenu-toggle');
    const was = nav.dataset.tmbState === 'compact', focus = nav.contains(document.activeElement) ? document.activeElement : null;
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
      nav.dataset.tmbState = 'compact';
      if (!list.popover) list.popover = 'auto';
      toggle.setAttribute('popovertarget', list.id);
      expand(nav, open || topsIn(nav).find(top => 'tmbInside' in top.dataset));
      if (focus && !was) toggle.focus({preventScroll: true});
    } else {
      if (list.matches(':popover-open')) list.hidePopover();
      delete nav.dataset.tmbState;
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
    const list = nav.querySelector(':scope > .tmb-navmenu-list');
    if (!list || !nav.getClientRects().length) return;
    const was = nav.dataset.tmbState;
    // An open list keeps its scroll position; its last measurement still holds.
    if (!list.matches(':popover-open') || !needs.has(nav)) {
      nav.dataset.tmbState = 'measure';
      needs.set(nav, Math.ceil(list.getBoundingClientRect().width));
      if (was) nav.dataset.tmbState = was; else delete nav.dataset.tmbState;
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
  const toggles = root => ['drawer', 'rail'].map(kind => root.querySelector(`:scope > .tmb-sidebar-frame > .tmb-sidebar-main > .tmb-sidebar-bar > [data-tmb-toggle=${kind}]`));
  const inline = root => getComputedStyle(toggles(root)[1]).display !== 'none';
  const layouts = new WeakMap();
  let sidebarFocus = null;
  document.addEventListener('focusin', event => {
    sidebarFocus = event.target.closest?.('.tmb-sidebar-panel,.tmb-sidebar-toggle') ? event.target : null;
  });
  function settle(root) {
    if (!root.clientWidth) return;
    const now = inline(root), before = layouts.get(root), [drawer, rail] = toggles(root);
    layouts.set(root, now);
    if (before === undefined || before === now) return;
    const panel = root.querySelector(':scope > .tmb-sidebar-frame > .tmb-sidebar-panel');
    const active = document.activeElement;
    const held = active && active !== document.body ? active : sidebarFocus;
    if (now && panel.matches(':popover-open')) panel.hidePopover();
    // Do not lose keyboard focus with the control that just disappeared.
    if (held === drawer || held === rail) (now ? rail : drawer).focus({preventScroll: true});
    else if (held && panel.contains(held)) (now ? held : drawer).focus({preventScroll: true});
  }
  function rail(root, collapsed) {
    root.dataset.tmbCollapsed = String(collapsed);
    root.querySelector('[data-tmb-toggle=rail]')?.setAttribute('aria-expanded', String(!collapsed));
    for (const link of root.querySelectorAll('.tmb-sidebar-panel :is(li > .tmb-nav-link,summary)')) {
      if (collapsed) link.title = link.querySelector('.tmb-nav-label').textContent;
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
    const root = track.closest('.tmb-carousel'), {slides, index, first, last} = position(track);
    const seen = slides.filter(slide => {
      const x = atStart(track, slide);
      return x > -2 && x + slide.offsetWidth <= track.clientWidth + 2;
    }).length;
    const end = Math.min(slides.length, index + Math.max(1, seen));
    const label = `${end > index + 1 ? `${index + 1}–${end}` : index + 1} of ${slides.length}`;
    const count = root.querySelector('.tmb-carousel-count');
    if (count.textContent !== label) count.textContent = label;
    for (const [step, off] of [['prev', first], ['next', last]]) {
      const button = root.querySelector(`:scope > .tmb-carousel-head [data-tmb-slide=${step}]`);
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
    if (track.matches?.('.tmb .tmb-carousel-track')) soon(track, sync);
    else if (track.matches?.('.tmb .tmb-tabs-list')) soon(track, cues);
  }, {capture: true, passive: true});

  // Resizable --------------------------------------------------------------
  let drag = null;
  function resize(handle, value, done = true) {
    const min = +handle.getAttribute('aria-valuemin'), max = +handle.getAttribute('aria-valuemax');
    const next = Math.round(Math.max(min, Math.min(max, value)) * 10) / 10;
    handle.setAttribute('aria-valuenow', next);
    handle.parentElement.style.setProperty('--split', next);
    if (done) emit(handle.closest('.tmb-resizable'), {component: 'resizable', size: next});
  }
  document.addEventListener('pointerdown', event => {
    const handle = within(event, '.tmb-resizable-handle:not([aria-disabled])');
    if (!handle || event.button) return;
    event.preventDefault();
    handle.focus({preventScroll: true});
    handle.setPointerCapture(event.pointerId);
    handle.dataset.tmbDragging = '';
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
    delete handle.dataset.tmbDragging;
    if (cancel) resize(handle, +from, false);
    else if (handle.getAttribute('aria-valuenow') !== from) resize(handle, +handle.getAttribute('aria-valuenow'));
  }
  document.addEventListener('pointerup', event => event.pointerId === drag?.id && drop(false));
  document.addEventListener('pointercancel', event => event.pointerId === drag?.id && drop(true));
  document.addEventListener('dblclick', event => {
    const handle = within(event, '.tmb-resizable-handle:not([aria-disabled])');
    if (handle) resize(handle, +handle.dataset.tmbInitial);
  });

  // Delegated input ----------------------------------------------------------
  document.addEventListener('click', event => {
    const tab = within(event, '.tmb-tab');
    if (tab) return select(tab);
    const step = within(event, '[data-tmb-slide]');
    if (step) {
      const track = document.getElementById(step.getAttribute('aria-controls'));
      return go(track, position(track).index + (step.dataset.tmbSlide === 'next' ? 1 : -1));
    }
    const toggle = within(event, '[data-tmb-toggle=rail]');
    if (toggle) {
      const root = toggle.closest('.tmb-sidebar');
      return rail(root, root.dataset.tmbCollapsed !== 'true');
    }
    const summary = within(event, '.tmb-sidebar-panel summary');
    const root = summary?.closest('.tmb-sidebar');
    if (root?.dataset.tmbCollapsed === 'true' && inline(root)) {
      event.preventDefault();
      summary.parentElement.open = true;
      return rail(root, false);
    }
    const top = within(event, '.tmb-navmenu-top[aria-expanded]');
    if (top) {
      expand(top.closest('.tmb-navmenu'), top.getAttribute('aria-expanded') === 'true' ? null : top);
      return place();
    }
    if (within(event, `a[href],${ACTIVE}`)) event.target.closest(':is([data-tmb-flyout],.tmb-sidebar-panel):popover-open')?.hidePopover();
  });

  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Escape' && drag) { event.preventDefault(); return drop(true); }
    const el = event.target;
    if (!(el instanceof Element) || !el.closest('.tmb')) return;
    const flip = () => rtl(el) ? -1 : 1;

    if (el.matches('.tmb-tab')) {
      const list = el.closest('.tmb-tabs-list'), vertical = stacked(list);
      const tabs = tabsIn(list).filter(tab => !tab.disabled), at = tabs.indexOf(el);
      const step = vertical ? {ArrowDown: 1, ArrowUp: -1}[event.key] : ({ArrowRight: 1, ArrowLeft: -1}[event.key] || 0) * flip();
      const next = event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs.at(-1) : step ? tabs.at((at + step) % tabs.length) : null;
      if (!next) return;
      event.preventDefault();
      next.focus();
      if (list.dataset.tmbActivation === 'automatic' && next.getAttribute('aria-selected') !== 'true') next.click(); // A real click also runs the tab's action.
      else reveal(list, next);
    } else if (el.matches('.tmb-navmenu-toggle') || el.closest('.tmb-navmenu[data-tmb-state=compact] > .tmb-navmenu-list')) {
      // One vertical menu: Up, Down, Home and End move through what is shown.
      const list = el.closest('.tmb-navmenu').querySelector('.tmb-navmenu-list'), open = list.matches(':popover-open');
      if (event.key === 'ArrowDown' && !open) el.click();
      else if (!open || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const items = [...list.querySelectorAll('a[href],button:not(:disabled)')].filter(item => item.getClientRects().length);
      const at = items.indexOf(el);
      const to = event.key === 'Home' ? 0 : event.key === 'End' ? -1 : event.key === 'ArrowDown' ? (at + 1) % items.length : at < 0 ? -1 : at - 1;
      items.at(to)?.focus();
    } else if (el.matches('.tmb-navmenu-top')) {
      const tops = [...el.closest('.tmb-navmenu-list').querySelectorAll('.tmb-navmenu-top:not(:disabled)')];
      const step = ({ArrowRight: 1, ArrowLeft: -1}[event.key] || 0) * flip();
      if (step) { event.preventDefault(); tops.at((tops.indexOf(el) + step) % tops.length).focus(); }
      else if (event.key === 'ArrowDown' && el.hasAttribute('popovertarget')) {
        event.preventDefault();
        const panel = document.getElementById(el.getAttribute('popovertarget'));
        if (!panel.matches(':popover-open')) el.click();
        panel.querySelector('a[href],button:not(:disabled)')?.focus({preventScroll: true});
      }
    } else if (el.matches('.tmb-carousel-track')) {
      const at = position(el).index;
      const to = event.key === 'Home' ? 0 : event.key === 'End' ? el.children.length - 1 : {ArrowRight: at + flip(), ArrowLeft: at - flip()}[event.key];
      if (to === undefined) return;
      event.preventDefault();
      go(el, to);
    } else if (el.matches('.tmb-resizable-handle:not([aria-disabled])')) {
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
      if (target.matches('.tmb-carousel-track')) sync(target);
      else if (target.matches('.tmb-tabs-list')) {
        const on = tabsIn(target).find(tab => tab.getAttribute('aria-selected') === 'true');
        if (on) reveal(target, on);
        soon(target, cues);
      } else if (target.matches('.tmb-resizable-pane')) {
        // Only panes that really scroll earn a tab stop.
        if (target.scrollHeight > target.clientHeight + 1 || target.scrollWidth > target.clientWidth + 1) target.tabIndex = 0;
        else target.removeAttribute('tabindex');
      } else if (target.matches('.tmb-sidebar')) settle(target);
      // A menu may also be observed through its parent, which is what limits it.
      if (target.matches('.tmb-navmenu')) soon(target, fit);
      target.querySelectorAll(':scope > .tmb-navmenu').forEach(nav => soon(nav, fit));
    }
  });
  const each = (node, fn) => {
    if (!(node instanceof Element)) return;
    if (node.matches(WATCH)) fn(node);
    node.querySelectorAll(WATCH).forEach(fn);
  };
  const watch = el => {
    sizes.observe(el);
    if (!el.matches('.tmb-navmenu')) return;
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
    document.querySelectorAll('.tmb :is([data-tmb-flyout],.tmb-sidebar-panel):popover-open').forEach(el => el.hidePopover());
    document.querySelectorAll('.tmb .tmb-navmenu').forEach(nav => {
      caching.add(nav);
      compact(nav, false);
    });
  });
  function resumeMenus() {
    document.querySelectorAll('.tmb .tmb-navmenu').forEach(nav => {
      caching.delete(nav);
      fit(nav);
    });
  }
  document.addEventListener('turbo:render', resumeMenus);
  document.addEventListener('turbo:load', resumeMenus);
  // The server owns initial state; the browser owns it afterwards. Morphs keep the
  // reader's place, while Turbo replace (or a new id) resets it.
  const OWNED = [
    ['.tmb-tab', ['aria-selected', 'tabindex']], ['.tmb-tabs-list', ['data-tmb-more', 'aria-orientation']], ['.tmb-tabs-panel', ['hidden']],
    ['.tmb-disclosure,.tmb-collapsible > details,.tmb-sidebar-panel details', ['open']],
    ['.tmb-sidebar', ['data-tmb-collapsed']], ['.tmb-sidebar-toggle', ['aria-expanded']], ['.tmb-sidebar-panel .tmb-nav-link', ['title']],
    ['.tmb-resizable-frame', ['style']], ['.tmb-resizable-handle', ['aria-valuenow']], ['.tmb-resizable-pane', ['tabindex']],
    ['.tmb-carousel-step', ['disabled']], ['[data-tmb-flyout]', ['style']],
    ['.tmb-navmenu', ['data-tmb-state']], ['.tmb-navmenu[data-tmb-state=compact] > .tmb-navmenu-list', ['popover']],
    ['.tmb-navmenu[data-tmb-state=compact] > .tmb-navmenu-toggle', ['popovertarget']],
    ['.tmb-navmenu[data-tmb-state=compact] .tmb-navmenu-top', ['popovertarget', 'aria-controls', 'aria-expanded']],
    ['.tmb-navmenu[data-tmb-state=compact] .tmb-navmenu-panel', ['popover', 'hidden']]
  ];
  document.addEventListener('turbo:before-morph-attribute', event => {
    const {attributeName} = event.detail;
    if (OWNED.some(([selector, names]) => names.includes(attributeName) && event.target.matches(selector))) event.preventDefault();
  });
  document.addEventListener('turbo:morph', () => {
    // Reconcile when the server added, removed or disabled the selected tab.
    document.querySelectorAll('.tmb .tmb-tabs-list').forEach(list => {
      const tabs = tabsIn(list).filter(tab => !tab.disabled);
      select(tabs.find(tab => tab.getAttribute('aria-selected') === 'true') || tabs[0], false);
    });
    document.querySelectorAll('.tmb .tmb-tabs-list').forEach(cues);
    resumeMenus();
    document.querySelectorAll('.tmb .tmb-carousel-track').forEach(sync);
  });
})();
