// BauplanUI Verify: model-based interaction property for multi_select.
// A seeded generator drives real Chromium through pointer, keyboard, form and Turbo commands while a
// small state model, written from the contract notes and the authored trees only, predicts what the
// page must show and submit after every command. Nothing here reads assets/modules/fields.js.
//
//   node test/model.cjs                    SEED=246 STEPS=60 RUNS=3
//   SEED=7 STEPS=200 RUNS=10               other sequences; run i uses seed SEED+i
//   REPLAY=build/model/<file>.json         re-run saved commands (a fixture or a bare JSON array)
//   OUT=build/model                        where a shrunk failure is written
//   TRACE=1                                print every command as it runs
const { chromium } = require('playwright-core');
const { isDeepStrictEqual } = require('node:util');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

const SEED = Number(process.env.SEED ?? 246), STEPS = Number(process.env.STEPS ?? 60), RUNS = Number(process.env.RUNS ?? 3);
const OUT = path.resolve(root, process.env.OUT || 'build/model'), TRACE = process.env.TRACE === '1';

// ---- Authored trees: the one input shared by the renderer and the model ----
const people = [
  { value: 'maya', label: 'Maya Okafor', hint: 'Mixing', group: 'Studio' },
  { value: 'leo', label: 'Léo Brandt', group: 'Studio' },
  { value: 'june', label: 'June Park', disabled: true },
  { value: 'felix', label: 'Felix Amara' },
  { value: 'ines', label: 'Inés Duarte', hint: 'Mastering', group: 'Remote' },
  { value: 'omar', label: 'Omar Haddad', hint: 'Vinyl cut', group: 'Remote', disabled: true }
];
const stores = [{ value: 'stream', label: 'Streaming' }, { value: 'download', label: 'Downloads', hint: 'FLAC and MP3' }, { value: 'vinyl', label: 'Vinyl' }];
const formats = [{ value: 'wav', label: 'WAV' }, { value: 'flac', label: 'FLAC', disabled: true }, { value: 'mp3', label: 'MP3' }];
const tags = [{ value: 'calm', label: 'Calm', group: 'Mood' }, { value: 'dark', label: 'Dark', group: 'Mood' }, { value: 'live', label: 'Live' }, { value: 'demo', label: 'Demo', hint: 'Unmixed' }];
// Keep geometry stable here. The moving-trigger regression after an inline
// filter resets is checked separately in modules/fields.cjs.
const FORMS = {
  side: [
    { ui: 'multi_select', id: 'tags', label: 'Tags', name: 'tags[]', size: 'sm', hidden_label: true, values: ['live'], options: tags, placeholder: 'Tag it' }
  ],
  kit: [
    { ui: 'multi_select', id: 'crew', label: 'Crew', name: 'crew[]', values: ['maya', 'june'], options: people, placeholder: 'Add people' },
    { ui: 'multi_select', id: 'need', label: 'Formats', name: 'need[]', required: true, searchable: false, options: formats, placeholder: 'Pick formats' },
    { ui: 'multi_select', id: 'locked', label: 'Territories', name: 'locked[]', disabled: true, values: ['stream'], options: stores, placeholder: 'Locked' },
    { ui: 'multi_select', id: 'stores', label: 'Stores', name: 'stores[]', variant: 'inline', include_hidden: false, values: ['vinyl'], options: stores }
  ]
};
const QUERIES = ['leo', 'LÉO', 'mast', 'MIX', 'zzz', 'a', 'e', 'ya ok', 'in', 'vin', 'studio', 'mood', 'rmi', 'oadsf', 'un', 'd', ''];
const KEYS = [['ArrowDown', 5], ['ArrowUp', 3], ['Home', 1], ['End', 1], ['Space', 5], ['Enter', 3], ['Escape', 2], ['a', 1], ['m', 1], ['r', 1], ['i', 1]];

