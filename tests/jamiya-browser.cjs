// Real Chromium / WebKit, local HTTP server and synthetic records only.
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),{chromium,webkit}=require('playwright');
const root=path.resolve(__dirname,'..'),engine=process.argv[2]||'chromium',type={html:'text/html; charset=utf-8',js:'application/javascript',json:'application/json',svg:'image/svg+xml',woff2:'font/woff2'};
let networkDown=false;
const server=http.createServer((req,res)=>{if(networkDown){req.socket.destroy();return}const p=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname);if(p!==root&&!p.startsWith(root+path.sep)){res.writeHead(403).end();return}const f=p===root?path.join(root,'index.html'):p;try{res.setHeader('Content-Type',type[path.extname(f).slice(1)]||'application/octet-stream');res.end(fs.readFileSync(f))}catch(_){res.writeHead(404).end()}});
let checks=0;const pass=msg=>{checks++;console.log('PASS',msg)};
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port+'/';
 const browser=await ({chromium,webkit}[engine]).launch();
 try{
  const context=await browser.newContext({viewport:{width:390,height:844},colorScheme:'light',reducedMotion:'reduce'});
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(url);await page.locator('#nav [data-tab="home"]').waitFor();
  const state=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('jamiya-v1')));
  const noOverflow=async(label)=>{
   const sizes=await page.evaluate(()=>({view:innerWidth,scroll:document.documentElement.scrollWidth}));
   assert.ok(sizes.scroll<=sizes.view+1,label+': '+JSON.stringify(sizes));pass(label+' no horizontal document overflow');
  };
  const touch=async(selector,label)=>{const el=page.locator(selector).first(),box=await el.boundingBox();assert.ok(box&&box.width>=43.5&&box.height>=43.5,label+' '+JSON.stringify(box));pass(label+' ≥44px')};
  assert.equal(await page.locator('#nav [aria-current="page"]').getAttribute('data-tab'),'home');pass('navigation current page');
  await touch('#nav button','navigation');await touch('[data-act="addsheet"]','add action');
  await page.locator('[data-act="addsheet"]').click();await touch('[data-act="ns-"]','share decrease');await touch('[data-act="ns+"]','share increase');
  assert.equal(await page.locator('#sheet').getAttribute('aria-label'),'إضافة عضو');assert.equal(await page.evaluate(()=>document.querySelector('#view').inert),true);
  await page.locator('#mName').fill('عضو تجريبي طويل الاسم لاختبار إعادة تدفق النص');
  await page.locator('#sheet [data-act="add"]:not([data-more])').focus();await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>document.querySelector('#sheet').contains(document.activeElement)),true);pass('dialog focus trapped');
  await page.locator('#sheet [data-act="add"]:not([data-more])').click();
  await page.locator('#nav [data-tab="mem"]').click();
  await page.locator('[data-act="addsheet"]').click();await page.locator('#mName').fill('عضو تجريبي ثان');await page.locator('#sheet [data-act="add"]:not([data-more])').click();
  const s0=await state();assert.equal(s0.members.length,2);assert.equal(s0.months.length,2);pass('members and shares saved');
  await page.locator('#nav [data-tab="pay"]').click();await page.locator('[data-act="paid"]').first().click();await page.locator('[data-act="confirmpay"]').click();
  const s1=await state(),r=Object.values(Object.values(s1.payments)[0])[0];assert.equal(r.amount,1000);assert.equal(r.no,1);pass('payment and receipt amount unchanged');
  await page.locator('#sheet [data-act="close"]').click();await page.locator('[data-act="rcpt"]').first().click();
  assert.match(await page.locator('.receipt').innerText(),/1,000/);pass('actual receipt');
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  const receipt=await page.locator('.receipt').evaluate(el=>getComputedStyle(el).backgroundColor);assert.equal(receipt,'rgb(252, 251, 248)');pass('receipt remains light in dark mode');
  await page.locator('#sheet [data-act="close"]').click();
  const bg=await page.locator('body').evaluate(el=>getComputedStyle(el).backgroundColor);assert.equal(bg,'rgb(16, 30, 25)');pass('system dark theme');
  assert.equal(await page.locator('#view').evaluate(el=>getComputedStyle(el).animationName),'none');pass('reduced motion');
  await page.setViewportSize({width:320,height:700});await noOverflow('320px dark');
  await page.setViewportSize({width:390,height:844});await page.evaluate(()=>document.documentElement.style.fontSize='200%');
  for(const tab of ['home','pay','sched','mem','set']){
   await page.locator('#nav [data-tab="'+tab+'"]').click();await noOverflow('390px / 200% '+tab);
  }
  await page.setViewportSize({width:195,height:700});await noOverflow('195px zoom-equivalent');
  await page.setViewportSize({width:1280,height:800});await page.evaluate(()=>document.documentElement.style.fontSize='');await page.emulateMedia({colorScheme:'light'});
  await page.locator('#nav [data-tab="home"]').click();await noOverflow('desktop light');
  await page.reload();assert.deepEqual(await state(),s1);pass('reload preserves stored records');
  // Localhost is a secure context; manually register the exact worker because UI checks HTTPS.
  await page.evaluate(async()=>{await navigator.serviceWorker.register('./sw.js');await navigator.serviceWorker.ready});
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  // Cut the local server's network responses instead of using WebKit's offline emulation,
  // which produced an internal navigation error even with an active service worker.
  networkDown=true;await page.reload({waitUntil:'domcontentloaded'});
  assert.deepEqual(await state(),s1);pass('service worker cached shell loads offline, records preserved');
  assert.deepEqual(errors,[]);pass('no browser script errors');
  console.log(engine+' '+checks+' PASS');
  await context.close();
 }finally{await browser.close()}
})().catch(e=>{console.error(engine,e);process.exitCode=1}).finally(()=>server.close());
