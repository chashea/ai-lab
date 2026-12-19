import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from './server.mjs';
import { vault } from './transcripts.mjs';
import { office } from './office.mjs';

import { review } from './office.mjs';

test('office extraction validates evidence and flags missing grades and duplicate rows', async () => {
  const line = 'Biology | | 3 credits';
  const doc = {type:'txt',data:Buffer.from('Fall 2026\n'+line+'\n'+line).toString('base64')};
  const mock = evidence => async payload => {
    assert.equal(payload.schema.type,'object');
    const row = {term:'Fall 2026',course:'Biology',grade:'',credits:'3 credits',evidence};
    return JSON.stringify({rows:[row,row],gpa:''});
  };
  const signal = new AbortController().signal;
  const report = await review(doc,mock(line),signal);
  assert.equal(report.mode,'AI');
  assert.match(report.checks.join(' '),/check grade/);
  assert.match(report.checks.join(' '),/repeated entry/);
  const fallback = await review(doc,mock('Biology | A | 3 credits'),signal);
  assert.equal(fallback.mode,'Local parser');
  assert.equal(fallback.rows[0].grade,'');
});

import { missingItems, draftFor, approvedDraft } from './public/followup.js';

test('drafts include only confirmed gaps and keep grade values out of messages', () => {
  const suggestions = missingItems({text:'Unofficial transcript',gpa:'Cumulative GPA: 3.40',rows:[
    {course:'Statistics',term:'Fall 2026',grade:'A+',credits:'3'},
    {course:'Public Speaking',term:'Fall 2026',grade:'',credits:'3'},
  ]});
  assert.deepEqual(suggestions,['An official copy of your transcript','Grade for Public Speaking, Fall 2026']);
  const draft = draftFor([suggestions[1]]);
  assert.match(draft.body,/Grade for Public Speaking, Fall 2026/);
  assert.doesNotMatch(draft.body,/Statistics|3\.40|official copy|A\+/);
  assert.deepEqual(missingItems({text:'',gpa:'',rows:[],mode:'Manual PDF review'}),[]);
  assert.throws(() => draftFor([]));
});

test('portal messages require explicit approval, a valid title and a body',()=>{
  const draft={subject:'Your application',body:'Under review'};
  assert.equal(approvedDraft(draft,false),false);
  assert.equal(approvedDraft({...draft,subject:'Title\nOther'},true),false);
  assert.equal(approvedDraft({...draft,body:' '},true),false);
  assert.equal(approvedDraft(draft,true),true);
});

const staffKey = 'office-test-only-key-with-24-characters';
const staff = {'x-office-key':staffKey};
const signal = new AbortController().signal;

test('queue reads SQLite metadata, isolates staff and fetches only the selected transcript', async t => {
  const dir = await mkdtemp(join(tmpdir(),'office-'));
  let calls = 0;
  const server = createApp({storageDir:dir,staffKey,provider:{generate:async () => { calls++; throw Error(); }}});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(async () => { server.close(); await rm(dir,{recursive:true,force:true}); });
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = (body,headers={}) => fetch(base+'/api/office',{
    method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body),
  });
  assert.equal((await fetch(base+'/admissions')).url,base+'/office');
  for (const path of ['/api/admissions','/api/transcript','/admissions.js','/guide.js','/coach','/api/coach','/model.mjs','/.admissions-data/office.sqlite','/fixtures/sample-1.txt','/.env.local']) {
    assert.equal((await fetch(base+path)).status,404);
  }
  for (const action of ['upload','delete']) assert.equal((await post({action,id:'staff-sample-1'},staff)).status,400);
  const list = async headers => (await (await post({action:'list'},headers)).json()).records;
  assert.equal((await post({action:'list'},{'x-office-key':'bad'})).status,403);
  assert.equal((await list()).length,26);
  assert.equal((await list(staff)).length,5);
  const db = new DatabaseSync(join(dir,'office.sqlite'));
  db.prepare(`INSERT INTO transcripts(id,applicant_name,email,school,type,content)
    VALUES('new','Jamie King','jamie@example.org','Test College','txt',?)`).run(Buffer.from('Fall 2026\nPhysics | B | 3 credits'));
  db.close();
  const inbox = await list(staff);
  assert.equal(inbox.length,6);
  assert.equal(inbox.find(r=>r.id==='new').name,'Jamie King');
  assert.doesNotMatch(JSON.stringify(inbox),/Physics|@|content|data/);
  assert.equal(calls,0);
  assert.equal((await list()).length,26);
  assert.equal((await post({action:'review',id:'new'})).status,404);
  assert.equal((await post({action:'review',id:'sample-1'},staff)).status,404);
  assert.equal((await post({action:'review',id:"' OR 1=1"},staff)).status,404);
  const report = await (await post({action:'review',id:'new'},staff)).json();
  assert.equal(calls,1);
  assert.equal(report.rows[0].course,'Physics');
  assert.deepEqual(report.applicant,{name:'Jamie King'});
});

