import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {Script} from 'node:vm';
import {randomBytes,createHash,webcrypto} from 'node:crypto';
import worker from '../signing/worker.mjs';
import {pageHtml,pageJS} from '../signing/page.mjs';
const app='https://app.synthetic.example',host='https://signature.synthetic.example';
const token=()=>randomBytes(32).toString('base64url'),id=()=>randomBytes(16).toString('base64url'),hash=s=>createHash('sha256').update(s).digest('hex'),te=new TextEncoder();
const schema=readFileSync(new URL('../signing/migrations/0001_signatures.sql',import.meta.url),'utf8')+readFileSync(new URL('../signing/migrations/0002_devices.sql',import.meta.url),'utf8');
const ADMIN=new Set(['owner/admin/check','owner/device/enroll','owner/device/list','owner/device/revoke']);
function setup(){
 const db=new DatabaseSync(':memory:');db.exec(schema);
 // A linked synthetic owner device, created the way the app does it (hash only on the server).
 const device={id:id(),token:token()};db.prepare('INSERT INTO jamiya_devices (id,token_hash,label,created_at) VALUES (?,?,?,?)').run(device.id,hash(device.token),'synthetic phone',Date.now());
 const env={APP_ORIGIN:app,SIGNING_ORIGIN:host,OWNER_KEY:token(),RATE_SECRET:token(),RATE_LIMITER:{limit:async()=>({success:true})},DB:{prepare(sql){return {bind(...args){const s=db.prepare(sql);return {first:async()=>s.get(...args)||null,all:async()=>({results:s.all(...args)}),run:async()=>({meta:{changes:Number(s.run(...args).changes)}})}}}}}};
 async function post(path,body,{origin=path.startsWith('owner/')?app:host,key,auth}={}){
  const headers={'Origin':origin,'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.1'};
  if(auth===undefined)auth=key!==undefined?'Bearer '+key:ADMIN.has(path)?'Bearer '+env.OWNER_KEY:path.startsWith('owner/')?'Device '+device.id+'.'+device.token:null;
  if(auth)headers.Authorization=auth;
  const res=await worker.fetch(new Request(host+'/api/'+path,{method:'POST',headers,body:JSON.stringify(body)}),env);
  return {status:res.status,body:await res.json(),headers:res.headers}
 }
 return {db,env,post,device,close:()=>db.close()}
}
async function seal(key,part,ident,value){const iv=randomBytes(12),k=await webcrypto.subtle.importKey('raw',Buffer.from(key,'base64url'),'AES-GCM',false,['encrypt','decrypt']);const c=await webcrypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:te.encode('jamiya:'+part+':'+ident)},k,te.encode(JSON.stringify(value)));return iv.toString('base64url')+'.'+Buffer.from(c).toString('base64url')}
async function open(key,part,ident,v){const [iv,c]=v.split('.').map(s=>Buffer.from(s,'base64url')),k=await webcrypto.subtle.importKey('raw',Buffer.from(key,'base64url'),'AES-GCM',false,['decrypt']);return JSON.parse(new TextDecoder().decode(await webcrypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:te.encode('jamiya:'+part+':'+ident)},k,c)))}
async function invite(t){
 const q={id:id(),token:token(),key:token()},terms={member:'عضو تجريبي',version:1,digest:hash('terms'),text:'شروط اصطناعية'};
 const cipher=await seal(q.key,'invite',q.id,terms);q.request={id:q.id,tokenHash:hash(q.token),cipher};q.terms=terms;
 assert.equal((await t.post('owner/create',q.request)).status,200);return q
}
test('owner creates encrypted single-member invitation, member returns encrypted consent, owner retrieves identical data',async()=>{
 const t=setup();try{
 const q=await invite(t);const row=t.db.prepare('SELECT * FROM jamiya_signatures').get();assert.equal(row.token_hash,hash(q.token));assert.ok(!JSON.stringify(row).includes(q.terms.member));assert.ok(!JSON.stringify(row).includes(q.key));assert.ok(!JSON.stringify(row).includes(q.token));
 const v=await t.post('member/read',{id:q.id,token:q.token});assert.equal(v.status,200);assert.deepEqual(await open(q.key,'invite',q.id,v.body.cipher),q.terms);
 const reply={id:q.id,digest:q.terms.digest,version:1,name:q.terms.member,consent:true,signature:'data:image/png;base64,synthetic'};const cipher=await seal(q.key,'signature',q.id,reply);
 assert.equal((await t.post('member/sign',{id:q.id,token:q.token,cipher})).status,200);
 const r=await t.post('owner/status',{id:q.id});assert.equal(r.body.status,'signed');assert.deepEqual(await open(q.key,'signature',q.id,r.body.response),reply);assert.ok(r.body.signedAt);
 assert.equal((await t.post('member/read',{id:q.id,token:q.token})).body.signed,true);
 }finally{t.close()}
});
test('owner auth and exact-origin CORS; member cannot call owner API',async()=>{
 const t=setup();try{
 assert.equal((await t.post('owner/check',{},{key:token()})).status,401);
 const r=await t.post('owner/check',{},{origin:'https://attacker.example'});assert.equal(r.status,403);assert.equal(r.headers.get('access-control-allow-origin'),null);
 assert.equal((await t.post('owner/check',{})).status,200);
 assert.equal((await t.post('owner/check',{},{origin:host})).status,403);
 }finally{t.close()}
});
test('tokens are isolated across members, revoked or expired invitations cannot be signed',async()=>{
 const t=setup();try{const a=await invite(t),b=await invite(t);
 assert.equal((await t.post('member/read',{id:a.id,token:b.token})).status,404);assert.equal((await t.post('member/sign',{id:a.id,token:b.token,cipher:'A'.repeat(16)+'.'+'A'.repeat(30)})).status,404);
 assert.equal((await t.post('owner/revoke',{id:a.id})).status,200);assert.equal((await t.post('member/read',{id:a.id,token:a.token})).status,404);
 t.db.prepare('UPDATE jamiya_signatures SET expires_at=? WHERE id=?').run(Date.now()-1,b.id);assert.equal((await t.post('member/read',{id:b.id,token:b.token})).status,404);
 }finally{t.close()}
});
test('same creation can retry safely; another payload does not overwrite; concurrent signatures permit one distinct response',async()=>{
 const t=setup();try{const q=await invite(t);assert.equal((await t.post('owner/create',q.request)).status,200);assert.equal((await t.post('owner/create',{...q.request,cipher:'A'.repeat(16)+'.'+'B'.repeat(30)})).status,409);
 const a=await seal(q.key,'signature',q.id,{response:1}),b=await seal(q.key,'signature',q.id,{response:2});
 const results=await Promise.all([t.post('member/sign',{id:q.id,token:q.token,cipher:a}),t.post('member/sign',{id:q.id,token:q.token,cipher:b})]);assert.deepEqual(results.map(r=>r.status).sort(),[200,404]);const final=(await t.post('owner/status',{id:q.id})).body.response;assert.ok([a,b].includes(final));
 assert.equal((await t.post('member/sign',{id:q.id,token:q.token,cipher:final})).status,200);assert.equal((await t.post('owner/revoke',{id:q.id})).status,409)
 }finally{t.close()}
});
test('size bounds, explicit deletion, public page has no owner key, no cached invitation',async()=>{
 const t=setup();try{const q=await invite(t);
 assert.equal((await t.post('member/sign',{id:q.id,token:q.token,cipher:'A'.repeat(16)+'.'+'B'.repeat(430000)})).status,413);
 assert.equal((await t.post('owner/delete',{id:q.id})).status,400);
 assert.equal((await t.post('owner/delete',{id:q.id,confirm:true})).status,409);
 const page=await worker.fetch(new Request(host+'/sign'),t.env);assert.equal(page.headers.get('cache-control'),'no-store');assert.match(page.headers.get('content-security-policy'),/frame-ancestors 'none'/);assert.ok(!(await page.text()).includes(t.env.OWNER_KEY));
 assert.match(pageHtml,/<canvas/);new Script(pageJS);assert.match(pageJS,/location.hash/);assert.match(pageJS,/textContent=invite.text/)
 }finally{t.close()}
});
test('encryption binds response to invitation identity and version data',async()=>{
 const t=setup();try{const q=await invite(t),r=await invite(t);const a=await seal(q.key,'signature',q.id,{version:1,digest:q.terms.digest});await assert.rejects(open(q.key,'signature',r.id,a));await assert.rejects(open(r.key,'signature',q.id,a));await assert.rejects(open(q.key,'invite',q.id,a));
 }finally{t.close()}
});

