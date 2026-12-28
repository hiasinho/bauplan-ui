// Data tables, calendars, date pickers and chart readouts. All state lives in the
// markup, so Turbo can cache, replace or morph any part and it is read back again.
(() => {
  const key = Symbol.for('bauplan_ui.data.v1');
  if (document[key]) return;
  document[key] = true;

  const all = (root, selector) => [...root.querySelectorAll(selector)];
  const flag = (el, name, on) => { if (el.hasAttribute(name) !== !!on) el.toggleAttribute(name, !!on); };
  const set = (el, name, value) => {
    if (value == null || value === false) { if (el.hasAttribute(name)) el.removeAttribute(name); }
    else if (el.getAttribute(name) !== String(value)) el.setAttribute(name, value);
  };
  const write = (el, text) => { if (el && el.textContent !== text) el.textContent = text; };
  const announce = (el, detail) => el.dispatchEvent(new CustomEvent('bauplan-ui:change', {bubbles: true, detail}));

  /* ---------- messages ---------- */
  // The server sends translated templates on each root. These cover the module on its
  // own and markup cached before it carried any; keep them equal to modules/data.rb.
  const ENGLISH = {
    status: '%{from}–%{to} of %{total}', status_filtered: '%{from}–%{to} of %{total} (%{all} total)',
    pages: 'Page %{page} of %{pages}', selected: '%{count} selected',
    title: '%{month} %{year}', day: '%{weekday}, %{month} %{day}, %{year}',
    nothing_scheduled: 'Nothing scheduled', select_date: 'Select a date to see what is scheduled',
    unavailable: 'This date is unavailable. Choose another date.',
    end_before_start: 'The end date must be on or after the start date.'
  };
  const say = (root, name, values = {}) => window.BauplanUI?.message?.(root, name, values) ||
    ENGLISH[name].replace(/%\{(\w+)\}/g, (_, part) => values[part]);

  /* ---------- data table ---------- */
  const compare = {
    number: (a, b) => Number(a) - Number(b),
    date: (a, b) => a < b ? -1 : a > b ? 1 : 0,
    text: (a, b) => a.localeCompare(b, undefined, {numeric: true, sensitivity: 'base'})
  };
  const cellOf = (row, index) => row.querySelector(`:scope > [data-bpu-col="${index}"]`);

  // Read only the cell's contents, not its visibility: filtering and pagination
  // hide whole rows, and opening a dialog must not change what a row matches.
  function searchContent(parent) {
    let text = '';
    for (const child of parent.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) text += child.data;
      else if (child.nodeType === Node.ELEMENT_NODE && !child.matches(
        ':is(a,button):not(.bpu-inline-link,.bpu-item,.bpu-item-link,.bpu-attachment-name,.bpu-media-row), ' +
        'dialog, [popover], [hidden], [aria-hidden=true], .bpu-sr, [data-bpu-data], ' +
        'label:not(.bpu-progress-label), fieldset, textarea, datalist, option:not(:checked), .bpu-form-help, script, style'
      )) {
        const part = searchContent(child);
        // Keep inline runs in one word, but separate adjacent name and detail blocks.
        text += child.matches('em, strong, .bpu-inline-link') ? part : ' ' + part + ' ';
      }
    }
    return text;
  }

  // A cell or action can open a dialog containing another independent table.
  const tableParts = (root, selector) => all(root, selector).filter(el => el.closest('[data-bpu-data]') === root);

  function refreshTable(root) {
    const part = selector => tableParts(root, selector)[0];
    const body = part('[data-bpu-rows]');
    if (!body) return;
    const rows = [...body.rows], heads = tableParts(root, 'thead [data-bpu-col]');
    let next = Math.max(-1, ...rows.map(row => Number(row.dataset.bpuIndex ?? -1)));
    rows.forEach(row => { if (row.dataset.bpuIndex === undefined) row.dataset.bpuIndex = ++next; });
    tableParts(root, '[data-bpu-live]').forEach(el => flag(el, 'hidden', false));

    // Columns
    const toggles = tableParts(root, '[data-bpu-column]');
    const shown = toggles.filter(box => box.checked);
    toggles.forEach(box => {
      box.disabled = shown.length === 1 && box.checked;
      [heads.find(h => h.dataset.bpuCol === box.dataset.bpuColumn), ...rows.map(r => cellOf(r, box.dataset.bpuColumn))]
        .forEach(cell => cell && flag(cell, 'hidden', !box.checked));
    });
    // Keep one keyboard action per row when its original column is hidden.
    if (toggles.length) rows.forEach(row => {
      if (!row.hasAttribute('data-bpu-surface')) return;
      const primary = row.querySelector(':scope > td > [data-bpu-primary]');
      const first = row.querySelector(':scope > td:not([hidden])');
      if (primary && first && primary.parentElement !== first) first.prepend(primary);
    });

    // Sort. Blank values stay last in either direction; ties keep the served order.
    const head = heads.find(h => h.hasAttribute('aria-sort'));
    const served = (a, b) => a.dataset.bpuIndex - b.dataset.bpuIndex;
    const order = rows.slice().sort((a, b) => {
      if (!head) return served(a, b);
      const x = cellOf(a, head.dataset.bpuCol)?.dataset.bpuValue ?? '', y = cellOf(b, head.dataset.bpuCol)?.dataset.bpuValue ?? '';
      if (!x || !y) return (x ? 0 : 1) - (y ? 0 : 1) || served(a, b);
      return compare[head.dataset.bpuType](x, y) * (head.getAttribute('aria-sort') === 'descending' ? -1 : 1) || served(a, b);
    });
    if (order.some((row, i) => row !== rows[i])) {
      const focused = body.contains(document.activeElement) ? document.activeElement : null;
      body.append(...order);
      focused?.focus({preventScroll: true});
    }

    // Filter
    const search = part('[data-bpu-search]');
    const terms = (search?.value ?? '').toLocaleLowerCase().split(/\s+/).filter(Boolean);
    const filters = tableParts(root, '[data-bpu-filter]').filter(el => el.value);
    const matches = order.filter(row => {
      if (filters.some(el => cellOf(row, el.dataset.bpuFilter)?.dataset.bpuValue !== el.value)) return false;
      if (!terms.length) return true;
      const text = [...row.cells].filter(td => td.hasAttribute('data-bpu-col'))
        .map(td => td.dataset.bpuSearchText ?? `${td.dataset.bpuValue} ${searchContent(td)}`)
        .join(' ').toLocaleLowerCase();
      return terms.every(term => text.includes(term));
    });

    // Paginate
    const size = Number(part('[data-bpu-size]:is(select)')?.value) || 10;
    const pages = Math.max(1, Math.ceil(matches.length / size));
    const page = Math.min(pages, Math.max(1, Number(root.dataset.bpuData) || 1));
    set(root, 'data-bpu-data', page);
    const visible = new Set(matches.slice((page - 1) * size, page * size));
    rows.forEach(row => flag(row, 'hidden', !visible.has(row)));
    const none = part('[data-bpu-none]');
    if (none) flag(none, 'hidden', matches.length > 0);
    const narrowed = terms.length > 0 || filters.length > 0;
    const reset = part('[data-bpu-reset]');
    if (reset) {
      if (!narrowed && document.activeElement === reset) search?.focus();
      flag(reset, 'hidden', !narrowed);
    }
    const from = matches.length ? (page - 1) * size + 1 : 0;
    write(part('[data-bpu-status]'),
      say(root, narrowed ? 'status_filtered' : 'status', {from, to: Math.min(page * size, matches.length), total: matches.length, all: rows.length}));
    write(part('[data-bpu-pages]'), say(root, 'pages', {page, pages}));
    const steps = tableParts(root, '[data-bpu-page]');
    const focused = document.activeElement;
    steps.forEach(button => flag(button, 'disabled', button.dataset.bpuPage < 0 ? page <= 1 : page >= pages));
    if (steps.includes(focused) && focused.disabled) steps.find(button => !button.disabled)?.focus();

    // Selection survives sorting, filtering and paging.
    const picks = tableParts(root, '[data-bpu-pick]');
    const here = picks.filter(box => visible.has(box.closest('tr')));
    const everyone = part('[data-bpu-all]');
    if (everyone) {
      const on = here.filter(box => box.checked).length;
      everyone.checked = here.length > 0 && on === here.length;
      everyone.indeterminate = on > 0 && on < here.length;
      everyone.disabled = here.length === 0;
    }
    picks.forEach(box => set(box.closest('tr'), 'data-bpu-picked', box.checked ? '' : null));
    const chosen = picks.filter(box => box.checked).length;
    const bulk = part('[data-bpu-bulk]');
    if (bulk) flag(bulk, 'hidden', chosen === 0);
    write(part('[data-bpu-selected]'), say(root, 'selected', {count: chosen}));
  }

  function tableChanged(root, page) {
    if (page) root.dataset.bpuData = page;
    refreshTable(root);
    const [head] = tableParts(root, 'thead [aria-sort]');
    announce(root, {
      page: Number(root.dataset.bpuData), search: tableParts(root, '[data-bpu-search]')[0]?.value ?? '',
      sort: head?.querySelector('button')?.textContent.trim() ?? null, direction: head?.getAttribute('aria-sort') ?? null,
      selected: tableParts(root, '[data-bpu-pick]:checked').map(box => box.value)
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
  // Month and weekday names come from the server too, so repainting never changes language.
  const englishNames = (count, at, options) => Array.from({length: count}, (_, i) =>
    new Intl.DateTimeFormat('en-US', {...options, timeZone: 'UTC'}).format(at(i)));
  const englishMonths = englishNames(12, i => Date.UTC(2026, i, 1), {month: 'long'});
  const NAMES = {months: englishMonths, titles: englishMonths, days: englishNames(7, i => Date.UTC(2026, 1, 1 + i), {weekday: 'long'})};
  const namesOf = cal => { try { return JSON.parse(cal.dataset.bpuNames ?? 'null') ?? NAMES; } catch { return NAMES; } };
  const dayText = (cal, names, date) => say(cal, 'day', {weekday: names.days[date.getUTCDay()],
    month: names.months[date.getUTCMonth()], day: date.getUTCDate(), year: date.getUTCFullYear()});
  const inputs = el => { const host = el.closest('[data-bpu-dates]'); return ['start', 'end'].map(part => host?.querySelector(`[data-bpu-date=${part}]`)); };
  const values = cal => inputs(cal).map(input => input?.value ?? '');
  const isRange = cal => cal.hasAttribute('data-bpu-range');
  const words = value => (value ?? '').split(' ').filter(Boolean);
  const blocked = (cal, value) => {
    const {bpuMin: min, bpuMax: max, bpuBlocked, bpuWeekdays} = cal.dataset;
    return !!(min && value < min || max && value > max || words(bpuBlocked).includes(value) ||
      words(bpuWeekdays).includes(String(parse(value).getUTCDay())));
  };
  const events = cal => { try { return JSON.parse(cal.dataset.bpuEvents ?? '[]'); } catch { return []; } };
  const clamp = (cal, value) => {
    const {bpuMin: min, bpuMax: max} = cal.dataset;
    return min && value < min ? min : max && value > max ? max : value;
  };

  function paintDays(cal, preview) {
    const [from, to] = values(cal), now = today();
    const pending = isRange(cal) && from && !to && preview;
    const low = pending && preview < from ? preview : from;
    const high = pending ? (preview < from ? from : preview) : to || from;
    all(cal, '[data-bpu-day]').forEach(button => {
      const day = button.dataset.bpuDay, cell = button.parentElement;
      const within = !!from && day >= low && day <= high;
      set(cell, 'aria-selected', String(within && (!pending || day === from)));
      set(cell, 'data-bpu-part', within && low !== high ? day === low ? 'start' : day === high ? 'end' : 'middle' : null);
      set(cell, 'data-bpu-preview', pending && within && day !== from ? '' : null);
      set(button, 'aria-current', day === now ? 'date' : null);
    });
  }

  function fill(cal, value, focus) {
    const month = value.slice(0, 7), first = `${month}-01`, buttons = all(cal, '[data-bpu-day]');
    // The served week start is recovered from the first column.
    const offset = parse(buttons[0].dataset.bpuDay).getUTCDay();
    const start = shift(first, -((parse(first).getUTCDay() - offset + 7) % 7));
    const list = events(cal), off = cal.hasAttribute('data-bpu-off'), names = namesOf(cal);
    const heading = say(cal, 'title', {month: names.titles[parse(first).getUTCMonth()], year: parse(first).getUTCFullYear()});
    set(cal, 'data-bpu-cal', month);
    buttons.forEach((button, i) => {
      const day = shift(start, i), notes = list.filter(event => event.date === day);
      set(button, 'data-bpu-day', day);
      set(button, 'data-bpu-out', day.slice(0, 7) !== month ? '' : null);
      set(button, 'aria-disabled', off || blocked(cal, day) ? 'true' : null);
      set(button, 'aria-label', [dayText(cal, names, parse(day)), ...notes.map(event => event.label)].join(', '));
      write(button.firstElementChild, String(parse(day).getUTCDate()));
      const dots = button.lastElementChild;
      if (dots.childElementCount || notes.length) dots.replaceChildren(...notes.slice(0, 3).map(event => {
        const dot = document.createElement('i'); dot.dataset.tone = event.tone ?? 'accent'; return dot;
      }));
    });
    const [from, to] = values(cal), inside = buttons.filter(button => !button.hasAttribute('data-bpu-out'));
    const wanted = [focus, from, to, today()].map(day => inside.find(button => button.dataset.bpuDay === day)).find(Boolean)
      ?? inside.find(button => !button.hasAttribute('aria-disabled')) ?? inside[0];
    buttons.forEach(button => set(button, 'tabindex', button === wanted ? 0 : -1));
    write(cal.querySelector('[data-bpu-title]'), heading);
    set(cal.querySelector('table'), 'aria-label', heading);
    all(cal, '[data-bpu-jump]').forEach(select => {
      const part = select.dataset.bpuJump === 'year' ? month.slice(0, 4) : String(Number(month.slice(5)));
      if (![...select.options].some(option => option.value === part)) {
        const option = new Option(part, part);
        select.add(option, [...select.options].find(other => Number(other.value) > Number(part)) ?? null);
      }
      select.value = part;
    });
    const {bpuMin: min, bpuMax: max} = cal.dataset;
    all(cal, '[data-bpu-step]').forEach(button => {
      const bound = button.dataset.bpuStep < 0 ? min && min >= first : max && max < months(first, 1);
      set(button, 'aria-disabled', off || bound ? 'true' : null);
    });
    paintDays(cal);
    if (focus) wanted?.focus();
  }

  function agenda(cal) {
    const el = cal.querySelector('[data-bpu-agenda]');
    if (!el) return;
    const [from, to] = values(cal), list = events(cal).filter(event => from && event.date >= from && event.date <= (to || from));
    if (!list.length) {
      const p = document.createElement('p');
      p.textContent = say(cal, from ? 'nothing_scheduled' : 'select_date');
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
    const cal = host.querySelector('[data-bpu-cal]'), [start, end] = inputs(cal);
    if (start.type !== 'date') return;
    [start, end].forEach(input => {
      if (!input) return;
      const taken = input.value && !input.validity.rangeUnderflow && !input.validity.rangeOverflow && parse(input.value) && blocked(cal, input.value);
      input.setCustomValidity(taken ? say(cal, 'unavailable') :
        input === end && start.value && end.value && end.value < start.value ? say(cal, 'end_before_start') : '');
    });
  }

  function assign(cal, from, to = '') {
    const list = inputs(cal), next = [from, to];
    const changed = list.filter((input, i) => input && input.value !== next[i] && ((input.value = next[i]), true));
    validity(cal.closest('[data-bpu-dates]'));
    changed.forEach(input => ['input', 'change'].forEach(name => input.dispatchEvent(new Event(name, {bubbles: true}))));
    agenda(cal);
    announce(cal.closest('[data-bpu-dates]'), {value: from || null, end: to || null});
  }

  function choose(cal, day) {
    const [from, to] = values(cal);
    if (isRange(cal) && from && !to) assign(cal, day < from ? day : from, day < from ? from : day);
    else assign(cal, day);
    fill(cal, day, day);
    if (!isRange(cal) || values(cal)[1]) cal.closest('[data-bpu-pop]')?.hidePopover();
  }

  /* ---------- popovers ---------- */
  const opener = pop => document.querySelector(`[popovertarget="${CSS.escape(pop.id)}"]`);
  function place(pop) {
    const button = opener(pop);
    if (!button) return;
    const at = (button.closest('.bpu-input') ?? button).getBoundingClientRect(), {offsetWidth: width, offsetHeight: height} = pop;
    const end = (pop.dataset.bpuPop === 'end') !== (getComputedStyle(pop).direction === 'rtl');
    const below = at.bottom + 6, above = at.top - height - 6, room = innerHeight - height - 8;
    pop.style.margin = '0';
    pop.style.inset = 'auto';
    pop.style.left = `${Math.max(8, Math.min(end ? at.right - width : at.left, document.documentElement.clientWidth - width - 8))}px`;
    pop.style.top = `${below <= room ? below : above >= 8 ? above : Math.max(8, room)}px`;
  }
  const placeOpen = () => all(document, '[data-bpu-pop]:popover-open').forEach(place);
  document.addEventListener('beforetoggle', event => {
    if (event.target.matches?.('[data-bpu-pop]') && event.newState === 'open') event.target.style.opacity = '0';
  }, true);
  document.addEventListener('toggle', event => {
    const pop = event.target;
    if (!pop.matches?.('[data-bpu-pop]') || event.newState !== 'open') return;
    place(pop);
    pop.style.opacity = '';
    const cal = pop.querySelector('[data-bpu-cal]');
    if (cal) {
      const [from] = values(cal), day = parse(from) ? from : null;
      fill(cal, clamp(cal, day ?? `${cal.dataset.bpuCal}-01`), day);
      if (!day) cal.querySelector('[data-bpu-day][tabindex="0"]')?.focus();
    } else pop.querySelector('input:not(:disabled)')?.focus();
  }, true);
  addEventListener('scroll', placeOpen, {capture: true, passive: true});
  addEventListener('resize', placeOpen, {passive: true});

  /* ---------- delegated events ---------- */
  // Use click so a finger scrolling across the plot never selects a point.
  function focusPoint(point) {
    const active = point.parentElement.querySelector('[data-bpu-point][tabindex="0"]');
    if (active && active !== point) active.tabIndex = -1;
    point.tabIndex = 0;
    point.removeAttribute('data-bpu-quiet');
    point.focus();
  }
  function dismissPoint(point) {
    point.removeAttribute('data-bpu-inspect');
    point.setAttribute('data-bpu-quiet', '');
  }
  document.addEventListener('pointerdown', event => {
    const point = document.activeElement;
    if (point?.matches('.bpu [data-bpu-inspect]') && !point.contains(event.target)) dismissPoint(point);
  });
  document.addEventListener('click', event => {
    const hit = selector => event.target.closest?.(`.bpu ${selector}`);
    const point = hit('[data-bpu-point]');
    if (point && (event.pointerType === 'touch' || event.pointerType === 'pen' || matchMedia('(hover:none)').matches)) {
      if (point.hasAttribute('data-bpu-inspect')) return dismissPoint(point);
      focusPoint(point);
      point.setAttribute('data-bpu-inspect', '');
      return;
    }
    const root = hit('[data-bpu-data]');
    if (root) {
      const sort = hit('[data-bpu-sort]'), step = hit('[data-bpu-page]');
      if (sort) {
        const head = sort.closest('th'), was = head.getAttribute('aria-sort');
        tableParts(root, 'thead [aria-sort]').forEach(th => th.removeAttribute('aria-sort'));
        if (was !== 'descending') head.setAttribute('aria-sort', was ? 'descending' : 'ascending');
        return tableChanged(root, 1);
      }
      if (step) return tableChanged(root, Number(root.dataset.bpuData) + Number(step.dataset.bpuPage));
      const reset = hit('[data-bpu-reset]');
      if (reset) {
        const controls = tableParts(root, '[data-bpu-search], [data-bpu-filter]');
        // Remember the first applied filter before clearing it. refreshTable still prefers search when present.
        const fallback = document.activeElement === reset && !controls.some(el => el.hasAttribute('data-bpu-search'))
          ? controls.find(el => el.value) : null;
        controls.forEach(el => { el.value = ''; });
        fallback?.focus();
        return tableChanged(root, 1);
      }
    }
    const cal = hit('[data-bpu-cal]');
    if (!cal || cal.hasAttribute('data-bpu-off')) return;
    const button = event.target.closest('button');
    if (!button || button.getAttribute('aria-disabled') === 'true') return;
    if (button.dataset.bpuDay) choose(cal, button.dataset.bpuDay);
    else if (button.dataset.bpuStep) fill(cal, months(`${cal.dataset.bpuCal}-01`, Number(button.dataset.bpuStep)));
    else if (button.hasAttribute('data-bpu-clear-date')) { assign(cal, ''); fill(cal, `${cal.dataset.bpuCal}-01`); }
    else if (button.dataset.bpuPreset) {
      const {bpuPreset: from, bpuPresetEnd: to} = button.dataset;
      assign(cal, from, to);
      fill(cal, from);
      cal.closest('[data-bpu-pop]')?.hidePopover();
    }
  });

  document.addEventListener('input', event => {
    const root = event.target.closest?.('.bpu [data-bpu-data]');
    if (root && event.target.matches('[data-bpu-search]')) tableChanged(root, 1);
  });

  document.addEventListener('change', event => {
    const el = event.target, root = el.closest?.('.bpu [data-bpu-data]');
    if (root) {
      if (el.matches('[data-bpu-filter], [data-bpu-size]')) return tableChanged(root, 1);
      if (el.matches('[data-bpu-column], [data-bpu-pick]')) return tableChanged(root);
      if (el.matches('[data-bpu-all]')) {
        tableParts(root, '[data-bpu-pick]').forEach(box => {
          if (!box.closest('tr').hidden) box.checked = el.checked;
        });
        return tableChanged(root);
      }
    }
    const cal = el.closest?.('.bpu [data-bpu-cal]');
    if (cal && el.matches('[data-bpu-jump]')) {
      const part = name => cal.querySelector(`[data-bpu-jump=${name}]`).value;
      return fill(cal, clamp(cal, `${part('year').padStart(4, '0')}-${part('month').padStart(2, '0')}-01`));
    }
    // Typed dates; events dispatched by assign() are not trusted and end here.
    const host = event.isTrusted && el.matches?.('.bpu input[type=date][data-bpu-date]') && el.closest('[data-bpu-dates]');
    if (host) {
      validity(host);
      const own = host.querySelector('[data-bpu-cal]'), [from, to] = values(own);
      if (parse(el.value)) fill(own, el.value);
      announce(host, {value: from || null, end: to || null});
    }
  });

  document.addEventListener('keydown', event => {
    const el = event.target;
    if (!el.closest?.('.bpu')) return;
    if (event.key === 'Enter' && el.matches('[data-bpu-search]')) return event.preventDefault();
    if (el.matches('.bpu-picker [data-bpu-date]') && event.altKey && event.key === 'ArrowDown') {
      event.preventDefault();
      return el.closest('.bpu-picker').querySelector('[data-bpu-pop]').showPopover();
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const back = getComputedStyle(el).direction === 'rtl' ? 1 : -1;
    if (el.matches('[data-bpu-point]')) {
      if (event.key === 'Escape') return dismissPoint(el);
      const points = all(el.parentElement, '[data-bpu-point]'), i = points.indexOf(el);
      const to = {ArrowLeft: i + back, ArrowRight: i - back, Home: 0, End: points.length - 1}[event.key];
      if (to === undefined) return;
      event.preventDefault();
      const next = points[Math.max(0, Math.min(points.length - 1, to))];
      return focusPoint(next);
    }
    if (!el.matches('[data-bpu-day]')) return;
    const cal = el.closest('[data-bpu-cal]'), day = el.dataset.bpuDay;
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
    const day = event.target.closest?.('.bpu [data-bpu-range] [data-bpu-day]');
    if (day && !day.hasAttribute('aria-disabled')) paintDays(day.closest('[data-bpu-cal]'), day.dataset.bpuDay);
    const cal = !day && event.target.closest?.('.bpu [data-bpu-cal][data-bpu-range]');
    if (cal) paintDays(cal);
  });
  function clearPoint(point) {
    point.removeAttribute('data-bpu-quiet');
    point.removeAttribute('data-bpu-inspect');
  }
  document.addEventListener('focusout', event => event.target.matches?.('[data-bpu-point]') && clearPoint(event.target));

  document.addEventListener('reset', event => setTimeout(() => {
    all(event.target, 'input[type=hidden][data-bpu-initial]').forEach(input => { input.value = input.dataset.bpuInitial; });
    enhance(event.target, true);
  }));

  /* ---------- lifecycle ---------- */
  function enhance(root, reset) {
    const own = selector => [...(root.matches?.(selector) ? [root] : []), ...all(root, selector)];
    own('.bpu [data-bpu-data]').forEach(refreshTable);
    own('.bpu [data-bpu-cal]').forEach(cal => {
      const [from] = values(cal), focused = cal.contains(document.activeElement) && document.activeElement.dataset.bpuDay;
      if (!cal.closest('[data-bpu-dates]')) return;
      fill(cal, reset && parse(from) ? from : `${cal.dataset.bpuCal}-01`, focused || undefined);
      validity(cal.closest('[data-bpu-dates]'));
      if (reset) agenda(cal);
    });
  }
  function start() {
    enhance(document);
    new MutationObserver(records => {
      const tables = new Set();
      for (const {target, addedNodes, removedNodes} of records) {
        if (target.matches?.('[data-bpu-rows]') && target.isConnected) tables.add(target.closest('[data-bpu-data]'));
        else if (addedNodes.length || removedNodes.length) addedNodes.forEach(node => node.nodeType === 1 && node.isConnected && enhance(node));
      }
      tables.forEach(refreshTable);
    }).observe(document.documentElement, {childList: true, subtree: true});
  }
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', start) : start();
  // Streams can morph a cell in place or restore hidden on the toolbar without
  // replacing rows or firing turbo:morph. Refresh once per table after the morph.
  const morphing = new Set();
  document.addEventListener('turbo:morph-element', ({target}) => {
    if (!target.closest?.('[data-bpu-rows], [data-bpu-live][hidden]')) return;
    const table = target.closest('.bpu [data-bpu-data]');
    if (!table || morphing.has(table)) return;
    morphing.add(table);
    queueMicrotask(() => {
      morphing.delete(table);
      if (table.isConnected) refreshTable(table);
    });
  });
  ['turbo:morph', 'turbo:frame-render'].forEach(name => document.addEventListener(name, () => enhance(document)));
  document.addEventListener('turbo:before-cache', () => {
    all(document, '[data-bpu-pop]:popover-open').forEach(pop => pop.hidePopover());
    all(document, '[data-bpu-point]:is([data-bpu-inspect],[data-bpu-quiet])').forEach(clearPoint);
  });
})();
