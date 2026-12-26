// Browser check of the application-local capacity_meter on a disposable fixture.
const {chromium}=require('playwright-core');
const Theme=require('../../assets/theme.js');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');

const root=path.resolve(__dirname,'../..'), out=path.join(root,'build/readiness');
const fixture=`
require "json"
require_relative "test/readiness/ui"
meter = ->(**props) { {ui: "card", children: [{ui: "capacity_meter"}.merge(props)]} }
tree = {ui: "grid", min_cell: "wide", children: [
  meter.(id: "seats", label: "Seats · Glass pavilion opening", description: "Thursday evening", unit: "seats", total: 240,
    segments: [{label: "Occupied", value: 142}, {label: "Reserved", value: 44}],
    actions: [{ui: "button", label: "Manage reservations", size: "sm"}]),
  meter.(id: "warehouse", label: "Warehouse, bay C", unit: "pallets", total: 16000, remainder_label: "Open", limit: 13600,
    limit_label: "Safe fill line", segments: [{label: "Stored", value: 9400}, {label: "Inbound", value: 3100},
    {label: "Quarantine", value: 1500}]),
  meter.(id: "over", label: "Sleeper coach", unit: "berths", total: 36, overflow: "show",
    segments: [{label: "Boarded", value: 31}, {label: "Booked", value: 9}]),
  meter.(id: "many", label: "Cold_store_annex_with_a_very_long_unbroken_identifier_for_the_north_dock", total: 1000, limit: 950,
    segments: [{label: "Chilled", value: 260}, {label: "Frozen", value: 210}, {label: "Awaiting inspection by the receiving supervisor", value: 180},
    {label: "Returns", value: 120}, {label: "Damaged", value: 4}])
]}
page = {ui: "stack", children: [tree]}
abort BauplanUI.lint(page, document: true).to_json unless BauplanUI.lint(page, document: true).empty?
narrow = meter.(label: "Archive storage", total: 1_000_000_000_000, unit: "bytes",
  segments: [{label: "Drawing revisions", value: 999_999_999_999.25}])
puts JSON.generate(body: BauplanUI.render(page), narrow: BauplanUI.render(narrow))
`;

