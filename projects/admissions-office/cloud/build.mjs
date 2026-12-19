import {readFileSync as read,writeFileSync as write,mkdirSync,renameSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {catalog} from '../record-handler.mjs';
import {policies} from '../policies.mjs';
import {corrected} from '../public/corrected.js';
const {build}=await import(process.env.ESBUILD_MODULE||'esbuild');
const root=resolve(process.argv[2]||'.admissions-data/private-office-site');
const config=join(root,'.openai/hosting.json');
const manifest=JSON.parse(read(config));
if(!manifest.project_id)throw Error('Missing Site identity');
delete manifest.static;
const assets={};
const types={html:'text/html; charset=utf-8',css:'text/css',js:'text/javascript',svg:'image/svg+xml',woff2:'font/woff2',txt:'text/plain'};
for(const name of ['office.html','office.css','office.js','recruitment.js','performance.js','dashboard.js','followup.js','changes.js','second-review.js','corrected.js','campus.svg',
  'assets/dm-sans.woff2','assets/playfair.woff2','assets/dm-sans-OFL.txt','assets/playfair-OFL.txt']){
  let value=read('public/'+name);
  if(name==='office.html')value=Buffer.from(value.toString().replace('<html lang="en">','<html lang="en" data-cloud-office>').replace('id="login"','id="login" hidden'));
  if(name==='corrected.js')value=Buffer.from('export const corrected='+JSON.stringify(Object.fromEntries(Object.keys(corrected).filter(id=>id!=='partial').map(id=>[id,true]))));
  if(name==='office.js')value=Buffer.from(value.toString().replace("siteMode ? 'http://127.0.0.1:3100/api/site' : ",""));
  assets[name==='office.html'?'/index.html':'/'+name]=[types[name.split('.').pop()],value.toString('base64')];
}
const result=await build({entryPoints:['cloud/worker.mjs'],bundle:true,write:false,format:'esm',platform:'browser',
  target:'es2022',minify:true,external:['node:*'],banner:{js:"import {Buffer} from 'node:buffer';"},
  plugins:[{name:'shea',setup(b){
    b.onResolve({filter:/^office:assets$/},()=>({path:'assets',namespace:'office'}));
    b.onLoad({filter:/.*/,namespace:'office'},()=>({contents:'export const assets='+JSON.stringify(assets)+';export const catalog=new Map('+JSON.stringify([...catalog()])+');'}));
    b.onLoad({filter:/\/policies\.mjs$/},()=>({contents:`import {searchPolicies as search} from './policy-search.mjs';
      export * from './policy-search.mjs';
      export const policies=${JSON.stringify(policies)};
      export const searchPolicies=(...args)=>search(policies,...args);`}));
  }}]});
const code=result.outputFiles[0].text;
if(/sk-[\w-]{25,}|agent_[\w-]{24,}|vs_[\w-]{20,}|Jordan Lee|node:sqlite/.test(code))throw Error('Unexpected Worker contents');
write(join(root,'check.mjs'),read('cloud/check.mjs'));
const dist=join(root,'dist');
if(existsSync(join(dist,'index.html')))renameSync(dist,root+'-static-backup-'+Date.now());
mkdirSync(join(dist,'server'),{recursive:true});
mkdirSync(join(dist,'.openai'),{recursive:true});
for(const file of [config,join(dist,'.openai/hosting.json')])write(file,JSON.stringify(manifest,null,2)+'\n');
write(join(dist,'server/index.js'),code);
console.log('Worker bytes',code.length,'imports',[...new Set(code.match(/node:[a-z_\/-]+/g))]);
