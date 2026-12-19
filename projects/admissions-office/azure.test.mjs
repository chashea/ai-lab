import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createApp} from './server.mjs';
import {fixtures,revisionFile} from './azure/storage.mjs';

test('Azure office enforces owner, origin, source integrity, approval and optimistic writes',async t=>{
  const demo=fixtures();
  const stored=structuredClone(demo.get('sample-2'));
  const id=stored.row.person.id, owner='owner',origin='https://office.example';
  let etag=1;
  const db={
    list:async()=>[stored.row],get:async()=>({row:structuredClone(stored.row),etag}),
    put:async(row,expected)=>{assert.equal(expected,etag++);stored.row=row;},
    blob:async name=>{
      for (const partial of [true,false]){
        const file=revisionFile(id,partial);
        if(name===file.name)return file.bytes;
      }
      return Buffer.from(stored.bytes);
    }
  };
  const app=createApp({azure:{db,owner,origin},provider:{}});
  app.listen(0,'127.0.0.1');
  await once(app,'listening');
  t.after(()=>app.close());
  const send=async(body,overrides={})=>fetch('http://127.0.0.1:'+app.address().port+'/api/office',{
    method:'POST',headers:{origin,'Content-Type':'application/json','x-ms-client-principal-id':owner,
      'x-ms-client-principal-idp':'aad',...overrides},body:JSON.stringify({id,...body})
  });
  const list={action:'list'};
  assert.equal((await send(list,{'x-ms-client-principal-id':'stranger'})).status,403);
  assert.equal((await send(list,{origin:'https://elsewhere.example'})).status,403);
  assert.equal((await send(list,{'x-ms-client-principal-idp':'other'})).status,403);
  const data=await (await send(list)).json();
  assert.equal(data.records[0].name,'Jordan Lee');
  assert.equal(data.azure,true);
  assert.ok(!JSON.stringify(data).includes('Public Speaking'));
  const review=await (await send({action:'review'})).json();
  assert.ok(review.rows.length>0);
  const post={action:'publish',subject:'Update',body:'Upload a transcript',kind:'followup',revision:0};
  assert.equal((await send(post)).status,400);
  assert.equal((await send({...post,approved:true})).status,200);
  assert.equal(stored.row.history.length,1);
  assert.equal((await send({...post,approved:true})).status,409);
  const saved=stored.bytes;
  stored.bytes=Buffer.from('different source');
  assert.equal((await send({action:'review'})).status,502);
  stored.bytes=saved;
  const partial={action:'simulateReturn',revision:1,partial:true};
  assert.equal((await send(partial)).status,200);
  assert.equal((await send(partial)).status,409);
  const returned=await (await send({action:'review'})).json();
  assert.match(returned.followupDraft.body,/official copy/);
  assert.doesNotMatch(returned.followupDraft.body,/Public Speaking/);
  assert.equal(stored.row.history.length,1);
  assert.equal((await send({action:'acknowledge',seq:returned.recheckSeq})).status,200);
  assert.equal((await send({...partial,revision:2,partial:false})).status,200);
  const done=await (await send({action:'review'})).json();
  assert.equal(done.followupDraft,undefined);
  assert.deepEqual(done.comparison.missing,[]);
  assert.equal(stored.row.history.length,1);
});