(async()=>{
  const {body,narrow}=JSON.parse(execFileSync('bundle',['exec','ruby','-e',fixture],{cwd:root,encoding:'utf8'}));
  const css=execFileSync('bundle',['exec','ruby','-r','./lib/bauplan_ui','-e','print BauplanUI.asset("css")'],{cwd:root,encoding:'utf8'})+
    fs.readFileSync(path.join(__dirname,'ui.css'),'utf8');
  const html=(theme,dir,content=body)=>`<!doctype html><html lang="en" dir="${dir}"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1"><title>Capacity fixture</title><style>${css}
    body{margin:0;background:var(--bpu-canvas);padding:20px;min-height:100vh}</style>
    <body class="bpu" data-theme="${theme}"><main>${content}</main></body></html>`;
  fs.mkdirSync(out,{recursive:true});
  const browser=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome'});
  const errors=[];
  try {
    const views=[
      {name:'desktop',viewport:{width:1180,height:900}},
      {name:'phone',viewport:{width:390,height:844},hasTouch:true,isMobile:true},
      {name:'small',viewport:{width:320,height:640},hasTouch:true,isMobile:true}
    ];
    for(const {name,...options} of views) for(const theme of ['light','dark']) {
      const context=await browser.newContext({...options,reducedMotion:'reduce'}), page=await context.newPage();
      page.on('pageerror',e=>errors.push(e.message));
      await page.setContent(html(theme,'ltr'));
      const report=await page.evaluate(()=>{
        const box=el=>el.getBoundingClientRect();
        return {
          overflow:document.documentElement.scrollWidth-innerWidth,
          meters:[...document.querySelectorAll('.bpu-capacity')].map(figure=>({
            id:figure.id, width:box(figure).width,
            // Ticks and marker strokes may straddle an end by a pixel.
            escaped:[...figure.querySelectorAll('figcaption *,p,p *,dl *,.bpu-capacity-scale span')]
              .filter(el=>el.getClientRects().length && (box(el).right>box(figure).right+1||box(el).left<box(figure).left-1)).map(el=>el.textContent),
            rail:box(figure.querySelector('.bpu-capacity-rail')).width,
            segments:[...figure.querySelectorAll('.bpu-capacity-segment')].map(r=>r.getBBox().width),
            columns:getComputedStyle(figure.querySelector('dl')).gridTemplateColumns.split(' ').length,
            ink:[...figure.querySelectorAll('.bpu-capacity-ink')].map(r=>getComputedStyle(r).fill)
          }))
        };
      });
      assert(report.overflow<=0,`${name} ${theme} overflows by ${report.overflow}px`);
      for(const meter of report.meters) {
        assert.deepEqual(meter.escaped,[],`${name} ${theme} ${meter.id} content escapes`);
        assert(meter.rail>150 && Math.abs(meter.rail-meter.width)<1,`${meter.id} rail fills the meter`);
        assert.equal(new Set(meter.ink).size,meter.ink.length>4?4:meter.ink.length,`${meter.id} segment tones`);
        if(meter.width<520) assert.equal(meter.columns,1,`${name} ${meter.id} legend stacks`);
        else assert(meter.columns>1,`${name} ${meter.id} legend spreads`);
      }
      const seats=report.meters[0];
      assert(Math.abs(seats.segments[0]/seats.rail-142/240)<.002,'occupied width is proportional');
      assert(Math.abs(seats.segments[1]/seats.rail-44/240)<.002,'reserved width is proportional');
      const action=page.getByRole('button',{name:'Manage reservations'});
      if(options.hasTouch) assert((await action.boundingBox()).height>=44,'coarse action target');
      else {
        await page.keyboard.press('Tab');
        assert(await action.evaluate(el=>el===document.activeElement && getComputedStyle(el).outlineStyle==='solid'),'the only tab stop is the action');
      }
      await page.addScriptTag({path:require.resolve('axe-core/axe.min.js')});
      const violations=await page.evaluate(async()=>(await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa']}}))
        .violations.map(v=>[v.id,v.nodes.map(n=>n.target.join(' ')).slice(0,3)]));
      assert.deepEqual(violations,[],`${name} ${theme} axe`);
      await page.screenshot({path:path.join(out,`capacity-${name}-${theme}.png`),fullPage:true});
      await context.close();
    }
    const page=await browser.newPage({viewport:{width:1180,height:900},forcedColors:'active'});
    await page.setContent(html('light','ltr'));
    await page.screenshot({path:path.join(out,'capacity-forced-colors.png'),fullPage:true});
    await page.emulateMedia({forcedColors:'none'});
    await page.setContent(html('light','rtl'));
    assert(await page.locator('#seats').evaluate(figure=>{
      const [first,second]=figure.querySelectorAll('.bpu-capacity-segment');
      return first.getBoundingClientRect().x>second.getBoundingClientRect().x;
    }),'the rail fills from the reading start in RTL');
    await page.screenshot({path:path.join(out,'capacity-rtl.png'),fullPage:true});
    await page.setContent(html('dark','rtl',narrow));
    await page.addStyleTag({content:Theme.compile({radius:0,density:'compact',surface:'warm'})+'main{width:160px}'});
    const embedded=await page.locator('figure').evaluate(figure=>{
      const column=figure.closest('main').getBoundingClientRect(), box=figure.getBoundingClientRect();
      return {
        fits:box.left>=column.left && box.right<=column.right && figure.scrollWidth<=figure.clientWidth,
        radii:[...figure.querySelectorAll('rect[rx]')].map(rect=>getComputedStyle(rect).rx),
        shares:[...figure.querySelectorAll('.bpu-capacity-status,dd small')].map(el=>[el.textContent,getComputedStyle(el).direction])
      };
    });
    assert(embedded.fits,'the meter and its long values fit a 160px column including card padding');
    assert(embedded.radii.length>=4 && embedded.radii.every(rx=>rx==='0px'),'square theme applies to the rail and both legend swatches');
    assert.deepEqual(embedded.shares,[['>99% allocated','ltr'],['>99%','ltr'],['<1%','ltr']],'RTL keeps comparisons before digits');
    await page.locator('main').screenshot({path:path.join(out,'capacity-embedded-rtl.png')});
    assert.deepEqual(errors,[]);
    console.log('capacity_meter browser checks passed; screenshots in build/readiness/');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exit(1)});
