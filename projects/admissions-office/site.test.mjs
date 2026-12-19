import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from './server.mjs';
import {siteStore} from './site-store.mjs';

test('private Site is bound to the authorized origin and local SQLite workspace',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'shea-site-'));
  const origin='https://private.example.chatgpt.site';
  const app=createApp({provider:{},storageDir:dir,siteOrigin:origin});
  app.listen(0,'127.0.0.1');
  await once(app,'listening');
  t.after(()=>{app.close();rmSync(dir,{force:true,recursive:true});});
  const url='http://127.0.0.1:'+app.address().port+'/api/site';
  const call=(fields={},headers={})=>fetch(url,{method:'POST',headers:{origin,'Content-Type':'application/json','X-Shea-Office':'1',...headers},
    body:JSON.stringify({id:'sample-2',action:'list',...fields})});
  const preflight=await fetch(url,{method:'OPTIONS',headers:{origin}});
  assert.equal(preflight.status,204);
  assert.equal(preflight.headers.get('access-control-allow-origin'),origin);
  assert.equal(preflight.headers.get('access-control-allow-private-network'),'true');
  for(const other of ['null','https://public.example.chatgpt.site',origin+'.invalid']){
    const rejected=await call({},{origin:other});
    assert.equal(rejected.status,403);
    assert.equal(rejected.headers.get('access-control-allow-origin'),null);
  }
  assert.equal((await call({},{'X-Shea-Office':''})).status,403);
  const result=await (await call()).json();
  assert.ok(result.staff && result.localSite && !result.azure);
  assert.equal(result.records.length,26);
  const draft=await (await call({action:'review'})).json();
  assert.match(draft.followupDraft.body,/Public Speaking/);
  const post={action:'publish',kind:'followup',revision:0,subject:'Update',body:'Please upload.'};
  assert.equal((await call(post)).status,400);
  assert.equal((await call({...post,approved:true})).status,200);
  assert.equal((await call({...post,approved:true})).status,409);
  const saved=siteStore(dir);
  assert.equal(saved.get('sample-2').row.history[0].body,post.body);
  saved.close();
});
