// Progressive enhancement for native dialogs. Safe to evaluate again on Turbo visits.
(() => {
  const key = Symbol.for('timbre.dialogs.v1');
  if (document[key]) return;
  document[key] = true;
  document.addEventListener('click', event => {
    const opener = event.target.closest('.tmb .tmb-dialog > button');
    if (opener) {
      if ('commandForElement' in opener) return;
      event.preventDefault();
      document.getElementById(opener.getAttribute('commandfor'))?.showModal();
    }
    if (event.target.matches('.tmb .tmb-dialog > dialog')) {
      const r = event.target.getBoundingClientRect();
      if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) event.target.close();
    }
    const close = event.target.closest('.tmb [data-tmb-close]');
    if (close && !close.commandForElement) close.closest('dialog')?.close();
  });
  document.addEventListener('turbo:before-cache', () => {
    document.querySelectorAll('.tmb .tmb-dialog > dialog[open]').forEach(dialog => dialog.close());
  });
})();

;
// Actions are delegated so Turbo replacements need no registration. GET and
// Stimulus clicks are native. Non-GET actions never put a URL on an anchor.
(() => {
  const key = Symbol.for('timbre.actions.v1');
  if (document[key]) return;
  document[key] = true;
  // window.Timbre.config.confirm may be set before or after this file loads.
  (window.Timbre ??= {}).config ??= {};
  const interactive = 'a,button,input,select,textarea,label,summary,details,dialog,[popover],audio,video,[contenteditable],[tabindex],[role=button],[role=link],[role=checkbox],[aria-disabled=true],[data-action]';
  function surface(event) {
    if (event.defaultPrevented || !(event.target instanceof Element)) return;
    const host = event.target.closest('.tmb [data-tmb-surface]');
    if (!host) return;
    const control = event.target.closest(interactive);
    if (control && control !== host && host.contains(control)) return;
    const primary = [...host.querySelectorAll('[data-tmb-primary]')].find(el => el.closest('[data-tmb-surface]') === host);
    if (!primary || primary.disabled || !getSelection()?.isCollapsed) return;
    if (event.button === 1 || event.metaKey || event.ctrlKey || event.shiftKey) {
      if (primary.href) { event.preventDefault(); window.open(primary.href, '_blank', 'noopener'); }
    } else if (event.button === 0 && !event.altKey) primary.click();
  }
  document.addEventListener('click', surface);
  document.addEventListener('auxclick', surface);

  function field(form, name, value) {
    const input = document.createElement('input');
    Object.assign(input, {type: 'hidden', name, value});
    form.append(input);
  }
  // Timbre's own handler, then the one Turbo already uses, then the browser's.
  // All share Turbo's signature: (message, form, submitter) => boolean or promise.
  function ask(question, form, button) {
    const custom = [window.Timbre?.config?.confirm, window.Turbo?.config?.forms?.confirm].find(fn => typeof fn === 'function');
    return custom ? custom(question, form, button) : window.confirm(question);
  }
  const report = error => (window.reportError || console.error)(error);
  const asking = new Map();
  const pending = new Map();
  // Allow menu selection cancellation and host click handlers to run first.
  window.addEventListener('click', event => {
    const button = event.target.closest?.('.tmb button[data-tmb-method]');
    if (!button || button.matches(':disabled') || event.defaultPrevented) return;
    event.preventDefault();
    const {tmbUrl: url, tmbMethod: method, tmbQuestion: question, tmbFrame: frame} = button.dataset;
    if (!['post','patch','put','delete'].includes(method) || !url?.startsWith('/') || new URL(url, document.baseURI).origin !== location.origin) return;
    // Everything is read now: a morph may reuse this button for another record,
    // or a toast may remove it, while the question is still open.
    const form = document.createElement('form');
    form.hidden = true;
    form.method = 'post';
    form.action = url;
    form.dataset.tmbSubmission = '';
    const owner = button.closest('turbo-frame');
    const target = frame || owner?.getAttribute('target') || owner?.id;
    if (target) form.dataset.turboFrame = target;
    if (button.closest('[data-turbo]')?.dataset.turbo === 'false') form.dataset.turbo = 'false';
    if (method !== 'post') field(form, '_method', method);
    if (!question) return send(button, form);

    // One open question per request, even if the button is replaced meanwhile.
    // A new page body abandons its questions, so a late answer sends nothing.
    const request = `${method} ${url}`;
    const page = document.body;
    if (asking.get(request)?.page === page) return;
    const ticket = {page};
    asking.set(request, ticket);
    const settle = answer => {
      if (asking.get(request) !== ticket) return;
      asking.delete(request);
      // The page may have disabled the action in the meantime.
      if (answer && document.body === page && !button.matches(':disabled')) send(button, form);
    };
    // A failed question is never consent. Report it and allow another attempt.
    const fail = error => { settle(false); report(error); };
    let answer;
    try { answer = ask(question, form, button); } catch (error) { return fail(error); }
    if (typeof answer?.then === 'function') Promise.resolve(answer).then(settle).catch(fail);
    else settle(answer);
  });
  function send(button, form) {
    // The token may have rotated while the question was open.
    const token = document.querySelector('meta[name=csrf-token]')?.content;
    if (token) field(form, document.querySelector('meta[name=csrf-param]')?.content || 'authenticity_token', token);
    document.body.append(form);
    // Lock just this activation, not surrounding forms or sibling controls.
    button.disabled = true;
    const finish = () => {
      if (!pending.delete(form)) return;
      button.disabled = false;
      form.remove();
    };
    pending.set(form, finish);
    let managed = false, submission;
    const claim = () => { managed = true; };
    form.addEventListener('submit', event => { submission = event; }, {once:true});
    // A host may pause Turbo's request here, long before submit-start.
    form.addEventListener('turbo:before-fetch-request', claim, {once:true});
    form.addEventListener('turbo:submit-start', claim, {once:true});
    form.addEventListener('turbo:submit-end', finish, {once:true});
    try {
      form.requestSubmit();
    } finally {
      // Canceled submissions have no submit-end, so give Turbo time to claim it.
      // A native one normally leaves the page. Hold the lock for a slow response,
      // but release it eventually because a download or 204 stays here.
      const native = submission && !submission.defaultPrevented;
      setTimeout(() => { if (!managed) finish(); }, native ? 10000 : 1000);
    }
  }
  const clean = () => pending.forEach(finish => finish());
  document.addEventListener('turbo:before-cache', clean);
  window.addEventListener('pageshow', clean);
})();

