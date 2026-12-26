// Data tables, calendars, date pickers and chart readouts. All state lives in the
// markup, so Turbo can cache, replace or morph any part and it is read back again.
(() => {
  const key = Symbol.for('timbre.data.v1');
  if (document[key]) return;
  document[key] = true;

  const all = (root, selector) => [...root.querySelectorAll(selector)];
  const flag = (el, name, on) => { if (el.hasAttribute(name) !== !!on) el.toggleAttribute(name, !!on); };
  const set = (el, name, value) => {
    if (value == null || value === false) { if (el.hasAttribute(name)) el.removeAttribute(name); }
    else if (el.getAttribute(name) !== String(value)) el.setAttribute(name, value);
  };
  const write = (el, text) => { if (el && el.textContent !== text) el.textContent = text; };
  const announce = (el, detail) => el.dispatchEvent(new CustomEvent('timbre:change', {bubbles: true, detail}));

  /* ---------- data table ---------- */
  const compare = {
    number: (a, b) => Number(a) - Number(b),
    date: (a, b) => a < b ? -1 : a > b ? 1 : 0,
    text: (a, b) => a.localeCompare(b, undefined, {numeric: true, sensitivity: 'base'})
  };
  const cellOf = (row, index) => row.querySelector(`:scope > [data-tmb-col="${index}"]`);

  function refreshTable(root) {
    const body = root.querySelector('[data-tmb-rows]');
    if (!body) return;
    const rows = [...body.rows], heads = all(root, 'thead [data-tmb-col]');
    let next = Math.max(-1, ...rows.map(row => Number(row.dataset.tmbIndex ?? -1)));
    rows.forEach(row => { if (row.dataset.tmbIndex === undefined) row.dataset.tmbIndex = ++next; });
    all(root, '[data-tmb-live]').forEach(el => flag(el, 'hidden', false));

    // Columns
    const toggles = all(root, '[data-tmb-column]');
    const shown = toggles.filter(box => box.checked);
    toggles.forEach(box => {
      box.disabled = shown.length === 1 && box.checked;
      [heads.find(h => h.dataset.tmbCol === box.dataset.tmbColumn), ...rows.map(r => cellOf(r, box.dataset.tmbColumn))]
        .forEach(cell => cell && flag(cell, 'hidden', !box.checked));
    });
    // Keep one keyboard action per row when its original column is hidden.
    if (toggles.length) rows.forEach(row => {
      if (!row.hasAttribute('data-tmb-surface')) return;
      const primary = row.querySelector(':scope > td > [data-tmb-primary]');
      const first = row.querySelector(':scope > td:not([hidden])');
      if (primary && first && primary.parentElement !== first) first.prepend(primary);
    });

    // Sort. Blank values stay last in either direction; ties keep the served order.
    const head = heads.find(h => h.hasAttribute('aria-sort'));
    const served = (a, b) => a.dataset.tmbIndex - b.dataset.tmbIndex;
    const order = rows.slice().sort((a, b) => {
      if (!head) return served(a, b);
      const x = cellOf(a, head.dataset.tmbCol)?.dataset.tmbValue ?? '', y = cellOf(b, head.dataset.tmbCol)?.dataset.tmbValue ?? '';
      if (!x || !y) return (x ? 0 : 1) - (y ? 0 : 1) || served(a, b);
      return compare[head.dataset.tmbType](x, y) * (head.getAttribute('aria-sort') === 'descending' ? -1 : 1) || served(a, b);
    });
    if (order.some((row, i) => row !== rows[i])) {
      const focused = body.contains(document.activeElement) ? document.activeElement : null;
      body.append(...order);
      focused?.focus({preventScroll: true});
    }

    // Filter
    const search = root.querySelector('[data-tmb-search]');
    const terms = (search?.value ?? '').toLocaleLowerCase().split(/\s+/).filter(Boolean);
    const filters = all(root, '[data-tmb-filter]').filter(el => el.value);
    const matches = order.filter(row => {
      if (filters.some(el => cellOf(row, el.dataset.tmbFilter)?.dataset.tmbValue !== el.value)) return false;
      if (!terms.length) return true;
      const text = all(row, '[data-tmb-col]').map(td => `${td.dataset.tmbValue} ${td.textContent}`).join(' ').toLocaleLowerCase();
      return terms.every(term => text.includes(term));
    });

    // Paginate
    const size = Number(root.querySelector('[data-tmb-size]:is(select)')?.value) || 10;
    const pages = Math.max(1, Math.ceil(matches.length / size));
    const page = Math.min(pages, Math.max(1, Number(root.dataset.tmbData) || 1));
    set(root, 'data-tmb-data', page);
    const visible = new Set(matches.slice((page - 1) * size, page * size));
    rows.forEach(row => flag(row, 'hidden', !visible.has(row)));
    const none = root.querySelector('[data-tmb-none]');
    if (none) flag(none, 'hidden', matches.length > 0);
    const narrowed = terms.length > 0 || filters.length > 0;
    const reset = root.querySelector('[data-tmb-reset]');
    if (reset) {
      if (!narrowed && document.activeElement === reset) search?.focus();
      flag(reset, 'hidden', !narrowed);
    }
    const from = matches.length ? (page - 1) * size + 1 : 0;
    write(root.querySelector('[data-tmb-status]'),
      `${from}–${Math.min(page * size, matches.length)} of ${matches.length}${narrowed ? ` (${rows.length} total)` : ''}`);
    write(root.querySelector('[data-tmb-pages]'), `Page ${page} of ${pages}`);
    const steps = all(root, '[data-tmb-page]');
    steps.forEach(button => {
      const off = button.dataset.tmbPage < 0 ? page <= 1 : page >= pages;
      const moved = off && document.activeElement === button;
      flag(button, 'disabled', off);
      if (moved) steps.find(other => other !== button && !(other.dataset.tmbPage < 0 ? page <= 1 : page >= pages))?.focus();
    });

    // Selection survives sorting, filtering and paging.
    const picks = rows.map(row => row.querySelector('[data-tmb-pick]')).filter(Boolean);
    const here = picks.filter(box => visible.has(box.closest('tr')));
    const everyone = root.querySelector('[data-tmb-all]');
    if (everyone) {
      const on = here.filter(box => box.checked).length;
      everyone.checked = here.length > 0 && on === here.length;
      everyone.indeterminate = on > 0 && on < here.length;
      everyone.disabled = here.length === 0;
    }
    picks.forEach(box => set(box.closest('tr'), 'data-tmb-picked', box.checked ? '' : null));
    const chosen = picks.filter(box => box.checked).length;
    const bulk = root.querySelector('[data-tmb-bulk]');
    if (bulk) flag(bulk, 'hidden', chosen === 0);
    write(root.querySelector('[data-tmb-selected]'), `${chosen} selected`);
  }

  function tableChanged(root, page) {
    if (page) root.dataset.tmbData = page;
    refreshTable(root);
    const head = root.querySelector('thead [aria-sort]');
    announce(root, {
      page: Number(root.dataset.tmbData), search: root.querySelector('[data-tmb-search]')?.value ?? '',
      sort: head?.querySelector('button')?.textContent.trim() ?? null, direction: head?.getAttribute('aria-sort') ?? null,
      selected: all(root, '[data-tmb-pick]:checked').map(box => box.value)
    });
  }

  /* ---------- dates: ISO strings, UTC arithmetic, no timezone drift ---------- */
  const DAY = 864e5;
  const parse = iso => /^\d{4}-\d\d-\d\d$/.test(iso) ? new Date(`${iso}T00:00:00Z`) : null;
  const iso = date => date.toISOString().slice(0, 10);
  const shift = (value, days) => iso(new Date(+parse(value) + days * DAY));
  const months = (value, count) => {
    const date = parse(value), day = date.getUTCDate();
    date.setUTCDate(1); date.setUTCMonth(date.getUTCMonth() + count);
    const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
    date.setUTCDate(Math.min(day, last));
    return iso(date);
  };
  const today = () => { const d = new Date(); return iso(new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))); };
  const long = new Intl.DateTimeFormat('en-US', {weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC'});
  const title = new Intl.DateTimeFormat('en-US', {year: 'numeric', month: 'long', timeZone: 'UTC'});
  const inputs = el => { const host = el.closest('[data-tmb-dates]'); return ['start', 'end'].map(part => host?.querySelector(`[data-tmb-date=${part}]`)); };
  const values = cal => inputs(cal).map(input => input?.value ?? '');
  const isRange = cal => cal.hasAttribute('data-tmb-range');
  const words = value => (value ?? '').split(' ').filter(Boolean);
  const blocked = (cal, value) => {
    const {tmbMin: min, tmbMax: max, tmbBlocked, tmbWeekdays} = cal.dataset;
    return !!(min && value < min || max && value > max || words(tmbBlocked).includes(value) ||
      words(tmbWeekdays).includes(String(parse(value).getUTCDay())));
  };
  const events = cal => { try { return JSON.parse(cal.dataset.tmbEvents ?? '[]'); } catch { return []; } };
  const clamp = (cal, value) => {
    const {tmbMin: min, tmbMax: max} = cal.dataset;
    return min && value < min ? min : max && value > max ? max : value;
  };

  function paintDays(cal, preview) {
    const [from, to] = values(cal), now = today();
    const pending = isRange(cal) && from && !to && preview;
    const low = pending && preview < from ? preview : from;
    const high = pending ? (preview < from ? from : preview) : to || from;
    all(cal, '[data-tmb-day]').forEach(button => {
      const day = button.dataset.tmbDay, cell = button.parentElement;
      const within = !!from && day >= low && day <= high;
      set(cell, 'aria-selected', String(within && (!pending || day === from)));
      set(cell, 'data-tmb-part', within && low !== high ? day === low ? 'start' : day === high ? 'end' : 'middle' : null);
      set(cell, 'data-tmb-preview', pending && within && day !== from ? '' : null);
      set(button, 'aria-current', day === now ? 'date' : null);
    });
  }

  function fill(cal, value, focus) {
    const month = value.slice(0, 7), first = `${month}-01`, buttons = all(cal, '[data-tmb-day]');
    // The served week start is recovered from the first column.
    const offset = parse(buttons[0].dataset.tmbDay).getUTCDay();
    const start = shift(first, -((parse(first).getUTCDay() - offset + 7) % 7));
    const list = events(cal), off = cal.hasAttribute('data-tmb-off');
    set(cal, 'data-tmb-cal', month);
    buttons.forEach((button, i) => {
      const day = shift(start, i), notes = list.filter(event => event.date === day);
      set(button, 'data-tmb-day', day);
      set(button, 'data-tmb-out', day.slice(0, 7) !== month ? '' : null);
      set(button, 'aria-disabled', off || blocked(cal, day) ? 'true' : null);
      set(button, 'aria-label', [long.format(parse(day)), ...notes.map(event => event.label)].join(', '));
      write(button.firstElementChild, String(parse(day).getUTCDate()));
      const dots = button.lastElementChild;
      if (dots.childElementCount || notes.length) dots.replaceChildren(...notes.slice(0, 3).map(event => {
        const dot = document.createElement('i'); dot.dataset.tone = event.tone ?? 'accent'; return dot;
      }));
    });
    const [from, to] = values(cal), inside = buttons.filter(button => !button.hasAttribute('data-tmb-out'));
    const wanted = [focus, from, to, today()].map(day => inside.find(button => button.dataset.tmbDay === day)).find(Boolean)
      ?? inside.find(button => !button.hasAttribute('aria-disabled')) ?? inside[0];
    buttons.forEach(button => set(button, 'tabindex', button === wanted ? 0 : -1));
    write(cal.querySelector('[data-tmb-title]'), title.format(parse(first)));
    set(cal.querySelector('table'), 'aria-label', title.format(parse(first)));
    all(cal, '[data-tmb-jump]').forEach(select => {
      const part = select.dataset.tmbJump === 'year' ? month.slice(0, 4) : String(Number(month.slice(5)));
      if (![...select.options].some(option => option.value === part)) {
        const option = new Option(part, part);
        select.add(option, [...select.options].find(other => Number(other.value) > Number(part)) ?? null);
      }
      select.value = part;
    });
    const {tmbMin: min, tmbMax: max} = cal.dataset;
    all(cal, '[data-tmb-step]').forEach(button => {
      const bound = button.dataset.tmbStep < 0 ? min && min >= first : max && max < months(first, 1);
      set(button, 'aria-disabled', off || bound ? 'true' : null);
    });
    paintDays(cal);
    if (focus) wanted?.focus();
  }

  function agenda(cal) {
    const el = cal.querySelector('[data-tmb-agenda]');
    if (!el) return;
    const [from, to] = values(cal), list = events(cal).filter(event => from && event.date >= from && event.date <= (to || from));
    if (!list.length) {
      const p = document.createElement('p');
      p.textContent = from ? 'Nothing scheduled' : 'Select a date to see what is scheduled';
      return el.replaceChildren(p);
    }
    const ul = document.createElement('ul');
    ul.append(...list.map(event => {
      const li = document.createElement('li'), strong = document.createElement('strong');
      li.dataset.tone = event.tone ?? 'accent'; strong.textContent = event.label; li.append(strong);
      if (event.detail) { const small = document.createElement('small'); small.textContent = event.detail; li.append(small); }
      return li;
    }));
    el.replaceChildren(ul);
  }

  function validity(host) {
    const cal = host.querySelector('[data-tmb-cal]'), [start, end] = inputs(cal);
    if (start.type !== 'date') return;
    [start, end].forEach(input => {
      if (!input) return;
      const taken = input.value && !input.validity.rangeUnderflow && !input.validity.rangeOverflow && parse(input.value) && blocked(cal, input.value);
      input.setCustomValidity(taken ? 'This date is unavailable. Choose another date.' :
        input === end && start.value && end.value && end.value < start.value ? 'The end date must be on or after the start date.' : '');
    });
  }

  function assign(cal, from, to = '') {
    const list = inputs(cal), next = [from, to];
    const changed = list.filter((input, i) => input && input.value !== next[i] && ((input.value = next[i]), true));
    validity(cal.closest('[data-tmb-dates]'));
    changed.forEach(input => ['input', 'change'].forEach(name => input.dispatchEvent(new Event(name, {bubbles: true}))));
    agenda(cal);
    announce(cal.closest('[data-tmb-dates]'), {value: from || null, end: to || null});
  }

  function choose(cal, day) {
    const [from, to] = values(cal);
    if (isRange(cal) && from && !to) assign(cal, day < from ? day : from, day < from ? from : day);
    else assign(cal, day);
    fill(cal, day, day);
    if (!isRange(cal) || values(cal)[1]) cal.closest('[data-tmb-pop]')?.hidePopover();
  }

  /* ---------- popovers ---------- */
  const opener = pop => document.querySelector(`[popovertarget="${CSS.escape(pop.id)}"]`);
  function place(pop) {
    const button = opener(pop);
    if (!button) return;
    const at = (button.closest('.tmb-input') ?? button).getBoundingClientRect(), {offsetWidth: width, offsetHeight: height} = pop;
    const end = (pop.dataset.tmbPop === 'end') !== (getComputedStyle(pop).direction === 'rtl');
    const below = at.bottom + 6, above = at.top - height - 6, room = innerHeight - height - 8;
    pop.style.margin = '0';
    pop.style.inset = 'auto';
    pop.style.left = `${Math.max(8, Math.min(end ? at.right - width : at.left, document.documentElement.clientWidth - width - 8))}px`;
    pop.style.top = `${below <= room ? below : above >= 8 ? above : Math.max(8, room)}px`;
  }
  const placeOpen = () => all(document, '[data-tmb-pop]:popover-open').forEach(place);
  document.addEventListener('beforetoggle', event => {
    if (event.target.matches?.('[data-tmb-pop]') && event.newState === 'open') event.target.style.opacity = '0';
  }, true);
  document.addEventListener('toggle', event => {
    const pop = event.target;
    if (!pop.matches?.('[data-tmb-pop]') || event.newState !== 'open') return;
    place(pop);
    pop.style.opacity = '';
    const cal = pop.querySelector('[data-tmb-cal]');
    if (cal) {
      const [from] = values(cal), day = parse(from) ? from : null;
      fill(cal, clamp(cal, day ?? `${cal.dataset.tmbCal}-01`), day);
      if (!day) cal.querySelector('[data-tmb-day][tabindex="0"]')?.focus();
    } else pop.querySelector('input:not(:disabled)')?.focus();
  }, true);
  addEventListener('scroll', placeOpen, {capture: true, passive: true});
  addEventListener('resize', placeOpen, {passive: true});

  /* ---------- delegated events ---------- */
  // Use click so a finger scrolling across the plot never selects a point.
  function focusPoint(point) {
    const active = point.parentElement.querySelector('[data-tmb-point][tabindex="0"]');
    if (active && active !== point) active.tabIndex = -1;
    point.tabIndex = 0;
    point.removeAttribute('data-tmb-quiet');
    point.focus();
  }
  function dismissPoint(point) {
    point.removeAttribute('data-tmb-inspect');
    point.setAttribute('data-tmb-quiet', '');
  }
  document.addEventListener('pointerdown', event => {
    const point = document.activeElement;
    if (point?.matches('.tmb [data-tmb-inspect]') && !point.contains(event.target)) dismissPoint(point);
  });
  document.addEventListener('click', event => {
    const hit = selector => event.target.closest?.(`.tmb ${selector}`);
    const point = hit('[data-tmb-point]');
    if (point && (event.pointerType === 'touch' || event.pointerType === 'pen' || matchMedia('(hover:none)').matches)) {
      if (point.hasAttribute('data-tmb-inspect')) return dismissPoint(point);
      focusPoint(point);
      point.setAttribute('data-tmb-inspect', '');
      return;
    }
    const root = hit('[data-tmb-data]');
    if (root) {
      const sort = hit('[data-tmb-sort]'), step = hit('[data-tmb-page]');
      if (sort) {
        const head = sort.closest('th'), was = head.getAttribute('aria-sort');
        all(root, 'thead [aria-sort]').forEach(th => th.removeAttribute('aria-sort'));
        if (was !== 'descending') head.setAttribute('aria-sort', was ? 'descending' : 'ascending');
        return tableChanged(root, 1);
      }
      if (step) return tableChanged(root, Number(root.dataset.tmbData) + Number(step.dataset.tmbPage));
      if (hit('[data-tmb-reset]')) {
        all(root, '[data-tmb-search], [data-tmb-filter]').forEach(el => { el.value = ''; });
        return tableChanged(root, 1);
      }
    }
    const cal = hit('[data-tmb-cal]');
    if (!cal || cal.hasAttribute('data-tmb-off')) return;
    const button = event.target.closest('button');
    if (!button || button.getAttribute('aria-disabled') === 'true') return;
    if (button.dataset.tmbDay) choose(cal, button.dataset.tmbDay);
    else if (button.dataset.tmbStep) fill(cal, months(`${cal.dataset.tmbCal}-01`, Number(button.dataset.tmbStep)));
    else if (button.hasAttribute('data-tmb-clear-date')) { assign(cal, ''); fill(cal, `${cal.dataset.tmbCal}-01`); }
    else if (button.dataset.tmbPreset) {
      const {tmbPreset: from, tmbPresetEnd: to} = button.dataset;
      assign(cal, from, to);
      fill(cal, from);
      cal.closest('[data-tmb-pop]')?.hidePopover();
    }
  });

  document.addEventListener('input', event => {
    const root = event.target.closest?.('.tmb [data-tmb-data]');
    if (root && event.target.matches('[data-tmb-search]')) tableChanged(root, 1);
  });

  document.addEventListener('change', event => {
    const el = event.target, root = el.closest?.('.tmb [data-tmb-data]');
    if (root) {
      if (el.matches('[data-tmb-filter], [data-tmb-size]')) return tableChanged(root, 1);
      if (el.matches('[data-tmb-column], [data-tmb-pick]')) return tableChanged(root);
      if (el.matches('[data-tmb-all]')) {
        all(root, '[data-tmb-rows] > tr:not([hidden]) [data-tmb-pick]').forEach(box => { box.checked = el.checked; });
        return tableChanged(root);
      }
    }
    const cal = el.closest?.('.tmb [data-tmb-cal]');
    if (cal && el.matches('[data-tmb-jump]')) {
      const part = name => cal.querySelector(`[data-tmb-jump=${name}]`).value;
      return fill(cal, clamp(cal, `${part('year').padStart(4, '0')}-${part('month').padStart(2, '0')}-01`));
    }
    // Typed dates; events dispatched by assign() are not trusted and end here.
    const host = event.isTrusted && el.matches?.('.tmb input[type=date][data-tmb-date]') && el.closest('[data-tmb-dates]');
    if (host) {
      validity(host);
      const own = host.querySelector('[data-tmb-cal]'), [from, to] = values(own);
      if (parse(el.value)) fill(own, el.value);
      announce(host, {value: from || null, end: to || null});
    }
  });

  document.addEventListener('keydown', event => {
    const el = event.target;
    if (!el.closest?.('.tmb')) return;
    if (event.key === 'Enter' && el.matches('[data-tmb-search]')) return event.preventDefault();
    if (el.matches('.tmb-picker [data-tmb-date]') && event.altKey && event.key === 'ArrowDown') {
      event.preventDefault();
      return el.closest('.tmb-picker').querySelector('[data-tmb-pop]').showPopover();
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const back = getComputedStyle(el).direction === 'rtl' ? 1 : -1;
    if (el.matches('[data-tmb-point]')) {
      if (event.key === 'Escape') return dismissPoint(el);
      const points = all(el.parentElement, '[data-tmb-point]'), i = points.indexOf(el);
      const to = {ArrowLeft: i + back, ArrowRight: i - back, Home: 0, End: points.length - 1}[event.key];
      if (to === undefined) return;
      event.preventDefault();
      const next = points[Math.max(0, Math.min(points.length - 1, to))];
      return focusPoint(next);
    }
    if (!el.matches('[data-tmb-day]')) return;
    const cal = el.closest('[data-tmb-cal]'), day = el.dataset.tmbDay;
    const column = [...el.closest('tr').children].indexOf(el.parentElement);
    const move = {
      ArrowLeft: () => shift(day, back), ArrowRight: () => shift(day, -back), ArrowUp: () => shift(day, -7), ArrowDown: () => shift(day, 7),
      Home: () => shift(day, -column), End: () => shift(day, 6 - column),
      PageUp: () => months(day, event.shiftKey ? -12 : -1), PageDown: () => months(day, event.shiftKey ? 12 : 1)
    }[event.key];
    if (!move) return;
    event.preventDefault();
    const target = clamp(cal, move());
    fill(cal, target, target);
    if (isRange(cal)) paintDays(cal, target);
  });

  document.addEventListener('pointerover', event => {
    const day = event.target.closest?.('.tmb [data-tmb-range] [data-tmb-day]');
    if (day && !day.hasAttribute('aria-disabled')) paintDays(day.closest('[data-tmb-cal]'), day.dataset.tmbDay);
    const cal = !day && event.target.closest?.('.tmb [data-tmb-cal][data-tmb-range]');
    if (cal) paintDays(cal);
  });
  function clearPoint(point) {
    point.removeAttribute('data-tmb-quiet');
    point.removeAttribute('data-tmb-inspect');
  }
  document.addEventListener('focusout', event => event.target.matches?.('[data-tmb-point]') && clearPoint(event.target));

  document.addEventListener('reset', event => setTimeout(() => {
    all(event.target, 'input[type=hidden][data-tmb-initial]').forEach(input => { input.value = input.dataset.tmbInitial; });
    enhance(event.target, true);
  }));

  /* ---------- lifecycle ---------- */
  function enhance(root, reset) {
    const own = selector => [...(root.matches?.(selector) ? [root] : []), ...all(root, selector)];
    own('.tmb [data-tmb-data]').forEach(refreshTable);
    own('.tmb [data-tmb-cal]').forEach(cal => {
      const [from] = values(cal), focused = cal.contains(document.activeElement) && document.activeElement.dataset.tmbDay;
      if (!cal.closest('[data-tmb-dates]')) return;
      fill(cal, reset && parse(from) ? from : `${cal.dataset.tmbCal}-01`, focused || undefined);
      validity(cal.closest('[data-tmb-dates]'));
      if (reset) agenda(cal);
    });
  }
  function start() {
    enhance(document);
    new MutationObserver(records => {
      const tables = new Set();
      for (const {target, addedNodes, removedNodes} of records) {
        if (target.matches?.('[data-tmb-rows]') && target.isConnected) tables.add(target.closest('[data-tmb-data]'));
        else if (addedNodes.length || removedNodes.length) addedNodes.forEach(node => node.nodeType === 1 && node.isConnected && enhance(node));
      }
      tables.forEach(refreshTable);
    }).observe(document.documentElement, {childList: true, subtree: true});
  }
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', start) : start();
  ['turbo:morph', 'turbo:frame-render'].forEach(name => document.addEventListener(name, () => enhance(document)));
  document.addEventListener('turbo:before-cache', () => {
    all(document, '[data-tmb-pop]:popover-open').forEach(pop => pop.hidePopover());
    all(document, '[data-tmb-point]:is([data-tmb-inspect],[data-tmb-quiet])').forEach(clearPoint);
  });
})();
