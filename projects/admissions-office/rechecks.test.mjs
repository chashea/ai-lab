import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as pause} from 'node:timers/promises';
import {vault} from './transcripts.mjs';
import {startRechecks} from './rechecks.mjs';
import {office} from './office.mjs';
import {policies} from './policies.mjs';

const id='returning';
const content=Buffer.from('Final transcript\nFall 2026\nWriting | B | 1 credit\nCumulative GPA: 3.00');
const key='example-key-for-staff-only';
const request={kind:'followup',status:'Action required',subject:'Update transcript',body:'Please provide the grade.'};
const submission={id,submissionId:'one',content};
function seed(files){
  files.submitApplication({id,name:'Demo',school:'Test',content:Buffer.from('Fall 2026\nWriting | | 1 credit')});
  assert.throws(()=>files.submitDocuments(submission),/No open/);
  assert.ok(files.publish(id,0,request));
}
test('a portal submission triggers a durable background review and an internal notification',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'office-recheck-'));
  const portal=vault(dir);
  let files=vault(dir);
  let stop;
  t.after(()=>{stop?.();files.close();portal.close();rmSync(dir,{recursive:true,force:true});});
  seed(portal);
  const initial=await office(files,key)({id,action:'review'},{'x-office-key':key},null,new AbortController().signal);
  assert.equal(initial[0],200);
  let calls=0;
  const provider={search:async()=>policies,generate:async()=>{
    calls++;
    return JSON.stringify({rows:[{course:'Writing',term:'Fall 2026',grade:'B',credits:'1 credit',evidence:'Writing | B | 1 credit'}],
      gpa:'Cumulative GPA: 3.00',route:'ready',policyIds:[],focusEvidence:''});
  }};
  stop=startRechecks(files,provider,10);
  assert.equal(portal.submitDocuments(submission).duplicate,false);
  assert.equal(portal.submitDocuments(submission).duplicate,true);
  assert.throws(()=>portal.submitDocuments({...submission,content:Buffer.from('different')}));
  const run=(body,headers={'x-office-key':key})=>office(files,key)({id,...body},headers,provider.generate,new AbortController().signal);
  assert.equal((await run({action:'status',revision:1,status:'Reviewed'}))[0],409);
  for(let i=0;i<100 && !files.recheck(id).completed;i++) await pause(10);
  const item=files.list(true).find(r=>r.id===id);
  assert.equal(item.status,'Unreviewed');
  assert.equal(item.recheck.route,'ready');
  assert.equal(item.recheck.acknowledged,0);
  assert.equal(item.decision,null);
  assert.equal(portal.portalApplication(id).messages.length,1);
  assert.doesNotMatch(JSON.stringify(portal.portalApplication(id)),/ready|Writing|officerSummary/);
  stop();stop=null;files.close();files=vault(dir);
  const [,report]=await run({action:'review'});
  assert.equal(report.rows[0].grade,'B');
  assert.match(report.comparison.changes.join(' '),/Grade changed from missing to B/);
  assert.match(report.comparison.changes.join(' '),/GPA changed from not reported to 3.00/);
  assert.match(report.comparison.route,/Manual verification → Ready/);
  assert.deepEqual(report.comparison.missing,[]);
  assert.deepEqual(files.recheck(id).report.comparison,report.comparison);
  assert.doesNotMatch(JSON.stringify(portal.portalApplication(id)),/comparison|recommendation|changed from/);
  assert.equal(calls,1);
  assert.equal((await run({action:'acknowledge',seq:item.recheck.seq},{}))[0],403);
  assert.equal((await run({action:'acknowledge',seq:item.recheck.seq}))[0],200);
  assert.equal(files.recheck(id).acknowledged,1);
  assert.equal(files.list(false).some(r=>r.recheck),false);
});
test('superseded jobs cannot notify staff and new submissions preserve earlier documents',async t=>{
  const files=vault(':memory:');
  t.after(files.close);
  seed(files);
  files.submitDocuments(submission);
  const job=files.claimRecheck();
  assert.equal(files.claimRecheck(),undefined);
  files.submitDocuments({id,submissionId:'two',essay:{prompt:'Why?',body:'I learned.'},
    teacherLetters:[{teacher:'Teacher',course:'Writing',body:'Specific example.'}]});
  assert.equal(files.finishRecheck(job,{suggestion:'ready'}),false);
  const doc=files.load(id,true);
  assert.equal(doc.essay.body,'I learned.');
  assert.equal(doc.teacherLetters.length,1);
  assert.equal(Buffer.from(doc.data,'base64').toString(),content.toString());
  const stop=startRechecks(files,{},10);
  try {
    for(let i=0;i<100 && !files.recheck(id).completed;i++) await pause(10);
    assert.equal(files.recheck(id).report.suggestion,'manual');
    assert.equal(files.recheck(id).report.admissions,null);
  } finally {stop();}
  files.setWorkflow(id,{status:'Reviewed',revision:4,decision:{outcome:'Admit'},secondReview:null});
  assert.throws(()=>files.submitDocuments({...submission,submissionId:'three'}),/No open/);
});

