// Synthetic state and real inline app handlers. UI, storage and lock are controlled test doubles.
const {webcrypto,randomBytes}=require('node:crypto');
const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const js=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)[1];
function make(shared=new Map(),patch=x=>x){
 const events={},inputs={},alerts=[];
 const stub={addEventListener(){},classList:{contains:()=>false}};
 const w={Date,Math,Intl,JSON,Set,Map,TextEncoder,TextDecoder,URL,URLSearchParams,crypto:webcrypto,atob,btoa,Uint8Array,confirm:()=>true,setTimeout:()=>0,clearTimeout(){},
  document:{body:stub,querySelector:s=>inputs[s]??(s==='#modal'?stub:null),addEventListener:(k,f)=>(events[k]??=[]).push(f)},
  navigator:{locks:{request:(n,o,f)=>Promise.resolve(f())}},
  localStorage:{getItem:k=>shared.get(k)??null,setItem:(k,v)=>shared.set(k,v),removeItem:k=>shared.delete(k)},
  FileReader:class{readAsText(f){this.result=f.content;this.onload()}readAsDataURL(f){this.result=f.content;this.onload()}}};
 vm.createContext(w);{const src=patch(js);vm.runInContext(src.slice(0,src.lastIndexOf('\nif(!deploymentMatch()){render()}else if(vaultEnabled){showVaultUnlock()}else{')),w);}
 const run=s=>vm.runInContext(s,w);
 run("render=()=>{};close=()=>resetProof();toast=t=>globalThis.alerts.push(t);sheet=h=>{resetProof();globalThis.lastSheet=h};showReceipt=()=>{};showPaid=()=>{};showOutDone=()=>{};showEdit=()=>{};makeDoc=()=>{};padData=()=> 'data:image/png;base64,iVBORw0KGgo=';");
 w.alerts=alerts;
 function click(act,rest={}){const t={isConnected:true,dataset:{act,...rest}};return events.click[0]({target:{closest:()=>t}})}
 function seed(paid=true,half=false){
  run(`S=blank();S.members=[{id:'a',name:'A',shares:1},{id:'b',name:'B',shares:${half?.5:1}}];syncMonths();${paid?"S.payments[0]={a:{amount:1000,no:1,date:'2026-12-01'},b:{amount:1000,no:2,date:'2026-12-01'}};S.seq=3;":""}save()`)
 }
 function fields(amount){Object.assign(inputs,{'#sName':{value:'Test'},'#sAmt':{value:String(amount)},'#sDay':{value:'5'},'#sPay':{value:'6'},'#sMgr':{value:'X'},'#sStart':{value:'2026-12'},'#sTarget':{value:'2'}})}
 return {w,run,seed,fields,click,inputs,events,alerts,state:()=>JSON.parse(shared.get('jamiya-v1')),shared};
}
test('F01 amount and dates cannot change once any payment exists; old receipt amount and number preserved',async()=>{
 const t=make();t.seed();const old=t.state();t.fields(1500);await t.click('saveset');const n=t.state();a.equal(n.amount,1000);a.equal(n.start,old.start);a.deepEqual(n.payments,old.payments);a.equal(t.run('allPaid(0)'),true);
 // Legacy inconsistent data must not be ready even when all members have a receipt.
 t.run('S.amount=1500');a.equal(t.run('allPaid(0)'),false);a.equal(t.run('mismatch(0)'),true);
});
test('F02 no add/remove/share mutation once a payment is present',async()=>{
 const t=make();t.seed();const old=t.state();await t.click('sh+',{id:'a'});await t.click('sh-',{id:'a'});await t.click('del',{id:'b'});a.deepEqual(t.state(),old);a.match(t.alerts.at(-1),/توجد دفعات/);
});
test('F03 incomplete half-share cannot be paid out even when old receipts exist',async()=>{
 const t=make();t.seed(false,true);t.run("S.payments[1]={a:{amount:1000},b:{amount:500}}");a.equal(t.run('openHalf()'),true);a.equal(t.run('allPaid(1)'),false);await t.click('saveout',{i:'1',k:'0'});a.equal(t.state().paidOut[1],undefined);
});
test('F04 malformed backup rejected before any previous record is replaced',async()=>{
 const t=make();t.seed();const old=t.state();t.events.change[0]({target:{id:'imp',files:[{size:100,content:JSON.stringify({members:[{id:'x',name:'X',shares:1}],payments:null})}]}});
 a.deepEqual(t.state(),old);a.match(t.w.lastSheet,/لم تتغير البيانات/);
});
test('F05 quota failure rolls visible state back and never announces successful save',async()=>{
 const t=make();t.seed(false);const old=t.state();t.fields(1200);t.w.localStorage.setItem=()=>{throw Object.assign(Error('quota'),{name:'QuotaExceededError'})};await t.click('saveset');
 a.deepEqual(t.state(),old);a.equal(t.run('S.amount'),1000);a.match(t.alerts.at(-1),/لم يُحفظ/);
});
test('F06 stale tab mutation does not overwrite a more recent saved record',async()=>{
 const shared=new Map(),t=make(shared);t.seed(false);const u=make(shared);await t.click('sh+',{id:'a'});await u.click('sh+',{id:'b'});
 a.deepEqual(t.state().members.map(m=>m.shares),[1.5,1]);a.match(u.alerts.at(-1),/نافذة أخرى/);
});
test('unsupported lock is read-only; no unsafe fallback writes',async()=>{
 const t=make();t.seed(false);const before=t.state();delete t.w.navigator.locks;await t.click('sh+',{id:'a'});a.deepEqual(t.state(),before);a.match(t.alerts.at(-1),/لا يدعم قفل/);
});
const pdf='data:application/pdf;base64,'+Buffer.from('%PDF-1.4\nSYNTHETIC').toString('base64');
test('payment proof, manually entered send time, and receipt number survive edits and backup',async()=>{
 const t=make();t.seed(false);t.inputs['#pDate']={value:'2026-12-01'};t.inputs['#sentAt']={value:'2026-12-02T12:30'};
 const input={id:'proofFile',files:[{type:'application/pdf',size:18,name:'synthetic.pdf',content:pdf}]};t.inputs['#proofFile']=input;t.inputs['#proofStatus']={};t.events.change[0]({target:input});
 await t.click('confirmpay',{id:'a',i:'0'});let r=t.state().payments[0].a;a.equal(r.no,1);a.equal(r.amount,1000);a.equal(r.proof.data,pdf);a.ok(r.sentAt);
 t.run('payMethod="كاش"');await t.click('confirmpay',{id:'a',i:'0'});r=t.state().payments[0].a;a.equal(r.no,1);a.equal(r.amount,1000);a.equal(r.proof.data,pdf);a.ok(r.sentAt);
 a.equal(make(t.shared).state().payments[0].a.proof.data,pdf);
});
test('delivery receipt records immutable amount, independent number, method, proof and send time',async()=>{
 const t=make();t.seed();t.run("S.manager='Test manager';save()");await t.click('schedapprove');t.inputs['#sentAt']={value:'2026-12-03T13:30'};t.inputs['#outMethod']={value:'تحويل'};t.run(`proofDraft={name:'proof.pdf',type:'application/pdf',data:${JSON.stringify(pdf)}}`);
 await t.click('saveout',{i:'0',k:'0'});const s=t.state(),r=s.outSig[0].a;a.equal(s.paidOut[0],true);a.equal(r.amount,2000);a.equal(r.no,'T-1');a.equal(r.proof.data,pdf);a.ok(r.sentAt);a.equal(s.payments[0].a.no,1);
 t.run('S.amount=1500');a.equal(t.run("historicalOut(0,'a')"),2000);a.equal(make(t.shared).run("historicalOut(0,'a')"),2000);
});
test('proof validation blocks SVG, disguised HTML, and file oversize; delivery brand never required in public source',async()=>{
 const t=make();t.seed(false);a.equal(t.run(`validateProof({name:'x.pdf',type:'application/pdf',data:'data:application/pdf;base64,'+btoa('<html>')})`),false);
 a.equal(t.run(`validateProof({name:'x.svg',type:'image/svg+xml',data:'data:image/svg+xml;base64,PHN2Zz4='})`),false);
 a.equal(t.run(`validateProof({name:'x.pdf',type:'application/pdf',data:'data:application/pdf;base64,'+btoa('%PDF-'+'x'.repeat(1024*1024))})`),false);
 a.match(html,/id="deliveryBrand"/);a.match(html,/loadImg\(S.deliveryBrand\)/);a.equal(t.run('S.deliveryBrand'),undefined);
});