test('pinned origin and missing limiter fail closed; rate keys are pseudonymous and over-limit requests do not reach D1',async()=>{const t=setup();try{
 const seen=[];t.env.RATE_LIMITER={limit:async({key})=>{seen.push(key);return {success:false}}};const r=await t.post('owner/check',{});assert.equal(r.status,429);assert.equal(r.headers.get('retry-after'),'60');assert.match(seen[0],/^jamiya-owner:[0-9a-f]{64}$/);assert.ok(!seen[0].includes('192.0.2.1'));assert.ok(!seen[0].includes(t.env.OWNER_KEY));
 delete t.env.RATE_LIMITER;assert.equal((await t.post('owner/check',{})).status,503);t.env.RATE_LIMITER={limit:async()=>({success:true})};
 assert.equal((await worker.fetch(new Request('https://wrong.synthetic.example/sign'),t.env)).status,403);t.env.APP_ORIGIN=host;assert.equal((await t.post('owner/check',{})).status,503);
 }finally{t.close()}});
test('closed server record cleanup is explicit, idempotent, never removes an active invite',async()=>{const t=setup();try{const q=await invite(t);assert.equal((await t.post('owner/delete',{id:q.id,confirm:true})).status,409);assert.equal((await t.post('owner/revoke',{id:q.id})).status,200);assert.equal((await t.post('owner/delete',{id:q.id,confirm:true})).status,200);assert.equal((await t.post('owner/delete',{id:q.id,confirm:true})).status,200);assert.equal(t.db.prepare('SELECT count(*) n FROM jamiya_signatures').get().n,0)}finally{t.close()}});

