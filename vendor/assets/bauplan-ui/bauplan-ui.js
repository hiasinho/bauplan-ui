// Read templates from the current control on every call, including after a Turbo morph.
(() => {
  function plural(forms, locale, count) {
    if (count === 0 && forms.zero != null) return forms.zero;
    if ((count === 0 || count === 1) && forms[count] != null) return forms[count];
    let category;
    try { category = new Intl.PluralRules(forms.locale || locale || 'en').select(count); }
    catch { category = count === 1 ? 'one' : 'other'; }
    return forms[category] ?? forms.other ?? forms.fallback?.[count === 1 ? 'one' : 'other'];
  }

  (window.BauplanUI ??= {}).message ??= (el, key, values = {}) => {
    const selector = '[data-bpu-i18n]';
    for (let root = el?.closest(selector); root; root = root.parentElement?.closest(selector)) {
      let data;
      try { data = JSON.parse(root.dataset.bpuI18n); }
      catch { continue; }
      if (!data?.messages || !Object.hasOwn(data.messages, key)) continue;
      let template = data.messages[key];
      if (template && typeof template === 'object') template = plural(template, data.locale, values.count);
      if (typeof template === 'string') {
        return template.replace(/%\{(\w+)\}/g, (token, name) => Object.hasOwn(values, name) ? values[name] : token);
      }
    }
    return '';
  };
})();

// Progressive enhancement for native dialogs. Safe to evaluate again on Turbo visits.
(() => {
  const key = Symbol.for('bauplan_ui.dialogs.v1');
  if (document[key]) return;
  document[key] = true;
  document.addEventListener('click', event => {
    const opener = event.target.closest('.bpu .bpu-dialog > button');
    if (opener) {
      if ('commandForElement' in opener) return;
      event.preventDefault();
      document.getElementById(opener.getAttribute('commandfor'))?.showModal();
    }
    if (event.target.matches('.bpu .bpu-dialog > dialog')) {
      const r = event.target.getBoundingClientRect();
      if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) event.target.close();
    }
    const close = event.target.closest('.bpu [data-bpu-close]');
    if (close && !close.commandForElement) close.closest('dialog')?.close();
  });
  document.addEventListener('turbo:before-cache', () => {
    document.querySelectorAll('.bpu .bpu-dialog > dialog[open]').forEach(dialog => dialog.close());
  });
})();