test('schedule requires explicit approval, blocks payouts before approval and freezes order on approval',async()=>{
 const t=make();t.seed();a.equal(t.run('canPayout(0)'),false);t.run("S.manager='Test manager';save()");await t.click('schedapprove');a.equal(t.run('scheduleApproved()'),true);a.equal(t.run('canPayout(0)'),true);const old=t.state();await t.click('down',{i:'0'});await t.click('schedreopen');a.deepEqual(t.state(),old);
});
test('terms revision keeps older acceptance without treating it as approval of new version',async()=>{
 const t=make();t.seed(false);t.run("S.members[0].agreed='2026-12-01';S.members[0].sig='data:image/png;base64,iVBORw0KGgo=';save()");
 const prior=t.run('JSON.stringify(termsSections())');const sections=JSON.parse(prior).slice(1);sections.forEach(([h,l],j)=>{t.inputs['#termsHead'+j]={value:h};t.inputs['#termsBody'+j]={value:l.join('\n')+(j===0?'\nSynthetic new clause':'')}});
 await t.click('termssave');a.equal(t.state().termsVersion,2);a.equal(t.state().members[0].agreementVersion,1);a.equal(JSON.stringify(t.state().members[0].agreementSnapshot.sections),prior);a.equal(t.run('agreedCurrent(S.members[0])'),false);
});
test('member receives unsigned versioned terms, returns signed proof, and acceptance is explicit',async()=>{
 const t=make();t.seed(false);await t.click('termsrequest',{id:'a'});a.equal(t.state().members[0].termsRequest.version,1);a.equal(t.state().members[0].agreed,undefined);await t.click('termsmarksent',{id:'a'});a.ok(t.state().members[0].termsRequest.sentAt);
 t.run(`proofDraft={name:'signed.pdf',type:'application/pdf',data:${JSON.stringify(pdf)}}`);t.inputs['#termsVerified']={checked:false};await t.click('termsaccept',{id:'a'});a.equal(t.state().members[0].termsSignedProof,undefined);
 t.inputs['#termsVerified'].checked=true;await t.click('termsaccept',{id:'a'});const m=t.state().members[0];a.equal(m.termsSignedProof.data,pdf);a.equal(m.agreementVersion,1);a.ok(m.termsReceivedAt);a.equal(t.run('agreedCurrent(S.members[0])'),true);
 a.equal(make(t.shared).run('agreedCurrent(S.members[0])'),true);
});

