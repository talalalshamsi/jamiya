import {createHash} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync,copyFileSync,lstatSync,existsSync,realpathSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
export const assetFiles=['manifest.json','icon.svg','sw.js',...['ar','la'].flatMap(lang=>[400,500,700,800].map(weight=>'fonts/tajawal-'+lang+'-'+weight+'.woff2'))];
export function dedicatedOrigin(value){const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash||u.port||u.hostname.endsWith('.github.io')||!u.hostname.includes('.')||u.hostname==='localhost'||/^\d+\.\d+\.\d+\.\d+$/.test(u.hostname))throw Error('An explicit, dedicated HTTPS hostname is required');return u.origin}
export function buildOwnerHtml(source,owner,signing){
 const ownerOrigin=dedicatedOrigin(owner),signingOrigin=dedicatedOrigin(signing);if(ownerOrigin===signingOrigin)throw Error('Owner and signing origins must be distinct');
 const marker='const DEPLOYMENT=null; // replaced only by the isolated release builder';if(source.split(marker).length!==2)throw Error('Build marker missing or repeated');
 let html=source.replace(marker,'const DEPLOYMENT='+JSON.stringify({ownerOrigin,signingOrigin})+';');
 const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>"'sha256-"+createHash('sha256').update(m[1]).digest('base64')+"'");if(scripts.length!==2)throw Error('Unexpected inline script count');
 const csp="default-src 'self'; script-src 'self' "+scripts.join(' ')+"; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' "+signingOrigin+"; worker-src 'self'; manifest-src 'self'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'";
 const old=/<meta http-equiv="Content-Security-Policy" content="[^"<>]+">/g;if([...html.matchAll(old)].length!==1)throw Error('CSP marker not unique');html=html.replace(old,'<meta http-equiv="Content-Security-Policy" content="'+csp+'">');
 return {html,headers:['/*','  Content-Security-Policy: '+csp+"; frame-ancestors 'none'",'  X-Frame-Options: DENY','  X-Content-Type-Options: nosniff','  Referrer-Policy: no-referrer','  Permissions-Policy: camera=(), microphone=(), geolocation=()','  X-Robots-Tag: noindex, nofollow','  Cache-Control: no-store',''].join('\n')};
}
export function buildOwner({sourceDir=root,outDir,owner,signing}){
 const src=resolve(sourceDir),out=resolve(outDir);if(existsSync(out))throw Error('Output directory must not exist; never overwrite an existing deployment tree');
 // Validate complete explicit allowlist before creating output; never bundle .git, backup, test, or secret files.
 for(const file of ['index.html',...assetFiles]){const p=join(src,file);if(!lstatSync(p).isFile()||!realpathSync(p).startsWith(realpathSync(src)+'/'))throw Error('Missing/non-regular asset: '+file)}
 const {html,headers}=buildOwnerHtml(readFileSync(join(src,'index.html'),'utf8'),owner,signing);
 mkdirSync(out,{recursive:true});writeFileSync(join(out,'index.html'),html);writeFileSync(join(out,'_headers'),headers);
 for(const f of assetFiles){mkdirSync(dirname(join(out,f)),{recursive:true});copyFileSync(join(src,f),join(out,f))}return out;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [owner,signing,outDir]=process.argv.slice(2);if(!owner||!signing||!outDir)throw Error('Usage: node signing/build-owner.mjs <owner HTTPS origin> <signing HTTPS origin> <new output directory>');
 console.log('Built isolated static assets at '+buildOwner({owner,signing,outDir}));
}