// ---- The model ----
const fold = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const matches = (o, query) => !query || [o.label, o.hint].some(text => text && fold(text).includes(fold(query)));
const usable = (m, o) => !m.disabled && !o.disabled;
const shown = m => !m.popover || m.open;
const visible = m => m.options.filter(o => matches(o, m.query));
const reachable = m => visible(m).filter(o => usable(m, o));
const picked = m => m.options.filter(o => m.checked.has(o.value));
const summary = (m, set = m.checked) => m.options.filter(o => set.has(o.value)).map(o => o.label).join(', ') || m.placeholder;
const owner = focus => focus.split('/')[0];
const entries = (model, form) => Object.values(model.controls).filter(m => m.form === form && !m.disabled).flatMap(m =>
  [...(m.hidden ? [`${m.name}=`] : []), ...picked(m).filter(o => !o.disabled).map(o => `${m.name}=${o.value}`)]);

const newModel = () => ({
  focus: 'outside',
  controls: Object.fromEntries(Object.entries(FORMS).flatMap(([form, nodes]) => nodes.map(node => [node.id, {
    id: node.id, form, name: node.name, options: node.options, placeholder: node.placeholder, popover: node.variant !== 'inline',
    searchable: node.searchable !== false, required: !!node.required, disabled: !!node.disabled, hidden: node.include_hidden !== false,
    initial: [...(node.values || [])], checked: new Set(node.values || []), query: '', open: false
  }])))
});

const shut = m => { m.open = false; m.query = ''; };
const reveal = (model, m) => {
  Object.values(model.controls).forEach(other => { if (other.open) shut(other); }); // auto popovers are exclusive
  m.open = true;
  m.query = '';
  const first = reachable(m)[0];
  return m.searchable ? `${m.id}/search` : first ? `${m.id}/option/${first.value}` : `${m.id}/trigger`;
};
// Where a typed letter lands is native text editing (tabbing into the box selects its text), so the
// caret is not predicted: it is read back from the page after every command.
const type = (m, key) => {
  const [from, to] = m.caret || [m.query.length, m.query.length];
  m.query = m.query.slice(0, from) + key + m.query.slice(to);
};
const toggle = (m, o) => {
  const state = !m.checked.has(o.value);
  if (state) m.checked.add(o.value); else m.checked.delete(o.value);
  return [`input:${m.id}:${o.value}=${state}`, `change:${m.id}:${o.value}=${state}`];
};

