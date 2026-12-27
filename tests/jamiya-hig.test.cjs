const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const html=read('index.html'),sw=read('sw.js'),css=html.split('/* TALAL PRO HIG')[1]||'';
test('Arabic RTL, zoom allowed, semantic navigation and dialog',()=>{
 assert.match(html,/<html lang="ar" dir="rtl">/);assert.match(html,/width=device-width,initial-scale=1,viewport-fit=cover/);
 assert.doesNotMatch(html,/user-scalable=no|maximum-scale/);
 assert.match(html,/<nav id="nav" aria-label="التنقل الرئيسي">/);
 assert.match(html,/aria-current="page"/);assert.match(html,/role="dialog" aria-modal="true"/);
 assert.match(html,/role="status" aria-live="polite"/);
 assert.match(html,/class="grow member-log" data-act="log"/);
 assert.match(html,/data-act="importpick">استرجاع نسخة<\/button>/);
});
test('touch sizes, reflow and keyboard focus are guarded',()=>{
 assert.match(css,/nav button\{[^}]*min-width:44px;min-height:44px/);
 assert.match(css,/\.btn,\.seg button,\.stepper button,details summary,\.member-log\{min-width:44px;min-height:44px/);
 assert.match(css,/\.stepper button\{width:44px;height:44px/);
 assert.match(css,/\.hero \.amt\{font-size:clamp\(2rem,10vw,2\.375rem\);[^}]*overflow-wrap:anywhere/);
 assert.match(css,/grid-template-columns:repeat\(auto-fit,minmax\(min\(100%/);
 assert.match(css,/:focus-visible\{outline:3px solid var\(--focus\)/);
 assert.match(html,/sheetChrome\(\)\.forEach\(el=>\{el\.inert=true\}\)/);
});
test('system dark theme, reduced motion, readable contrast and print isolation',()=>{
 assert.match(css,/@media\(prefers-color-scheme:dark\)/);
 assert.match(css,/@media\(prefers-reduced-motion:reduce\)/);
 assert.match(css,/\.receipt\{color-scheme:light/);assert.match(css,/@media print/);
 const lum=h=>[0,2,4].map(i=>{let v=parseInt(h.slice(i,i+2),16)/255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4}).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);
 for(const [fg,bg] of [['52645a','ffffff'],['b9cec2','1c3028'],['ffffff','146c43'],['ffffff','126653'],['9ae0c7','294a3d'],['2c230e','c9a35a']]){
  const a=lum(fg),b=lum(bg);assert.ok((Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=4.5,fg+' on '+bg)
 }
});
test('unchanged storage/lock identifiers and new PWA shell cache',()=>{
 assert.match(html,/const KEY='jamiya-v1'/);assert.match(html,/const LKEY='jamiya-lock'/);
 assert.match(sw,/const CACHE = 'jamiya-v14'/);
 for(const f of ['index.html','manifest.json','icon.svg','fonts/tajawal-ar-400.woff2','fonts/tajawal-la-800.woff2'])assert.ok(sw.includes("'./"+f+"'"));
});
test('cache activation cleans only old Jamiya caches, never other projects',async()=>{
 const handlers={},deleted=[],opened=[],matched=[];let waited,fetches=0;
 const context={URL,self:{registration:{scope:'https://synthetic.example/jamiya/'},addEventListener:(n,fn)=>handlers[n]=fn,skipWaiting(){},clients:{claim(){}}},caches:{keys:async()=>['jamiya-v7','jamiya-v8','jamiya-v9','jamiya-v10','jamiya-v11','jamiya-v12','jamiya-v13','jamiya-v14','incira-v58','hub-v10','uae-calendar-v3'],delete:async k=>deleted.push(k),open:async k=>{opened.push(k);return {addAll:async()=>{},match:async r=>{matched.push(r);return 'cached-shell'}}}},fetch:async()=>{fetches++;throw Error('offline')}};
 vm.runInNewContext(sw,context);
 handlers.activate({waitUntil:p=>waited=p});await waited;
 assert.deepEqual(deleted,['jamiya-v7','jamiya-v8','jamiya-v9','jamiya-v10','jamiya-v11','jamiya-v12','jamiya-v13']);
 let response;const request={method:'GET',url:'https://synthetic.example/jamiya/'};
 handlers.fetch({request,respondWith:p=>response=p});assert.equal(await response,'cached-shell');
 assert.deepEqual(opened,['jamiya-v14']);assert.deepEqual(matched,[request]);assert.equal(fetches,0,'cached shell must not race a failing network');
 response=undefined;handlers.fetch({request:{method:'GET',url:'https://synthetic.example/other/sensitive'},respondWith:p=>response=p});assert.equal(response,undefined);handlers.fetch({request:{method:'GET',url:'https://synthetic.example/jamiya/?private=secret'},respondWith:p=>response=p});assert.equal(response,undefined);
});
