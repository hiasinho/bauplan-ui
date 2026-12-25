const {chromium}=require('playwright-core');
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME || '/usr/bin/google-chrome',args:['--no-sandbox']});
  const page=await browser.newPage({viewport:{width:+process.argv[3]||1200,height:+process.argv[4]||900}});
  page.on('pageerror',console.error);
  await page.goto('file://'+process.cwd()+'/build/'+(process.argv[2]||'sheet')+'.html');
  if(process.argv[5]) await page.evaluate(process.argv[5]);
  await page.evaluate(()=>document.fonts.ready);
  await page.screenshot({path:'build/'+(process.argv[6]||process.argv[2]||'sheet')+'.png',fullPage:!process.argv[4]});
  await browser.close();
})().catch(err=>{console.error(err);process.exit(1)});
