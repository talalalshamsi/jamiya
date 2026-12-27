import assert from 'node:assert/strict';
import http from 'node:http';
import {Readable} from 'node:stream';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {randomBytes,createHash,webcrypto} from 'node:crypto';
import {chromium,webkit} from 'playwright';
import worker from '../signing/worker.mjs';
const engine=process.argv[2]||'chromium',db=new DatabaseSync(':memory:');
db.exec(readFileSync(new URL('../signing/migrations/0001_signatures.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../signing/migrations/0002_devices.sql',import.meta.url),'utf8'));
const dev=randomBytes(16).toString('base64url'),devToken=randomBytes(32).toString('base64url');db.prepare('INSERT INTO jamiya_devices (id,token_hash,label,created_at) VALUES (?,?,?,?)').run(dev,createHash('sha256').update(devToken).digest('hex'),'synthetic',Date.now());
const env={LOCAL_TEST:'1',RATE_SECRET:randomBytes(32).toString('base64url'),RATE_LIMITER:{limit:async()=>({success:true})},OWNER_KEY:randomBytes(32).toString('base64url'),DB:{prepare(sql){return {bind(...args){const s=db.prepare(sql);return {first:async()=>s.get(...args)||null,run:async()=>({meta:{changes:Number(s.run(...args).changes)}})}}}}}};
let origin;
const server=http.createServer(async(req,res)=>{
 try{const body=req.method==='GET'||req.method==='HEAD'?undefined:Readable.toWeb(req);const r=await worker.fetch(new Request(origin+req.url,{method:req.method,headers:req.headers,...(body?{body,duplex:'half'}:{})}),env);res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()))}catch(e){res.writeHead(500).end('error')}
});
const enc=new TextEncoder(),key=randomBytes(32),id=randomBytes(16).toString('base64url'),challenge=randomBytes(32).toString('base64url'),code=key.toString('base64url'),token=createHash('sha256').update('jamiya-member-v2:'+id+':'+challenge+':'+code).digest('base64url');
const digest=createHash('sha256').update('synthetic terms').digest('hex'),member='عضو تجريبي';
const k=await webcrypto.subtle.importKey('raw',key,'AES-GCM',false,['encrypt','decrypt']);
const iv=randomBytes(12),cipher=iv.toString('base64url')+'.'+Buffer.from(await webcrypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode('jamiya:invite:'+id)},k,enc.encode(JSON.stringify({member,version:1,digest,text:'شروط تجريبية فقط'})))).toString('base64url');
let browser;
try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));origin='http://127.0.0.1:'+server.address().port;env.APP_ORIGIN='https://owner.synthetic.example';env.SIGNING_ORIGIN=origin;
 const call=(name,body)=>worker.fetch(new Request(origin+'/api/owner/'+name,{method:'POST',headers:{Origin:env.APP_ORIGIN,Authorization:'Device '+dev+'.'+devToken,'Content-Type':'application/json'},body:JSON.stringify(body)}),env);
 assert.equal((await call('create',{id,tokenHash:createHash('sha256').update(token).digest('hex'),cipher})).status,200);
 browser=await ({chromium,webkit}[engine]).launch(engine==='chromium'&&process.env.JAMIYA_CHROMIUM_PATH?{executablePath:process.env.JAMIYA_CHROMIUM_PATH}:{});const ctx=await browser.newContext({viewport:{width:390,height:844},hasTouch:true});const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 const url=origin+'/sign#'+new URLSearchParams({id,t:challenge});
 await page.goto(url);await page.locator('#verify').waitFor({state:'visible'});assert.equal(await page.locator('#form').isVisible(),false);await page.locator('#code').fill(randomBytes(32).toString('base64url'));await page.locator('#open').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('الرمز غير صحيح'));assert.equal(await page.locator('#form').isVisible(),false);console.log('PASS stolen link and incorrect separate code reveal no terms');await page.locator('#code').fill(code);await page.locator('#open').click();await page.locator('#form').waitFor({state:'visible'});assert.match(await page.locator('#terms').innerText(),/شروط تجريبية/);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);console.log('PASS mobile text invitation and no overflow');
 await page.locator('#submit').click();assert.match(await page.locator('#status').innerText(),/وقّع أولاً/);console.log('PASS consent and signature required');
 await page.locator('#name').fill(member);await page.locator('#agree').check();await page.locator('#pad').scrollIntoViewIfNeeded();const box=await page.locator('#pad').boundingBox();
 await page.mouse.move(box.x+25,box.y+30);await page.mouse.down();await page.mouse.move(box.x+100,box.y+60,{steps:8});await page.mouse.move(box.x+180,box.y+20,{steps:8});await page.mouse.up();
 await page.locator('#submit').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('تم استلام توقيعك'));console.log('PASS actual canvas signature and encrypted submission');
 const r=await (await call('status',{id})).json();assert.equal(r.status,'signed');const [i,c]=r.response.split('.').map(s=>Buffer.from(s,'base64url'));
 const signed=JSON.parse(new TextDecoder().decode(await webcrypto.subtle.decrypt({name:'AES-GCM',iv:i,additionalData:enc.encode('jamiya:signature:'+id)},k,c)));assert.equal(signed.name,member);assert.equal(signed.digest,digest);assert.equal(signed.consent,true);assert.match(signed.signature,/^data:image\/png;base64,/);console.log('PASS owner retrieves matching signed record');
 await page.reload();await page.locator('#code').fill(code);await page.locator('#open').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('مسبقاً'));assert.equal(await page.locator('#form').isVisible(),false);console.log('PASS invitation is single-use');
 assert.deepEqual(errors,[]);console.log(engine+' signing 6 PASS');await ctx.close()
}finally{await browser?.close();server.closeAllConnections?.();await new Promise(r=>server.close(r));db.close()}