;
// Actions are delegated so Turbo replacements need no registration. GET and
// Stimulus clicks are native. Non-GET actions never put a URL on an anchor.
(() => {
  const key = Symbol.for('bauplan_ui.actions.v1');
  if (document[key]) return;
  document[key] = true;
  // window.BauplanUI.config.confirm may be set before or after this file loads.
  (window.BauplanUI ??= {}).config ??= {};
  const interactive = 'a,button,form,input,select,textarea,label,summary,details,dialog,[popover],audio,video,[contenteditable],[tabindex],[role=button],[role=link],[role=checkbox],[aria-disabled=true],[data-action]';
  function surface(event) {
    if (event.defaultPrevented || !(event.target instanceof Element)) return;
    const host = event.target.closest('.bpu [data-bpu-surface]');
    if (!host) return;
    const control = event.target.closest(interactive);
    if (control && control !== host && host.contains(control)) return;
    const primary = [...host.querySelectorAll('[data-bpu-primary]')].find(el => el.closest('[data-bpu-surface]') === host);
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
  // BauplanUI's own handler, then the one Turbo already uses, then the browser's.
  // All share Turbo's signature: (message, form, submitter) => boolean or promise.
  function ask(question, form, button) {
    const custom = [window.BauplanUI?.config?.confirm, window.Turbo?.config?.forms?.confirm].find(fn => typeof fn === 'function');
    return custom ? custom(question, form, button) : window.confirm(question);
  }
  const report = error => (window.reportError || console.error)(error);
  const asking = new Map();
  const pending = new Map();
  // Focus can return to the body even after the user has moved on. Observe
  // intent in capture, including clicks on non-focusable content and Tab.
  let intent = 0;
  for (const type of ['focusin', 'pointerdown', 'keydown', 'click', 'turbo:visit', 'turbo:before-cache', 'pagehide', 'pageshow', 'popstate']) {
    window.addEventListener(type, () => intent++, true);
  }
  // Allow menu selection cancellation and host click handlers to run first.
  window.addEventListener('click', event => {
    const button = event.target.closest?.('.bpu button[data-bpu-method]');
    if (!button || button.matches(':disabled') || event.defaultPrevented) return;
    event.preventDefault();
    const {bpuUrl: url, bpuMethod: method, bpuQuestion: question, bpuFrame: frame} = button.dataset;
    if (!['post','patch','put','delete'].includes(method) || !url?.startsWith('/') || new URL(url, document.baseURI).origin !== location.origin) return;
    // Everything is read now: a morph may reuse this button for another record,
    // or a toast may remove it, while the question is still open.
    const form = document.createElement('form');
    form.hidden = true;
    form.method = 'post';
    form.action = url;
    form.dataset.bpuSubmission = '';
    const owner = button.closest('turbo-frame');
    const target = frame || owner?.getAttribute('target') || owner?.id;
    if (target) form.dataset.turboFrame = target;
    if (button.closest('[data-turbo]')?.dataset.turbo === 'false') form.dataset.turbo = 'false';
    if (method !== 'post') field(form, '_method', method);
    const sameAction = () => button.dataset.bpuMethod === method && button.dataset.bpuUrl === url &&
      button.dataset.bpuFrame === frame && button.dataset.bpuQuestion === question && button.closest('turbo-frame') === owner;
    if (!question) return send(button, form, sameAction);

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
      if (answer && document.body === page && !button.matches(':disabled')) send(button, form, sameAction);
    };
    // A failed question is never consent. Report it and allow another attempt.
    const fail = error => { settle(false); report(error); };
    let answer;
    try { answer = ask(question, form, button); } catch (error) { return fail(error); }
    if (typeof answer?.then === 'function') Promise.resolve(answer).then(settle).catch(fail);
    else settle(answer);
  });
  async function restoreFocus(button, ticket, sameAction, response) {
    if (ticket !== intent || !response || response.redirected) return;
    if (response.statusCode !== 204) {
      if (!response.contentType?.startsWith('text/vnd.turbo-stream.html')) return;
      // submit-end can precede even the stream body. Let Turbo render it and
      // honor autofocus before checking the original node, never a lookalike.
      try { await response.responseHTML; } catch { return; }
      await new Promise(requestAnimationFrame);
    }
    requestAnimationFrame(() => {
      if (ticket !== intent || document.activeElement !== document.body || !button.isConnected || !sameAction()) return;
      if (!button.matches('.bpu button:enabled') || button.closest('[inert],[hidden],[aria-hidden=true],[aria-disabled=true],dialog:not([open]),[popover]:not(:popover-open)')) return;
      button.focus({preventScroll: true});
    });
  }
  function send(button, form, sameAction) {
    // The token may have rotated while the question was open.
    const token = document.querySelector('meta[name=csrf-token]')?.content;
    if (token) field(form, document.querySelector('meta[name=csrf-param]')?.content || 'authenticity_token', token);
    document.body.append(form);
    // Lock just this activation, not surrounding forms or sibling controls.
    const ticket = document.activeElement === button ? intent : null;
    button.disabled = true;
    const finish = event => {
      if (!pending.delete(form)) return;
      const lost = button.disabled && document.activeElement === document.body;
      button.disabled = false;
      form.remove();
      if (lost) restoreFocus(button, ticket, sameAction, event?.detail?.fetchResponse);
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
// BauplanUI conditional: hides and disables a fieldset while its source control does not match.
// Everything is derived from the DOM, so values survive closing a section, Turbo visits and morphs.
// Safe to evaluate more than once.
(() => {
  const key = Symbol.for('bauplan_ui.conditional.v1');
  if (document[key]) return;
  document[key] = true;

  const SECTION = '.bpu-conditional[data-bpu-source]';
  const sourceOf = section => document.getElementById(section.dataset.bpuSource);

  // A radio_group id names its fieldset; the radios inside answer for it.
  const GROUP = 'fieldset.bpu-radio-group';
  const radiosIn = group => [...group.querySelectorAll('input[type=radio]')];

  // null means the source cannot answer this predicate.
  const matches = (section, source) => {
    const { bpuChecked: checked, bpuEquals: equals } = section.dataset;
    if (source.matches(GROUP)) {
      const radios = radiosIn(source);
      // No selection is an answer (no match). No choices at all is not.
      if (checked !== undefined || !radios.length) return null;
      return radios.some(radio => radio.checked && radio.value === equals);
    }
    if (!source.matches('input:not([type=file]),select,textarea')) return null;
    const toggle = source.type === 'checkbox' || source.type === 'radio';
    if (checked !== undefined) return toggle ? source.checked === (checked === 'true') : null;
    if (toggle) return null;
    return source.multiple && source.options ? [...source.selectedOptions].some(o => o.value === equals) : source.value === equals;
  };

  // Open when the source matches and can itself be reached through every section around it. A missing
  // or incompatible source, or a cycle, leaves the section open: a mistake must never lock content away.
  const open = (section, seen = new Set()) => {
    const source = sourceOf(section);
    if (!source || section.contains(source)) return true;
    // Visit dependencies before testing their values. Two unchecked sources
    // can otherwise hide one another forever. Propagate a cycle to its callers.
    if (seen.has(section)) return null;
    seen.add(section);
    let reachable = true;
    for (let around = source.parentElement?.closest(SECTION); reachable && around; around = around.parentElement?.closest(SECTION)) {
      reachable = open(around, seen);
    }
    seen.delete(section);
    if (reachable === null) return null;
    return reachable && matches(section, source) !== false;
  };

  const focus = source => {
    // A Turbo refresh can close the section containing the source too.
    // Follow the dependency outwards even if that section hasn't painted yet.
    const seen = new Set();
    while (source && !seen.has(source)) {
      seen.add(source);
      let parent = source.parentElement?.closest(SECTION);
      while (parent && open(parent) !== false) parent = parent.parentElement?.closest(SECTION);
      if (!parent) break;
      source = sourceOf(parent);
    }
    if (!source?.matches(GROUP)) return source?.focus();
    const radios = radiosIn(source).filter(radio => !radio.matches(':disabled'));
    (radios.find(radio => radio.checked) || radios[0])?.focus();
  };

  const apply = (section, show) => {
    if (section.hidden !== show && section.disabled !== show) return;
    if (!show) {
      // Nothing may stay in the top layer, or hold focus, inside a section that is going away.
      section.querySelectorAll('dialog[open]').forEach(dialog => dialog.close());
      if ('showPopover' in HTMLElement.prototype) section.querySelectorAll('[popover]:popover-open').forEach(pop => pop.hidePopover());
      if (section.contains(document.activeElement)) focus(sourceOf(section));
    }
    section.hidden = section.disabled = !show;
    // Multi-selects derive "required" from :disabled; dropping their ready flag makes them repaint.
    section.querySelectorAll('[data-bpu-multi-select]').forEach(el => el.removeAttribute('data-bpu-ready'));
  };

  const refresh = () => {
    const sections = [...document.querySelectorAll('.bpu ' + SECTION)];
    const states = sections.map(section => open(section) !== false);
    sections.forEach((section, i) => apply(section, states[i]));
  };
  let queued = false;
  const schedule = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; refresh(); });
  };
  // At once, so validation and submission see the current state, and again after
  // application listeners that may still change or revert the source.
  const update = () => { refresh(); schedule(); };
  const on = (type, handler) => document.addEventListener(type, handler, true);

  ['input', 'change', 'click', 'submit'].forEach(type => on(type, update));
  // Values are restored after the reset event, not during it.
  on('reset', () => setTimeout(update));
  ['turbo:load', 'turbo:render', 'turbo:frame-render', 'turbo:morph', 'turbo:morph-element'].forEach(type => on(type, schedule));
  addEventListener('pageshow', schedule);
  new MutationObserver(schedule).observe(document.documentElement, {
    childList: true, subtree: true,
    attributeFilter: ['hidden', 'disabled', 'id', 'value', 'checked', 'selected', 'data-bpu-source', 'data-bpu-checked', 'data-bpu-equals']
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', refresh, { once: true });
  else refresh();
})();

;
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

;
// Progressive enhancements for BauplanUI display, code, scroller, and questionnaire components.
// Isolated IIFE, idempotent across repeated asset evaluation and Turbo visits.
(() => {
  const key = Symbol.for('bauplan_ui.display.v1');
  if (document[key]) return;
  document[key] = true;

  const copyTimers = new WeakMap();
  const prefersReducedMotion = () =>
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function extractCode(block) {
    const lineNodes = block.querySelectorAll('[data-bpu-code-line]');
    if (lineNodes.length) {
      return Array.from(lineNodes, el => el.textContent).join('\n');
    }
    const source = block.querySelector('[data-bpu-code-source] code') || block.querySelector('[data-bpu-code-source]');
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
    area.className = 'bpu-sr';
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
    const label = btn.querySelector('[data-bpu-copy-label]');
    if (label) label.textContent = window.BauplanUI?.message?.(btn, 'copy') || 'Copy';
    const live = btn.closest('.bpu-code-tools')?.querySelector('[data-bpu-copy-live]');
    if (live) live.textContent = '';
  }

  function resetJump(scroller, jump) {
    scroller.dataset.bpuUnread = '0';
    const label = jump.querySelector('[data-bpu-scroller-label]');
    if (label) label.textContent = window.BauplanUI?.message?.(scroller, 'latest') || 'Latest';
    jump.setAttribute('aria-label', window.BauplanUI?.message?.(scroller, 'jump_latest') || 'Jump to latest messages');
    jump.hidden = true;
  }

  function syncScroller(scroller) {
    const viewport = scroller.querySelector('[data-bpu-scroller-viewport]');
    const jump = scroller.querySelector('[data-bpu-scroller-jump]');
    if (!viewport || !jump) return;
    const distance = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
    const unread = parseInt(scroller.dataset.bpuUnread || '0', 10) || 0;
    const scrollable = viewport.scrollHeight > viewport.clientHeight + 8;
    if (distance <= 24) {
      if (unread || !jump.hidden) resetJump(scroller, jump);
    } else if (distance > 48 && scrollable) {
      jump.hidden = false;
    } else if (unread > 0) {
      jump.hidden = false;
    }
  }

  function initScrollers(root = document) {
    root.querySelectorAll('.bpu [data-bpu-scroller]').forEach(scroller => {
      const viewport = scroller.querySelector('[data-bpu-scroller-viewport]');
      if (!viewport) return;
      const unread = parseInt(scroller.dataset.bpuUnread || '0', 10) || 0;
      if (scroller.dataset.bpuStick === 'true' && unread === 0 && !scroller.dataset.bpuInit) {
        viewport.scrollTop = viewport.scrollHeight;
      }
      scroller.dataset.bpuInit = 'true';
      syncScroller(scroller);
    });
  }

  function updateQuestionnaireCounts(root) {
    const steps = Array.from(root.querySelectorAll('[data-bpu-q-step]'));
    const status = root.querySelector('[data-bpu-q-status]');
    if (!status || root.dataset.state === 'submitted') return;
    if (root.dataset.bpuMode === 'stepped') {
      const step = parseInt(root.dataset.bpuStep || '0', 10) || 0;
      status.textContent = window.BauplanUI?.message?.(root, 'step', {step: step + 1, total: steps.length}) || `Step ${step + 1} of ${steps.length}`;
      return;
    }
    const answered = steps.filter(fs =>
      fs.querySelector('input[type="radio"]:checked, input[type="checkbox"]:checked')
    ).length;
    status.textContent = window.BauplanUI?.message?.(root, 'answered', {count: answered, total: steps.length}) || `${answered} / ${steps.length} answered`;
  }

  function setQuestionnaireStep(root, nextIndex) {
    const steps = Array.from(root.querySelectorAll('[data-bpu-q-step]'));
    if (!steps.length) return;
    const index = Math.max(0, Math.min(nextIndex, steps.length - 1));
    root.dataset.bpuStep = String(index);
    steps.forEach((fs, idx) => { fs.hidden = idx !== index; });
    const prev = root.querySelector('[data-bpu-q-prev]');
    const next = root.querySelector('[data-bpu-q-next]');
    const submit = root.querySelector('[data-bpu-q-submit]');
    if (prev) prev.disabled = index === 0;
    if (next) next.hidden = index >= steps.length - 1;
    if (submit) submit.hidden = index < steps.length - 1;
    updateQuestionnaireCounts(root);
    const focusable = steps[index].querySelector('input:not(:disabled), button:not(:disabled)');
    if (focusable) focusable.focus();
  }

  document.addEventListener('click', event => {
    // Dismissible alert
    const dismiss = event.target.closest('.bpu [data-bpu-dismiss="alert"]');
    if (dismiss) {
      const alert = dismiss.closest('.bpu-alert');
      if (alert) {
        alert.hidden = true;
        alert.dispatchEvent(new CustomEvent('bauplan-ui:dismiss', {bubbles: true}));
      }
      return;
    }

    // Code block copy
    const copyBtn = event.target.closest('.bpu [data-bpu-copy="code"]');
    if (copyBtn) {
      const block = copyBtn.closest('.bpu-code-block');
      if (!block) return;
      const text = extractCode(block);
      writeClipboard(text).then(ok => {
        if (!ok) return;
        const prev = copyTimers.get(copyBtn);
        if (prev) clearTimeout(prev);
        copyBtn.dataset.state = 'copied';
        const label = copyBtn.querySelector('[data-bpu-copy-label]');
        if (label) label.textContent = window.BauplanUI?.message?.(copyBtn, 'copied') || 'Copied';
        const live = copyBtn.closest('.bpu-code-tools')?.querySelector('[data-bpu-copy-live]');
        if (live) live.textContent = window.BauplanUI?.message?.(copyBtn, 'copied_live') || 'Copied to clipboard';
        copyBtn.dispatchEvent(new CustomEvent('bauplan-ui:copy', {bubbles: true, detail: {length: text.length}}));
        copyTimers.set(copyBtn, setTimeout(() => resetCopyButton(copyBtn), 1800));
      });
      return;
    }

    // Message scroller jump-to-latest
    const jumpBtn = event.target.closest('.bpu [data-bpu-scroller-jump]');
    if (jumpBtn) {
      const scroller = jumpBtn.closest('[data-bpu-scroller]');
      const viewport = scroller?.querySelector('[data-bpu-scroller-viewport]');
      if (!scroller || !viewport) return;
      viewport.scrollTo({
        top: viewport.scrollHeight,
        behavior: prefersReducedMotion() ? 'auto' : 'smooth'
      });
      resetJump(scroller, jumpBtn);
      viewport.focus({preventScroll: true});
      return;
    }

    // Stepped questionnaire navigation
    const prevBtn = event.target.closest('.bpu [data-bpu-q-prev]');
    if (prevBtn) {
      const root = prevBtn.closest('[data-bpu-questionnaire]');
      if (root) setQuestionnaireStep(root, (parseInt(root.dataset.bpuStep || '0', 10) || 0) - 1);
      return;
    }
    const nextBtn = event.target.closest('.bpu [data-bpu-q-next]');
    if (nextBtn) {
      const root = nextBtn.closest('[data-bpu-questionnaire]');
      if (root) setQuestionnaireStep(root, (parseInt(root.dataset.bpuStep || '0', 10) || 0) + 1);
      return;
    }
  });

  document.addEventListener('change', event => {
    const root = event.target.closest?.('.bpu [data-bpu-questionnaire]');
    if (root) updateQuestionnaireCounts(root);
  });

  document.addEventListener('scroll', event => {
    const viewport = event.target;
    if (viewport instanceof Element && viewport.matches('.bpu [data-bpu-scroller-viewport]')) {
      const scroller = viewport.closest('[data-bpu-scroller]');
      if (scroller) syncScroller(scroller);
    }
  }, true);

  document.addEventListener('keydown', event => {
    const viewport = event.target instanceof Element ? event.target.closest('.bpu [data-bpu-scroller-viewport]') : null;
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
    document.querySelectorAll('.bpu [data-bpu-copy="code"]').forEach(resetCopyButton);
    document.querySelectorAll('.bpu [data-bpu-scroller]').forEach(el => { delete el.dataset.bpuInit; });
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

;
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

;
// One native form. Only the panels change visibility; their controls keep their
// values, form owners and constraint validation, even in a previous step.
(() => {
  const key = Symbol.for('bauplan_ui.form_steps.v1');
  if (document[key]) return;
  document[key] = true;

  const ROOT = '.bpu [data-bpu-steps]';
  // Calendar and pagination buttons use data-bpu-step too.
  const PANEL = ROOT + ' > [data-bpu-step]';
  const panels = root => [...root.querySelectorAll(':scope > [data-bpu-step]')];
  // A named control can shadow the form's own "elements" property.
  const fields = form => Array.from(Reflect.get(HTMLFormElement.prototype, 'elements', form));
  const invalid = el => el.willValidate && !el.validity.valid;
  // Only for a morph that reuses the same identified element. Never carry
  // position across replacements or visits to another form with the same id.
  const positions = new WeakMap();
  function remember(root, steps) {
    if (root.id) positions.set(root, {id: root.id, current: root.dataset.bpuCurrent, index: steps.findIndex(step => !step.hidden)});
  }

  function show(panel) {
    const root = panel.parentElement, steps = panels(root);
    const controls = root.querySelector('[data-bpu-step-controls]');
    const actions = root.querySelector('[data-bpu-step-actions]');
    if (!controls || !actions || steps.length < 2) return;
    // A modal remains in the top layer even if its parent becomes hidden.
    if (steps.some(step => step !== panel && step.querySelector('dialog:modal'))) return;
    for (const step of steps) step.toggleAttribute('hidden', step !== panel);
    controls.removeAttribute('hidden');
    controls.querySelector('[data-bpu-step-back]').toggleAttribute('hidden', panel === steps[0]);
    controls.querySelector('[data-bpu-step-next]').toggleAttribute('hidden', panel === steps.at(-1));
    actions.toggleAttribute('hidden', panel !== steps.at(-1));
    remember(root, steps);
  }

  function initialize(root) {
    const steps = panels(root);
    const error = steps.find(step => step.querySelector('[aria-invalid=true]'));
    const previous = positions.get(root);
    const kept = previous && previous.id === root.id && previous.current === root.dataset.bpuCurrent && steps[previous.index];
    const initial = error || kept || steps[Number(root.dataset.bpuCurrent) - 1] || steps[0];
    if (initial) show(initial);
  }

  function move(root, direction, event) {
    const steps = panels(root), index = steps.findIndex(step => !step.hidden);
    const next = steps[index + direction];
    if (index < 0 || !next) return;
    event.preventDefault();
    if (direction > 0) {
      const form = root.closest('form');
      const field = [...steps[index].querySelectorAll('input,select,textarea,button')]
        .find(el => el.form === form && invalid(el));
      if (field) return field.reportValidity();
    }
    show(next);
    next.querySelector('[data-bpu-step-title]').focus();
  }

  document.addEventListener('click', event => {
    const button = event.target.closest?.('[data-bpu-step-back],[data-bpu-step-next]');
    const root = button?.closest('[data-bpu-step-controls]')?.closest(ROOT);
    if (root && !event.defaultPrevented) move(root, button.hasAttribute('data-bpu-step-next') ? 1 : -1, event);
  });

  // Let comboboxes and other controls consume their own Enter first.
  window.addEventListener('keydown', event => {
    const input = event.target;
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.key !== 'Enter' ||
        !(input instanceof HTMLInputElement) || input.matches(':disabled') ||
        !/^(text|search|email|url|tel|password|number|date|month|week|time|datetime-local|checkbox|radio|range)$/.test(input.type)) return;
    const panel = input.closest(PANEL);
    if (!panel || panel.hidden || input.form !== panel.closest('form')) return;
    // Enter belongs to the nested surface. Don't advance its parent or let
    // implicit submission activate a hidden Save (or a preceding Cancel).
    const surface = input.closest('dialog,[popover]');
    if (surface && panel.contains(surface)) return event.preventDefault();
    const root = panel.parentElement;
    if (panel !== panels(root).at(-1)) return move(root, 1, event);

    // Keep implicit submission native unless an earlier submitter (for
    // example, a separate Preview button with form=) would steal Enter.
    const form = input.form;
    if (!form) return;
    const submit = el => el.type === 'submit' && el.form === form;
    const action = [...root.querySelectorAll('[data-bpu-step-actions] button')].find(submit);
    if (action && action !== fields(form).find(submit)) {
      event.preventDefault();
      action.click(); // A disabled default still blocks submission.
    }
  });

  // A submitter click (including implicit Enter) precedes native validation.
  // An invalid event by itself may just be a silent form.checkValidity() on
  // every keystroke. Never move the user in response to that event alone.
  window.addEventListener('click', event => {
    const button = event.target.closest?.('button,input');
    const form = button?.form;
    if (!form || event.defaultPrevented || !['submit', 'image'].includes(button.type) ||
        form.hasAttribute('novalidate') || button.formNoValidate || button.matches(':disabled')) return;
    if (!document.querySelector(ROOT)) return;
    const first = fields(form).find(invalid);
    const panel = first?.closest(PANEL + '[hidden]');
    if (panel) show(panel);
  });
  window.addEventListener('invalid', event => {
    // Don't ask the browser to present other errors in still-hidden steps.
    if (event.target.closest?.(PANEL + '[hidden]')) event.preventDefault();
  }, true);

  // A 303 back to this URL can morph a new blank form into the old element.
  // A peer refresh, on the other hand, should keep the reader's place.
  document.addEventListener('turbo:submit-end', ({target, detail}) => {
    if (detail.success && detail.fetchResponse?.redirected) {
      target.querySelectorAll(ROOT).forEach(root => positions.delete(root));
    }
  });

  // Reveal before fields.js resolves a focusable control (including grouped fields).
  document.addEventListener('click', event => {
    const link = event.target.closest?.('.bpu .bpu-error-summary a[href^="#"]');
    if (!link || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    let id = link.getAttribute('href').slice(1);
    try { id = decodeURIComponent(id); } catch { /* use the literal fragment */ }
    const panel = document.getElementById(id)?.closest(PANEL + '[hidden]');
    if (panel) show(panel);
  }, true);

  // A Turbo snapshot already contains the user's visible panel. Fresh markup
  // has a hidden navigation wrapper. A morph may reuse the root and current
  // attribute while replacing the error state and all visibility attributes.
  function fresh(root) {
    if (root.querySelector('[data-bpu-step-controls]')?.hidden) initialize(root);
    else remember(root, panels(root));
  }
  function scan(node) {
    if (node.matches?.(ROOT)) fresh(node);
    node.querySelectorAll(ROOT).forEach(fresh);
  }
  // Stream update morphs only children, so listen for the navigation wrapper
  // rather than requiring a morph event on the steps root itself.
  document.addEventListener('turbo:morph-element', event => {
    if (!event.target.matches?.('[data-bpu-step-controls]')) return;
    const root = event.target.closest(ROOT);
    if (root) queueMicrotask(() => fresh(root));
  });
  new MutationObserver(records => {
    for (const record of records) {
      if (record.target.matches?.(ROOT)) initialize(record.target);
      for (const node of record.addedNodes) if (node instanceof Element) scan(node);
    }
  }).observe(document.documentElement, { subtree: true, childList: true, attributeFilter: ['data-bpu-current'] });
  scan(document);
})();

;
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

;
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

;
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

;
// An opted-in form may hand focus to its own validation summary on an HTML 422.
// This is a response to a submit, not a reaction to the appearance of an error.
(() => {
  const key = Symbol.for('bauplan_ui.rejection.v1');
  if (document[key]) return;
  document[key] = true;

  const on = (type, handler) => document.addEventListener(type, handler, true);
  const formSelector = 'form[id][data-focus-errors="true"]';
  const summarySelector = '.bpu-error-summary[autofocus]';
  const marker = 'data-bpu-rejection';
  let pending = null, sequence = 0;
  const cancel = () => {
    clearTimeout(pending?.expiry);
    pending = null;
  };
  on('turbo:frame-missing', ({target}) => {
    if (pending?.frame === target.id) cancel();
  });

  // Track intent before Turbo can pause a request. Disabling a clicked submitter
  // may leave focus on the body, but entering another control supersedes a save.
  for (const type of ['input', 'change', 'pointerdown', 'keydown', 'turbo:visit', 'turbo:before-cache']) on(type, cancel);
  on('focusin', ({ target }) => {
    // A replacement server-open sheet initially focuses its dismiss button.
    if (pending?.render && !pending.form.isConnected && target.matches('.bpu-sheet-body,[data-bpu-overlay-dismiss]') &&
        target.closest('dialog:modal')?.querySelector(`[${marker}="${pending.render}"]`)) return;
    cancel();
  });
  on('submit', ({ target }) => {
    cancel();
    const id = target instanceof HTMLFormElement && target.matches(formSelector) && target.getAttribute('id');
    if (id) pending = { form: target, id };
  });
  on('turbo:before-fetch-request', ({ target, detail }) => {
    if (target === pending?.form && !pending.options) {
      pending.options = detail.fetchOptions;
      pending.frame = detail.fetchOptions.headers['Turbo-Frame'];
    }
  });
  on('turbo:before-fetch-response', event => {
    if (!pending) return;
    if (event.target === pending.form) pending.responseEvent = event;
    else if (event.target === document.documentElement && !pending.frame) cancel();
  });
  on('turbo:submit-end', ({ target, detail }) => {
    if (target !== pending?.form || !pending.options) return;
    const { formSubmission, fetchResponse, success } = detail;
    if (formSubmission.fetchRequest.fetchOptions !== pending.options) return;
    const event = pending.responseEvent;
    if (success !== false || fetchResponse?.statusCode !== 422 || event?.defaultPrevented ||
        event?.detail.fetchResponse !== fetchResponse ||
        !/^(text\/html|application\/xhtml\+xml)\b/i.test(fetchResponse.contentType)) return cancel();
    pending.response = fetchResponse;
    // Turbo may skip rendering altogether (e.g. an empty HTML response).
    // An abandoned response must not hold its form or own a future render.
    pending.expiry = setTimeout(cancel, 10000);
  });

  function reveal(request, summary, token) {
    requestAnimationFrame(() => {
      if (pending !== request || request.render !== token) return;
      cancel();
      if (!summary.isConnected || !summary.matches(summarySelector) ||
          summary.closest(formSelector)?.getAttribute('id') !== request.id) return;
      summary.focus({ preventScroll: true });
      if (document.activeElement === summary) summary.scrollIntoView({ block: 'center', behavior: 'instant' });
    });
  }

  function beforeRender({ target, detail }) {
    const frame = detail.newFrame;
    const next = frame || detail.newBody;
    const current = frame ? target : document.body;
    // Unlike turbo:frame-render, turbo:render carries no FetchResponse. Only
    // consider the first page render after the exact submission ends, with
    // no intervening visit or page response.
    if (!frame && (pending?.frame || pending?.render)) cancel();
    const request = pending?.response && (!frame || target.id === pending.frame) ? pending : null;
    // Turbo 8 page morphs skip autofocus. Frame renders and page replacements
    // instead autofocus the first match, even on a peer refresh. Defer only
    // opted-in summaries, and follow the actual returned node through the morph.
    if (!current.querySelector(formSelector)) {
      if (request) cancel();
      return;
    }
    const token = String(++sequence);
    let marked = false;
    for (const form of next.querySelectorAll(formSelector)) {
      const id = form.getAttribute('id');
      const old = document.getElementById(id);
      if (!id || (old && (!old.matches(formSelector) || !current.contains(old)))) continue;
      const summary = form.querySelector(summarySelector);
      if (!summary) continue;
      summary.setAttribute(marker, token);
      summary.removeAttribute('autofocus');
      marked = true;
      if (request && request.form === old && request.id === id) request.render = token;
    }
    if (request && request.render !== token) cancel();
    if (!marked) return;

    const rendered = frame ? 'turbo:frame-render' : 'turbo:render';
    target.addEventListener(rendered, function finish(event) {
      if (event.target !== target) return;
      target.removeEventListener(rendered, finish);
      // PageRenderer finishes autofocus and Navigator can scroll to the top
      // after turbo:render. Restore the attributes after autofocus, reveal on
      // the next paint, and never override a more recent user action.
      queueMicrotask(() => {
        const root = frame ? target : document.body;
        let found = false;
        for (const summary of root.querySelectorAll(`[${marker}="${token}"]`)) {
          summary.removeAttribute(marker);
          summary.setAttribute('autofocus', '');
          if (request?.render === token && (!frame || event.detail.fetchResponse === request.response) &&
              summary.closest(formSelector)?.getAttribute('id') === request.id) {
            found = true;
            reveal(request, summary, token);
          }
        }
        if (!found && request && pending === request && request.render === token) cancel();
      });
    });
  }
  on('turbo:before-render', beforeRender);
  on('turbo:before-frame-render', beforeRender);
})();