;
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

;
// Progressive enhancements for Timbre display, code, scroller, and questionnaire components.
// Isolated IIFE, idempotent across repeated asset evaluation and Turbo visits.
(() => {
  const key = Symbol.for('timbre.display.v1');
  if (document[key]) return;
  document[key] = true;

  const copyTimers = new WeakMap();
  const prefersReducedMotion = () =>
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function extractCode(block) {
    const lineNodes = block.querySelectorAll('[data-tmb-code-line]');
    if (lineNodes.length) {
      return Array.from(lineNodes, el => el.textContent).join('\n');
    }
    const source = block.querySelector('[data-tmb-code-source] code') || block.querySelector('[data-tmb-code-source]');
    return source ? source.textContent : '';
  }

  async function writeClipboard(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (_) {
        // Fall through to legacy copy path for non-secure or file:// origins.
      }
    }
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.className = 'tmb-sr';
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (_) { ok = false; }
    area.remove();
    return ok;
  }

  function resetCopyButton(btn) {
    const timer = copyTimers.get(btn);
    if (timer) {
      clearTimeout(timer);
      copyTimers.delete(btn);
    }
    delete btn.dataset.state;
    const label = btn.querySelector('[data-tmb-copy-label]');
    if (label) label.textContent = 'Copy';
    const live = btn.closest('.tmb-code-tools')?.querySelector('[data-tmb-copy-live]');
    if (live) live.textContent = '';
  }

  function syncScroller(scroller) {
    const viewport = scroller.querySelector('[data-tmb-scroller-viewport]');
    const jump = scroller.querySelector('[data-tmb-scroller-jump]');
    if (!viewport || !jump) return;
    const distance = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
    const unread = parseInt(scroller.dataset.tmbUnread || '0', 10) || 0;
    const scrollable = viewport.scrollHeight > viewport.clientHeight + 8;
    if (distance <= 24) {
      scroller.dataset.tmbUnread = '0';
      const lbl = jump.querySelector('[data-tmb-scroller-label]');
      if (lbl) lbl.textContent = 'Latest';
      jump.hidden = true;
    } else if (distance > 48 && scrollable) {
      jump.hidden = false;
    } else if (unread > 0) {
      jump.hidden = false;
    }
  }

  function initScrollers(root = document) {
    root.querySelectorAll('.tmb [data-tmb-scroller]').forEach(scroller => {
      const viewport = scroller.querySelector('[data-tmb-scroller-viewport]');
      if (!viewport) return;
      const unread = parseInt(scroller.dataset.tmbUnread || '0', 10) || 0;
      if (scroller.dataset.tmbStick === 'true' && unread === 0 && !scroller.dataset.tmbInit) {
        viewport.scrollTop = viewport.scrollHeight;
      }
      scroller.dataset.tmbInit = 'true';
      syncScroller(scroller);
    });
  }

  function updateQuestionnaireCounts(root) {
    const steps = Array.from(root.querySelectorAll('[data-tmb-q-step]'));
    const status = root.querySelector('[data-tmb-q-status]');
    if (!status || root.dataset.state === 'submitted') return;
    if (root.dataset.tmbMode === 'stepped') {
      const step = parseInt(root.dataset.tmbStep || '0', 10) || 0;
      status.textContent = `Step ${step + 1} of ${steps.length}`;
      return;
    }
    const answered = steps.filter(fs =>
      fs.querySelector('input[type="radio"]:checked, input[type="checkbox"]:checked')
    ).length;
    status.textContent = `${answered} / ${steps.length} answered`;
  }

  function setQuestionnaireStep(root, nextIndex) {
    const steps = Array.from(root.querySelectorAll('[data-tmb-q-step]'));
    if (!steps.length) return;
    const index = Math.max(0, Math.min(nextIndex, steps.length - 1));
    root.dataset.tmbStep = String(index);
    steps.forEach((fs, idx) => { fs.hidden = idx !== index; });
    const prev = root.querySelector('[data-tmb-q-prev]');
    const next = root.querySelector('[data-tmb-q-next]');
    const submit = root.querySelector('[data-tmb-q-submit]');
    if (prev) prev.disabled = index === 0;
    if (next) next.hidden = index >= steps.length - 1;
    if (submit) submit.hidden = index < steps.length - 1;
    updateQuestionnaireCounts(root);
    const focusable = steps[index].querySelector('input:not(:disabled), button:not(:disabled)');
    if (focusable) focusable.focus();
  }

  document.addEventListener('click', event => {
    // Dismissible alert
    const dismiss = event.target.closest('.tmb [data-tmb-dismiss="alert"]');
    if (dismiss) {
      const alert = dismiss.closest('.tmb-alert');
      if (alert) {
        alert.hidden = true;
        alert.dispatchEvent(new CustomEvent('timbre:dismiss', {bubbles: true}));
      }
      return;
    }

    // Code block copy
    const copyBtn = event.target.closest('.tmb [data-tmb-copy="code"]');
    if (copyBtn) {
      const block = copyBtn.closest('.tmb-code-block');
      if (!block) return;
      const text = extractCode(block);
      writeClipboard(text).then(ok => {
        if (!ok) return;
        const prev = copyTimers.get(copyBtn);
        if (prev) clearTimeout(prev);
        copyBtn.dataset.state = 'copied';
        const label = copyBtn.querySelector('[data-tmb-copy-label]');
        if (label) label.textContent = 'Copied';
        const live = copyBtn.closest('.tmb-code-tools')?.querySelector('[data-tmb-copy-live]');
        if (live) live.textContent = 'Copied to clipboard';
        copyBtn.dispatchEvent(new CustomEvent('timbre:copy', {bubbles: true, detail: {length: text.length}}));
        copyTimers.set(copyBtn, setTimeout(() => resetCopyButton(copyBtn), 1800));
      });
      return;
    }

    // Message scroller jump-to-latest
    const jumpBtn = event.target.closest('.tmb [data-tmb-scroller-jump]');
    if (jumpBtn) {
      const scroller = jumpBtn.closest('[data-tmb-scroller]');
      const viewport = scroller?.querySelector('[data-tmb-scroller-viewport]');
      if (!scroller || !viewport) return;
      viewport.scrollTo({
        top: viewport.scrollHeight,
        behavior: prefersReducedMotion() ? 'auto' : 'smooth'
      });
      scroller.dataset.tmbUnread = '0';
      const lbl = jumpBtn.querySelector('[data-tmb-scroller-label]');
      if (lbl) lbl.textContent = 'Latest';
      jumpBtn.hidden = true;
      viewport.focus({preventScroll: true});
      return;
    }

    // Stepped questionnaire navigation
    const prevBtn = event.target.closest('.tmb [data-tmb-q-prev]');
    if (prevBtn) {
      const root = prevBtn.closest('[data-tmb-questionnaire]');
      if (root) setQuestionnaireStep(root, (parseInt(root.dataset.tmbStep || '0', 10) || 0) - 1);
      return;
    }
    const nextBtn = event.target.closest('.tmb [data-tmb-q-next]');
    if (nextBtn) {
      const root = nextBtn.closest('[data-tmb-questionnaire]');
      if (root) setQuestionnaireStep(root, (parseInt(root.dataset.tmbStep || '0', 10) || 0) + 1);
      return;
    }
  });

  document.addEventListener('change', event => {
    const root = event.target.closest?.('.tmb [data-tmb-questionnaire]');
    if (root) updateQuestionnaireCounts(root);
  });

  document.addEventListener('scroll', event => {
    const viewport = event.target;
    if (viewport instanceof Element && viewport.matches('.tmb [data-tmb-scroller-viewport]')) {
      const scroller = viewport.closest('[data-tmb-scroller]');
      if (scroller) syncScroller(scroller);
    }
  }, true);

  document.addEventListener('keydown', event => {
    const viewport = event.target instanceof Element ? event.target.closest('.tmb [data-tmb-scroller-viewport]') : null;
    if (!viewport || event.target !== viewport) return;
    if (event.key === 'End') {
      event.preventDefault();
      viewport.scrollTo({top: viewport.scrollHeight, behavior: prefersReducedMotion() ? 'auto' : 'smooth'});
    } else if (event.key === 'Home') {
      event.preventDefault();
      viewport.scrollTo({top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth'});
    }
  });

  document.addEventListener('turbo:before-cache', () => {
    document.querySelectorAll('.tmb [data-tmb-copy="code"]').forEach(resetCopyButton);
    document.querySelectorAll('.tmb [data-tmb-scroller]').forEach(el => { delete el.dataset.tmbInit; });
  });

  document.addEventListener('turbo:load', () => initScrollers());
  document.addEventListener('turbo:morph', () => initScrollers());

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => initScrollers(), {once: true});
  } else {
    initScrollers();
  }
})();

