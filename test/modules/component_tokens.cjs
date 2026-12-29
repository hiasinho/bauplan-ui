// ENGINE=chromium|firefox|webkit SHOTS=1 node test/modules/component_tokens.cjs
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const engine = process.env.ENGINE || 'chromium';
const Theme = require('../../assets/theme.js');
const manifest = require('../../assets/component-tokens.json');
const fixture = JSON.parse(execFileSync('bundle',['exec','ruby','-r','./lib/bauplan_ui','-e',`
  sample = {ui: :stack, gap: :md, children: [
    {ui: :text, role: :heading, text: "Drawing index"},
    {ui: :button, label: "Review", variant: :primary},
    BauplanUI.example(:chart)
  ]}
  puts JSON.generate(css: BauplanUI.asset("css"), html: BauplanUI.render(sample))
`]));

// A project renderer owns the plot, scales, state selectors and words; only its design roles come from BauplanUI.
const statuses = [
  ['positive', 'Released', 18], ['accent', 'In review', 9], ['warning', 'Awaiting structural coordination sign-off', 7],
  ['danger', 'Blocked', 4], ['neutral', 'Not started', 3]
];
const registerCSS = `
  #register {max-inline-size:34rem;margin:0 auto;padding:var(--bpu-pad);border-radius:var(--bpu-radius);
    color:var(--bpu-ink);background:var(--bpu-inset)}
  #register h2 {margin:0;font-size:var(--bpu-size-heading);font-weight:var(--bpu-weight-heading)}
  #register ul {display:grid;gap:var(--bpu-space-sm);list-style:none;padding:0;margin:var(--bpu-space-md) 0}
  #register li {display:grid;align-items:start;gap:var(--bpu-space-xs);grid-template-columns:minmax(0,1fr) auto}
  #register .status-label {justify-self:start;overflow-wrap:anywhere;border-radius:var(--bpu-corner);
    color:var(--register-status);background:var(--register-surface);padding:2px var(--bpu-space-sm)}
  #register .status-bar {grid-column:1/-1;block-size:8px;inline-size:var(--register-share);
    border-radius:var(--bpu-pill);background:var(--register-status)}
  #register summary {cursor:pointer;padding:var(--bpu-space-sm);min-block-size:max(44px,var(--bpu-control-height))}
  #register summary:focus-visible {outline:var(--bpu-focus-ring);outline-offset:var(--bpu-focus-offset)}
  #register p {margin:var(--bpu-space-xs) 0 0}
  ${statuses.map(([tone]) => `#register [data-register-status=${tone}] {
    --register-status:var(--bpu-status-${tone});--register-surface:var(--bpu-status-${tone}-surface)}`).join('\n')}`;
const register = `<figure id="register" data-density="compact" aria-labelledby="register-title">
    <figcaption><h2 id="register-title">Drawing release by status</h2></figcaption>
    <ul role="list">${statuses.map(([tone, label, count]) => `<li data-register-status="${tone}">
      <span class="status-label">${label}</span><span>${count}</span>
      <span aria-hidden="true" class="status-bar" style="--register-share:${count / 18 * 100}%"></span>
    </li>`).join('')}</ul>
    <details><summary>How to read this chart</summary><p>Blocked drawings need a new model export before release.</p></details>
  </figure>`;