// Advances the model. Returns null when the command does not apply in this state (it is then skipped
// in the browser too, which is what lets a shrunk sequence drop commands freely), otherwise what to
// expect beyond the state itself: events, submissions and where focus goes ('any' adopts the page's).
function apply(model, cmd) {
  const C = model.controls, m = C[cmd.c], all = Object.values(C);
  const busy = id => all.some(other => other.open && other.id !== id); // another list covers the page
  const [fc, part, fv] = model.focus.split('/'), stay = { focus: model.focus };
  switch (cmd.op) {
    case 'trigger':
      if (!m.popover || busy(m.id)) return null;
      if (m.disabled) return { force: true, focus: 'any' };
      if (m.open) { shut(m); return { focus: `${m.id}/trigger` }; }
      return { focus: reveal(model, m) };
    case 'pick': {
      const o = m.options.find(option => option.value === cmd.v);
      if (!o || !shown(m) || busy(m.id) || !visible(m).includes(o)) return null;
      if (!usable(m, o)) return { force: true, focus: 'any' };
      return { events: toggle(m, o), focus: { within: m.id } };
    }
    case 'fill':
      if (m.disabled || !m.searchable || !shown(m) || busy(m.id)) return null;
      m.query = cmd.q;
      return { focus: `${m.id}/search` };
    case 'focus':
      if (m.disabled || busy(m.id)) return null;
      if (cmd.part === 'trigger' ? !m.popover : !shown(m)) return null;
      if (cmd.part === 'search' && !m.searchable) return null;
      if (cmd.part === 'option' && !reachable(m).some(o => o.value === cmd.v)) return null;
      return { focus: [m.id, cmd.part, cmd.part === 'option' ? cmd.v : null].filter(Boolean).join('/') };
    case 'key': {
      const f = C[fc], key = cmd.key;
      if (!f || f.disabled) return null;
      const list = reachable(f), at = list.findIndex(o => o.value === fv), to = o => o ? { focus: `${f.id}/option/${o.value}` } : stay;
      const letter = key.length === 1;
      const escape = () => {
        if (f.popover && !f.open) return stay;
        if (f.query) {
          f.query = ''; // first press clears the search and leaves the list open
          return part === 'search' ? stay : { focus: { within: f.id } };
        }
        if (!f.popover) return stay;
        shut(f);
        return { focus: `${f.id}/trigger` };
      };
      if (key === 'Escape') return part === 'trigger' || part === 'search' || part === 'option' || f.open ? escape() : null;
      if (part === 'trigger') {
        if (key === 'Enter' || key === 'Space') { if (!f.open) return { focus: reveal(model, f) }; shut(f); return stay; }
        if (key === 'ArrowDown' || key === 'ArrowUp') return f.open ? stay : { focus: reveal(model, f) };
        return null;
      }
      if (part === 'search') {
        if (key === 'ArrowDown') return to(list[0]);
        if (key === 'Enter') return stay; // must not submit the form
        if (!letter) return null;
        type(f, key);
        return stay;
      }
      if (part !== 'option' || at < 0) return null;
      if (key === 'ArrowDown') return to(list[at + 1]);
      if (key === 'ArrowUp') return at > 0 ? to(list[at - 1]) : f.searchable ? { focus: `${f.id}/search` } : stay;
      if (key === 'Home') return to(list[0]);
      if (key === 'End') return to(list.at(-1));
      if (key === 'Space') return { events: toggle(f, list[at]), ...stay };
      if (key === 'Enter') return f.popover ? { events: toggle(f, list[at]), ...stay } : null; // inline: native, may submit
      if (!letter) return null;
      if (!f.searchable) return stay;
      type(f, key); // typing on an option continues in the search box
      return { focus: `${f.id}/search` };
    }
    case 'tab':
      if (model.focus === 'outside') return null;
      // Where Tab lands is the browser's business; the contract is that leaving the control closes its list.
      return { focus: 'any', after: seen => all.forEach(other => { if (other.open && owner(seen.focus) !== other.id) shut(other); }) };
    case 'clear': {
      if (!shown(m) || busy(m.id)) return null;
      const hit = picked(m).filter(o => usable(m, o));
      if (!hit.length) return { force: true, focus: 'any' };
      const events = hit.flatMap(o => toggle(m, o));
      // Whether Clear also empties the search is not specified: accept either, then follow the page.
      return { events, focus: { within: m.id }, after: seen => { if (seen.controls[m.id].query === '') m.query = ''; } };
    }
    case 'dismiss':
      all.forEach(other => { if (other.open) shut(other); });
      return { focus: 'any' };
    case 'reset':
      if (!FORMS[cmd.form]) return null;
      all.filter(other => other.form === cmd.form).forEach(other => { other.checked = new Set(other.initial); other.query = ''; });
      return stay;
    case 'submit': {
      if (!FORMS[cmd.form]) return null;
      const missing = all.find(other => other.form === cmd.form && other.required && !other.disabled && !picked(other).some(o => usable(other, o)));
      if (!missing) return { submits: [`${cmd.form}:${entries(model, cmd.form).join('&')}`], ...stay };
      if (missing.popover && !missing.open) reveal(model, missing); // the list opens to show the message
      return { focus: { within: missing.id } };
    }
    case 'snapshot': // turbo:before-cache, then a restoration turbo:load on the same document
      all.forEach(shut);
      return { focus: 'any', mid: true };
    case 'morph': // a morph puts the server-rendered summary back and drops script-owned attributes
      return m ? stay : null;
    default:
      return null;
  }
}

// ---- The page ----
const markup = execFileSync('bundle', ['exec', 'ruby', '-e', `
  require_relative "lib/bauplan_ui"
  JSON.parse(ENV.fetch("MODEL_FORMS")).each_with_index do |(form, nodes), i|
    puts "<form id='#{form}'>"
    nodes.each_with_index { |node, j| puts BauplanUI.render(node, scope: "model-#{i}-#{j}") }
    puts "<button type='submit'>Save #{form}</button></form>"
  end
`], { cwd: root, encoding: 'utf8', env: { ...process.env, MODEL_FORMS: JSON.stringify(FORMS) } });
const css = ['assets/bauplan-ui.css', 'assets/patterns.css', 'assets/modules/forms.css', 'assets/modules/fields.css'].map(read).join('\n');
const scripts = ['assets/modules/forms.js', 'assets/modules/fields.js'].map(read);
const IDS = Object.values(FORMS).flat().map(node => node.id);