test('portal intake and approved posts persist across restarts without leaking staff notes',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'portal-'));
  let files=vault(dir);
  t.after(async()=>{files.close();await rm(dir,{recursive:true,force:true});});
  const id='portal-001';
  const submission={id,name:'Jay Li',school:'West Valley',intendedMajor:'English',content:Buffer.from('Fall 2026\nEnglish | A | 1 credit')};
  assert.equal(files.submitApplication(submission).status,'Application received');
  assert.throws(()=>files.submitApplication(submission));
  const run=body=>office(files,staffKey)(body,staff,null,signal);
  const draft={action:'publish',kind:'update',id,revision:0,approved:true,subject:'Update',body:'We are reviewing your file.'};
  assert.equal((await run({...draft,approved:false}))[0],400);
  assert.equal((await run({...draft,action:'send'}))[0],400);
  assert.equal((await run({...draft,kind:'decision'}))[0],409);
  assert.equal((await run({...draft,kind:'submit'}))[0],400);
  assert.equal(files.portalApplication(id).messages.length,0);
  assert.equal((await run(draft))[0],200);
  assert.equal((await run(draft))[0],409);
  assert.equal(files.portalApplication(id).status,'Under review');
  files.close();
  files=vault(dir);
  assert.equal((await run({...draft,kind:'followup',revision:1,body:'Upload your transcript.'}))[0],200);
  const view=files.portalApplication(id);
  assert.equal(view.status,'Action required');
  assert.equal(view.messages.length,2);
  assert.equal(view.messages[1].body,draft.body);
  assert.ok(Date.parse(view.posted_at));
  assert.equal(files.portalApplication('sample-1'),undefined);
  assert.equal(files.list(false).some(r=>r.id===id),false);
  assert.doesNotMatch(JSON.stringify(view),/reviewer|feedback|reason|content|staff/);
});

test('optional second review protects pending work and rejects stale changes', async t => {
  const dir = await mkdtemp(join(tmpdir(),'office-review-'));
  let files = vault(dir);
  t.after(async () => { files.close(); await rm(dir,{recursive:true,force:true}); });
  let handle = office(files,staffKey,null);
  const run = (body,headers = staff) => handle(body,headers,null,signal);
  const [{id},other] = files.list(true);
  const close = {action:'status',id,status:'Reviewed'};
  assert.equal((await run(close))[0],200);
  const request = {action:'secondReview',id,operation:'assign',revision:1,reviewer:'Casey Park',note:'Check the credit total.'};
  assert.equal((await run(request,{}))[0],403);
  assert.equal((await run({...request,reviewer:' '}))[0],400);
  const [,assigned] = await run(request);
  assert.equal(assigned.status,'Unreviewed');
  assert.equal(assigned.secondReview.reviewer,'Casey Park');
  assert.ok(Date.parse(assigned.secondReview.requestedAt));
  assert.equal((await run(close))[0],409);
  assert.equal((await run({action:'list'}))[1].records[0].secondReview.note,request.note);
  const [,updated] = await run({...request,revision:2,reviewer:'Alex Chen'});
  const finish = {action:'secondReview',operation:'complete',id,feedback:'Confirmed 3 credits.'};
  assert.equal((await run({...finish,revision:2}))[0],409);
  assert.equal((await run({...finish,revision:updated.revision,feedback:' '}))[0],400);
  const [,completed] = await run({...finish,revision:updated.revision});
  assert.equal(completed.secondReview.feedback,finish.feedback);
  assert.ok(Date.parse(completed.secondReview.completedAt));
  assert.equal((await run({...close,revision:completed.revision}))[0],200);
  const [,report] = await run({action:'review',id});
  assert.equal(report.secondReview.reviewer,'Alex Chen');
  assert.equal(report.status,'Reviewed');
  files.close();
  files = vault(dir);
  handle = office(files,staffKey,null);
  assert.equal(files.workflow(id).secondReview.feedback,finish.feedback);
  assert.equal(files.workflow(id).status,'Reviewed');
  assert.equal((await run({...request,id:other.id,revision:0}))[0],200);
  assert.equal((await run({...request,id:other.id,revision:1,operation:'cancel'}))[1].secondReview,null);
  assert.equal((await run({...close,id:other.id}))[0],200);
});