(async () => {
  const browser = await require('playwright-core')[engine].launch(engine === 'chromium'
    ? {executablePath: process.env.CHROME || '/usr/bin/google-chrome'} : {});
  try {
    const page = await browser.newPage({reducedMotion:'reduce'});
    await page.setContent(`<style>${fixture.css}</style><style id="theme"></style>
      <style>
        #lane {background:var(--bpu-paper);color:var(--bpu-ink);padding:var(--bpu-pad);border-radius:var(--bpu-radius)}
        #lane:hover {background:var(--bpu-hover)}
        #label {font-size:var(--bpu-size-heading);font-weight:var(--bpu-weight-heading);
          letter-spacing:var(--bpu-tracking-heading);line-height:var(--bpu-leading-text)}
        #chip:focus-visible {outline:var(--bpu-focus-ring);outline-offset:var(--bpu-focus-offset)}
        ${registerCSS}
      </style>
      <body class="bpu"><main><section id="lane"><div id="label">Drawing index</div>
      <button id="chip">View</button>${fixture.html}${register}</section></main></body>`);
    const lane = page.locator('#lane');
    const dimensions = {compact:[3,16],standard:[4,22],comfortable:[5,26]};
    const innerDensity = {compact:'comfortable',standard:'compact',comfortable:'standard'};
    await page.mouse.move(0,0);
    for (const settings of [null, {}, {accent:'#ffe800',surface:'warm',font:'mono',shadow:'none',radius:0},
      {accent:'#142222',surface:'cool',font:'system',radius:8,density:'comfortable'}]) {
      await page.locator('#theme').evaluate((style, css) => style.textContent=css, settings ? Theme.compile(settings) : '');
      for (const scheme of ['light','dark']) for (const density of Object.keys(dimensions)) {
        const plotDensity = innerDensity[density];
        await lane.evaluate((el,{scheme,density,plotDensity}) => {
          el.dataset.theme = scheme;
          el.dataset.density = density;
          el.querySelector('#register').dataset.density = plotDensity;
        }, {scheme,density,plotDensity});
        const data = await page.evaluate(names => {
          const el=document.querySelector('#lane'), css=getComputedStyle(el);
          const read = key => css.getPropertyValue('--bpu-'+key).trim();
          const style = selector=>getComputedStyle(document.querySelector(selector));
          const heading = s => [s.fontSize,s.fontWeight,s.lineHeight,s.letterSpacing];
          const probe=document.createElement('span');
          el.append(probe);
          const toHex = swatch => {
            const ctx=document.createElement('canvas').getContext('2d');
            ctx.fillStyle=swatch;
            ctx.fillRect(0,0,1,1);
            return '#' + Array.from(ctx.getImageData(0,0,1,1).data.slice(0,3), c=>c.toString(16).padStart(2,'0')).join('');
          };
          const color = key => {
            probe.style.color='var(--bpu-'+key+')';
            return toHex(getComputedStyle(probe).color);
          };
          const plot = style('#register');
          const status = Array.from(document.querySelectorAll('#register li'), row => {
            const label = getComputedStyle(row.querySelector('.status-label'));
            const bar = getComputedStyle(row.querySelector('.status-bar'));
            return [row.dataset.registerStatus, toHex(label.color), toHex(label.backgroundColor), toHex(bar.backgroundColor)];
          });
          const palette=Array.from({length:6},(_,i)=>color('chart-'+(i+1)));
          const report={
            missing:names.filter(name=>!css.getPropertyValue(name).trim()),
            native:heading(style('.bpu-text')), custom:heading(style('#label')),
            gap:style('.bpu-stack').gap, padding:css.paddingTop,
            ink:css.color, nativeInk:style('.bpu-text').color, motion:read('duration-fast'),
            pairs:['good','warn','bad','accent','solid'].map(k=>[color(k),color('on-'+k)]),
            palette, surfaces:[color('paper'),color('canvas')], hover:color('hover'),
            inset:toHex(plot.backgroundColor), subtle:color('subtle'), plotInk:toHex(plot.color), status,
            plotPadding:plot.paddingTop,
            primary:style('.bpu-btn').backgroundColor, chart:style('[data-bpu-c="1"]').getPropertyValue('--c').trim()
          };
          probe.remove();
          return report;
        }, Object.keys(manifest));
        const [unit,pad] = dimensions[density];
        assert.deepEqual(data.missing,[]);
        assert.deepEqual(data.native,data.custom);
        assert.equal(data.ink,data.nativeInk);
        assert.equal(data.motion,'0ms');
        assert.equal(data.gap,unit*3+'px');
        assert.equal(data.padding,pad+'px');
        assert.equal(data.plotPadding, dimensions[plotDensity][1]+'px');
        assert.notEqual(data.inset, data.subtle);
        assert(Theme.contrast(data.plotInk, data.inset) >= 4.5, 'inset text in ' + scheme);
        for (const [tone, fg, bg, mark] of data.status) {
          assert.equal(mark, fg, tone + ' chart mark matches its legend');
          assert.notEqual(bg, data.surfaces[0], tone + ' is tinted');
          assert(Theme.contrast(fg, bg) >= 4.5, `${tone} status text in ${scheme}: ${fg} on ${bg}`);
          for (const surface of [...data.surfaces, data.inset])
            assert(Theme.contrast(mark, surface) >= 3, `${tone} chart mark in ${scheme}: ${mark} on ${surface}`);
        }
        await lane.hover();
        const hover = await lane.evaluate(el=>getComputedStyle(el).backgroundColor);
        assert.equal(hover,'rgb('+data.hover.slice(1).match(/../g).map(c=>parseInt(c,16)).join(', ')+')');
        await page.mouse.move(0,0);
        assert.equal(data.chart.toLowerCase(),data.palette[0]);
        for(const [bg,fg] of data.pairs) assert(Theme.contrast(fg,bg)>=4.5, fg+' on '+bg);
        for(const c of data.palette) for(const bg of data.surfaces)
          assert(Theme.contrast(c,bg)>=3, c+' vs '+bg+' '+scheme);
        assert.equal(data.primary,'rgb('+data.palette[0].slice(1).match(/../g).map(c=>parseInt(c,16)).join(', ')+')');
      }
    }
    const tab = engine === 'webkit' ? 'Alt+Tab' : 'Tab';
    await page.keyboard.press(tab);
    const outline = () => page.evaluate(()=>getComputedStyle(document.activeElement).outline);
    assert(await page.locator('#chip:focus-visible').count());
    const custom = await outline();
    assert(custom.includes('solid'));
    await page.keyboard.press(tab);
    assert(await page.locator('.bpu-btn:focus-visible').count());
    assert.equal(await outline(), custom);
    await page.emulateMedia({reducedMotion:'no-preference'});
    assert.notEqual(await lane.evaluate(el=>getComputedStyle(el).getPropertyValue('--bpu-duration-fast').trim()),'0ms');
    await page.close();

    for (const phone of [false, true]) for (const scheme of ['light', 'dark']) {
      const preview = await browser.newPage({reducedMotion: 'reduce', hasTouch: phone,
        isMobile: phone && engine !== 'firefox', colorScheme: scheme,
        viewport: phone ? {width: 320, height: 720} : {width: 1000, height: 750}});
      await preview.setContent(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width, initial-scale=1">
        <style>${fixture.css}${Theme.compile({accent:'#315dc4',surface:'cool'})}${registerCSS}
          main {padding:var(--bpu-pad);max-inline-size:39rem;margin-inline:auto}</style>
        <body class="bpu" data-theme="${scheme}"><main>${register}</main></body>`);
      const plot = preview.locator('#register');
      assert(await plot.evaluate(el => el.scrollWidth === el.clientWidth));
      await preview.keyboard.press(tab);
      const summary = plot.locator('summary');
      assert(await summary.evaluate(el => el.matches(':focus-visible') && getComputedStyle(el).outlineStyle === 'solid'));
      await preview.keyboard.press('Enter');
      assert(await plot.locator('details[open] p').isVisible());
      assert(await preview.evaluate(() => document.documentElement.scrollWidth === innerWidth));
      if (phone) assert((await summary.boundingBox()).height >= 44);
      if (process.env.SHOTS) await preview.screenshot({path: `build/210-tokens/${engine}-${phone ? 'phone' : 'desktop'}-${scheme}-open.png`});
      await preview.close();
    }
    console.log(`Public tokens (${engine}): nested theme and density, focus, reduced motion, inset and chart/status contrast`);
  } finally { await browser.close(); }
})().catch(err=>{console.error(err);process.exitCode=1;});