;
// Timbre fields: multi-select search and summary, selected-file list, error summary focus.
// State lives in the DOM (checked boxes, input.files, popover state), never in closures, so Turbo
// visits, morphs and stream inserts need no registration. Safe to evaluate more than once.
(() => {
  const key = Symbol.for('timbre.fields.v1');
  if (document[key]) return;
  document[key] = true;

  const on = (type, handler, options) => document.addEventListener(type, handler, options);
  const up = (target, selector) => target instanceof Element ? target.closest('.tmb ' + selector) : null;
  const all = selector => document.querySelectorAll('.tmb ' + selector);
  const write = (el, text) => { if (el && el.textContent !== text) el.textContent = text; };
  const flag = (el, name, state) => { if (el && el.hasAttribute(name) !== state) el.toggleAttribute(name, state); };
  const fold = text => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const live = el => !el.matches(':disabled');
  const announce = el => ['input', 'change'].forEach(type => el.dispatchEvent(new Event(type, { bubbles: true })));

  // Multi-select: real checkboxes. The script paints the summary, filters and places the popover.
  const MULTI = '[data-tmb-multi-select]';
  const multi = root => ({
    trigger: root.querySelector('.tmb-multi-select-trigger'), value: root.querySelector('.tmb-multi-select-value'),
    badge: root.querySelector('.tmb-multi-select-count'), panel: root.querySelector('.tmb-multi-select-panel'),
    search: root.querySelector('.tmb-multi-select-search input'), list: root.querySelector('.tmb-multi-select-list'),
    empty: root.querySelector('.tmb-multi-select-empty'), totals: root.querySelectorAll('[data-tmb-selected]'),
    clear: root.querySelector('[data-tmb-clear]'), boxes: [...root.querySelectorAll('.tmb-multi-select-list input[type=checkbox]')]
  });
  const isOpen = panel => panel.matches('[popover]:popover-open');
  const paintMulti = root => {
    const { value, badge, totals, clear, boxes } = multi(root);
    const checked = boxes.filter(box => box.checked), count = String(checked.length);
    if (value) {
      write(value, checked.length ? checked.map(box => box.dataset.tmbLabel).join(', ') : value.dataset.tmbPlaceholder);
      flag(value, 'data-tmb-empty', !checked.length);
      flag(badge, 'hidden', !checked.length);
    }
    totals.forEach(total => write(total, count));
    const clearable = checked.some(live);
    if (clear.disabled === clearable) clear.disabled = !clearable;
    // "At least one" has no native constraint: the first usable box carries it for the group.
    const anchor = boxes.find(live), missing = root.hasAttribute('data-tmb-required') && !checked.some(live);
    boxes.forEach(box => {
      const message = box === anchor && missing ? 'Select at least one option.' : '';
      if (box.validationMessage !== message) box.setCustomValidity(message);
    });
    flag(root, 'data-tmb-ready', true);
  };
  const filterMulti = (root, query) => {
    const { list, empty } = multi(root), needle = fold(query);
    const options = [...list.querySelectorAll('.tmb-multi-select-option')];
    options.forEach(option => {
      const match = !needle || fold(option.querySelector('input').dataset.tmbLabel).includes(needle) ||
        fold(option.querySelector('small')?.textContent || '').includes(needle);
      flag(option, 'hidden', !match);
    });
    list.querySelectorAll('[role=group]').forEach(group => flag(group, 'hidden', !group.querySelector('.tmb-multi-select-option:not([hidden])')));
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
    set('--tmb-x', `${Math.max(edge, Math.min(box.left, innerWidth - width - edge))}px`);
    set('--tmb-w', `${width}px`);
    set('--tmb-y', flip ? 'auto' : `${box.bottom + gap}px`);
    set('--tmb-b', flip ? `${innerHeight - box.top + gap}px` : 'auto');
    set('--tmb-max', `${Math.max(140, flip ? above : below)}px`);
  };
  const visibleBoxes = root => multi(root).boxes.filter(box => live(box) && !box.closest('[hidden]'));

  // File upload: input.files is the state; the list is a view of it.
  const UPLOAD = '[data-tmb-upload]';
  const upload = root => ({
    input: root.querySelector('input[type=file]'), zone: root.querySelector('.tmb-file-drop'),
    list: root.querySelector('.tmb-file-list'), row: root.querySelector('template'),
    kept: root.querySelector('.tmb-file-kept')
  });
  const stamp = file => `${file.name}/${file.size}/${file.lastModified}`;
  const size = bytes => {
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let at = 0, value = bytes;
    while (value >= 1000 && at < units.length - 1) { value /= 1024; at += 1; }
    return `${at && value < 100 ? value.toFixed(1) : Math.round(value)} ${units[at]}`;
  };
  const paintUpload = root => {
    const { input, list, row, kept } = upload(root);
    const files = [...input.files], want = files.map(stamp);
    const have = [...list.children].map(item => item.dataset.tmbFile);
    if (want.length !== have.length || want.some((mark, i) => mark !== have[i])) {
      list.replaceChildren(...files.map((file, i) => {
        const item = row.content.firstElementChild.cloneNode(true), remove = item.querySelector('[data-tmb-file-remove]');
        item.dataset.tmbFile = want[i];
        const label = item.querySelector('.tmb-file-name');
        label.textContent = label.title = file.name; // the title keeps a truncated name readable
        item.querySelector('.tmb-file-size').textContent = size(file.size);
        const name = `${remove.title} ${file.name}`;
        remove.title = name;
        remove.querySelector('.tmb-sr').textContent = name;
        item.querySelector('progress').setAttribute('aria-label', `Uploading ${file.name}`);
        return item;
      }));
    }
    if (kept) {
      kept.hidden = !input.multiple && files.length > 0; // a new single file replaces the saved one
      if (root.hasAttribute('data-tmb-required')) input.required = !kept.querySelector('input:checked');
    }
    flag(root, 'data-tmb-ready', true);
  };
  // Active Storage puts each signed ID in a hidden input before the file input. Drop them whenever the same
  // files can be sent again, or a retry would attach every finished file twice.
  const DIRECT = ':is(.tmb-file-drop,.tmb-input) > input[type=file][data-direct-upload-url]';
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
    item.querySelector('.tmb-file-error').hidden = !failed;
  };
  on('direct-upload:initialize', event => paintProgress(event, 0));
  on('direct-upload:progress', event => paintProgress(event, event.detail.progress));
  // Any failure stops the submit, so every upload in the form starts over next time.
  on('direct-upload:error', event => {
    if (up(event.target, UPLOAD)) event.preventDefault(); // the row reports it instead of alert()
    const form = event.target.form;
    form?.querySelectorAll('.tmb ' + DIRECT).forEach(releaseUploads);
    form?.querySelectorAll('.tmb .tmb-file-list progress').forEach(bar => { bar.hidden = true; });
    paintProgress(event, 0, true);
  });
  // Morphing keeps chosen files. Once uploaded, the server's markup already lists them.
  on('turbo:before-morph-element', event => {
    if (!(event.target instanceof Element) || !event.target.matches('.tmb :is(.tmb-file-upload,.tmb-input)')) return;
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
      all(MULTI + ' .tmb-multi-select-panel:popover-open').forEach(panel => place(panel.closest(MULTI)));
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
    if (root && event.target.matches('.tmb-multi-select-search input')) filterMulti(root, event.target.value);
  });
  // The search text is not a value: only the checkboxes report change.
  on('change', event => {
    if (event.target.matches?.('.tmb .tmb-multi-select-search input')) event.stopImmediatePropagation();
  }, true);

  on('click', event => {
    const clear = up(event.target, '[data-tmb-clear]');
    if (clear) {
      const root = clear.closest(MULTI), { search, trigger, boxes } = multi(root);
      (search || boxes.find(live) || trigger)?.focus(); // before the button disables itself
      boxes.filter(box => box.checked && live(box)).forEach(box => { box.checked = false; announce(box); });
      resetSearch(root);
      paintMulti(root);
      return;
    }
    const remove = up(event.target, '[data-tmb-file-remove]');
    if (remove) {
      const root = remove.closest(UPLOAD), { input, list } = upload(root);
      if (!live(input)) return; // uploading
      const at = [...list.children].indexOf(remove.closest('.tmb-file-item'));
      if (!assign(input, [...input.files].filter((_, i) => i !== at))) assign(input, []);
      paintUpload(root);
      const next = list.children[Math.min(at, list.children.length - 1)];
      (next ? next.querySelector('[data-tmb-file-remove]') : input).focus();
      return;
    }
    const link = up(event.target, '.tmb-error-summary a[href^="#"]');
    if (link && !event.defaultPrevented && !event.button && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      let id = link.getAttribute('href').slice(1);
      try { id = decodeURIComponent(id); } catch { /* keep the raw fragment */ }
      const target = document.getElementById(id), control = target && fieldFor(target);
      if (!control) return; // let the browser follow the fragment
      event.preventDefault();
      control.focus({ preventScroll: true });
      (control.closest('.tmb-field,.tmb-slider,fieldset,.tmb-choice') || control).scrollIntoView({ block: 'center' });
    }
  });

  // beforetoggle and toggle do not bubble: capture them. Place before the first paint, focus after it.
  on('beforetoggle', event => {
    const root = up(event.target, MULTI);
    if (!root || !event.target.matches('.tmb-multi-select-panel')) return;
    if (event.newState === 'open') {
      resetSearch(root);
      place(root);
    }
  }, true);
  on('toggle', event => {
    const root = up(event.target, MULTI);
    if (!root || !event.target.matches('.tmb-multi-select-panel')) return;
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
    const root = up(event.target, MULTI);
    if (!root) return;
    const { panel, trigger } = multi(root);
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
    const zone = up(event.target, '.tmb-file-drop');
    if (!zone || !carriesFiles(event)) return;
    event.preventDefault();
    const usable = live(zone.querySelector('input[type=file]'));
    event.dataTransfer.dropEffect = usable ? 'copy' : 'none';
    flag(zone, 'data-tmb-drag', usable);
  };
  on('dragenter', dragOver);
  on('dragover', dragOver);
  on('dragleave', event => {
    const zone = up(event.target, '.tmb-file-drop');
    if (zone && !zone.contains(event.relatedTarget)) flag(zone, 'data-tmb-drag', false);
  });
  on('drop', event => {
    const zone = up(event.target, '.tmb-file-drop');
    if (!zone || !carriesFiles(event)) return;
    event.preventDefault();
    flag(zone, 'data-tmb-drag', false);
    const input = zone.querySelector('input[type=file]'), files = [...event.dataTransfer.files];
    if (live(input) && files.length) assign(input, input.multiple ? files : files.slice(0, 1));
  });
  on('dragend', () => all('.tmb-file-drop[data-tmb-drag]').forEach(zone => zone.removeAttribute('data-tmb-drag')));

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
      root.removeAttribute('data-tmb-ready');
    });
    all(UPLOAD).forEach(root => {
      const { list, kept } = upload(root);
      list.replaceChildren();
      if (kept) kept.hidden = false;
      root.removeAttribute('data-tmb-ready');
      root.querySelector('[data-tmb-drag]')?.removeAttribute('data-tmb-drag');
    });
    all(DIRECT).forEach(releaseUploads);
    observer.takeRecords(); // these edits are for the snapshot: do not repaint the page being left
  };
  on('turbo:before-cache', settle);

  // One observer covers first paint, Turbo renders, frames, streams and morphs. The attribute filter
  // catches a morph that strips the ready flag without touching any child.
  observer.observe(document.documentElement, { childList: true, subtree: true, attributeFilter: ['data-tmb-ready'] });
  ['turbo:load', 'turbo:render', 'turbo:frame-render', 'turbo:morph', 'turbo:morph-element'].forEach(type => on(type, schedule));
  addEventListener('pageshow', event => {
    if (event.persisted) all(DIRECT).forEach(releaseUploads);
    schedule();
  });
  if (document.readyState === 'loading') on('DOMContentLoaded', refresh, { once: true });
  else refresh();
})();

