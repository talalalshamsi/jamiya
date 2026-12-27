// Real Chromium / WebKit, local HTTP server and synthetic records only.
const assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{chromium,webkit}=require('playwright');
const root=path.resolve(__dirname,'..'),engine=process.argv[2]||'chromium',type={html:'text/html; charset=utf-8',js:'application/javascript',json:'application/json',svg:'image/svg+xml',woff2:'font/woff2'};
let networkDown=false;const fixtureDir=fs.mkdtempSync(path.join(os.tmpdir(),'jamiya-synthetic-'));
const server=http.createServer((req,res)=>{if(networkDown){req.socket.destroy();return}const p=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname);if(p!==root&&!p.startsWith(root+path.sep)){res.writeHead(403).end();return}const f=p===root?path.join(root,'index.html'):p;try{res.setHeader('Content-Type',type[path.extname(f).slice(1)]||'application/octet-stream');res.end(fs.readFileSync(f))}catch(_){res.writeHead(404).end()}});
let checks=0;const pass=msg=>{checks++;console.log('PASS',msg)};
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port+'/';
 const browser=await ({chromium,webkit}[engine]).launch(engine==='chromium'&&process.env.JAMIYA_CHROMIUM_PATH?{executablePath:process.env.JAMIYA_CHROMIUM_PATH}:{});
 try{
  const context=await browser.newContext({viewport:{width:390,height:844},colorScheme:'light',reducedMotion:'reduce'});
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(url);await page.locator('#nav [data-tab="home"]').waitFor();
  const state=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('jamiya-v1')));
  const noOverflow=async(label)=>{
   const sizes=await page.evaluate(()=>({view:innerWidth,scroll:document.documentElement.scrollWidth}));
   if(sizes.scroll>sizes.view+1)console.log('Overflow elements',await page.evaluate(()=>[...document.querySelectorAll('body *')].map(e=>({tag:e.tagName,id:e.id,cls:typeof e.className==='string'?e.className:'',r:e.getBoundingClientRect()})).filter(x=>x.r.width>0&&(x.r.right>innerWidth+1||x.r.left< -1)).slice(0,20).map(x=>({tag:x.tag,id:x.id,cls:x.cls,left:x.r.left,right:x.r.right,width:x.r.width}))));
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
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('jamiya-v1')).members.length===1);
  await page.locator('#nav [data-tab="mem"]').click();
  await page.locator('[data-act="addsheet"]').click();await page.locator('#mName').fill('عضو تجريبي ثان');await page.locator('#sheet [data-act="add"]:not([data-more])').click();
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('jamiya-v1')).members.length===2);
  const s0=await state();assert.equal(s0.members.length,2);assert.equal(s0.months.length,2);pass('members and shares saved');
  await page.locator('#nav [data-tab="pay"]').click();await page.locator('[data-act="paid"]').first().click();await page.locator('[data-act="confirmpay"]').click();
  await page.waitForFunction(()=>Object.keys(JSON.parse(localStorage.getItem('jamiya-v1')).payments).length===1);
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
  assert.equal(new URL(page.url()).origin,new URL(url).origin,'offline document must retain app origin');
  await page.locator('#nav [data-tab="home"]').waitFor({timeout:10000});
  assert.deepEqual(await state(),s1);pass('service worker cached shell loads offline, records preserved');
  networkDown=false;
  // Return from the deliberately disconnected navigation to a verified online document.
  // Keep the SAME browser context and storage: do not reset or reseed the association.
  await page.goto(url,{waitUntil:'load'});
  assert.equal(new URL(page.url()).origin,new URL(url).origin);
  assert.deepEqual(await state(),s1);pass('online recovery preserves all offline records');
  // Real browser evidence, branding, approval and actual PDF creation, synthetic records only.
  await page.locator('#nav [data-tab="set"]').click();
  await page.locator('#sMgr').fill('مسؤول تجريبي');await page.locator('[data-act="saveset"]').click();
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('jamiya-v1')).manager==='مسؤول تجريبي');
  const png=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=300;c.height=150;const x=c.getContext('2d');x.fillStyle='#f2ede1';x.fillRect(0,0,c.width,c.height);x.fillStyle='#1a5d45';x.fillText('SYNTHETIC',10,20);return c.toDataURL('image/png').split(',')[1]});
  const brandPath=path.join(fixtureDir,'synthetic-brand.png');fs.writeFileSync(brandPath,Buffer.from(png,'base64'));
  await page.locator('#deliveryBrand').setInputFiles(brandPath);
  assert.equal(new URL(page.url()).origin,new URL(url).origin,'file picker must not leave the app');
  await page.waitForFunction(()=>!!JSON.parse(localStorage.getItem('jamiya-v1')||'null')?.deliveryBrand);pass('owner-only delivery image persisted locally');
  await page.locator('#nav [data-tab="sched"]').click();
  page.once('dialog',d=>d.accept());await page.locator('[data-act="schedapprove"]').click();
  await page.waitForFunction(()=>!!JSON.parse(localStorage.getItem('jamiya-v1')).scheduleApproval);pass('explicit schedule approval persists');
  await page.locator('#nav [data-tab="pay"]').click();await page.locator('[data-act="rcpt"]').first().click();
  await page.locator('[data-act="evidence"]').first().click();
  const proofPath=path.join(fixtureDir,'synthetic-proof.pdf');fs.writeFileSync(proofPath,'%PDF-1.4\nSYNTHETIC');
  await page.locator('#proofFile').setInputFiles(proofPath);
  await page.waitForFunction(()=>document.querySelector('#proofStatus')?.textContent==='synthetic-proof.pdf');
  await page.locator('#sentAt').fill('2026-12-02T12:30');await page.locator('[data-act="proofsave"]').click();
  await page.waitForFunction(()=>Object.values(Object.values(JSON.parse(localStorage.getItem('jamiya-v1')).payments)[0])[0].proof?.name==='synthetic-proof.pdf');pass('payment evidence and manual send time saved');
  await page.locator('#sheet [data-act="close"]').click();await page.locator('[data-act="paid"]').first().click();await page.locator('[data-act="confirmpay"]').click();
  await page.locator('#sheet [data-act="out"]').waitFor();await page.locator('#sheet [data-act="out"]').click();
  await page.locator('#sheet img[alt="هوية طلال الشامسي"]').waitFor();assert.ok(await page.locator('#sheet img[alt="هوية طلال الشامسي"]').evaluate(e=>e.complete&&e.naturalWidth>0));pass('delivery sheet shows imported image');
  await page.locator('#pad').scrollIntoViewIfNeeded();const box=await page.locator('#pad').boundingBox();await page.mouse.move(box.x+30,box.y+25);await page.mouse.down();await page.mouse.move(box.x+130,box.y+65,{steps:8});await page.mouse.up();
  await page.locator('[data-act="saveout"]').click();await page.waitForFunction(()=>Object.values(JSON.parse(localStorage.getItem('jamiya-v1')).paidOut).includes(true));pass('approved full collection and signed payout saved');
  await page.locator('[data-act="pdf"][data-kind="out"]').first().click();await page.waitForFunction(()=>!!PDF?.blob);assert.equal(await page.evaluate(async()=>await PDF.blob.slice(0,8).text()),'%PDF-1.4');pass('actual branded delivery PDF generated');
  await page.locator('#sheet [data-act="close"]').click();
  const beforeVault=await state(),pw='Synthetic-long-passphrase-42';
  await page.locator('#nav [data-tab="set"]').click();await page.locator('[data-act="vaultsetup"]').click();
  await page.locator('#vaultPass').fill(pw);await page.locator('#vaultConfirm').fill(pw);await page.locator('[data-act="vaultactivate"]').click();
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('jamiya-v1'))?.format==='jamiya-vault-v1');
  const encrypted=await state();assert.ok(!JSON.stringify(encrypted).includes(beforeVault.members[0].name));assert.deepEqual(await page.evaluate(()=>JSON.parse(JSON.stringify(S))),beforeVault);pass('verified migration encrypts actual receipts and members without loss');
  await page.reload();await page.locator('#vaultUnlockPass').waitFor();assert.equal(await page.locator('#view').innerText(),'');
  await page.locator('#vaultUnlockPass').fill('Incorrect-synthetic-passphrase');await page.locator('[data-act="vaultunlock"]').click();await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('غير صحيحة'));assert.deepEqual(await state(),encrypted);pass('wrong passphrase cannot read or modify vault after reload');
  await page.locator('#vaultUnlockPass').fill(pw);await page.locator('[data-act="vaultunlock"]').click();await page.waitForFunction(()=>!document.body.classList.contains('locked'));assert.deepEqual(await page.evaluate(()=>JSON.parse(JSON.stringify(S))),beforeVault);pass('correct passphrase restores every record');
  await page.locator('#nav [data-tab="set"]').click();await page.locator('#sMgr').fill('مسؤول مشفر تجريبي');await page.locator('[data-act="saveset"]').click();await page.waitForFunction(iv=>JSON.parse(localStorage.getItem('jamiya-v1')).iv!==iv,encrypted.iv);assert.ok(!JSON.stringify(await state()).includes('مسؤول مشفر تجريبي'));pass('encrypted write rotates nonce and stores no plaintext');
  await page.locator('[data-act="vaultlock"]').click();await page.locator('#vaultUnlockPass').waitFor();assert.equal(await page.evaluate(()=>vaultKey===null&&S.members.length===0&&PDF===null),true);pass('lock clears key, records, and document preview');
  assert.deepEqual(errors,[]);pass('no browser script errors');
  console.log(engine+' '+checks+' PASS');
  await context.close();
 }finally{await browser.close()}
})().catch(e=>{console.error(engine,e);process.exitCode=1}).finally(()=>{server.close();fs.rmSync(fixtureDir,{recursive:true,force:true})});
