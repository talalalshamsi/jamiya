// Run with jsdom 27.4.0; wholly synthetic accounts, no actual device storage or network.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {JSDOM,VirtualConsole}=require('jsdom');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8'),KEY='jamiya-v1';
const pause=ms=>new Promise(r=>setTimeout(r,ms));
function make(seed,lock){
 const errors=[],exports=[],vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
 const dom=new JSDOM(html,{url:'https://synthetic.example/jamiya/',runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:vc,beforeParse(w){
  w.scrollTo=()=>{};Object.defineProperty(w.navigator,'locks',{value:{request:(name,opts,fn)=>Promise.resolve(fn())}});w.confirm=()=>true;Object.defineProperty(w,'crypto',{value:crypto.webcrypto});w.TextEncoder=TextEncoder;w.TextDecoder=TextDecoder;
  w.URL.createObjectURL=b=>{exports.push(b);return 'blob:synthetic'};w.URL.revokeObjectURL=()=>{};
  const anchorClick=w.HTMLAnchorElement.prototype.click;w.HTMLAnchorElement.prototype.click=function(){if(this.download)return;anchorClick.call(this)};
  if(seed)w.localStorage.setItem(KEY,JSON.stringify(seed));if(lock)w.localStorage.setItem('jamiya-lock',JSON.stringify(lock));
 }});
 const w=dom.window,d=w.document,$=s=>{const el=d.querySelector(s);assert.ok(el,'missing '+s);return el},click=s=>$(s).click(),state=()=>JSON.parse(w.localStorage.getItem(KEY));
 return {dom,w,d,$,click,state,errors,exports,close:()=>{try{w.eval('clearTimeout(vaultTimer)')}catch(_){}w.close()}};
}
function add(a,name,half=false){
 // Works from home or member tab, through the actual existing form.
 a.click('[data-act="addsheet"]');a.$('#mName').value=name;if(half)a.click('[data-act="ns-"]');
 a.click('[data-act="add"]:not([data-more])');
}
test('actual app: navigation, add/full and half shares, payment, receipt edit, backup, reload, import',async()=>{
 const a=make();let b,c;
 try{
  assert.equal(a.$('#nav [aria-current]').dataset.tab,'home');
  a.click('[data-act="addsheet"]');
  assert.equal(a.$('#sheet').getAttribute('aria-label'),'إضافة عضو');
  assert.equal(a.$('#view').inert,true);
  a.$('#mName').value='عضو تجريبي أول';a.click('[data-act="add"]:not([data-more])');await pause(30);
  a.click('#nav [data-tab="mem"]');assert.equal(a.$('#nav [aria-current]').dataset.tab,'mem');
  add(a,'عضو تجريبي نصف أول',true);add(a,'عضو تجريبي نصف ثان',true);await pause(30);
  let s=a.state();assert.deepEqual(s.members.map(m=>m.shares),[1,.5,.5]);assert.equal(s.months.length,2);assert.equal(s.months[1].filter(Boolean).length,2);
  const id=s.members[0].id;
  a.click('[data-act="log"][data-id="'+id+'"]');assert.match(a.$('#sheet').getAttribute('aria-label'),/سجل عضو تجريبي أول/);a.click('[data-act="close"]');await pause(30);
  assert.equal(a.$('#view').inert,false);
  a.click('#nav [data-tab="pay"]');a.click('[data-act="paid"][data-id="'+id+'"]');a.click('[data-act="confirmpay"]');
  s=a.state();const month=Object.keys(s.payments)[0],paid=s.payments[month][id];assert.equal(paid.amount,1000);assert.equal(paid.no,1);assert.equal(s.seq,2);
  a.click('#sheet [data-act="close"]');a.click('[data-act="rcpt"][data-id="'+id+'"]');assert.match(a.$('.receipt').textContent,/إيصال دفع رقم 1/);assert.match(a.$('.receipt').textContent,/1,000/);
  a.click('[data-act="editpay"]');a.click('[data-act="pmethod"][data-v="كاش"]');a.click('[data-act="confirmpay"]');
  s=a.state();assert.equal(s.payments[month][id].amount,1000);assert.equal(s.payments[month][id].no,1);assert.equal(s.payments[month][id].method,'كاش');assert.equal(s.seq,2);
  a.click('#sheet [data-act="close"]');a.click('#nav [data-tab="set"]');await a.w.eval("activateVault('Synthetic-long-passphrase-42','Synthetic-long-passphrase-42')");a.click('[data-act="export"]');assert.equal(a.exports.length,1);
  const file=await new Promise((resolve,reject)=>{const r=new a.w.FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsText(a.exports[0])});
  assert.equal(JSON.parse(file).format,'jamiya-vault-v1');assert.ok(!file.includes(s.members[0].name));assert.deepEqual(JSON.parse(a.w.eval('JSON.stringify(S)')),s);
  b=make(s);assert.deepEqual(b.state(),s);
  c=make();c.click('#nav [data-tab="set"]');let opened=false;c.$('#imp').click=()=>{opened=true};c.click('[data-act="importpick"]');assert.ok(opened);
  const input=c.$('#imp');Object.defineProperty(input,'files',{value:[new c.w.File([file],'synthetic.json',{type:'application/json'})]});
  input.dispatchEvent(new c.w.Event('change',{bubbles:true}));
  for(let i=0;i<40&&!c.d.querySelector('#backupPass');i++)await pause(25);
  await c.w.eval("restoreEncrypted('Synthetic-long-passphrase-42')");assert.equal(c.state().format,'jamiya-vault-v1');assert.deepEqual(JSON.parse(c.w.eval('JSON.stringify(S)')),s);
  assert.deepEqual([...a.errors,...b.errors,...c.errors],[]);
 }finally{a.close();b?.close();c?.close()}
});
test('existing synthetic PIN lock still hides the app and unlocks with correct PIN without modifying data',async()=>{
 const salt=Buffer.from('synthetic-salt-01'),pin='2468',h=crypto.pbkdf2Sync(pin,salt,150000,32,'sha256').toString('base64');
 const first=make();const seed=first.state();first.close();const a=make(seed,{h,salt:salt.toString('base64'),cred:''});
 try{
  const before=a.state(),lockBefore=a.w.localStorage.getItem('jamiya-lock');
  assert.ok(a.d.body.classList.contains('locked'));
  for(const n of pin)a.click('#lock [data-act="pk"][data-v="'+n+'"]');
  for(let i=0;i<60&&a.d.body.classList.contains('locked');i++)await pause(25);
  assert.ok(!a.d.body.classList.contains('locked'));assert.deepEqual(a.state(),before);assert.equal(a.w.localStorage.getItem('jamiya-lock'),lockBefore);assert.deepEqual(a.errors,[]);
 }finally{a.close()}
});