async function open(browser) {
  const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width: 900, height: 1800 } });
  page.setDefaultTimeout(3000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.setContent(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Model</title>
    <style>${css} body { margin:0 } .bpu { background:var(--paper); padding:16px; display:grid; gap:18px } #outside { margin:0; padding:24px }</style></head>
    <body><main class="bpu"><p id="outside">Elsewhere</p><button type="button" id="before">Before</button>${markup}<button type="button" id="after">After</button></main></body></html>`);
  for (const js of scripts) await page.addScriptTag({ content: js });
  await page.evaluate(() => {
    window.modelLog = { events: [], submits: [] };
    for (const type of ['input', 'change']) {
      document.addEventListener(type, event => {
        const box = event.target;
        if (box.type === 'checkbox') window.modelLog.events.push(`${type}:${box.closest('fieldset').id}:${box.value}=${box.checked}`);
      });
    }
    document.addEventListener('submit', event => {
      event.preventDefault();
      window.modelLog.submits.push(`${event.target.id}:${[...new FormData(event.target)].map(pair => pair.join('=')).join('&')}`);
    });
  });
  return { page, errors };
}

const settle = page => page.evaluate(() => new Promise(done => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(done)))));

const observe = ({ page, errors }) => page.evaluate(ids => {
  const seen = el => !!el && el.checkVisibility();
  const controls = {};
  for (const id of ids) {
    const control = document.getElementById(id), q = selector => control.querySelector(selector);
    const panel = q('.bpu-multi-select-panel'), search = q('input[type=search]'), badge = q('.bpu-multi-select-count');
    const boxes = [...control.querySelectorAll('.bpu-multi-select-list input[type=checkbox]')];
    controls[id] = {
      checked: boxes.filter(box => box.checked).map(box => box.value),
      open: panel.hasAttribute('popover') ? panel.matches(':popover-open') : null,
      query: search ? search.value : null,
      caret: search ? [search.selectionStart, search.selectionEnd] : null,
      visible: boxes.filter(box => seen(box.closest('label'))).map(box => box.value),
      headings: [...control.querySelectorAll('.bpu-multi-select-heading')].filter(seen).map(heading => heading.textContent),
      empty: seen(q('.bpu-multi-select-empty')),
      summary: q('.bpu-multi-select-value')?.textContent ?? null,
      count: badge ? (seen(badge) ? badge.querySelector('[data-bpu-selected]').textContent : null) : null,
      total: parseInt(q('.bpu-multi-select-foot > span').textContent, 10),
      clearable: !q('[data-bpu-clear]').matches(':disabled'),
      invalid: !!q(':invalid')
    };
  }
  const active = document.activeElement, home = active?.closest?.('fieldset.bpu-multi-select');
  const focus = !home ? 'outside' : active.matches('.bpu-multi-select-trigger') ? `${home.id}/trigger` : active.type === 'search' ? `${home.id}/search`
    : active.type === 'checkbox' ? `${home.id}/option/${active.value}` : active.matches('[data-bpu-clear]') ? `${home.id}/clear` : `${home.id}/other`;
  const forms = {};
  for (const form of document.forms) forms[form.id] = [...new FormData(form)].map(pair => pair.join('='));
  const log = window.modelLog;
  return { controls, focus, forms, events: log.events.splice(0), submits: log.submits.splice(0) };
}, IDS).then(seen => ({ ...seen, errors: errors.splice(0) }));

async function perform({ page }, cmd, plan, before) {
  const force = !!plan.force;
  switch (cmd.op) {
    case 'trigger': return page.locator(`#${cmd.c}-trigger`).click({ force });
    case 'pick': return page.locator(`#${cmd.c}-list input[value="${cmd.v}"]`).locator('xpath=..').click({ force });
    case 'fill': return page.locator(`#${cmd.c}-panel input[type=search]`).fill(cmd.q);
    case 'focus': return page.locator(cmd.part === 'trigger' ? `#${cmd.c}-trigger` : cmd.part === 'search' ? `#${cmd.c}-panel input[type=search]`
      : `#${cmd.c}-list input[value="${cmd.v}"]`).focus();
    case 'key': return page.keyboard.press(cmd.key);
    case 'tab': return page.keyboard.press(cmd.back ? 'Shift+Tab' : 'Tab');
    case 'clear': return page.locator(`#${cmd.c}-panel [data-bpu-clear]`).click({ force });
    case 'dismiss': return page.locator('#outside').click();
    case 'reset': return page.evaluate(id => document.getElementById(id).reset(), cmd.form);
    case 'submit': return page.evaluate(id => document.getElementById(id).requestSubmit(), cmd.form);
    case 'snapshot': return page.evaluate(ids => {
      document.dispatchEvent(new Event('turbo:before-cache'));
      const stale = id => {
        const control = document.getElementById(id), search = control.querySelector('input[type=search]');
        return !!search?.value || !!control.querySelector('.bpu-multi-select-option[hidden], .bpu-multi-select-list[hidden]');
      };
      const cached = { open: ids.filter(id => document.querySelector(`#${id}-panel`).matches(':popover-open')), filtered: ids.filter(stale) };
      document.dispatchEvent(new Event('turbo:load'));
      return cached;
    }, IDS);
    case 'morph': return page.evaluate(({ id, text, count }) => {
      const control = document.getElementById(id), value = control.querySelector('.bpu-multi-select-value');
      if (value) value.textContent = text;
      control.querySelectorAll('[data-bpu-selected]').forEach(total => { total.textContent = count; });
      control.removeAttribute('data-bpu-ready');
    }, before);
  }
}

