export const pageHtml = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>جمعيتي — توقيع الشروط</title><style>
:root{color-scheme:light;--bg:#f5f2eb;--fg:#1e352c;--card:#fff;--line:#d6dfd7;--accent:#165d49}*{box-sizing:border-box}body{margin:0;font:1rem/1.7 system-ui,sans-serif;background:var(--bg);color:var(--fg)}main{max-width:680px;margin:auto;padding:24px 16px 48px}h1{font-size:1.65rem;margin:0 0 6px}h2{font-size:1.2rem;margin:0 0 10px}p{margin:0 0 12px}.card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:16px;margin:16px 0;overflow-wrap:anywhere}#terms{white-space:pre-wrap;font:inherit;margin:0}button,input{font:inherit}button{min-height:48px;border:0;border-radius:10px;padding:8px 16px;background:var(--accent);color:white;cursor:pointer}button.secondary{background:#e9f0e9;color:var(--fg)}button:disabled{opacity:.5;cursor:not-allowed}input[type=text],input[type=password]{min-height:48px;width:100%;border:1px solid var(--line);border-radius:10px;padding:8px;background:var(--card);color:var(--fg)}input[type=checkbox]{width:22px;height:22px;vertical-align:middle;accent-color:var(--accent)}canvas{display:block;width:100%;height:auto;aspect-ratio:3/1;background:#fff;border:2px dashed #b3bdb2;border-radius:10px;touch-action:none}label{display:block;margin:12px 0 6px}button:focus-visible,input:focus-visible,canvas:focus-visible{outline:3px solid #bc8126;outline-offset:3px}.actions{display:flex;flex-wrap:wrap;gap:10px;margin-top:12px}[hidden]{display:none!important}#status{padding:12px;background:#e9e7d8;border-radius:10px;margin:12px 0}#status.error{background:#ffe4e4;color:#7d1720}@media(prefers-color-scheme:dark){:root{color-scheme:dark;--bg:#101e19;--fg:#edf6ef;--card:#1e3028;--line:#41594b;--accent:#218867}#status{background:#293d2e}#status.error{background:#542830;color:#fff}}
</style><script src="/sign.js" defer></script></head><body><main><h1>جمعيتي</h1><p>موافقة العضو وتوقيع الشروط والأحكام</p><div id="status" role="status" aria-live="polite">جاري فتح الدعوة الآمنة…</div><section id="verify" class="card" hidden><h2>رمز التوقيع المنفصل</h2><label for="code">أدخل رمز التوقيع الذي أعطاك إياه المسؤول عبر قناة أخرى</label><input id="code" type="password" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="43"><button id="open" type="button">فتح الشروط</button></section><section id="form" hidden><div class="card"><h2 id="member"></h2><pre id="terms"></pre></div><div class="card"><h2>تأكيد الموافقة</h2><label for="name">اكتب اسمك للتأكيد</label><input id="name" type="text" autocomplete="name" maxlength="180"><label><input id="agree" type="checkbox"> قرأت النص أعلاه وأوافق على هذه النسخة من الشروط.</label><label for="pad">وقّع بإصبعك داخل الإطار</label><canvas id="pad" width="900" height="300" role="img" aria-label="مساحة التوقيع" tabindex="0"></canvas><div class="actions"><button id="clear" class="secondary" type="button">مسح التوقيع</button><button id="submit" type="button">اعتماد وإرسال التوقيع</button></div><p>يُرسل توقيعك مشفراً إلى مسؤول الجمعية. لا تُدخل رمز دخول أو بيانات بنكية.</p></div></section></main></body></html>`;
export const pageJS=String.raw`
'use strict';
const $=s=>document.getElementById(s),status=$('status'),form=$('form'),pad=$('pad'),ctx=pad.getContext('2d');
const b64u=b=>{let s='';for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode(...b.subarray(i,i+8192));return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')};
const dec=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),x=>x.charCodeAt(0));
const te=new TextEncoder(),td=new TextDecoder();
const params=new URLSearchParams(location.hash.slice(1)),id=params.get('id'),challenge=params.get('t');
let token;
let invite,key,dirty=false,down=false,busy=false,pendingCipher=null;
function note(t,error=false){status.textContent=t;status.classList.toggle('error',error)}
async function post(path,body){const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'});const o=await r.json();if(!r.ok)throw Error(o.message||'تعذر إكمال الطلب');return o}
async function decrypt(v){const [iv,c]=v.split('.');return JSON.parse(td.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:dec(iv),additionalData:te.encode('jamiya:invite:'+id)},key,dec(c))))}
async function encrypt(v){const iv=crypto.getRandomValues(new Uint8Array(12));const c=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:te.encode('jamiya:signature:'+id)},key,te.encode(JSON.stringify(v)));return b64u(iv)+'.'+b64u(new Uint8Array(c))}
const pt=e=>{const r=pad.getBoundingClientRect();return [(e.clientX-r.left)*pad.width/r.width,(e.clientY-r.top)*pad.height/r.height]};
ctx.lineWidth=5;ctx.lineCap='round';ctx.lineJoin='round';ctx.strokeStyle=ctx.fillStyle='#152c43';
let last;
pad.addEventListener('pointerdown',e=>{if(busy||pendingCipher)return;e.preventDefault();down=true;last=pt(e);try{pad.setPointerCapture(e.pointerId)}catch(_){}ctx.beginPath();ctx.arc(last[0],last[1],2.5,0,Math.PI*2);ctx.fill();dirty=true});
pad.addEventListener('pointermove',e=>{if(!down||busy||pendingCipher)return;const p=pt(e);ctx.beginPath();ctx.moveTo(...last);ctx.lineTo(...p);ctx.stroke();last=p});
for(const e of ['pointerup','pointercancel'])pad.addEventListener(e,()=>down=false);
$('clear').onclick=()=>{if(!busy&&!pendingCipher){ctx.clearRect(0,0,pad.width,pad.height);dirty=false}};
$('submit').onclick=async()=>{
 if(busy||!invite)return;const name=$('name').value.trim();if(name!==invite.member.trim()||!$('agree').checked||!dirty){note('اكتب الاسم كما يظهر، وأكد الموافقة ووقّع أولاً.',true);return}
 busy=true;$('submit').disabled=true;note('جاري إرسال التوقيع…');
 try{const signature=pad.toDataURL('image/png');if(!pendingCipher)pendingCipher=await encrypt({id,digest:invite.digest,version:invite.version,name,consent:true,signature});await post('/api/member/sign',{id,token,cipher:pendingCipher});form.hidden=true;note('تم استلام توقيعك. سيظهر لمسؤول الجمعية للمراجعة والاعتماد.')}
 catch(e){note(e.message||'تعذر إرسال التوقيع، حاول مرة أخرى.',true);busy=false;$('submit').disabled=false}
};
if(!id||!/^[A-Za-z0-9_-]{22}$/.test(id)||!challenge||!/^[A-Za-z0-9_-]{43}$/.test(challenge)||params.has('k'))note('رابط التوقيع غير صالح أو قديم',true);
else{$('verify').hidden=false;note('أدخل رمز التوقيع المنفصل. لا يظهر نص الشروط بدونه.');}
$('open').onclick=async()=>{if(busy)return;const secret=$('code').value.trim();$('code').value='';if(!/^[A-Za-z0-9_-]{43}$/.test(secret)){note('تحقق من رمز التوقيع',true);return}busy=true;$('open').disabled=true;
 try{
 token=b64u(new Uint8Array(await crypto.subtle.digest('SHA-256',te.encode('jamiya-member-v2:'+id+':'+challenge+':'+secret))));
 key=await crypto.subtle.importKey('raw',dec(secret),'AES-GCM',false,['encrypt','decrypt']);
 const r=await post('/api/member/read',{id,token});if(r.signed){$('verify').hidden=true;note('تم استلام توقيع هذه الدعوة مسبقاً.');return}
 invite=await decrypt(r.cipher);if(!invite||typeof invite.text!=='string'||typeof invite.member!=='string'||typeof invite.digest!=='string')throw Error('تعذر فتح نص الدعوة');
 $('member').textContent=invite.member+' · الإصدار '+invite.version;$('terms').textContent=invite.text;$('verify').hidden=true;form.hidden=false;note('اقرأ الشروط ثم وقّع وأرسل موافقتك.');
 }catch(e){token=null;key=null;invite=null;note('الرمز غير صحيح أو الدعوة غير متاحة',true)}finally{busy=false;$('open').disabled=false}
};
`;
