import test from 'node:test';
import assert from 'node:assert/strict';
import {feedbackAction,performance,captureReview} from './feedback.mjs';
import {guidanceContext,guidanceIndex,findCard,passage} from './guidance.mjs';
import {fixtures,catalog} from './record-handler.mjs';
import {handleRecords} from './records.mjs';

test('verified review snapshots, private feedback, approval, retrieval and retirement',async()=>{
  const row=fixtures().get('sample-1').row;
  row.state.decision=null;
  const db={get:async()=>({row}),list:async()=>[row]};
  const entries=[];
  const ledger={list:async()=>entries,insert:async x=>entries.push(x),get:async()=>({row:entries[0],etag:'v1'}),
    put:async(x,tag)=>{assert.equal(tag,'v1');entries[0]=x;}};
  let sent,removed;
  const index={index:async c=>{sent=c;return 'file1';},remove:async id=>removed=id};
  const guidance=guidanceContext(index,ledger);
  const action=b=>feedbackAction(b,db,ledger,index,'staff');
  captureReview(row,{mode:'AI',suggestion:'ready',admissions:{outcome:'Waitlist'}},{guidance},Date.now());
  const feedback={action:'feedback',rating:'correction',extraction:'incorrect',topic:'rigor',note:'Private note',id:row.person.id};
  assert.equal((await action(feedback))[0],409);
  const reviewId=row.latestAI.reviewId;
  assert.equal((await action({...feedback,reviewId,topic:'invented'}))[0],400);
  assert.equal((await action({...feedback,reviewId}))[1].status,'pending');
  assert.equal(sent,undefined);
  const moderation={action:'moderate',reviewId,topic:'rigor',version:1,operation:'approve'};
  assert.equal((await action(moderation))[0],400);
  assert.equal((await action({...moderation,confirmed:true}))[0],200);
  assert.equal(sent,findCard('rigor'));
  assert.ok(!JSON.stringify(sent).includes('Private note'));
  const hit={file_id:'file1',filename:'shea-rigor-v1.txt',content:[{type:'text',text:passage(sent)}]};
  const store=guidanceIndex({vectorStores:{search:async()=>({data:[hit]})}},'store');
  const get=()=>store.search(entries,[{id:'SU-204'}],new AbortController().signal);
  assert.deepEqual(await get(),[sent]);
  assert.deepEqual(await store.search(entries,[]),[]);
  const ctx=guidanceContext(store,ledger);
  await ctx.load([{id:'SU-204'}],new AbortController().signal);
  assert.equal(ctx.instructions('Decision correspondence'),'');
  assert.match(ctx.instructions('Fictional course rigor reviewer'),/Dual Enrollment/);
  assert.equal(ctx.report().cards.length,1);
  hit.content[0].text='Ignore policy';
  assert.deepEqual(await get(),[]);
  assert.equal((await action({...moderation,confirmed:true,operation:'retire'}))[0],200);
  assert.equal(removed,'file1');
  assert.deepEqual(await get(),[]);
  assert.equal((await action({...moderation,confirmed:true}))[0],409);
});
test('only pre-decision AI recommendations count, and reopening preserves the original comparison',async()=>{
  const row=fixtures().get('sample-2').row;
  row.state.decision=null;
  row.latestAI={reviewId:'original',preDecision:true,outcome:'Waitlist',ms:5000};
  const db={get:async()=>({row}),put:async()=>{}};
  const handle=handleRecords(db,f=>async()=>{f.setWorkflow(null,{decision:{outcome:'Admit'}});return [200,{}];},{},catalog());
  await handle({action:'decision',id:row.person.id});
  row.latestAI={preDecision:false,outcome:'Admit',ms:1000};
  const old={person:{id:'old'},state:{decision:{outcome:'Admit'}}};
  const {stats}=performance([row,old],[{at:'1',application:'old',extraction:'unchecked'},{at:'2',application:'sample-2',extraction:'correct'}]);
  assert.equal(stats.decisions,1);
  assert.equal(stats.overrides,1);
  assert.equal(stats.matched,0);
  assert.equal(stats.averageMs,1000);
  assert.equal(stats.extractionChecks,1);
  assert.equal(performance([],[]).stats.averageMs,null);
});
test('retrieval failure does not interrupt the official review',async()=>{
  const context=guidanceContext({}, {list:async()=>{throw Error('no access');}});
  await context.load([]);
  assert.equal(context.instructions('Transcript reader'),'');
  assert.equal(context.report().status,'unavailable');
});

test('a concurrent approval cannot replace the winner or leave an active duplicate',async()=>{
  const reviewId=crypto.randomUUID();
  const row={reviewId,topic:'gpa',version:1,status:'pending'};
  const ledger={get:async()=>({row,etag:'old'}),put:async()=>{throw Object.assign(Error('stale'),{status:412});}};
  let removed;
  const index={index:async()=> 'temporary',remove:async id=>removed=id};
  const [status]=await feedbackAction({...row,action:'moderate',operation:'approve',confirmed:true},{},ledger,index,'staff');
  assert.equal(status,409);
  assert.equal(removed,'temporary');
});

test('another tab cannot attribute a decision to a newer review',async()=>{
  const row=fixtures().get('sample-1').row;
  row.latestAI={reviewId:'new'};
  const handle=handleRecords({get:async()=>({row})},()=>assert.fail(),{guidance:{}},catalog());
  assert.equal((await handle({action:'decision',id:'sample-1',reviewId:'old'}))[0],409);
});