test('device linking: admin key enrolls a device token; the admin key alone cannot read or create invitations',async()=>{const t=setup();try{
 const d={device:id(),token:token()};
 assert.equal((await t.post('owner/device/enroll',{device:d.device,tokenHash:hash(d.token),label:'iPhone'},{key:token()})).status,401);
 const r=await t.post('owner/device/enroll',{device:d.device,tokenHash:hash(d.token),label:'iPhone'});assert.equal(r.status,200);assert.equal(r.body.device,d.device);
 const row=t.db.prepare('SELECT * FROM jamiya_devices WHERE id=?').get(d.device);assert.equal(row.token_hash,hash(d.token));assert.ok(!JSON.stringify(row).includes(d.token));
 assert.equal((await t.post('owner/check',{},{auth:'Device '+d.device+'.'+d.token})).status,200);
 // the permanent admin key is not accepted for day-to-day calls
 assert.equal((await t.post('owner/check',{},{key:t.env.OWNER_KEY})).status,401);
 assert.equal((await t.post('owner/create',{id:id(),tokenHash:hash('x'),cipher:'A'.repeat(16)+'.'+'B'.repeat(30)},{key:t.env.OWNER_KEY})).status,401);
 // same id cannot be re-enrolled with another token
 assert.equal((await t.post('owner/device/enroll',{device:d.device,tokenHash:hash(token()),label:'iPhone'})).status,409);
 // bad label / bad hash refused
 assert.equal((await t.post('owner/device/enroll',{device:id(),tokenHash:hash(token()),label:'<script>'})).status,400);
 assert.equal((await t.post('owner/device/enroll',{device:id(),tokenHash:'zz',label:'iPad'})).status,400);
}finally{t.close()}});

test('device unlink and admin revoke stop that device only; wrong token and revoked device are denied',async()=>{const t=setup();try{
 const a={device:id(),token:token()},b={device:id(),token:token()};
 for(const d of [a,b])assert.equal((await t.post('owner/device/enroll',{device:d.device,tokenHash:hash(d.token),label:'phone'})).status,200);
 const as=x=>({auth:'Device '+x.device+'.'+x.token});
 assert.equal((await t.post('owner/check',{},{auth:'Device '+a.device+'.'+token()})).status,401);
 assert.equal((await t.post('owner/device/unlink',{},as(a))).status,200);
 assert.equal((await t.post('owner/check',{},as(a))).status,401);
 assert.equal((await t.post('owner/status',{id:id()},as(a))).status,401);
 assert.equal((await t.post('owner/check',{},as(b))).status,200);
 const list=await t.post('owner/device/list',{});assert.equal(list.status,200);assert.ok(list.body.devices.find(x=>x.device===a.device).revokedAt);assert.ok(!JSON.stringify(list.body).includes(b.token));
 assert.equal((await t.post('owner/device/revoke',{device:b.device})).status,200);
 assert.equal((await t.post('owner/check',{},as(b))).status,401);
 // a device cannot use admin endpoints
 assert.equal((await t.post('owner/device/list',{},{auth:'Device '+t.device.id+'.'+t.device.token})).status,401);
 // invitations created before a revoke stay intact on the server
 const q=await invite(t);assert.equal((await t.post('owner/device/revoke',{device:t.device.id})).status,200);assert.ok(t.db.prepare('SELECT id FROM jamiya_signatures WHERE id=?').get(q.id));
}finally{t.close()}});

