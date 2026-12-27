// Limited read-only HTTPS checks against Jamiya's expressly approved synthetic staging environment.
// Never pass an owner key, real invitation ID, data or personal information to this script.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash,randomBytes} from 'node:crypto';
import {buildOwnerHtml,assetFiles} from '../signing/build-owner.mjs';
const owner='https://jamiya-owner-staging.almazaji-ad.workers.dev';
const signing='https://jamiya-sign-staging.almazaji-ad.workers.dev';
const {html,headers}=buildOwnerHtml(readFileSync(new URL('../index.html',import.meta.url),'utf8'),owner,signing);
const hash=b=>createHash('sha256').update(b).digest('hex');let checks=0;
const pass=m=>{checks++;console.log('PASS '+m)};
const get=async(url,options={})=>fetch(url,{...options,signal:AbortSignal.timeout(20000),redirect:'error'});
const root=await get(owner+'/');assert.equal(root.status,200);
const csp=headers.split('\n').find(x=>x.includes('Content-Security-Policy:')).split('Content-Security-Policy: ')[1];
assert.equal(root.headers.get('content-security-policy'),csp);
assert.equal(root.headers.get('x-frame-options')?.toUpperCase(),'DENY');
assert.equal(root.headers.get('referrer-policy'),'no-referrer');
assert.match(root.headers.get('cache-control')||'',/no-store/i);
assert.match(root.headers.get('x-robots-tag')||'',/noindex/i);
const deployedHtml=await root.text();assert.equal(hash(Buffer.from(deployedHtml)),hash(Buffer.from(html)));assert.ok(deployedHtml.includes('توليد مفتاح آمن')&&deployedHtml.includes('نسخ المفتاح'));pass('exact isolated owner HTML, local key setup and deployed security headers');
for(const file of assetFiles){
 const r=await get(owner+'/'+file);
 assert.equal(r.status,200,file);assert.equal(hash(Buffer.from(await r.arrayBuffer())),hash(readFileSync(new URL('../'+file,import.meta.url))),file);
}pass('all 11 local asset files match committed bytes');
const sign=await get(signing+'/sign');assert.equal(sign.status,200);
assert.match(sign.headers.get('content-security-policy')||'',/frame-ancestors 'none'/);
assert.equal(sign.headers.get('referrer-policy'),'no-referrer');
assert.match(sign.headers.get('cache-control')||'',/no-store/i);
assert.match(await sign.text(),/جمعيتي/);pass('member signing page served securely');
const post=async(path,origin,body)=>get(signing+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)});
const wrong=await post('/api/owner/check','https://untrusted.synthetic.example',{});assert.equal(wrong.status,403);assert.equal(wrong.headers.get('access-control-allow-origin'),null);pass('wrong origin denied without CORS');
const absent=await post('/api/owner/check',owner,{});assert.equal(absent.status,401);assert.equal(absent.headers.get('access-control-allow-origin'),owner);pass('owner request without secret denied');
const id=randomBytes(16).toString('base64url');
const noCode=await post('/api/member/read',signing,{id});assert.equal(noCode.status,404);assert.ok(!(await noCode.json()).cipher);pass('member without code cannot read terms');
const invalid=await post('/api/member/read',signing,{id,token:randomBytes(32).toString('base64url')});assert.equal(invalid.status,404);assert.ok(!(await invalid.json()).cipher);pass('nonexistent synthetic invitation with unrelated code denied');
const pre=await get(signing+'/api/owner/check',{method:'OPTIONS',headers:{Origin:owner,'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'content-type,authorization'}});assert.equal(pre.status,204);assert.equal(pre.headers.get('access-control-allow-origin'),owner);pass('allowed owner preflight exact origin');
console.log('staging HTTPS '+checks+' PASS; no remote writes performed');
