// Executed by the stock Node image. Only the private, hash-pinned release is executable.
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtempSync} from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
const env=process.env;
const url=new URL(env.IDENTITY_ENDPOINT);
url.search=new URLSearchParams({'api-version':'2019-08-01',resource:'https://storage.azure.com/',client_id:env.AZURE_CLIENT_ID});
const dir=mkdtempSync('/tmp/shea-');
for(let attempt=0;;attempt++){
  try {
    const auth=await fetch(url,{headers:{'X-IDENTITY-HEADER':env.IDENTITY_HEADER},redirect:'error'});
    if(!auth.ok)throw Error('Identity '+auth.status);
    const token=(await auth.json()).access_token;
    const r=await fetch('https://'+env.SHEA_STORAGE+'.blob.core.windows.net/releases/'+env.SHEA_RELEASE+'.tgz',{
      headers:{Authorization:'Bearer '+token,'x-ms-version':'2023-11-03','x-ms-date':new Date().toUTCString()},redirect:'error'
    });
    if(!r.ok)throw Error('Release fetch '+r.status);
    const bytes=Buffer.from(await r.arrayBuffer());
    if(createHash('sha256').update(bytes).digest('hex')!==env.SHEA_RELEASE)throw Error('Release verification failed');
    execFileSync('tar',['-xzf','-','-C',dir],{input:bytes});
    break;
  } catch(e) {
    if(attempt>=4)throw e;
    await wait(2000);
  }
}
process.chdir(dir);
process.argv[1]=dir+'/server.mjs';
await import(process.argv[1]);
