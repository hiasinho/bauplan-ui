const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {chromium} = require('playwright-core');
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
(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROME || '/usr/bin/google-chrome'});
  try {
    const page = await browser.newPage({reducedMotion:'reduce'});
    await page.setContent(`<style>${fixture.css}</style><style id="theme"></style>
      <style>
        #lane {background:var(--bpu-paper);color:var(--bpu-ink);padding:var(--bpu-pad);border-radius:var(--bpu-radius)}
        #lane:hover {background:var(--bpu-hover)}
        #label {font-size:var(--bpu-size-heading);font-weight:var(--bpu-weight-heading);
          letter-spacing:var(--bpu-tracking-heading);line-height:var(--bpu-leading-text)}
        #chip:focus-visible {outline:var(--bpu-focus-ring);outline-offset:var(--bpu-focus-offset)}
      </style>
      <body class="bpu"><main><section id="lane"><div id="label">Drawing index</div>
      <button id="chip">View</button>${fixture.html}</section></main></body>`);
    const lane = page.locator('#lane');
    await page.mouse.move(0,0);
    for (const settings of [{},{accent:'#ffe800',surface:'warm',font:'mono',shadow:'none',radius:0},
      {accent:'#142222',surface:'cool',font:'system',radius:8,density:'comfortable'}]) {
      await page.locator('#theme').evaluate((style, css) => style.textContent=css, Theme.compile(settings));
      for (const scheme of ['light','dark']) for (const density of ['compact','standard','comfortable']) {
        await lane.evaluate((el,{scheme,density})=>{el.dataset.theme=scheme;el.dataset.density=density;},{scheme,density});
        const data = await page.evaluate(names => {
          const el=document.querySelector('#lane'), css=getComputedStyle(el);
          const read = key => css.getPropertyValue('--bpu-'+key).trim();
          const style = selector=>getComputedStyle(document.querySelector(selector));
          const heading = s => [s.fontSize,s.fontWeight,s.lineHeight,s.letterSpacing];
          const probe=document.createElement('span');
          el.append(probe);
          const color = key => {
            probe.style.color='var(--bpu-'+key+')';
            const swatch=getComputedStyle(probe).color;
            const ctx=document.createElement('canvas').getContext('2d');
            ctx.fillStyle=swatch;
            ctx.fillRect(0,0,1,1);
            return '#' + Array.from(ctx.getImageData(0,0,1,1).data.slice(0,3), c=>c.toString(16).padStart(2,'0')).join('');
          };
          const palette=Array.from({length:6},(_,i)=>color('chart-'+(i+1)));
          const report={
            missing:names.filter(name=>!css.getPropertyValue(name).trim()),
            native:heading(style('.bpu-text')), custom:heading(style('#label')),
            gap:style('.bpu-stack').gap, padding:css.paddingTop,
            ink:css.color, nativeInk:style('.bpu-text').color, motion:read('duration-fast'),
            pairs:['good','warn','bad','accent','solid'].map(k=>[color(k),color('on-'+k)]),
            palette, surfaces:[color('paper'),color('canvas')], hover:color('hover'),
            primary:style('.bpu-btn').backgroundColor, chart:style('[data-bpu-c="1"]').getPropertyValue('--c').trim()
          };
          probe.remove();
          return report;
        }, Object.keys(manifest));
        const [unit,pad] = {compact:[3,16],standard:[4,22],comfortable:[5,26]}[density];
        assert.deepEqual(data.missing,[]);
        assert.deepEqual(data.native,data.custom);
        assert.equal(data.ink,data.nativeInk);
        assert.equal(data.motion,'0ms');
        assert.equal(data.gap,unit*3+'px');
        assert.equal(data.padding,pad+'px');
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
    await page.keyboard.press('Tab');
    const outline = () => page.evaluate(()=>getComputedStyle(document.activeElement).outline);
    const custom = await outline();
    assert(custom.includes('solid'));
    await page.keyboard.press('Tab');
    assert.equal(await outline(), custom);
    await page.emulateMedia({reducedMotion:'no-preference'});
    assert.notEqual(await lane.evaluate(el=>getComputedStyle(el).getPropertyValue('--bpu-duration-fast').trim()),'0ms');
    console.log('Public tokens: nested scopes, heading, spacing, focus, reduced motion and chart contrast');
  } finally { await browser.close(); }
})().catch(err=>{console.error(err);process.exitCode=1;});