function compare(model, plan, seen, extra) {
  const bad = [];
  const want = (kind, where, expected, actual) => { if (!isDeepStrictEqual(expected, actual)) bad.push({ kind, where, expected, actual }); };
  for (const m of Object.values(model.controls)) {
    const o = seen.controls[m.id], chosen = picked(m);
    want('checked', m.id, chosen.map(option => option.value), o.checked);
    if (m.popover) {
      want('open', m.id, m.open, o.open);
      want('summary', m.id, summary(m), o.summary);
      want('count', m.id, chosen.length ? String(chosen.length) : null, o.count);
    }
    want('total', m.id, chosen.length, o.total);
    want('clear', m.id, chosen.some(option => usable(m, option)), o.clearable);
    want('validity', m.id, m.required && !m.disabled && !chosen.some(option => usable(m, option)), o.invalid);
    if (shown(m)) {
      const list = visible(m);
      if (m.searchable) want('query', m.id, m.query, o.query);
      want('filter', m.id, list.map(option => option.value), o.visible);
      const groups = [...new Set(list.map(option => option.group).filter(Boolean))].sort();
      want('groups', m.id, groups, [...new Set(o.headings)].sort());
      want('empty', m.id, list.length === 0, o.empty);
    }
  }
  if (typeof plan.focus === 'string' && plan.focus !== 'any') want('focus', '', plan.focus, seen.focus);
  else if (plan.focus.within) want('focus', plan.focus.within, plan.focus.within, owner(seen.focus));
  want('events', '', [...(plan.events || [])].sort(), [...seen.events].sort());
  want('submit', '', plan.submits || [], seen.submits);
  for (const form of Object.keys(FORMS)) want('formdata', form, entries(model, form), seen.forms[form]);
  if (plan.mid) want('snapshot', '', { open: [], filtered: [] }, extra);
  want('pageerror', '', [], seen.errors);
  return bad;
}

