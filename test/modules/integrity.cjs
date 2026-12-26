// An explicit field id must win over a generated hint id in the same render.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const html = execFileSync('bundle',['exec','ruby','-e',String.raw`
  require_relative 'lib/bauplan_ui'
  tree = {ui: :stack, children: [
    {ui: :input, id: 'title', label: 'Title', value: '&amp;', name: 'title', hint: 'Use the release title.'},
    {ui: :input, id: 'title-hint', label: 'Subtitle'},
    {ui: :textarea, label: 'Notes', name: 'notes', value: "\nFirst line"}
  ]}
  puts %(<style>#{BauplanUI.asset('css')} body{background:var(--paper)}form{max-width:450px;margin:24px auto}</style><body class="bpu"><form>#{BauplanUI.render(tree)}</form>)
`],{encoding:'utf8'});
(async()=>{
  const b=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/google-chrome'});
  try {
    const p=await b.newPage();
    for (const [width,theme] of [[860,'light'],[360,'dark']]) {
      await p.setViewportSize({width,height:370});
      await p.setContent(html);
      await p.evaluate(theme=>document.body.dataset.theme=theme,theme);
      await p.getByText('Subtitle',{exact:true}).click();
      if(process.env.SHOTS)await p.screenshot({path:`build/${process.env.SHOTS}-${theme}.png`});
      assert.deepEqual(await p.evaluate(()=>{
        const title=document.querySelector('#title');
        return [document.querySelectorAll('#title-hint').length,document.activeElement.id,
          document.getElementById(title.getAttribute('aria-describedby')).textContent, title.value,
          new FormData(document.forms[0]).get('notes')];
      }),[1,'title-hint','Use the release title.','&amp;','\nFirst line']);
    }
    console.log('PASS: field IDs, label activation and leading textarea line breaks');
  } finally {await b.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