;
// Timbre forms: combobox list, OTP slots, slider fill, character counts, password reveal.
// State lives in the DOM (values, aria-*), never in closures, so Turbo visits, morphs and
// stream inserts need no registration. Safe to evaluate more than once.
(() => {
  const key = Symbol.for('timbre.forms.v1');
  if (document[key]) return;
  document[key] = true;

  const on = (type, handler, options) => document.addEventListener(type, handler, options);
  const up = (target, selector) => target instanceof Element ? target.closest('.tmb ' + selector) : null;
  const all = (selector, root = document) => root.querySelectorAll('.tmb ' + selector);
  const write = (el, text) => { if (el && el.textContent !== text) el.textContent = text; };
  const flag = (el, name, state) => { if (el.hasAttribute(name) !== state) el.toggleAttribute(name, state); };
  const fold = text => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

  // Slider: Firefox paints progress natively; elsewhere the track gradient reads --tmb-ratio.
  const paintSlider = range => {
    const min = Number(range.min || 0), max = Number(range.max || 100);
    const ratio = String(max > min ? (Number(range.value) - min) / (max - min) : 0);
    if (range.style.getPropertyValue('--tmb-ratio') !== ratio) range.style.setProperty('--tmb-ratio', ratio);
    write(range.closest('.tmb-slider').querySelector('[data-tmb-value]'), range.value);
    const unit = range.dataset.tmbUnit;
    if (unit && range.getAttribute('aria-valuetext') !== `${range.value} ${unit}`) range.setAttribute('aria-valuetext', `${range.value} ${unit}`);
  };

  const paintCount = control => {
    const counter = control.closest('.tmb-field')?.querySelector('[data-tmb-count]');
    if (counter) write(counter, `${control.value.length}/${counter.dataset.tmbCount}`);
  };

  // OTP: one real input (paste, autofill and submission stay native) painted into slots.
  const paintOtp = root => {
    const input = root.querySelector('input'), slots = root.querySelectorAll('.tmb-otp-slot');
    const focused = document.activeElement === input, at = Math.min(input.value.length, slots.length - 1);
    slots.forEach((slot, i) => {
      write(slot, input.value[i] || '');
      flag(slot, 'data-active', focused && i === at);
    });
    flag(root, 'data-tmb-ready', true);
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
    pop: root.querySelector('.tmb-combobox-pop'), list: root.querySelector('[role=listbox]'),
    empty: root.querySelector('.tmb-combobox-empty'), options: [...root.querySelectorAll('[role=option]')]
  });
  const isOpen = root => root.querySelector('[role=combobox]').getAttribute('aria-expanded') === 'true';
  const usable = option => !option.hidden && option.getAttribute('aria-disabled') !== 'true';
  const place = root => {
    const { pop } = combo(root), box = root.getBoundingClientRect();
    pop.style.setProperty('--tmb-x', `${box.left}px`);
    pop.style.setProperty('--tmb-w', `${box.width}px`);
    const height = pop.offsetHeight, below = innerHeight - box.bottom - 12;
    const above = below < height && box.top > below;
    pop.style.setProperty('--tmb-y', `${above ? Math.max(8, box.top - height - 6) : box.bottom + 6}px`);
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
    document.querySelectorAll('.tmb [data-tmb-combobox]').forEach(other => { if (other !== root && isOpen(other)) closeCombo(other); });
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
    all('.tmb-slider input[type=range]').forEach(paintSlider);
    all('[data-tmb-otp]').forEach(paintOtp);
    all('.tmb-field :is(input,textarea)[maxlength]').forEach(paintCount);
  };
  let queued = false;
  const schedule = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; refresh(); });
  };

  on('input', event => {
    const target = event.target;
    if (up(target, '.tmb-slider')) paintSlider(target);
    const otp = up(target, '[data-tmb-otp]');
    if (otp) {
      const input = cleanOtp(otp);
      paintOtp(otp);
      if (input.value.length === input.maxLength) {
        // Keep the 1.0 spelling as an alias; new listeners use the shared prefix.
        const value = input.value;
        for (const name of ['timbre:otp-complete','tmb:otp-complete']) {
          input.dispatchEvent(new CustomEvent(name, { bubbles: true, detail: { value } }));
        }
        if (otp.dataset.tmbOtp === 'submit' && input.form) input.form.requestSubmit();
      }
    }
    if (target.matches?.('.tmb .tmb-field :is(input,textarea)[maxlength]')) paintCount(target);
    const box = up(target, '[data-tmb-combobox]');
    if (box && target.matches('[role=combobox]')) openCombo(box, target.value);
  });

  on('click', event => {
    const reveal = up(event.target, '[data-tmb-reveal]');
    if (reveal) {
      const input = reveal.closest('.tmb-input-group').querySelector('input');
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      reveal.setAttribute('aria-pressed', String(show));
    }
    const box = up(event.target, '[data-tmb-combobox]');
    if (!box) return;
    const option = event.target.closest('[role=option]');
    const { input } = combo(box);
    if (option) {
      if (usable(option)) commit(box, option.dataset.value);
      input.focus();
    } else if (event.target.closest('.tmb-combobox-toggle')) {
      isOpen(box) ? closeCombo(box) : openCombo(box);
      input.focus();
    } else if (event.target === input && !isOpen(box)) openCombo(box);
  });

  // Keep focus in the text input while the pointer works the list.
  on('mousedown', event => {
    if (up(event.target, '.tmb-combobox-pop') || up(event.target, '.tmb-combobox-toggle')) event.preventDefault();
  });
  on('pointermove', event => {
    const option = up(event.target, '.tmb-combobox-option');
    if (option && usable(option) && !option.hasAttribute('data-active')) {
      const root = option.closest('[data-tmb-combobox]');
      root.querySelectorAll('[data-active]').forEach(o => o.removeAttribute('data-active'));
      option.setAttribute('data-active', '');
      combo(root).input.setAttribute('aria-activedescendant', option.id);
    }
  });

  on('keydown', event => {
    const target = event.target;
    const group = up(target, '[data-tmb-roving]');
    if (group && target.matches('input')) {
      const items = [...group.querySelectorAll('input:not(:disabled)')], at = items.indexOf(target);
      const rtl = getComputedStyle(group).direction === 'rtl';
      const move = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1, ArrowDown: 1, ArrowUp: -1 }[event.key];
      const next = event.key === 'Home' ? items[0] : event.key === 'End' ? items.at(-1) : move ? items[(at + move + items.length) % items.length] : null;
      if (next) { event.preventDefault(); next.focus(); }
      return;
    }
    const box = up(target, '[data-tmb-combobox]');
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
    const otp = up(event.target, '[data-tmb-otp]');
    if (otp) {
      const input = otp.querySelector('input');
      input.setSelectionRange(input.value.length, input.value.length);
      paintOtp(otp);
    }
  });
  on('focusout', event => {
    const otp = up(event.target, '[data-tmb-otp]');
    if (otp) requestAnimationFrame(() => otp.isConnected && paintOtp(otp));
    const box = up(event.target, '[data-tmb-combobox]');
    if (box && !box.contains(event.relatedTarget)) {
      // Clearing the text clears the value; any other unfinished text falls back to the selection.
      if (!combo(box).input.value.trim() && combo(box).hidden.value) commit(box, '');
      else closeCombo(box);
    }
  });

  // The hidden input is the only source of change; the search text is not a value.
  on('change', event => {
    if (event.target.matches?.('.tmb [data-tmb-combobox] [role=combobox]')) event.stopImmediatePropagation();
  }, true);

  const reposition = event => {
    document.querySelectorAll('.tmb [data-tmb-combobox]').forEach(root => {
      if (isOpen(root) && !(event.target instanceof Element && event.target.closest('.tmb-combobox-pop'))) place(root);
    });
  };
  on('scroll', reposition, { capture: true, passive: true });
  addEventListener('resize', reposition, { passive: true });

  // Native reset restores text inputs but not the hidden combobox value.
  on('reset', event => {
    const form = event.target;
    setTimeout(() => {
      if (!form.isConnected) return;
      form.querySelectorAll('.tmb [data-tmb-combobox]').forEach(root => {
        const { hidden, options } = combo(root);
        hidden.value = hidden.dataset.tmbDefault || '';
        options.forEach(o => o.setAttribute('aria-selected', String(!!hidden.value && o.dataset.value === hidden.value)));
        closeCombo(root);
      });
      refresh();
    });
  });

  // Leave snapshots in their server-rendered state: closed lists, masked passwords.
  const settle = () => {
    document.querySelectorAll('.tmb [data-tmb-combobox]').forEach(root => closeCombo(root));
    document.querySelectorAll('.tmb [data-tmb-reveal][aria-pressed=true]').forEach(button => {
      button.closest('.tmb-input-group').querySelector('input').type = 'password';
      button.setAttribute('aria-pressed', 'false');
    });
    document.querySelectorAll('.tmb [data-tmb-otp][data-tmb-ready]').forEach(root => root.removeAttribute('data-tmb-ready'));
  };
  on('turbo:before-cache', settle);
  addEventListener('pagehide', settle);

  // One observer covers first paint, Turbo renders, frames, streams and morphs.
  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
  on('turbo:load', schedule);
  addEventListener('pageshow', schedule);
  if (document.readyState === 'loading') on('DOMContentLoaded', refresh, { once: true });
  else refresh();
})();