// ---- Fixed sequences: the shrunk form of every divergence this property has found. They run first. ----
const REGRESSIONS = {
  // A group with no match left kept its heading on screen: the hidden attribute lost to display:grid.
  'emptied group hides its heading': [{ op: 'trigger', c: 'crew' }, { op: 'fill', c: 'crew', q: 'leo' }],
  // "rmi" matched "Maya Okafor" + "Mixing" across the join of label and hint.
  'search does not match across label and hint': [{ op: 'trigger', c: 'crew' }, { op: 'fill', c: 'crew', q: 'rmi' }],
  // Escape closed the list outright when focus was on an option or the trigger with a search typed.
  'escape on an option clears the search first': [{ op: 'trigger', c: 'crew' }, { op: 'fill', c: 'crew', q: 'a' }, { op: 'key', key: 'ArrowDown' },
    { op: 'key', key: 'Escape' }, { op: 'key', key: 'Escape' }],
  'escape on the trigger clears the search first': [{ op: 'trigger', c: 'tags' }, { op: 'fill', c: 'tags', q: 'd' }, { op: 'focus', c: 'tags', part: 'trigger' },
    { op: 'key', key: 'Escape' }, { op: 'key', key: 'Escape' }],
  'escape in an inline list clears the search': [{ op: 'fill', c: 'stores', q: 'vin' }, { op: 'key', key: 'ArrowDown' }, { op: 'key', key: 'Escape' }],
  // Resetting one form emptied the search typed in another form's list.
  'reset leaves other forms alone': [{ op: 'fill', c: 'stores', q: 'vin' }, { op: 'reset', form: 'side' }],
  // The list opened by a failed required check closed on Escape with focus left on the body.
  'escape after validation returns to the trigger': [{ op: 'submit', form: 'kit' }, { op: 'key', key: 'Escape' }]
};

// ---- Generation ----
const mulberry = seed => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const copy = model => structuredClone(model);

function propose(model, random) {
  const any = list => list[Math.floor(random() * list.length)], pool = [];
  const add = (weight, cmd) => pool.push([weight, cmd]);
  for (const m of Object.values(model.controls)) {
    const c = m.id, dull = m.disabled ? 0.2 : 1;
    add(3 * dull, { op: 'trigger', c });
    add(2, { op: 'fill', c, q: any(QUERIES) });
    add(2, { op: 'fill', c, q: any(QUERIES) });
    add(2, { op: 'clear', c });
    add(1, { op: 'focus', c, part: 'trigger' });
    add(1, { op: 'focus', c, part: 'search' });
    for (let i = 0; i < 2; i++) {
      add(3, { op: 'pick', c, v: any(m.options).value });
      add(1.5, { op: 'focus', c, part: 'option', v: any(m.options).value });
    }
    add(0.3, { op: 'morph', c });
  }
  for (const [key, weight] of KEYS) add(weight, { op: 'key', key });
  add(1.5, { op: 'tab' });
  add(0.5, { op: 'tab', back: true });
  add(1, { op: 'dismiss' });
  add(0.7, { op: 'snapshot' });
  for (const form of Object.keys(FORMS)) {
    add(0.6, { op: 'reset', form });
    add(1, { op: 'submit', form });
  }
  const live = pool.filter(([weight, cmd]) => weight > 0 && apply(copy(model), cmd));
  let at = random() * live.reduce((sum, [weight]) => sum + weight, 0);
  return (live.find(([weight]) => (at -= weight) < 0) || live.at(-1))[1];
}

// Runs commands from a list, or generates `source.steps` of them from the model as it goes.
async function run(browser, source) {
  const session = await open(browser), model = newModel(), done = [];
  try {
    await settle(session.page);
    const start = compare(model, { focus: 'any' }, await observe(session), null);
    if (start.length) return { commands: done, failure: { at: -1, kind: start[0].kind, bad: start }, model };
    for (let i = 0; i < (source.steps ?? source.commands.length); i++) {
      const cmd = source.commands ? source.commands[i] : propose(model, source.random);
      const before = cmd.op === 'morph' && model.controls[cmd.c]
        ? { id: cmd.c, text: summary(model.controls[cmd.c], new Set(model.controls[cmd.c].initial)), count: String(model.controls[cmd.c].initial.length) } : null;
      const plan = apply(model, cmd);
      if (!plan) continue; // not applicable here
      done.push(cmd);
      if (TRACE) console.log(`  ${done.length}. ${JSON.stringify(cmd)}`);
      let extra = null, bad;
      try {
        extra = await perform(session, cmd, plan, before);
        await settle(session.page);
        const seen = await observe(session);
        if (plan.after) plan.after(seen);
        bad = compare(model, plan, seen, extra);
        model.focus = seen.focus;
        for (const m of Object.values(model.controls)) m.caret = seen.controls[m.id].caret;
      } catch (error) {
        bad = [{ kind: 'driver', where: cmd.op, expected: 'the command to run', actual: error.message.split('\n')[0] }];
      }
      if (bad.length) return { commands: done, failure: { at: done.length - 1, kind: bad[0].kind, where: bad[0].where, bad }, model };
    }
    return { commands: done, failure: null, model };
  } finally {
    await session.page.close();
  }
}