test('final outcome requires a completed review, staff confirmation and current revision',async t=>{
  const dir = await mkdtemp(join(tmpdir(),'decisions-'));
  let files = vault(dir);
  t.after(async()=>{files.close();await rm(dir,{recursive:true,force:true});});
  const handle = office(files,staffKey,null);
  const run = body=>handle(body,staff,null,signal);
  const [{id}] = files.list(true);
  const decision = {action:'decision',id,revision:0,reviewer:'Casey',reason:'Fictional staff note',outcome:'Waitlist',confirmed:true};
  assert.equal((await handle(decision,{},null,signal))[0],403);
  assert.equal((await run(decision))[0],400);
  await run({action:'secondReview',operation:'assign',id,revision:0,reviewer:'Pat'});
  assert.equal((await run({...decision,revision:1}))[0],400);
  await run({action:'secondReview',operation:'complete',id,revision:1,feedback:'Verified.'});
  await run({action:'status',status:'Reviewed',id,revision:2});
  assert.equal((await run(decision))[0],409);
  decision.revision = 3;
  for (const bad of [{confirmed:false},{reason:''},{reviewer:''},{outcome:'AI choice'}]) {
    assert.equal((await run({...decision,...bad}))[0],400);
  }
  const [code,result] = await run(decision);
  assert.equal(code,200);
  assert.ok(Date.parse(result.decision.recordedAt));
  assert.equal((await run({...decision,revision:4}))[0],409);
  assert.equal((await run({action:'status',id,status:'Unreviewed',revision:4}))[0],409);
  assert.doesNotMatch(JSON.stringify(files.list(true)),/Fictional staff note/);
  files.close();
  files = vault(dir);
  assert.equal(files.workflow(id).decision.reason,decision.reason);
  assert.deepEqual(files.history(id),[]);
});

test('only a confirmed staff decision drives the letter and separate approval authorizes one portal release',async t=>{
  const files = vault(':memory:');
  t.after(files.close);
  const handle=office(files,staffKey);
  const run = body=>handle(body,staff,null,signal);
  for (const [index,outcome] of ['Admit','Waitlist','Deny'].entries()) {
    const {id} = files.list(true)[index];
    const prepare = {action:'decisionDraft',id,demoOutcome:'Admit',outcome:'Admit'};
    assert.equal((await run(prepare))[0],409);
    assert.equal((await run({action:'status',id,status:'Reviewed',revision:0}))[0],200);
    assert.equal((await run(prepare))[0],409);
    const [,record] = await run({action:'decision',id,revision:1,outcome,reviewer:'Pat',reason:'Private rationale',confirmed:true});
    const [,letter] = await run(prepare);
    assert.equal(letter.outcome,outcome);
    assert.match(letter.body,[/Congratulations!/,/waitlist/,/unable to offer/][index]);
    assert.doesNotMatch(letter.body,/Private rationale|Pat|GPA/);
    const send = {...letter,action:'publish',id,kind:'decision',approved:true,revision:record.revision};
    for (const edit of [{approved:false},{revision:0},{to:'other@example.org'},{body:'Wrong outcome'},{kind:'followup'}]) {
      assert.ok((await run({...send,...edit}))[0]>=400);
    }
    assert.equal(files.portalApplication(id).status,'Application received');
    assert.equal((await run(send,{}))[1].history[0].outcome,outcome);
    assert.equal((await run({...send,subject:'Revised'}))[0],409);
    assert.equal(files.portalApplication(id).messages.length,1);
    assert.doesNotMatch(JSON.stringify(files.portalApplication(id)),/Private rationale|Pat/);
    assert.equal((await handle(send,{},null,signal))[0],403);
  }
});

test('activity evidence is visible to staff and excluded from academic extraction and drafts',async t=>{
  const files = vault(':memory:');
  t.after(files.close);
  let count = 0;
  for (const staff of [false,true]) {
    for (const {id} of files.list(staff)) {
      const doc = files.load(id,staff);
      assert.ok(doc.fictional);
      let modelText;
      const report = await review(doc,async ({document})=>{
        modelText = Buffer.from(document.data,'base64').toString();
        return null;
      },signal);
      assert.ok(report.activities.length);
      assert.equal(modelText,report.text.split('Extracurricular activities')[0].trimEnd());
      const original = await review({...doc,data:Buffer.from(modelText).toString('base64')},null,signal);
      for (const key of ['rows','checks','gpa']) assert.deepEqual(report[key],original[key]);
      assert.deepEqual(missingItems(report),missingItems(original));
      for (const a of report.activities) {
        assert.ok(a.organization && a.role && a.dates && a.description);
        assert.ok(report.text.includes(a.evidence));
      }
      if (!staff) count+=report.activities.length;
    }
  }
  assert.equal(count,31);
});
