// Coarse-pointer (touch) ergonomics regression gate in real Chromium hasTouch.
// Verifies 44px tap targets, 16px editing floor, zero target overlap/crowding,
// toast safe areas (LTR/RTL + stacking), keyboard focus under touch, zero mouse
// regressions, full catalog across narrow widths, axe WCAG A/AA, and screenshots.
// Run: node test/modules/touch.cjs [screenshot-dir]
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { PNG } = require('pngjs');
const pm = require('pixelmatch');
const pixelmatch = pm.default || pm;

const root = path.resolve(__dirname, '../..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const shotDir = process.argv[2]
  ? path.resolve(process.argv[2])
  : (process.env.SHOTS && process.env.SHOTS !== '1'
      ? path.resolve(process.env.SHOTS)
      : path.join(root, 'build/14-touch/gate'));

fs.mkdirSync(shotDir, { recursive: true });

// 1. Static CSS contract checks: layered, scoped under .bpu, toast safe-area env() support.
const touchCss = read('assets/modules/touch.css');
assert.match(touchCss, /@layer\s+bauplan_ui\.patterns\s*\{/, 'touch.css must live inside @layer bauplan_ui.patterns');
assert.match(touchCss, /@media\s*\(\s*pointer\s*:\s*coarse\s*\)/, 'touch.css must scope touch ergonomics to @media (pointer: coarse)');
for (const edge of ['top', 'right', 'bottom', 'left']) {
  assert.match(touchCss, new RegExp(`env\\(safe-area-inset-${edge}`), `touch.css must account for safe-area-inset-${edge} on toast`);
}

// Assemble CSS and JS from source (works before or after bin/build).
const moduleCss = fs.readdirSync(path.join(root, 'assets/modules'))
  .filter(f => f.endsWith('.css') && f !== 'touch.css')
  .sort()
  .map(f => 'assets/modules/' + f);
const baseCss = ['assets/bauplan-ui.css', 'assets/patterns.css', ...moduleCss].map(read).join('\n');
const fullCss = baseCss + '\n' + touchCss;

const moduleJs = fs.readdirSync(path.join(root, 'assets/modules'))
  .filter(f => f.endsWith('.js'))
  .sort()
  .map(f => 'assets/modules/' + f);
const scripts = ['assets/bauplan-ui.js', ...moduleJs].map(read);

// Render both a focused interactive touch harness and the entire BauplanUI catalog from Ruby.
const rendered = JSON.parse(execFileSync('bundle', ['exec', 'ruby', '-e', `
  require "json"
  require_relative "lib/bauplan_ui"
  cat = BauplanUI.catalog

  harness_sections = [
    ["buttons", { ui: :card, title: "Buttons & Toggles", children: [
      { ui: :cluster, gap: "sm", children: [
        { ui: :button, id: "btn-sm", label: "Save", variant: "primary", size: "sm" },
        { ui: :button, id: "btn-md", label: "Publish", variant: "primary" },
        { ui: :button, id: "btn-lg", label: "Large", variant: "solid", size: "lg" },
        { ui: :button, id: "btn-icon-sm", label: "Edit", icon: "pencil", icon_only: true, size: "sm" },
        { ui: :button, id: "btn-icon-md", label: "Delete", icon: "trash", icon_only: true, variant: "danger" },
        { ui: :link, id: "lnk-docs", label: "View docs", href: "#docs" }
      ]},
      cat.fetch("button_group").fetch("example"),
      cat.fetch("toggle_group").fetch("example"),
      cat.fetch("segments").fetch("example")
    ]}],
    ["compact", { ui: :card, title: "Compact Density Check", children: [
      { ui: :cluster, gap: "sm", children: [
        { ui: :button, id: "cmp-btn", label: "Compact", size: "sm" },
        { ui: :button, id: "cmp-icon", label: "Add", icon: "plus", icon_only: true, size: "sm" }
      ]},
      { ui: :input, id: "cmp-input", label: "Compact input", name: "cmp_in", size: "sm", value: "abc" },
      { ui: :checkbox, id: "cmp-check", label: "Compact checkbox", name: "cmp_chk" }
    ]}],
    ["slider_pager", { ui: :card, title: "Slider, Pager & Navigation", children: [
      cat.fetch("slider").fetch("example"),
      { ui: :pagination, id: "touch-pager", mode: "pages", page: 6, pages: 24, href: "#p-{page}", summary: "Tracks 126-150 of 594" },
      cat.fetch("breadcrumb").fetch("example"),
      cat.fetch("carousel").fetch("example")
    ]}],
    ["fields_validation", { ui: :card, title: "Fields & Form Validation", children: [
      { ui: :error_summary, id: "err-box", title: "Fix 3 fields before continuing", description: "Tap an item to jump to the field.", errors: [
        { message: "Enter a release title", field: "f-title" },
        { message: "Choose at least one contributor", field: "f-crew" },
        { message: "Accept the distribution terms", field: "f-terms" },
        { message: "Check server quota" }
      ]},
      { ui: :input, id: "f-title", label: "Release title (sm)", name: "title", size: "sm", error: "Enter a release title", value: "Midnight" },
      { ui: :input, id: "f-lg", label: "Release subtitle (lg)", name: "subtitle", size: "lg", value: "Deluxe" },
      { ui: :native_select, id: "f-format", label: "Format (sm)", name: "format", size: "sm", value: "wav",
        options: [{ value: "wav", label: "WAV 24-bit" }, { value: "flac", label: "FLAC lossless" }] },
      { ui: :input_group, id: "f-pass", label: "Passphrase", name: "pass", type: "password", value: "secret123", reveal: true },
      { ui: :textarea, id: "f-notes", label: "Liner notes", name: "notes", placeholder: "Credits and recording notes" },
      { ui: :combobox, id: "f-studio", label: "Studio", name: "studio", size: "sm", value: "ber",
        options: [{ value: "ber", label: "Berlin Hall" }, { value: "lon", label: "London Room" }, { value: "tok", label: "Tokyo Annex" }] },
      { ui: :multi_select, id: "f-crew", label: "Contributors", name: "crew[]", size: "sm", error: "Choose at least one contributor",
        options: [{ value: "maya", label: "Maya Chen" }, { value: "leo", label: "Leo Martins" }, { value: "june", label: "June Park" }] },
      { ui: :input_otp, id: "f-otp", label: "Verification code", name: "otp", length: 6, group: 3, value: "482" },
      { ui: :file_upload, id: "f-files", label: "Masters", name: "masters[]", multiple: true,
        files: [{ value: "signed-1", label: "01-golden-hour-24bit.wav", detail: "42 MB", keep: true }] },
      { ui: :date_picker, id: "f-date", label: "Release date", name: "release_date", value: "2027-01-15" },
      { ui: :date_picker, id: "f-range", label: "Tour window", mode: "range", name: "from", name_end: "to", value: "2027-01-10", value_end: "2027-01-15" },
      { ui: :radio_group, id: "f-tier", label: "Distribution", name: "tier", value: "direct",
        options: [{ value: "direct", label: "Direct download", hint: "No platform fees" }, { value: "stores", label: "All stores", hint: "Apple, Spotify, Tidal" }] },
      { ui: :switch, id: "f-notify", label: "Notify listeners on release", name: "notify", checked: true },
      { ui: :checkbox, id: "f-terms", label: "I accept the distribution terms", name: "terms", error: "Required before release" },
      { ui: :person, label: "Maya Chen", detail: "Producer", actions: [
        { ui: :select, id: "f-role", label: "Role", hidden_label: true, value: "owner", options: { "owner" => "Owner", "editor" => "Editor" } }
      ]}
    ]}],
    ["overlays", { ui: :card, title: "Overlays & Toast", children: [
      { ui: :cluster, gap: "sm", children: [
        cat.fetch("dialog").fetch("example"),
        cat.fetch("sheet").fetch("example"),
        cat.fetch("drawer").fetch("example"),
        cat.fetch("command").fetch("example"),
        { ui: :toast, id: "demo-toast-1", title: "Master uploaded", description: "Track 01 is ready for review.",
          tone: "positive", duration: 0, link: { label: "Inspect", href: "#inspected" } },
        { ui: :toast, id: "demo-toast-2", title: "Cover art queued", description: "Generating 3000px preview.",
          tone: "accent", duration: 0, trigger: { ui: :button, id: "open-toast-2", label: "Show second toast", size: "sm" } }
      ]},
      cat.fetch("alert").fetch("example")
    ]}],
    ["sidebar", cat.fetch("sidebar").fetch("example")]
  ]

  harness = harness_sections.map do |id, node|
    extra = id == "compact" ? " data-density=\\"compact\\"" : ""
    "<div class=\\"sec\\" id=\\"sec-#{id}\\"#{extra}>" + BauplanUI.render(node, scope: "t-#{id}") + "</div>"
  end.join("\\n")

  catalog_html = BauplanUI.catalog.sort.map do |name, entry|
    parts = [BauplanUI.render(entry.fetch("example"), scope: "cat-#{name}")]
    (entry["variants"] || {}).each_with_index do |(vname, vnode), vi|
      parts << "<div data-variant=\\"#{vi}\\">" + BauplanUI.render(vnode, scope: "catv-#{name}-#{vi}") + "</div>"
    end
    wrap = %w[sidebar index settings].include?(name) ? "cat-screen" : "bpu-panel cat-panel"
    "<section class=\\"#{wrap}\\" data-component=\\"#{name}\\">#{parts.join}</section>"
  end.join("\\n")

  puts JSON.generate({ harness: harness, catalog: catalog_html, count: BauplanUI.catalog.size })
`], { cwd: root, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 }));

// setContent has no /art origin. Embed the demo covers so both the pixel
// comparison and touch inspection exercise the actual images.
const covers = new Map(['studio','court','pavilion'].map(name => [
  '/art/' + name + '.webp', 'data:image/webp;base64,' + fs.readFileSync(path.join(root, 'studio/art', name + '.webp')).toString('base64')
]));
const wrapDoc = (body, css, title) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${title}</title>
<style>
${css}
body { margin: 0; background: var(--canvas, #f7f7f5); }
main.bpu { padding: 12px; display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; max-width: 1120px; margin: 0 auto; }
.sec, .cat-screen, .cat-panel { min-width: 0; }
</style></head>
<body><main class="bpu" id="preview">${body.replace(/\/art\/\w+\.webp/g, src => covers.get(src) || src)}</main></body></html>`;

const frame = page => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
  const errors = [];
  const track = page => {
    page.on('pageerror', err => errors.push('pageerror: ' + err.message));
    page.on('console', msg => { if (msg.type() === 'error') errors.push('console: ' + msg.text()); });
  };

  try {
    // =========================================================================
    // PART 1: Zero mouse / fine-pointer regressions (desktop 1280px, hasTouch: false)
    // =========================================================================
    {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, hasTouch: false, reducedMotion: 'reduce' });
      const measureDesktop = async css => {
        const page = await ctx.newPage();
        track(page);
        await page.setContent(wrapDoc(rendered.harness, css, 'Desktop Fine Pointer'));
        for (const js of scripts) await page.addScriptTag({ content: js });
        await frame(page);
        await page.locator('#demo-toast-1 [data-bpu-overlay-dismiss]').click();
        await frame(page);
        const metrics = await page.evaluate(() => {
          const coarse = matchMedia('(pointer: coarse)').matches;
          const pick = sel => {
            const el = document.querySelector(sel);
            const r = el.getBoundingClientRect();
            const s = getComputedStyle(el);
            return { w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10, fs: s.fontSize };
          };
          return {
            coarse,
            btnSm: pick('#btn-sm'),
            btnIconSm: pick('#btn-icon-sm'),
            inputSm: pick('#f-title'),
            selectSm: pick('#f-format'),
            slider: pick('#sec-slider_pager input[type=range]'),
            pagerPrev: pick('#touch-pager [data-bpu-step=prev]'),
            sidebarRail: pick('.bpu-sidebar-toggle[data-bpu-toggle=rail]'),
            errLink: pick('#err-box a'),
          };
        });
        const shotBtn = await page.locator('#sec-buttons').screenshot({ animations: 'disabled' });
        const shotFields = await page.locator('#sec-fields_validation').screenshot({ animations: 'disabled' });
        await page.close();
        return { metrics, shotBtn, shotFields };
      };

      const withoutTouch = await measureDesktop(baseCss);
      const withTouch = await measureDesktop(fullCss);

      assert.equal(withTouch.metrics.coarse, false, 'desktop context must report pointer: fine (not coarse)');
      assert.deepEqual(withTouch.metrics, withoutTouch.metrics, 'touch.css must not alter desktop mouse control dimensions or font sizes');

      for (const [label, aBuf, bBuf] of [
        ['desktop buttons', withoutTouch.shotBtn, withTouch.shotBtn],
        ['desktop fields', withoutTouch.shotFields, withTouch.shotFields],
      ]) {
        const a = PNG.sync.read(aBuf), b = PNG.sync.read(bBuf);
        assert.equal(a.width, b.width, `${label} width changed on mouse`);
        assert.equal(a.height, b.height, `${label} height changed on mouse`);
        const diff = pixelmatch(a.data, b.data, null, a.width, a.height, { threshold: 0 });
        assert.equal(diff, 0, `${label} had ${diff} changed pixels on mouse`);
      }
      fs.writeFileSync(path.join(shotDir, 'desktop-1280-mouse-fields.png'), withTouch.shotFields);
      await ctx.close();
    }

    // =========================================================================
    // PART 2: Real coarse pointer (hasTouch: true) tap targets, 16px editing,
    //         overlap check, interactions, toast safe areas, keyboard focus, axe
    // =========================================================================
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' });
      const page = await ctx.newPage();
      track(page);
      page.setDefaultTimeout(4000);
      await page.setContent(wrapDoc(rendered.harness, fullCss, 'Touch Ergonomics Gate'));
      for (const js of scripts) await page.addScriptTag({ content: js });
      await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
      await frame(page);

      const env = await page.evaluate(() => ({
        coarse: matchMedia('(pointer: coarse)').matches,
        touchPoints: navigator.maxTouchPoints,
      }));
      assert.equal(env.coarse, true, 'Chromium hasTouch context must match @media (pointer: coarse)');
      assert(env.touchPoints > 0, 'Chromium hasTouch context must expose maxTouchPoints > 0');

      // Toast safe areas: auto-delivered toast + second toast stacked, LTR & RTL
      assert(await page.locator('#demo-toast-1 .bpu-toast').isVisible());
      await page.locator('#open-toast-2').tap();
      await frame(page);
      assert(await page.locator('#demo-toast-2 .bpu-toast').isVisible());

      // Check toast close buttons & link >= 44px
      const toastDims = await page.evaluate(() => {
        const close1 = document.querySelector('#demo-toast-1 [data-bpu-overlay-dismiss]').getBoundingClientRect();
        const link1 = document.querySelector('#demo-toast-1 .bpu-toast-link').getBoundingClientRect();
        return { closeW: close1.width, closeH: close1.height, linkH: link1.height };
      });
      assert(toastDims.closeW >= 43.5 && toastDims.closeH >= 43.5, `toast close target too small: ${JSON.stringify(toastDims)}`);
      assert(toastDims.linkH >= 43.5, `toast link target too small: ${JSON.stringify(toastDims)}`);

      // Simulate display cutout & home indicator safe-area insets in LTR
      const ltrSafe = await page.evaluate(() => {
        const toasts = [...document.querySelectorAll('.bpu-toast')];
        for (const el of toasts) {
          el.style.setProperty('--bpu-safe-top', '44px');
          el.style.setProperty('--bpu-safe-right', '20px');
          el.style.setProperty('--bpu-safe-bottom', '34px');
          el.style.setProperty('--bpu-safe-left', '24px');
        }
        const r1 = document.querySelector('#demo-toast-1 .bpu-toast').getBoundingClientRect();
        const r2 = document.querySelector('#demo-toast-2 .bpu-toast').getBoundingClientRect();
        return {
          vw: innerWidth, vh: innerHeight,
          t1BottomGap: Math.round(innerHeight - r1.bottom),
          t1RightGap: Math.round(innerWidth - r1.right),
          stackGap: Math.round(r1.top - r2.bottom),
          t2Top: Math.round(r2.top),
        };
      });
      assert(ltrSafe.t1BottomGap >= 49, `toast must clear 16px + 34px bottom safe area, got ${ltrSafe.t1BottomGap}px`);
      assert(ltrSafe.t1RightGap >= 35, `LTR toast must clear 16px + 20px right safe area, got ${ltrSafe.t1RightGap}px`);
      assert(ltrSafe.stackGap >= 8, `stacked toasts must not overlap, gap=${ltrSafe.stackGap}px`);

      await page.screenshot({ path: path.join(shotDir, 'phone-390-light-toast-safe.png'), animations: 'disabled' });

      // Verify RTL toast safe-area clearance on inline-end (physical left edge)
      const rtlSafe = await page.evaluate(() => {
        document.documentElement.dir = 'rtl';
        const r1 = document.querySelector('#demo-toast-1 .bpu-toast').getBoundingClientRect();
        document.documentElement.dir = 'ltr';
        return { leftGap: Math.round(r1.left) };
      });
      assert(rtlSafe.leftGap >= 39, `RTL toast must clear 16px + 24px left safe area, got ${rtlSafe.leftGap}px`);

      // Dismiss both toasts via real tap
      await page.locator('#demo-toast-1 [data-bpu-overlay-dismiss]').tap();
      await page.locator('#demo-toast-2 [data-bpu-overlay-dismiss]').tap();
      await frame(page);
      assert.equal(await page.locator('.bpu-toast:popover-open').count(), 0);

      // Verify tap targets >= 44px across standard & compact density, buttons, pager, slider, fields, validation, sidebar
      const targetCheck = await page.evaluate(() => {
        const checks = [
          ['btn-sm', '#btn-sm', 44, 44],
          ['btn-md', '#btn-md', 44, 44],
          ['btn-lg', '#btn-lg', 44, 48],
          ['btn-icon-sm', '#btn-icon-sm', 44, 44],
          ['btn-icon-md', '#btn-icon-md', 44, 44],
          ['link', '#lnk-docs', 44, 44],
          ['button_group btn', '#sec-buttons .bpu-button-group .bpu-btn', 44, 44],
          ['toggle_group item', '#sec-buttons .bpu-toggle', 44, 44],
          ['segments option', '#sec-buttons .bpu-segments label', 44, 44],
          ['compact btn sm', '#cmp-btn', 44, 44],
          ['compact icon sm', '#cmp-icon', 44, 44],
          ['compact input sm', '#cmp-input', 44, 44],
          ['compact checkbox', '#sec-compact .bpu-choice', 44, 44],
          ['slider range', '#sec-slider_pager input[type=range]', 100, 44],
          ['pager prev', '#touch-pager [data-bpu-step=prev]', 44, 44],
          ['pager next', '#touch-pager [data-bpu-step=next]', 44, 44],
          ['breadcrumb link', '#sec-slider_pager a.bpu-crumb', 44, 44],
          ['breadcrumb ellipsis', '#sec-slider_pager button.bpu-crumb', 44, 44],
          ['carousel next', '#sec-slider_pager .bpu-carousel-step[data-bpu-slide=next]', 44, 44],
          ['error_summary link', '#err-box a', 44, 44],
          ['input sm', '#f-title', 100, 44],
          ['input lg', '#f-lg', 100, 48],
          ['select sm', '#f-format', 100, 44],
          ['input_group input', '#f-pass', 100, 44],
          ['input_group reveal', '#sec-fields_validation [data-bpu-reveal]', 44, 44],
          ['textarea', '#f-notes', 100, 88],
          ['combobox input', '#f-studio', 100, 44],
          ['combobox toggle', '#sec-fields_validation .bpu-combobox-toggle', 44, 44],
          ['multi_select trigger sm', '#f-crew-trigger', 100, 44],
          ['otp slot', '#sec-fields_validation .bpu-otp-slot', 28, 44],
          ['file keep checkbox', '#sec-fields_validation .bpu-file-keep', 44, 44],
          ['date_picker open', '#sec-fields_validation .bpu-picker .bpu-picker-open', 44, 44],
          ['date_picker range open', '#sec-fields_validation .bpu-input[data-bpu-range] .bpu-picker-open', 44, 44],
          ['radio choice', '#f-tier .bpu-choice', 100, 44],
          ['switch choice', '#sec-fields_validation .bpu-choice[data-kind=switch]', 100, 44],
          ['checkbox choice', '#sec-fields_validation .bpu-choice-field .bpu-choice', 100, 44],
          ['person inline select', '#f-role', 44, 44],
          ['alert dismiss', '#sec-overlays .bpu-alert-dismiss', 44, 44],
          ['sidebar drawer toggle', '#sec-sidebar .bpu-sidebar-toggle[data-bpu-toggle=drawer]', 44, 44],
        ];
        const failures = [];
        for (const [label, sel, minW, minH] of checks) {
          const el = document.querySelector(sel);
          if (!el) { failures.push(`${label}: missing selector ${sel}`); continue; }
          const r = el.getBoundingClientRect();
          if (r.width < minW - 0.5 || r.height < minH - 0.5) {
            failures.push(`${label} (${sel}): ${Math.round(r.width * 10) / 10}x${Math.round(r.height * 10) / 10} < ${minW}x${minH}`);
          }
        }
        const sliderThumb = getComputedStyle(document.querySelector('#sec-slider_pager input[type=range]')).getPropertyValue('--bpu-thumb').trim();
        if (parseFloat(sliderThumb) < 26) failures.push(`slider --bpu-thumb too small: ${sliderThumb}`);
        return failures;
      });
      assert.deepEqual(targetCheck, [], 'Coarse tap target failures:\n' + targetCheck.join('\n'));

      // Verify 16px editing floor on every editable input, select, textarea
      const fontFailures = await page.evaluate(() => {
        const bad = [];
        const sel = 'input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]):not([type=color]), select, textarea';
        for (const el of document.querySelectorAll(sel)) {
          if (typeof el.checkVisibility === 'function' && !el.checkVisibility({ opacityProperty: false })) continue;
          const fs = parseFloat(getComputedStyle(el).fontSize);
          if (fs < 15.9) bad.push(`${el.id || el.name || el.className}: ${fs}px`);
        }
        return bad;
      });
      assert.deepEqual(fontFailures, [], 'Editable controls below 16px (causes iOS zoom): ' + fontFailures.join(', '));

      // Verify no overlapping sibling interactive targets inside harness sections
      const overlapFailures = await page.evaluate(() => {
        const bad = [];
        const sel = 'button, a[href], input:not([type=hidden]), select, textarea, summary, label.bpu-choice, label.bpu-toggle, .bpu-segments label';
        for (const sec of document.querySelectorAll('.sec')) {
          const items = [...sec.querySelectorAll(sel)].filter(el => {
            if (el.classList.contains('bpu-sr')) return false;
            if (el.matches('input') && el.closest('label.bpu-choice, label.bpu-toggle, .bpu-segments label')) return false;
            if (typeof el.checkVisibility === 'function' && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
            const r = el.getBoundingClientRect();
            return r.width > 1 && r.height > 1;
          }).map(el => ({ el, r: el.getBoundingClientRect() }));

          for (let i = 0; i < items.length; i++) {
            for (let j = i + 1; j < items.length; j++) {
              const a = items[i], b = items[j];
              if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
              // Intentional composite input + padded end button (combobox toggle / date picker calendar button)
              if (a.el.closest('.bpu-input') && a.el.closest('.bpu-input') === b.el.closest('.bpu-input') &&
                  (a.el.matches('.bpu-combobox-toggle,.bpu-picker-open') || b.el.matches('.bpu-combobox-toggle,.bpu-picker-open'))) continue;
              const ox = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
              const oy = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
              if (ox > 1.5 && oy > 1.5) {
                bad.push(`${sec.id}: ${a.el.tagName}.${a.el.className} overlaps ${b.el.tagName}.${b.el.className} by ${Math.round(ox)}x${Math.round(oy)}px`);
              }
            }
          }
        }
        // Specifically verify consecutive error summary links have vertical separation (zero crowding/overlap)
        const links = [...document.querySelectorAll('#err-box a')].map(a => a.getBoundingClientRect());
        for (let i = 1; i < links.length; i++) {
          const gap = links[i].top - links[i - 1].bottom;
          if (gap < 2) bad.push(`error_summary links crowded: gap=${Math.round(gap * 10) / 10}px`);
        }
        return bad;
      });
      assert.deepEqual(overlapFailures, [], 'Overlapping or crowded touch targets:\n' + overlapFailures.join('\n'));

      // Real touch interactions: error_summary jump, password reveal, multi_select, drawer/sheet/command close, sidebar drawer, pager
      await page.locator('#err-box a[href="#f-title"]').tap();
      assert.equal(await page.evaluate(() => document.activeElement.id), 'f-title');

      await page.locator('#sec-fields_validation [data-bpu-reveal]').tap();
      assert.equal(await page.locator('#f-pass').getAttribute('type'), 'text');
      await page.locator('#sec-fields_validation [data-bpu-reveal]').tap();
      assert.equal(await page.locator('#f-pass').getAttribute('type'), 'password');

      await page.locator('#f-crew-trigger').tap();
      await frame(page);
      assert(await page.locator('#f-crew-panel').evaluate(el => el.matches(':popover-open')));
      const msMetrics = await page.evaluate(() => {
        const search = document.querySelector('#f-crew-panel input[type=search]');
        const opt = document.querySelector('#f-crew-panel .bpu-multi-select-option').getBoundingClientRect();
        const clear = document.querySelector('#f-crew-panel [data-bpu-clear]').getBoundingClientRect();
        return { searchFs: parseFloat(getComputedStyle(search).fontSize), optH: opt.height, clearH: clear.height };
      });
      assert(msMetrics.searchFs >= 16, `multi_select search font < 16px: ${msMetrics.searchFs}`);
      assert(msMetrics.optH >= 43.5, `multi_select option height < 44px: ${msMetrics.optH}`);
      assert(msMetrics.clearH >= 43.5, `multi_select clear height < 44px: ${msMetrics.clearH}`);
      await page.locator('#f-crew-panel .bpu-multi-select-option').first().tap();
      assert.equal(await page.textContent('#f-crew-count [data-bpu-selected]'), '1');
      await page.keyboard.press('Escape');

      // Open drawer, verify handle & close button >= 44px, capture screenshot, tap close
      await page.locator('#sec-overlays [data-bpu-overlay="drawer"] > [data-bpu-opener]').tap();
      await frame(page);
      const drawerDims = await page.evaluate(() => {
        const close = document.querySelector('.bpu-drawer[open] [data-bpu-overlay-dismiss]').getBoundingClientRect();
        const handle = document.querySelector('.bpu-drawer[open] .bpu-drawer-handle').getBoundingClientRect();
        return { closeW: close.width, closeH: close.height, handleH: handle.height, overlap: handle.bottom - close.top };
      });
      assert(drawerDims.closeW >= 43.5 && drawerDims.closeH >= 43.5, `drawer close < 44px: ${JSON.stringify(drawerDims)}`);
      assert(drawerDims.handleH >= 43.5, `drawer handle < 44px: ${JSON.stringify(drawerDims)}`);
      assert(drawerDims.overlap <= 1, `drawer handle overlaps close button by ${drawerDims.overlap}px`);
      await page.screenshot({ path: path.join(shotDir, 'phone-390-light-drawer.png'), animations: 'disabled' });
      await page.locator('.bpu-drawer[open] [data-bpu-overlay-dismiss]').tap();
      await frame(page);
      assert.equal(await page.locator('.bpu-drawer[open]').count(), 0);

      // Open sheet, verify close button >= 44px, tap close
      await page.locator('#sec-overlays [data-bpu-overlay="sheet"] > [data-bpu-opener]').tap();
      await frame(page);
      const sheetClose = await page.locator('.bpu-sheet[open] [data-bpu-overlay-dismiss]').boundingBox();
      assert(sheetClose.width >= 43.5 && sheetClose.height >= 43.5, `sheet close < 44px: ${JSON.stringify(sheetClose)}`);
      await page.locator('.bpu-sheet[open] [data-bpu-overlay-dismiss]').tap();
      await frame(page);
      assert.equal(await page.locator('.bpu-sheet[open]').count(), 0);

      // Open command palette, verify 16px input & 44px close & 44px items, tap close
      await page.locator('#sec-overlays [data-bpu-overlay="command"] > [data-bpu-opener]').tap();
      await frame(page);
      const cmdMetrics = await page.evaluate(() => {
        const input = document.querySelector('.bpu-command[open] .bpu-command-input');
        const close = document.querySelector('.bpu-command[open] [data-bpu-overlay-dismiss]').getBoundingClientRect();
        const item = document.querySelector('.bpu-command[open] .bpu-menu-item').getBoundingClientRect();
        return { fs: parseFloat(getComputedStyle(input).fontSize), closeW: close.width, closeH: close.height, itemH: item.height };
      });
      assert(cmdMetrics.fs >= 16, `command input font < 16px: ${cmdMetrics.fs}`);
      assert(cmdMetrics.closeW >= 43.5 && cmdMetrics.closeH >= 43.5, `command close < 44px: ${JSON.stringify(cmdMetrics)}`);
      assert(cmdMetrics.itemH >= 43.5, `command item < 44px: ${JSON.stringify(cmdMetrics)}`);
      await page.locator('.bpu-command[open] [data-bpu-overlay-dismiss]').tap();
      await frame(page);
      assert.equal(await page.locator('.bpu-command[open]').count(), 0);

      // Open sidebar drawer, verify nav links >= 44px, capture screenshot, close
      await page.locator('#sec-sidebar .bpu-sidebar-toggle[data-bpu-toggle="drawer"]').scrollIntoViewIfNeeded();
      await page.locator('#sec-sidebar .bpu-sidebar-toggle[data-bpu-toggle="drawer"]').tap();
      await frame(page);
      const navLinkH = await page.evaluate(() =>
        Math.min(...[...document.querySelectorAll('#sec-sidebar .bpu-nav-link')].map(el => el.getBoundingClientRect().height))
      );
      assert(navLinkH >= 43.5, `sidebar nav link height < 44px: ${navLinkH}`);
      await page.screenshot({ path: path.join(shotDir, 'phone-390-light-sidebar.png'), animations: 'disabled' });
      await page.keyboard.press('Escape');
      await frame(page);

      // Keyboard focus under touch (hybrid keyboard + touch device)
      await page.locator('#btn-sm').focus();
      await page.keyboard.press('Tab');
      const focusRing = await page.evaluate(() => {
        const el = document.activeElement;
        const s = getComputedStyle(el);
        return { id: el.id, outlineStyle: s.outlineStyle, outlineWidth: parseFloat(s.outlineWidth) };
      });
      assert.equal(focusRing.id, 'btn-md');
      assert(focusRing.outlineStyle !== 'none' && focusRing.outlineWidth >= 2, `keyboard focus ring missing on touch device: ${JSON.stringify(focusRing)}`);

      // Turbo before-cache cleanup with open toast
      await page.locator('#open-toast-2').tap();
      await frame(page);
      assert(await page.locator('#demo-toast-2 .bpu-toast').isVisible());
      await page.evaluate(() => document.dispatchEvent(new CustomEvent('turbo:before-cache')));
      await frame(page);
      assert.equal(await page.locator('.bpu-toast:popover-open').count(), 0, 'turbo:before-cache must dismiss open toasts');

      // Capture phone 390 light + dark screenshots and run axe WCAG 2.1 A/AA in both schemes
      for (const theme of ['light', 'dark']) {
        await page.evaluate(t => {
          const m = document.querySelector('main');
          if (t === 'dark') m.setAttribute('data-theme', 'dark');
          else m.removeAttribute('data-theme');
        }, theme);
        await frame(page);
        await page.locator('#sec-fields_validation').screenshot({
          path: path.join(shotDir, `phone-390-${theme}-fields.png`), animations: 'disabled'
        });
        await page.locator('#sec-slider_pager').screenshot({
          path: path.join(shotDir, `phone-390-${theme}-slider-pager.png`), animations: 'disabled'
        });
        const violations = await page.evaluate(async () => (await axe.run(document, {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }
        })).violations.map(v => [v.id, v.nodes.slice(0, 3).map(n => n.target[0]), v.nodes[0].failureSummary]));
        assert.deepEqual(violations, [], `axe violations in ${theme} touch mode: ${JSON.stringify(violations, null, 2)}`);
      }
      await page.evaluate(() => document.querySelector('main').removeAttribute('data-theme'));

      // Check wide touch tablet (1040px) for numbered pager buttons and rail sidebar toggle >= 44px
      await page.setViewportSize({ width: 1040, height: 900 });
      await frame(page);
      const tabletMetrics = await page.evaluate(() => {
        const rail = document.querySelector('#sec-sidebar .bpu-sidebar-toggle[data-bpu-toggle=rail]').getBoundingClientRect();
        const pages = [...document.querySelectorAll('#touch-pager .bpu-pages-list .bpu-page')].map(el => el.getBoundingClientRect());
        return {
          railW: rail.width, railH: rail.height,
          pageCount: pages.length,
          minPageW: Math.min(...pages.map(r => r.width)),
          minPageH: Math.min(...pages.map(r => r.height)),
        };
      });
      assert(tabletMetrics.railW >= 43.5 && tabletMetrics.railH >= 43.5, `sidebar rail toggle < 44px: ${JSON.stringify(tabletMetrics)}`);
      assert(tabletMetrics.pageCount >= 5, 'numbered pager should show page numbers at 768px');
      assert(tabletMetrics.minPageW >= 43.5 && tabletMetrics.minPageH >= 43.5, `numbered page buttons < 44px: ${JSON.stringify(tabletMetrics)}`);

      // Small phone 320px screenshot
      await page.setViewportSize({ width: 320, height: 700 });
      await frame(page);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'harness overflows at 320px');
      await page.locator('#sec-fields_validation').screenshot({
        path: path.join(shotDir, 'phone-320-light-fields.png'), animations: 'disabled'
      });
      await ctx.close();
    }

    // =========================================================================
    // PART 3: Full existing catalog across narrow widths (320, 360, 375, 390, 1024)
    // =========================================================================
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' });
      const page = await ctx.newPage();
      track(page);
      await page.setContent(wrapDoc(rendered.catalog, fullCss, 'Full Catalog Touch Sweep'));
      for (const js of scripts) await page.addScriptTag({ content: js });
      await frame(page);

      // Verify zero editable controls < 16px across the ENTIRE catalog
      const catalogSmallFonts = await page.evaluate(() => {
        const bad = [];
        const sel = 'input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]):not([type=color]), select, textarea';
        for (const el of document.querySelectorAll(sel)) {
          const closedDetails = el.closest('details:not([open])');
          if (closedDetails && !el.closest('summary')) continue;
          if (typeof el.checkVisibility === 'function' && !el.checkVisibility({ opacityProperty: false })) continue;
          const fs = parseFloat(getComputedStyle(el).fontSize);
          if (fs < 15.9) bad.push(`${el.closest('[data-component]')?.dataset.component}:${el.tagName}:${fs}px`);
        }
        return bad;
      });
      assert.deepEqual(catalogSmallFonts, [], 'Catalog editing controls below 16px: ' + catalogSmallFonts.join(', '));

      // Verify zero horizontal overflow across all narrow phone widths + desktop touch
      for (const width of [320, 360, 375, 390, 1024]) {
        await page.setViewportSize({ width, height: 844 });
        await frame(page);
        const overflow = await page.evaluate(() => {
          const bad = [];
          for (const sec of document.querySelectorAll('[data-component]')) {
            if (sec.scrollWidth > sec.clientWidth + 1) {
              bad.push(`${sec.dataset.component} (+${Math.round(sec.scrollWidth - sec.clientWidth)}px)`);
            }
          }
          return { docDelta: Math.round(document.documentElement.scrollWidth - innerWidth), bad };
        });
        assert(overflow.docDelta <= 1, `Catalog document overflows at ${width}px by ${overflow.docDelta}px`);
        assert.deepEqual(overflow.bad, [], `Catalog sections overflow at ${width}px: ${overflow.bad.join(', ')}`);
      }
      await ctx.close();
    }

    assert.deepEqual(errors, [], 'Runtime page/console errors:\n' + errors.join('\n'));
    console.log(`PASS: touch ergonomics gate (${rendered.count} catalog components, narrow 320-1024px, 44px targets, 16px editing, toast safe areas, zero mouse diff, axe WCAG A/AA, screenshots -> ${path.relative(root, shotDir)})`);
  } finally {
    await browser.close();
  }
})().catch(err => {
  console.error(err);
  process.exit(1);
});