// Delta debugging by deletion: drop chunks, then single commands, keeping any list that still fails the same check.
async function shrink(browser, commands, kind) {
  let best = commands, parts = 2, tries = 0;
  const until = Date.now() + Number(process.env.SHRINK_MS ?? 90000);
  while (best.length > 1 && Date.now() < until) {
    const size = Math.ceil(best.length / parts);
    let smaller = null;
    for (let i = 0; i < best.length && !smaller && Date.now() < until; i += size) {
      const result = await run(browser, { commands: [...best.slice(0, i), ...best.slice(i + size)] });
      tries++;
      if (result.failure && result.failure.kind === kind) smaller = result.commands.slice(0, result.failure.at + 1);
    }
    if (smaller) { best = smaller; parts = Math.max(parts - 1, 2); } else if (size === 1) break; else parts = Math.min(parts * 2, best.length);
  }
  return { best, tries };
}

const describe = failure => failure.bad.map(b => `    ${b.kind}${b.where ? ` (${b.where})` : ''}: expected ${JSON.stringify(b.expected)}, got ${JSON.stringify(b.actual)}`).join('\n');
const listing = commands => commands.map((cmd, i) => `    ${i + 1}. ${JSON.stringify(cmd)}`).join('\n');

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
  try {
    if (process.env.REPLAY) {
      const stored = JSON.parse(fs.readFileSync(path.resolve(root, process.env.REPLAY), 'utf8'));
      const result = await run(browser, { commands: Array.isArray(stored) ? stored : stored.commands });
      if (!result.failure) return console.log(`multi_select model: replayed ${result.commands.length} commands, no divergence`);
      console.error(`multi_select model: diverged at command ${result.failure.at + 1} of the replay\n${listing(result.commands)}\n${describe(result.failure)}`);
      process.exitCode = 1;
      return;
    }
    const ops = {};
    for (const [name, commands] of Object.entries(REGRESSIONS)) {
      const result = await run(browser, { commands });
      if (!result.failure && result.commands.length === commands.length) continue;
      const reason = result.failure ? describe(result.failure) : '    a command no longer applies, so the sequence does not reach its check';
      console.error(`multi_select model: regression "${name}" diverged at command ${result.commands.length} of ${commands.length}\n${listing(commands)}\n${reason}`);
      process.exitCode = 1;
      return;
    }
    for (let i = 0; i < RUNS; i++) {
      const seed = SEED + i, result = await run(browser, { steps: STEPS, random: mulberry(seed) });
      result.commands.forEach(cmd => { ops[cmd.op] = (ops[cmd.op] || 0) + 1; });
      if (!result.failure) continue;
      const failing = result.commands.slice(0, result.failure.at + 1);
      const { best, tries } = await shrink(browser, failing, result.failure.kind);
      const final = await run(browser, { commands: best });
      const failure = final.failure || result.failure;
      fs.mkdirSync(OUT, { recursive: true });
      const file = path.join(OUT, `multi_select-seed${seed}-${failure.kind}.json`);
      fs.writeFileSync(file, JSON.stringify({ property: 'multi_select', seed, steps: STEPS, failure: failure.bad, commands: best, original: failing }, null, 2) + '\n');
      const relative = path.relative(root, file);
      console.error(`multi_select model: seed ${seed} diverged after ${failing.length} commands; shrunk to ${best.length} in ${tries} replays\n${listing(best)}\n${describe(failure)}\n  replay: REPLAY=${relative} node test/model.cjs`);
      process.exitCode = 1;
      return;
    }
    const mix = Object.entries(ops).sort().map(([op, count]) => `${op} ${count}`).join(', ');
    console.log(`multi_select model: ${Object.keys(REGRESSIONS).length} fixed and ${RUNS} generated sequences of ${STEPS} commands from seed ${SEED} matched the page (${mix})`);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exit(1); });
