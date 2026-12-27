import {pageHtml,pageJS} from './page.mjs';
const tokenRE=/^[A-Za-z0-9_-]{43}$/,idRE=/^[A-Za-z0-9_-]{22}$/,hexRE=/^[0-9a-f]{64}$/;
const INVITE_TTL=7*86400000, MAX_BODY=420000, MAX_DEVICES=5;
const labelRE=/^[\p{L}\p{N} ._-]{1,40}$/u;
const te=new TextEncoder();
const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Permissions-Policy':'camera=(), microphone=(), geolocation=()','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"};
const hash=async s=>new Uint8Array(await crypto.subtle.digest('SHA-256',te.encode(s)));
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
function equal(a,b){if(a.length!==b.length)return false;if(typeof crypto.subtle.timingSafeEqual==='function')return crypto.subtle.timingSafeEqual(a,b);let d=0;for(let i=0;i<a.length;i++)d|=a[i]^b[i];return d===0}
const sealed=(v,max)=>typeof v==='string'&&v.length<=max&&/^[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{24,}$/.test(v);
class HttpError extends Error{constructor(status,message,code){super(message);this.status=status;this.code=code}}
function fail(status,msg,code){throw new HttpError(status,msg,code)}
function json(o,status,origin){return new Response(JSON.stringify(o),{status,headers:{...headers,...(status===429?{'Retry-After':'60'}:{}),'Content-Type':'application/json; charset=utf-8',...(origin?{'Access-Control-Allow-Origin':origin,'Vary':'Origin'}:{})}})}
async function read(req){
 if(!req.headers.get('content-type')?.toLowerCase().startsWith('application/json'))fail(415,'نوع الطلب غير صالح');
 const len=req.headers.get('content-length');if(len&&Number(len)>MAX_BODY)fail(413,'الطلب كبير جداً');
 const reader=req.body?.getReader();if(!reader)fail(400,'طلب فارغ');
 let size=0;const parts=[];
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>MAX_BODY){await reader.cancel();fail(413,'الطلب كبير جداً')}parts.push(value)}}finally{reader.releaseLock()}
 const bytes=new Uint8Array(size);let offset=0;for(const p of parts){bytes.set(p,offset);offset+=p.length}
 let o;try{o=JSON.parse(new TextDecoder().decode(bytes))}catch(_){fail(400,'طلب غير صالح')}
 if(!o||typeof o!=='object'||Array.isArray(o))fail(400,'طلب غير صالح');return o
}
function validOrigin(raw,local){try{const u=new URL(raw);return raw===u.origin&&!u.username&&!u.password&&!u.hostname.endsWith('.github.io')&&(u.protocol==='https:'||(local&&u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname)))}catch(_){return false}}
function configuration(req,env){const local=env.LOCAL_TEST==='1';if(!validOrigin(env.APP_ORIGIN,local)||!validOrigin(env.SIGNING_ORIGIN,local)||env.APP_ORIGIN===env.SIGNING_ORIGIN||!tokenRE.test(env.OWNER_KEY||'')||!tokenRE.test(env.RATE_SECRET||'')||env.RATE_SECRET===env.OWNER_KEY||!env.RATE_LIMITER?.limit||!env.DB)fail(503,'خدمة التوقيع غير مهيأة');if(new URL(req.url).origin!==env.SIGNING_ORIGIN)fail(403,'المصدر غير مصرح')}
async function rateCheck(req,env,kind){const ip=req.headers.get('CF-Connecting-IP')|| (env.LOCAL_TEST==='1'?'test-loopback':'');if(!ip||ip.length>64)fail(503,'خدمة التوقيع غير مهيأة');
 const key=await crypto.subtle.importKey('raw',te.encode(env.RATE_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);const digest=hex(new Uint8Array(await crypto.subtle.sign('HMAC',key,te.encode('jamiya-rate-v1:'+kind+':'+ip))));
 const r=await env.RATE_LIMITER.limit({key:'jamiya-'+kind+':'+digest});if(!r||r.success!==true)fail(429,'محاولات كثيرة، حاول بعد دقيقة')
}
// Two owner credentials:
// - OWNER_KEY (admin): kept by the owner in a password manager, used only to link or revoke devices.
// - Device token: one per linked device, stored encrypted inside that device's vault, revocable on its own.
function bearer(req){const v=req.headers.get('Authorization')||'';return v.startsWith('Bearer ')?v.slice(7):''}
async function adminAuth(req,env){
 if(!tokenRE.test(env.OWNER_KEY||''))fail(503,'خدمة التوقيع غير مهيأة');
 const key=bearer(req);if(!tokenRE.test(key)||!equal(await hash(key),await hash(env.OWNER_KEY)))fail(401,'الدخول غير مصرح');
}
async function deviceAuth(req,env){
 const v=req.headers.get('Authorization')||'',raw=v.startsWith('Device ')?v.slice(7):'',[device,token]=raw.split('.');
 if(!idRE.test(device||'')||!tokenRE.test(token||''))fail(401,'الدخول غير مصرح','unauthorized');
 const row=await first(env,'SELECT token_hash,revoked_at FROM jamiya_devices WHERE id=?',device);
 if(!row||row.revoked_at||!hexRE.test(row.token_hash||'')||!equal(te.encode(hex(await hash(token))),te.encode(row.token_hash)))fail(401,'الجهاز غير مرتبط أو أُلغي ربطه','device_revoked');
 return device
}
// Every device-scoped statement re-checks the link in the same SQL statement, so a revoke that lands
// while a request is in flight wins; a zero-change result is then reported as a revoked device.
const ALIVE='EXISTS(SELECT 1 FROM jamiya_devices WHERE id=? AND revoked_at IS NULL)';
async function stillLinked(env,device){if(!await first(env,'SELECT 1 AS ok FROM jamiya_devices WHERE id=? AND revoked_at IS NULL',device))fail(401,'الجهاز غير مرتبط أو أُلغي ربطه','device_revoked')}
const first=(env,sql,...args)=>env.DB.prepare(sql).bind(...args).first();
const run=(env,sql,...args)=>env.DB.prepare(sql).bind(...args).run();
const unavailable=()=>fail(404,'الدعوة غير متاحة أو منتهية');
export default {async fetch(req,env){
 const url=new URL(req.url),path=url.pathname,origin=req.headers.get('Origin'),owner=path.startsWith('/api/owner/'),member=path.startsWith('/api/member/');
 const allowed=owner&&origin===env.APP_ORIGIN?origin:member&&origin===env.SIGNING_ORIGIN?origin:null;
 try{
  configuration(req,env);
  if(req.method==='GET'&&(path==='/sign'||path==='/sign.js'))return new Response(path==='/sign'?pageHtml:pageJS,{headers:{...headers,'Content-Type':path==='/sign'?'text/html; charset=utf-8':'application/javascript; charset=utf-8'}});
  if(!owner&&!member)fail(404,'المسار غير موجود');
  // Exact owner origin, same-origin member page. No cookies; no wildcard CORS.
  if(!allowed)fail(403,'المصدر غير مصرح');
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers:{...headers,'Access-Control-Allow-Origin':allowed,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type, Authorization','Access-Control-Max-Age':'600','Vary':'Origin'}});
  if(req.method!=='POST')fail(405,'طريقة الطلب غير مسموحة');
  await rateCheck(req,env,owner?'owner':'member');
  const admin=['/api/owner/admin/check','/api/owner/device/enroll','/api/owner/device/list','/api/owner/device/revoke'].includes(path);
  let device=null;
  if(admin)await adminAuth(req,env);else if(owner)device=await deviceAuth(req,env);
  if(!env.DB)fail(503,'خدمة التوقيع غير مهيأة');
  const b=await read(req),now=Date.now();
  if(path==='/api/owner/admin/check'){await first(env,'SELECT id FROM jamiya_devices LIMIT 1');return json({ok:true},200,allowed)}
  if(path==='/api/owner/device/enroll'){
   if(!idRE.test(b.device||'')||!hexRE.test(b.tokenHash||'')||typeof b.label!=='string'||!labelRE.test(b.label.trim()))fail(400,'بيانات الجهاز غير صالحة');
   // Count and insert in one statement, so concurrent enrolments cannot pass the limit.
   const r=await run(env,'INSERT INTO jamiya_devices (id,token_hash,label,created_at) SELECT ?,?,?,? WHERE (SELECT COUNT(*) FROM jamiya_devices WHERE revoked_at IS NULL)<? ON CONFLICT(id) DO NOTHING',b.device,b.tokenHash,b.label.trim(),now,MAX_DEVICES);
   if(r.meta.changes!==1){if(await first(env,'SELECT id FROM jamiya_devices WHERE id=?',b.device))fail(409,'الجهاز مسجل مسبقاً');fail(409,'وصلت للحد الأعلى للأجهزة؛ ألغِ ربط جهاز قديم أولاً','device_limit')}
   return json({device:b.device,linkedAt:now},200,allowed)
  }
  if(path==='/api/owner/device/list'){
   // Active devices first (at most MAX_DEVICES), then the most recent history.
   const {results=[]}=await env.DB.prepare('SELECT id,label,created_at,last_used_at,revoked_at FROM jamiya_devices ORDER BY (revoked_at IS NOT NULL), created_at DESC LIMIT 50').bind().all();
   const total=await first(env,'SELECT COUNT(*) AS n, SUM(revoked_at IS NULL) AS active FROM jamiya_devices');
   const rows=results.map(r=>({device:r.id,label:r.label,linkedAt:r.created_at,lastUsedAt:r.last_used_at,revokedAt:r.revoked_at}));
   return json({devices:rows,total:Number(total?.n||0),active:Number(total?.active||0)},200,allowed)
  }
  if(path==='/api/owner/device/revoke'){
   if(!idRE.test(b.device||''))fail(400,'معرف غير صالح');
   await run(env,'UPDATE jamiya_devices SET revoked_at=? WHERE id=? AND revoked_at IS NULL',now,b.device);
   const r=await first(env,'SELECT revoked_at FROM jamiya_devices WHERE id=?',b.device);if(!r)fail(404,'الجهاز غير موجود');
   return json({status:'revoked'},200,allowed)
  }
  if(path==='/api/owner/device/unlink'){
   await run(env,'UPDATE jamiya_devices SET revoked_at=? WHERE id=? AND revoked_at IS NULL',now,device);
   return json({status:'revoked'},200,allowed)
  }
  if(path==='/api/owner/check'){const r=await run(env,'UPDATE jamiya_devices SET last_used_at=? WHERE id=? AND revoked_at IS NULL',now,device);if(r.meta.changes!==1)await stillLinked(env,device);return json({ok:true},200,allowed)}
  if(!idRE.test(b.id||''))fail(400,'معرف غير صالح');
  if(path==='/api/owner/create'){
   if(!hexRE.test(b.tokenHash||'')||!sealed(b.cipher,90000))fail(400,'دعوة غير صالحة');
   const ins=await run(env,'INSERT INTO jamiya_signatures (id,token_hash,invite_cipher,created_at,expires_at) SELECT ?,?,?,?,? WHERE '+ALIVE+' ON CONFLICT(id) DO NOTHING',b.id,b.tokenHash,b.cipher,now,now+INVITE_TTL,device);
   if(ins.meta.changes!==1)await stillLinked(env,device);
   const row=await first(env,'SELECT token_hash,invite_cipher,expires_at,revoked_at FROM jamiya_signatures WHERE id=?',b.id);
   if(!row||row.token_hash!==b.tokenHash||row.invite_cipher!==b.cipher||row.revoked_at||row.expires_at<=now)fail(409,'الدعوة موجودة أو منتهية؛ لا تغيير في البيانات');
   return json({id:b.id,expiresAt:row.expires_at},200,allowed)
  }
  if(path==='/api/owner/status'){
   const r=await first(env,'SELECT signed_at,response_cipher,revoked_at,expires_at FROM jamiya_signatures WHERE id=? AND '+ALIVE,b.id,device);if(!r){await stillLinked(env,device);unavailable()}
   return json({status:r.revoked_at?'revoked':r.signed_at?'signed':r.expires_at<=now?'expired':'pending',signedAt:r.signed_at,response:r.signed_at?r.response_cipher:null,expiresAt:r.expires_at},200,allowed)
  }
  if(path==='/api/owner/revoke'){
   const r=await run(env,'UPDATE jamiya_signatures SET revoked_at=? WHERE id=? AND signed_at IS NULL AND revoked_at IS NULL AND '+ALIVE,now,b.id,device);
   if(r.meta.changes!==1){await stillLinked(env,device);const old=await first(env,'SELECT signed_at,revoked_at FROM jamiya_signatures WHERE id=?',b.id);if(old?.signed_at)fail(409,'لا يمكن إلغاء دعوة موقعة؛ اجلب التوقيع أولاً');}
   return json({status:'revoked'},200,allowed)
  }
  if(path==='/api/owner/delete'){
   // Only the owner explicitly confirms local archival or expired unsigned requests.
   if(b.confirm!==true)fail(400,'يلزم تأكيد الحذف');
   const r=await run(env,'DELETE FROM jamiya_signatures WHERE id=? AND (signed_at IS NOT NULL OR revoked_at IS NOT NULL OR expires_at<=?) AND '+ALIVE,b.id,now,device);
   if(r.meta.changes!==1)await stillLinked(env,device);
   if(r.meta.changes!==1&&await first(env,'SELECT id FROM jamiya_signatures WHERE id=?',b.id))fail(409,'لا يمكن حذف دعوة نشطة');
   return json({status:'deleted'},200,allowed)
  }
  if(path!=='/api/member/read'&&path!=='/api/member/sign')fail(404,'المسار غير موجود');
  if(!tokenRE.test(b.token||''))unavailable();
  const h=hex(await hash(b.token));
  if(path==='/api/member/read'){
   const r=await first(env,'SELECT invite_cipher,expires_at,revoked_at,signed_at FROM jamiya_signatures WHERE id=? AND token_hash=?',b.id,h);
   if(!r||r.revoked_at||r.expires_at<=now)unavailable();
   return json(r.signed_at?{signed:true}:{signed:false,cipher:r.invite_cipher,expiresAt:r.expires_at},200,allowed)
  }
  if(!sealed(b.cipher,350000))fail(400,'التوقيع غير صالح أو كبير جداً');
  const result=await run(env,'UPDATE jamiya_signatures SET response_cipher=?,signed_at=? WHERE id=? AND token_hash=? AND signed_at IS NULL AND revoked_at IS NULL AND expires_at>?',b.cipher,now,b.id,h,now);
  if(result.meta.changes!==1){const row=await first(env,'SELECT signed_at,revoked_at,expires_at,response_cipher FROM jamiya_signatures WHERE id=? AND token_hash=?',b.id,h);if(row?.signed_at&&!row.revoked_at&&row.response_cipher===b.cipher)return json({accepted:true,signedAt:row.signed_at},200,allowed);unavailable()}
  return json({accepted:true,signedAt:now},200,allowed)
 }catch(e){return json({message:e instanceof HttpError?e.message:'تعذرت خدمة التوقيع، حاول لاحقاً',...(e instanceof HttpError&&e.code?{code:e.code}:{})},e instanceof HttpError?e.status:500,allowed)}
}};