test('device count is capped so a leaked admin key cannot enroll without limit',async()=>{const t=setup();try{
 for(let k=0;k<4;k++)assert.equal((await t.post('owner/device/enroll',{device:id(),tokenHash:hash(token()),label:'d'+k})).status,200);
 assert.equal((await t.post('owner/device/enroll',{device:id(),tokenHash:hash(token()),label:'extra'})).status,409);
}finally{t.close()}});

test('F04 device limit is enforced inside the insert statement',async()=>{const t=setup();try{
 for(let k=0;k<4;k++)t.db.prepare('INSERT INTO jamiya_devices (id,token_hash,label,created_at) VALUES (?,?,?,?)').run(id(),hash(token()),'x',Date.now());
 const results=await Promise.all(Array.from({length:6},()=>t.post('owner/device/enroll',{device:id(),tokenHash:hash(token()),label:'race'})));
 assert.equal(t.db.prepare('SELECT COUNT(*) n FROM jamiya_devices WHERE revoked_at IS NULL').get().n,5);
 assert.ok(results.some(r=>r.status===409&&r.body.code==='device_limit'));
}finally{t.close()}});

test('F05 a revoke that lands after authentication still stops the operation',async()=>{const t=setup();try{
 const prep=t.env.DB.prepare.bind(t.env.DB);let armed=true;
 t.env.DB={prepare(sql){if(armed&&/^(INSERT INTO jamiya_signatures|SELECT signed_at,response_cipher|UPDATE jamiya_signatures SET revoked_at|DELETE FROM jamiya_signatures)/.test(sql)){t.db.prepare('UPDATE jamiya_devices SET revoked_at=? WHERE id=?').run(Date.now(),t.device.id)}return prep(sql)}};
 const c=await t.post('owner/create',{id:id(),tokenHash:hash(token()),cipher:'A'.repeat(16)+'.'+'B'.repeat(30)});
 assert.equal(c.status,401);assert.equal(c.body.code,'device_revoked');assert.equal(t.db.prepare('SELECT COUNT(*) n FROM jamiya_signatures').get().n,0);
 t.db.prepare('UPDATE jamiya_devices SET revoked_at=NULL WHERE id=?').run(t.device.id);armed=false;const q=await invite(t);armed=true;
 for(const [p,b] of [['owner/status',{id:q.id}],['owner/revoke',{id:q.id}],['owner/delete',{id:q.id,confirm:true}]]){
  t.db.prepare('UPDATE jamiya_devices SET revoked_at=NULL WHERE id=?').run(t.device.id);
  const r=await t.post(p,b);assert.equal(r.status,401,p);assert.equal(r.body.code,'device_revoked',p);
 }
 assert.equal(t.db.prepare('SELECT revoked_at FROM jamiya_signatures WHERE id=?').get(q.id).revoked_at,null);
}finally{t.close()}});

test('F02 only a revoked device gets the device_revoked code; wrong origin and bad format do not',async()=>{const t=setup();try{
 const wrong=await t.post('owner/device/unlink',{},{origin:'https://attacker.example'});assert.equal(wrong.status,403);assert.equal(wrong.body.code,undefined);
 const bad=await t.post('owner/check',{},{auth:'Device nope'});assert.equal(bad.status,401);assert.equal(bad.body.code,'unauthorized');
 assert.equal((await t.post('owner/device/unlink',{})).body.status,'revoked');const gone=await t.post('owner/check',{});assert.equal(gone.status,401);assert.equal(gone.body.code,'device_revoked');
}finally{t.close()}});

test('F06 active devices are listed first even after many revoked rows',async()=>{const t=setup();try{
 const old=Date.now()-1e9;for(let k=0;k<60;k++)t.db.prepare('INSERT INTO jamiya_devices (id,token_hash,label,created_at,revoked_at) VALUES (?,?,?,?,?)').run(id(),hash(token()),'old'+k,old+k,old+k+1);
 const r=await t.post('owner/device/list',{});assert.equal(r.status,200);assert.equal(r.body.devices[0].device,t.device.id);assert.equal(r.body.devices[0].revokedAt,null);assert.equal(r.body.active,1);assert.equal(r.body.total,61);
}finally{t.close()}});