test('owner app creates text link, pulls signed response and locally archives approval without exporting owner key',async()=>{
 const {DatabaseSync}=require('node:sqlite'),db=new DatabaseSync(':memory:'),{default:worker}=await import('../signing/worker.mjs');
 db.exec(fs.readFileSync(path.join(__dirname,'..','signing/migrations/0001_signatures.sql'),'utf8'));db.exec(fs.readFileSync(path.join(__dirname,'..','signing/migrations/0002_devices.sql'),'utf8'));const key=randomBytes(32).toString('base64url'),origin='https://sign.synthetic.example',app='https://app.synthetic.example';
 const dev=randomBytes(16).toString('base64url'),devToken=randomBytes(32).toString('base64url');db.prepare('INSERT INTO jamiya_devices (id,token_hash,label,created_at) VALUES (?,?,?,?)').run(dev,require('node:crypto').createHash('sha256').update(devToken).digest('hex'),'synthetic',Date.now());
 const env={APP_ORIGIN:app,SIGNING_ORIGIN:origin,OWNER_KEY:key,RATE_SECRET:randomBytes(32).toString('base64url'),RATE_LIMITER:{limit:async()=>({success:true})},DB:{prepare(sql){return {bind(...args){const s=db.prepare(sql);return {first:async()=>s.get(...args)||null,run:async()=>({meta:{changes:Number(s.run(...args).changes)}})}}}}}};
 try{
  const t=make();t.seed(false);t.w.fetch=(url,opts)=>worker.fetch(new Request(url,{...opts,headers:{...opts.headers,Origin:app,'CF-Connecting-IP':'192.0.2.2'}}),env);
  t.run(`signingSession={origin:${JSON.stringify(origin)},device:${JSON.stringify(dev)},token:${JSON.stringify(devToken)},label:'synthetic',linkedAt:Date.now()}`);
  await t.run("remotePrepare('a')");let q=t.state().members[0].remoteInvite;a.equal(q.status,'published');a.match(t.w.lastSheet,/إرسال الشروط نصاً/);a.match(t.w.lastSheet,/\/sign#/);a.ok(!JSON.stringify(t.state()).includes(key));a.ok(!JSON.stringify(t.state()).includes(devToken));a.ok(!t.w.lastSheet.includes(q.key));a.ok(!t.w.lastSheet.includes(q.token));a.ok(t.w.lastSheet.includes(q.challenge));
  const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+4n1sAAAAASUVORK5CYII=';
  const response=await t.run(`remoteCrypto('seal',S.members[0].remoteInvite,'signature',{id:${JSON.stringify(q.id)},digest:${JSON.stringify(q.digest)},version:1,name:'A',consent:true,signature:${JSON.stringify(png)}})`);
  const result=await worker.fetch(new Request(origin+'/api/member/sign',{method:'POST',headers:{'Origin':origin,'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.3'},body:JSON.stringify({id:q.id,token:q.token,cipher:response})}),env);a.equal(result.status,200);
  t.w.document.hidden=true;await t.run('pollRemote()');a.equal(t.state().members[0].remoteInvite.status,'published');
  t.w.document.hidden=false;await t.run('pollRemote()');q=t.state().members[0].remoteInvite;a.equal(q.status,'received');a.equal(t.state().members[0].agreed,undefined);t.inputs['#remoteVerified']={checked:true};await t.click('remoteaccept',{id:'a'});a.equal(t.state().members[0].remoteInvite.status,'accepted');a.equal(t.state().members[0].sig,png);a.equal(t.run('agreedCurrent(S.members[0])'),true);a.ok(!JSON.stringify(t.state()).includes(key));
  a.equal(make(t.shared).run("S.members[0].remoteInvite.status"),'accepted');
  await t.run("activateVault('Synthetic-strong-passphrase42','Synthetic-strong-passphrase42')");
  await a.rejects(t.run("remotePurge('a')"),/نسخة مشفرة/);a.equal(db.prepare('SELECT count(*) n FROM jamiya_signatures').get().n,1);
  await t.run('verifyBackup(baseRaw)');await t.run("remotePurge('a')");a.equal(db.prepare('SELECT count(*) n FROM jamiya_signatures').get().n,0);a.equal(t.run("S.members[0].sig"),png);a.ok(t.run("S.members[0].remoteInvite.serverDeletedAt"));
 }finally{db.close()}
});

 test('vault seals local records, rejects wrong password and tampering, atomically persists edits and keeps old data on quota failure',async()=>{
  const t=make();t.seed();const original=t.state(),pw='Synthetic-strong-passphrase42';
  await a.rejects(t.run("activateVault('123456789012','123456789012')"));a.deepEqual(t.state(),original);
  const previous=t.shared.get('jamiya-v1');const set=t.w.localStorage.setItem;t.w.localStorage.setItem=()=>{throw Object.assign(Error('quota'),{name:'QuotaExceededError'})};
  await a.rejects(t.run(`activateVault(${JSON.stringify(pw)},${JSON.stringify(pw)})`));a.equal(t.shared.get('jamiya-v1'),previous);t.w.localStorage.setItem=set;
  await t.run(`activateVault(${JSON.stringify(pw)},${JSON.stringify(pw)})`);const raw=t.shared.get('jamiya-v1'),env=t.state();a.equal(env.format,'jamiya-vault-v1');a.ok(!raw.includes('payments'));a.ok(!raw.includes(pw));
  a.deepEqual(JSON.parse(await t.run('openVault(JSON.parse(baseRaw),vaultKey).then(x=>JSON.stringify(x))')),original);
  await a.rejects(t.run("deriveVault('wrong-password',vaultSalt).then(k=>openVault(JSON.parse(baseRaw),k))"));
  await a.rejects(t.run("openVault({...JSON.parse(baseRaw),cipher:(JSON.parse(baseRaw).cipher[0]==='A'?'B':'A')+JSON.parse(baseRaw).cipher.slice(1)},vaultKey)"));
  t.fields(1000);await t.click('saveset');a.notEqual(t.state().iv,env.iv);a.ok(!t.shared.get('jamiya-v1').includes('manager'));
  const saved=t.shared.get('jamiya-v1');t.w.localStorage.setItem=()=>{throw Object.assign(Error('quota'),{name:'QuotaExceededError'})};t.inputs['#sMgr'].value='not-committed';await t.click('saveset');a.equal(t.shared.get('jamiya-v1'),saved);a.notEqual(t.run('S.manager'),'not-committed');
  const u=make(t.shared);a.equal(u.run('vaultEnabled'),true);a.equal(u.run('S.members.length'),0);a.equal(u.run('vaultKey'),null);a.throws(()=>u.run('save()'),/افتح الخزنة/);
 });
 test('device link: token sealed with the vault, auto-connects after unlock, never in backup, wrong passphrase gives nothing, unlink revokes on server',async()=>{
  const {DatabaseSync}=require('node:sqlite'),db=new DatabaseSync(':memory:'),{default:worker}=await import('../signing/worker.mjs'),crypto=require('node:crypto');
  for(const f of ['0001_signatures.sql','0002_devices.sql'])db.exec(fs.readFileSync(path.join(__dirname,'..','signing/migrations',f),'utf8'));
  const origin='https://sign.synthetic.example',app='https://app.synthetic.example',key=randomBytes(32).toString('base64url');
  const env={APP_ORIGIN:app,SIGNING_ORIGIN:origin,OWNER_KEY:key,RATE_SECRET:randomBytes(32).toString('base64url'),RATE_LIMITER:{limit:async()=>({success:true})},DB:{prepare(sql){return {bind(...args){const st=db.prepare(sql);return {first:async()=>st.get(...args)||null,all:async()=>({results:st.all(...args)}),run:async()=>({meta:{changes:Number(st.run(...args).changes)}})}}}}}};
  try{
   const t=make(),pw='Synthetic-strong-passphrase42';t.seed(false);
   for(const k of ['#lockBox','#sheet','#view','#title','#sub'])t.inputs[k]={innerHTML:'',textContent:''};
   t.w.document.body={addEventListener(){},classList:{contains:()=>false,add(){},remove(){}}};t.w.setInterval=()=>1;t.w.clearInterval=()=>{};
   t.w.fetch=(url,opts)=>worker.fetch(new Request(url,{...opts,headers:{...opts.headers,Origin:app,'CF-Connecting-IP':'192.0.2.9'}}),env);
   await t.run(`activateVault(${JSON.stringify(pw)},${JSON.stringify(pw)})`);
   // enroll the way signingConnect does (signingConnect itself refuses without an isolated deployment build)
   const rec=await t.run(`(async()=>{const rec={origin:${JSON.stringify(origin)},device:rand64(16),token:rand64(32),label:'synthetic phone',linkedAt:Date.now()};await adminPost(rec.origin,${JSON.stringify(key)},'device/enroll',{device:rec.device,tokenHash:await hexHash(rec.token),label:rec.label});localStorage.setItem(DKEY,await sealDevice(rec));return rec})()`);
   const stored=t.shared.get('jamiya-device-v1');a.ok(stored);a.ok(!stored.includes(rec.token));a.ok(!stored.includes(rec.device));a.ok(!stored.includes(key));
   a.ok(!t.shared.get('jamiya-v1').includes(rec.token));a.ok(!JSON.stringify(t.run('JSON.parse(JSON.stringify(S))')).includes(rec.token));
   // backup = the vault envelope only; it never contains the device record
   a.ok(!t.run('baseRaw').includes(rec.token));a.ok(!t.run('baseRaw').includes('jamiya-device-v1'));
   t.run('vaultLock()');a.equal(t.run('signingSession'),null);a.equal(t.run('vaultKey'),null);
   await t.run("unlockVault('wrong-passphrase-123')");a.equal(t.run('signingSession'),null);
   await t.run(`unlockVault(${JSON.stringify(pw)})`);for(let k=0;k<300&&!t.run('signingSession');k++)await new Promise(r=>setTimeout(r,10));await t.run('autoConnectDevice()');
   a.equal(t.run('signingSession?.device'),rec.device);for(let k=0;k<300&&!db.prepare('SELECT last_used_at FROM jamiya_devices WHERE id=?').get(rec.device).last_used_at;k++)await new Promise(r=>setTimeout(r,10));a.ok(db.prepare('SELECT last_used_at FROM jamiya_devices WHERE id=?').get(rec.device).last_used_at);
   // unlink revokes on the server and removes the local record
   t.inputs['#signKey']=null;await t.run('deviceUnlink()');a.equal(t.run('signingSession'),null);a.equal(t.shared.get('jamiya-device-v1'),undefined);a.ok(db.prepare('SELECT revoked_at FROM jamiya_devices WHERE id=?').get(rec.device).revoked_at);
   const again=await worker.fetch(new Request(origin+'/api/owner/check',{method:'POST',headers:{Origin:app,'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.9',Authorization:'Device '+rec.device+'.'+rec.token},body:'{}'}),env);a.equal(again.status,401);
   // server-side revoke from another device: next unlock drops the link and tells the owner
   const r2=await t.run(`(async()=>{const rec={origin:${JSON.stringify(origin)},device:rand64(16),token:rand64(32),label:'second',linkedAt:Date.now()};await adminPost(rec.origin,${JSON.stringify(key)},'device/enroll',{device:rec.device,tokenHash:await hexHash(rec.token),label:rec.label});localStorage.setItem(DKEY,await sealDevice(rec));return rec})()`);
   db.prepare('UPDATE jamiya_devices SET revoked_at=? WHERE id=?').run(Date.now(),r2.device);
   t.run('vaultLock()');await t.run(`unlockVault(${JSON.stringify(pw)})`);for(let k=0;k<300&&t.shared.get('jamiya-device-v1');k++)await new Promise(r=>setTimeout(r,10));
   a.equal(t.run('signingSession'),null);a.equal(t.shared.get('jamiya-device-v1'),undefined);
   // offline: link stays and reconnects later
   const r3=await t.run(`(async()=>{const rec={origin:${JSON.stringify(origin)},device:rand64(16),token:rand64(32),label:'third',linkedAt:Date.now()};await adminPost(rec.origin,${JSON.stringify(key)},'device/enroll',{device:rec.device,tokenHash:await hexHash(rec.token),label:rec.label});localStorage.setItem(DKEY,await sealDevice(rec));return rec})()`);
   t.run('vaultLock()');const realFetch=t.w.fetch;t.w.fetch=()=>Promise.reject(new TypeError('offline'));await t.run(`unlockVault(${JSON.stringify(pw)})`);for(let k=0;k<300&&!t.run('signingSession');k++)await new Promise(r=>setTimeout(r,10));await t.run('autoConnectDevice()');
   a.equal(t.run('signingSession?.device'),r3.device);a.ok(t.shared.get('jamiya-device-v1'));
   await t.run('deviceUnlink()');a.equal(t.run('signingSession?.device'),r3.device,'offline unlink must not pretend success');a.ok(t.shared.get('jamiya-device-v1'));
   t.w.fetch=realFetch;
  }finally{db.close()}
 });
 test('signed agreement carries a tamper seal; any later change to the signature, terms or date shows as changed',async()=>{
  const t=make();t.seed(false);t.run("S.members[0].phone='0500000000'");
  await t.click('savesig',{id:'a'});const m=t.state().members[0];a.match(m.agreementSeal,/^[0-9a-f]{64}$/);a.equal(await t.run("sealState(S.members[0])"),'ok');
  t.run("S.members[0].sig='data:image/png;base64,AAAA'");a.equal(await t.run("sealState(S.members[0])"),'bad');
  t.run(`S.members[0].sig=${JSON.stringify(m.sig)};S.members[0].agreed='2020-01-01'`);a.equal(await t.run("sealState(S.members[0])"),'bad');
  t.run(`S.members[0].agreed=${JSON.stringify(m.agreed)}`);a.equal(await t.run("sealState(S.members[0])"),'ok');
  a.equal(await t.run("sealState(S.members[1])"),'');
 });
 test('association runs on the members it has: no fixed share target in steps, members view or settings',()=>{
  const t=make();a.equal(t.run('blank().target'),0);t.seed(false);a.equal(t.run('totalShares()'),2);a.equal(t.run('S.months.length'),2);a.equal(t.run('pot()'),2000);
  a.doesNotMatch(html,/للاكتمال|sTarget|عدد الأسهم المطلوب/);
  a.match(t.run('defaultTermsSections()[0][1][0]'),/عدد الأسهم: 2/);
 });
 test('F01 a lock during a pending device check never brings the token back; F02 a refused unlink keeps the link',async()=>{
  const {DatabaseSync}=require('node:sqlite'),db=new DatabaseSync(':memory:'),{default:worker}=await import('../signing/worker.mjs');
  for(const f of ['0001_signatures.sql','0002_devices.sql'])db.exec(fs.readFileSync(path.join(__dirname,'..','signing/migrations',f),'utf8'));
  const origin='https://sign.synthetic.example',app='https://app.synthetic.example',key=randomBytes(32).toString('base64url');
  const env={APP_ORIGIN:app,SIGNING_ORIGIN:origin,OWNER_KEY:key,RATE_SECRET:randomBytes(32).toString('base64url'),RATE_LIMITER:{limit:async()=>({success:true})},DB:{prepare(sql){return {bind(...args){const st=db.prepare(sql);return {first:async()=>st.get(...args)||null,all:async()=>({results:st.all(...args)}),run:async()=>({meta:{changes:Number(st.run(...args).changes)}})}}}}}};
  try{
   const t=make(),pw='Synthetic-strong-passphrase42';t.seed(false);
   for(const k of ['#lockBox','#sheet','#view','#title','#sub'])t.inputs[k]={innerHTML:'',textContent:''};
   t.w.document.body={addEventListener(){},classList:{contains:()=>false,add(){},remove(){}}};let timers=0;t.w.setInterval=()=>++timers;t.w.clearInterval=()=>{};
   let origin2=app;t.w.fetch=(url,opts)=>worker.fetch(new Request(url,{...opts,headers:{...opts.headers,Origin:origin2,'CF-Connecting-IP':'192.0.2.9'}}),env);
   await t.run(`activateVault(${JSON.stringify(pw)},${JSON.stringify(pw)})`);
   const rec=await t.run(`(async()=>{const rec={origin:${JSON.stringify(origin)},device:rand64(16),token:rand64(32),label:'p',linkedAt:Date.now()};await adminPost(rec.origin,${JSON.stringify(key)},'device/enroll',{device:rec.device,tokenHash:await hexHash(rec.token),label:rec.label});localStorage.setItem(DKEY,await sealDevice(rec));return rec})()`);
   // lock while openDevice / check are still pending
   t.run('vaultLock()');t.run('signingSession=null');await t.run(`unlockVault(${JSON.stringify(pw)})`);t.run('signingSession=null;stopRemotePolling()');
   const pending=t.run('autoConnectDevice()');t.run('vaultLock()');await pending;for(let k=0;k<300;k++)await new Promise(r=>setTimeout(r,10));
   a.equal(t.run('signingSession'),null);a.equal(t.run('vaultKey'),null);
   // refused unlink (wrong origin -> 403) keeps the link and the local record
   await t.run(`unlockVault(${JSON.stringify(pw)})`);for(let k=0;k<300&&!t.run('signingSession');k++)await new Promise(r=>setTimeout(r,10));a.equal(t.run('signingSession?.device'),rec.device);
   origin2='https://attacker.synthetic.example';await t.run('deviceUnlink()');
   a.equal(t.run('signingSession?.device'),rec.device);a.ok(t.shared.get('jamiya-device-v1'));a.equal(db.prepare('SELECT revoked_at FROM jamiya_devices WHERE id=?').get(rec.device).revoked_at,null);
   origin2=app;await t.run('deviceUnlink()');a.equal(t.run('signingSession'),null);a.equal(t.shared.get('jamiya-device-v1'),undefined);
  }finally{db.close()}
 });
 test('F03 a late seal result for one member never labels another member',async()=>{
  const t=make();t.seed(false);
  await t.click('savesig',{id:'a'});await t.click('savesig',{id:'b'});t.run("S.members[1].sig='data:image/png;base64,AAAA'");
  const src=html.match(/let sealReq=0;\nfunction showEdit\(id\)\{[^\n]*\}/)[0];t.run(src.replace('let sealReq=0;\n',''));t.run('showEditBase=()=>{}');
  const el={dataset:{member:'a'},textContent:'',style:{}};t.inputs['#sealState']=el;
  t.run("showEdit('a')");el.dataset.member='b';t.run("showEdit('b')");
  for(let k=0;k<300&&!el.textContent;k++)await new Promise(r=>setTimeout(r,10));
  await new Promise(r=>setTimeout(r,50));
  a.match(el.textContent,/تغيّر السجل/);
 });
 test('F07 a vault lock during first device registration still saves the sealed link; F08 a failed save plus failed cleanup never claims a revoke; lost enroll reply is cleaned up',async()=>{
  const {DatabaseSync}=require('node:sqlite'),{default:worker}=await import('../signing/worker.mjs');
  const owner='https://owner.synthetic.example',origin='https://sign.synthetic.example';
  const deployed=src=>src.replace('const DEPLOYMENT=null;','var location={origin:'+JSON.stringify(owner)+',hostname:"owner.synthetic.example",protocol:"https:"};const DEPLOYMENT={ownerOrigin:'+JSON.stringify(owner)+',signingOrigin:'+JSON.stringify(origin)+'};');
  async function rig(){
   const db=new DatabaseSync(':memory:');for(const f of ['0001_signatures.sql','0002_devices.sql'])db.exec(fs.readFileSync(path.join(__dirname,'..','signing/migrations',f),'utf8'));
   const key=randomBytes(32).toString('base64url');
   const env={APP_ORIGIN:owner,SIGNING_ORIGIN:origin,OWNER_KEY:key,RATE_SECRET:randomBytes(32).toString('base64url'),RATE_LIMITER:{limit:async()=>({success:true})},DB:{prepare(sql){return {bind(...args){const st=db.prepare(sql);return {first:async()=>st.get(...args)||null,all:async()=>({results:st.all(...args)}),run:async()=>({meta:{changes:Number(st.run(...args).changes)}})}}}}}};
   const t=make(new Map(),deployed),pw='Synthetic-strong-passphrase42';
   for(const k of ['#lockBox','#sheet','#view','#title','#sub','#toast'])t.inputs[k]={innerHTML:'',textContent:'',classList:{add(){},remove(){}}};
   t.w.document.body={addEventListener(){},classList:{contains:()=>false,add(){},remove(){}}};t.w.setInterval=()=>1;t.w.clearInterval=()=>{};
   const hooks={};t.w.fetch=async(url,opts)=>{const p=new URL(url).pathname;if(hooks.before)await hooks.before(p);const res=await worker.fetch(new Request(url,{...opts,headers:{...opts.headers,Origin:owner,'CF-Connecting-IP':'192.0.2.7'}}),env);if(hooks.after)await hooks.after(p);return res};
   await t.run(`activateVault(${JSON.stringify(pw)},${JSON.stringify(pw)})`);
   const fill=()=>Object.assign(t.inputs,{'#signKey':{value:key},'#signOrigin':{value:origin},'#signLabel':{value:'phone'}});
   const toasts=()=>t.alerts.join(' | ');
   return {db,key,t,pw,hooks,fill,toasts,rows:()=>db.prepare('SELECT * FROM jamiya_devices').all()};
  }
  // F07: lock lands while the enroll request is in flight
  {const r=await rig();r.fill();r.hooks.after=async p=>{if(p==='/api/owner/device/enroll'){r.t.run('vaultLock()');r.hooks.after=null}};
   await r.t.run('signingConnect()');const rows=r.rows();a.equal(rows.length,1);a.equal(rows[0].revoked_at,null);
   a.ok(r.t.shared.get('jamiya-device-v1'),'sealed link must be saved');a.equal(r.t.run('signingSession'),null);a.match(r.toasts(),/محفوظ مشفراً/);
   await r.t.run(`unlockVault(${JSON.stringify(r.pw)})`);for(let k=0;k<300&&!r.t.run('signingSession');k++)await new Promise(x=>setTimeout(x,10));
   a.equal(r.t.run('signingSession?.device'),rows[0].id);r.db.close()}
  // F08: local save fails and the cleanup revoke fails too
  {const r=await rig();r.fill();const set=r.t.w.localStorage.setItem;r.t.w.localStorage.setItem=(k,v)=>{if(k==='jamiya-device-v1')throw Object.assign(Error('quota'),{name:'QuotaExceededError'});return set(k,v)};
   r.hooks.before=async p=>{if(p==='/api/owner/device/revoke')throw new TypeError('offline')};
   await r.t.run('signingConnect()');a.doesNotMatch(r.toasts(),/أُلغي من الخادم/);a.match(r.toasts(),/إدارة الأجهزة/);a.equal(r.rows()[0].revoked_at,null);a.equal(r.t.run('signingSession'),null);r.db.close()}
  // save fails, cleanup confirmed
  {const r=await rig();r.fill();const set=r.t.w.localStorage.setItem;r.t.w.localStorage.setItem=(k,v)=>{if(k==='jamiya-device-v1')throw Error('quota');return set(k,v)};
   await r.t.run('signingConnect()');a.match(r.toasts(),/أُلغي من الخادم/);a.ok(r.rows()[0].revoked_at);r.db.close()}
  // enroll reached the server but the reply was lost: cleaned up and said so
  {const r=await rig();r.fill();r.hooks.after=async p=>{if(p==='/api/owner/device/enroll'){r.hooks.after=null;throw new TypeError('reply lost')}};
   await r.t.run('signingConnect()');a.match(r.toasts(),/ما انربط شي/);a.ok(r.rows()[0].revoked_at);a.equal(r.t.shared.get('jamiya-device-v1'),undefined);r.db.close()}
  // lock before the request: nothing reaches the server
  {const r=await rig();r.fill();r.t.run('var __sd=sealDevice;sealDevice=async x=>{const s=await __sd(x);vaultLock();return s}');
   await r.t.run('signingConnect()');a.match(r.toasts(),/قبل الربط/);a.equal(r.rows().length,0);a.equal(r.t.shared.get('jamiya-device-v1'),undefined);r.db.close()}
 });
 test('private sharing never puts member text, token, or phone in an HTTP link',()=>{a.doesNotMatch(html,/wa\.me|whatsapp:\/\/send|href="[^"\n]*\?text=/);a.match(html,/navigator\.share\(\{text:f\.value\}\)/);a.match(html,/name="referrer" content="no-referrer"/)});
