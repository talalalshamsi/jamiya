// Synthetic state and real inline app handlers. UI, storage and lock are controlled test doubles.
const {webcrypto,randomBytes}=require('node:crypto');
const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const js=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)[1];
function make(shared=new Map()){
 const events={},inputs={},alerts=[];
 const stub={addEventListener(){},classList:{contains:()=>false}};
 const w={Date,Math,Intl,JSON,Set,Map,TextEncoder,TextDecoder,URL,URLSearchParams,crypto:webcrypto,atob,btoa,Uint8Array,confirm:()=>true,setTimeout:()=>0,clearTimeout(){},
  document:{body:stub,querySelector:s=>inputs[s]??(s==='#modal'?stub:null),addEventListener:(k,f)=>(events[k]??=[]).push(f)},
  navigator:{locks:{request:(n,o,f)=>Promise.resolve(f())}},
  localStorage:{getItem:k=>shared.get(k)??null,setItem:(k,v)=>shared.set(k,v),removeItem:k=>shared.delete(k)},
  FileReader:class{readAsText(f){this.result=f.content;this.onload()}readAsDataURL(f){this.result=f.content;this.onload()}}};
 vm.createContext(w);vm.runInContext(js.slice(0,js.lastIndexOf('\nif(!deploymentMatch()){render()}else if(vaultEnabled){showVaultUnlock()}else{')),w);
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
 db.exec(fs.readFileSync(path.join(__dirname,'..','signing/migrations/0001_signatures.sql'),'utf8'));const key=randomBytes(32).toString('base64url'),origin='https://sign.synthetic.example',app='https://app.synthetic.example';
 const env={APP_ORIGIN:app,SIGNING_ORIGIN:origin,OWNER_KEY:key,RATE_SECRET:randomBytes(32).toString('base64url'),RATE_LIMITER:{limit:async()=>({success:true})},DB:{prepare(sql){return {bind(...args){const s=db.prepare(sql);return {first:async()=>s.get(...args)||null,run:async()=>({meta:{changes:Number(s.run(...args).changes)}})}}}}}};
 try{
  const t=make();t.seed(false);t.w.fetch=(url,opts)=>worker.fetch(new Request(url,{...opts,headers:{...opts.headers,Origin:app,'CF-Connecting-IP':'192.0.2.2'}}),env);
  t.run(`signingSession={origin:${JSON.stringify(origin)},key:${JSON.stringify(key)}}`);
  await t.run("remotePrepare('a')");let q=t.state().members[0].remoteInvite;a.equal(q.status,'published');a.match(t.w.lastSheet,/إرسال الشروط نصاً/);a.match(t.w.lastSheet,/\/sign#/);a.ok(!JSON.stringify(t.state()).includes(key));a.ok(!t.w.lastSheet.includes(q.key));a.ok(!t.w.lastSheet.includes(q.token));a.ok(t.w.lastSheet.includes(q.challenge));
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
 test('private sharing never puts member text, token, or phone in an HTTP link',()=>{a.doesNotMatch(html,/wa\.me|whatsapp:\/\/send|href="[^"\n]*\?text=/);a.match(html,/navigator\.share\(\{text:f\.value\}\)/);a.match(html,/name="referrer" content="no-referrer"/)});