;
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

;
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
  // The server may render a modal with a bare open attribute, which a browser
  // shows without a backdrop or focus trap. Promote it once; :modal marks it done.
  const opened = '.tmb .tmb-modal[open], .tmb .tmb-dialog > dialog[open]';
  // The control that asked for a server-opened modal, and the one a removed modal leaves behind.
  const returns = new WeakMap();
  let orphan;
  const lost = () => !document.activeElement || document.activeElement === document.body;
  const reveal = new ResizeObserver(entries => entries.forEach(entry => promote(entry.target)));
  function promote(box) {
    if (!box.isConnected || !box.hasAttribute('open') || box.matches(':modal')) return reveal.unobserve(box);
    // Inside a closed tab, accordion or panel it would block the page unseen. Wait until it shows.
    if (!box.getClientRects().length || box.checkVisibility?.() === false) return reveal.observe(box);
    reveal.unobserve(box);
    // Autofocus may already be inside, and a redisplay drops focus with the old modal.
    const from = lost() || box.contains(document.activeElement) ? orphan : document.activeElement;
    if (from) returns.set(box, from);
    box.removeAttribute('open');
    box.showModal();
    if (box.matches('.tmb-modal')) expanded(owner(box), true);
  }
  // The browser returns focus only to an element it saw before the modal opened
  // and that still exists. Otherwise use the remembered opener, then the trigger.
  function refocus(box) {
    const from = returns.get(box);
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
      // A calendar or column menu opened by the browser would stay open, unseen.
      e.target.querySelectorAll('[popover]:popover-open').forEach(el => el.hidePopover());
      refocus(e.target);
    }
  }, true);
  on('turbo:before-morph-attribute', e => {
    const {attributeName: name, mutationType} = e.detail, el = e.target;
    if (!el.matches?.('.tmb *')) return;
    // A refresh that no longer renders the modal open has to close it, not strip
    // the attribute: that would skip the close event and the focus return.
    if (name === 'open' && mutationType === 'remove' && el.matches(opened) && el.matches(':modal')) {
      e.preventDefault();
      return el.close();
    }
    // The server never renders a float open, so its place and its trigger's state are ours to keep.
    const float = name === 'style' ? el : name === 'aria-expanded' && document.getElementById(el.getAttribute('aria-controls'));
    if (float && float.matches('[popover]:popover-open')) e.preventDefault();
  });
  for (const name of ['turbo:morph', 'turbo:morph-element']) on(name, () => { reposition(); stackNotices(); });
  on('contextmenu', e => {
    const button = e.target.closest(opener);
    if (!button || kind(owner(button)) !== 'context_menu' || button.disabled) return;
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
    box.removeAttribute('data-tmb-dragging');
    box.style.translate = '';
    if (!e) return;
    const pull = e.clientY - start;
    if (pull > 60 || (pull > 24 && pull / (e.timeStamp - time) > .5)) box.close();
  }
  on('pointerdown', e => {
    outside(e.target);
    if (e.target.matches('.tmb .tmb-drawer-handle')) {
      e.target.setPointerCapture(e.pointerId);
      drag = {box: e.target.closest('.tmb-drawer'), start: e.clientY, id: e.pointerId, time: e.timeStamp};
    }
  }, true);
  on('pointermove', e => {
    if (drag?.id !== e.pointerId) return;
    drag.box.setAttribute('data-tmb-dragging', '');
    drag.box.style.translate = '0 ' + Math.max(0, e.clientY - drag.start) + 'px';
  });
  on('pointerup', e => { if (drag?.id === e.pointerId) release(e); });
  on('pointercancel', e => { if (drag?.id === e.pointerId) release(); });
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
    if (el.matches(opened)) promote(el);
    el.querySelectorAll(opened).forEach(promote);
  }
  // A morph changes the attribute on a live element instead of inserting one.
  function settle(box) {
    if (!box.matches('.tmb .tmb-modal, .tmb .tmb-dialog > dialog')) return;
    if (box.hasAttribute('open')) return promote(box);
    if (box.matches('.tmb-modal')) expanded(owner(box), false);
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
      else change.addedNodes.forEach(mount);
    });
    if (orphan && lost() && !document.querySelector(':modal')) orphan.focus({ preventScroll: true });
    orphan = null;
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
    document.querySelectorAll('.tmb .tmb-modal[open]').forEach(box => {
      expanded(owner(box), false);
      box.close();
    });
  });
})();