test('a partial return creates a private editable follow-up and requires approval for this revision',async t=>{
  const files=vault(':memory:');
  seed(files);
  const calls=[];
  const stop=startRechecks(files,{draft:async(items,signal,resubmission)=>{
    calls.push({items,resubmission});
    return {intro:'Thank you for updating your file.',nextStep:'official'};
  }},10);
  t.after(()=>{stop();files.close();});
  const run=async body=>office(files,key)({id,...body},{'x-office-key':key},null,new AbortController().signal);
  async function read() {
    for(let i=0;i<100 && !files.recheck(id).completed;i++) await pause(10);
    return (await run({action:'review'}))[1];
  }
  files.submitDocuments({...submission,content:Buffer.from(content.toString().replace('Final','Unofficial'))});
  const {followupDraft,revision}=await read();
  const listing=()=>files.list(true).find(row=>row.id===id);
  assert.equal(listing().approval,true);
  assert.deepEqual(listing().gaps,['Official transcript']);
  assert.doesNotMatch(JSON.stringify(listing()),/Thank you|Writing|Hello Demo/);
  assert.deepEqual(calls,[{items:['An official copy of your transcript'],resubmission:true}]);
  assert.equal((await read()).followupDraft.body,followupDraft.body);
  assert.match(followupDraft.body,/Hello Demo,[\s\S]*Thank you for updating[\s\S]*official copy/);
  assert.doesNotMatch(followupDraft.body,/Writing|grade|3\.00|recommendation/i);
  const post={action:'publish',kind:'followup',revision,subject:followupDraft.subject,body:followupDraft.body+'\nReviewed by staff.'};
  assert.equal((await run(post))[0],400);
  assert.equal(files.portalApplication(id).messages.length,1);
  assert.equal((await run({...post,approved:true}))[0],200);
  assert.equal(files.portalApplication(id).messages[0].body,post.body);
  assert.equal(listing().approval,false);
  assert.deepEqual(listing().gaps,['Official transcript']);
  assert.equal((await read()).followupDraft,undefined);
  files.submitDocuments({...submission,submissionId:'two'});
  assert.equal((await read()).followupDraft,undefined);
  assert.deepEqual(listing().gaps,[]);
  assert.equal((await run({...post,approved:true}))[0],409);
  assert.equal(calls.length,1);
});

test('writer failure keeps a private template and a completed review',async t=>{
  const files=vault(':memory:');
  seed(files);
  files.submitDocuments({...submission,content:Buffer.from('Fall 2026\nWriting | B | 1 credit')});
  const stop=startRechecks(files,{draft:async()=>{throw Error('unavailable');}},10);
  t.after(()=>{stop();files.close();});
  for(let i=0;i<100 && !files.recheck(id).completed;i++) await pause(10);
  const draft=files.recheck(id).report.followupDraft;
  assert.equal(draft.mode,'Local template');
  assert.match(draft.body,/Cumulative GPA/);
  assert.equal(files.portalApplication(id).messages.length,1);
});
