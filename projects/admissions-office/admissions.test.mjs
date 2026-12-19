import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from './server.mjs';
import { resend } from './mail.mjs';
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

test('sending requires an approved draft, a single address and safe fields', () => {
  const draft = {to:'applicant@example.org',subject:'Shea University',body:'Please check A & B.\nThank you.'};
  assert.equal(approvedDraft(draft,false),false);
  for (const to of ['', 'a@a.org,b@b.org','x@y.org?bcc=a@b.org','x@y.org\r\nCc:other@example.com']) {
    assert.equal(approvedDraft({...draft,to},true),false);
  }
  assert.equal(approvedDraft({...draft,subject:'Title\nBcc: example'},true),false);
  assert.equal(approvedDraft({...draft,body:' '},true),false);
  assert.equal(approvedDraft(draft,true),true);
});

const staffKey = 'office-test-only-key-with-24-characters';
const staff = {'x-office-key':staffKey};
const signal = new AbortController().signal;

test('queue reads SQLite metadata, isolates staff and fetches only the selected transcript', async t => {
  const dir = await mkdtemp(join(tmpdir(),'office-'));
  let calls = 0;
  const server = createApp({storageDir:dir,staffKey,provider:{generate:async () => { calls++; throw Error(); }},deliver:null});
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
  assert.equal((await list()).length,24);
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
  assert.equal((await list()).length,24);
  assert.equal((await post({action:'review',id:'new'})).status,404);
  assert.equal((await post({action:'review',id:'sample-1'},staff)).status,404);
  assert.equal((await post({action:'review',id:"' OR 1=1"},staff)).status,404);
  const report = await (await post({action:'review',id:'new'},staff)).json();
  assert.equal(calls,1);
  assert.equal(report.rows[0].course,'Physics');
  assert.equal(report.applicant.email,'jamie@example.org');
});

test('approved Resend sends track acceptance across restarts, reject duplicates and handle failures', async t => {
  const dir = await mkdtemp(join(tmpdir(),'mail-'));
  let files = vault(dir);
  t.after(async () => {files.close();await rm(dir,{recursive:true,force:true});});
  let calls = 0;
  const deliver = resend({RESEND_API_KEY:'mock',RESEND_FROM:'staff@example.org'},async (url,opts) => {
    calls++;
    assert.equal(url,'https://api.resend.com/emails');
    assert.match(opts.headers['Idempotency-Key'],/^shea\//);
    const payload = JSON.parse(opts.body);
    assert.deepEqual(payload.to,[applicant.email]);
    assert.equal(payload.text,'Approved content');
    if (payload.subject==='Rejected') return new Response(null,{status:422});
    if (payload.subject==='Timeout') throw new Error('timeout');
    return Response.json({id:'example-id'});
  });
  let handle = office(files,staffKey,deliver);
  const run = async body => handle(body,staff,null,signal);
  const [record] = files.list(true);
  const applicant = files.applicant(record.id,true);
  const draft = {action:'send',id:record.id,to:applicant.email,subject:'Follow up',body:'Approved content',approved:true};
  assert.equal((await run({...draft,approved:false}))[0],400);
  assert.equal(calls,0);
  const [,sent] = await run(draft);
  assert.equal(sent.history[0].providerId,'example-id');
  assert.ok(Date.parse(sent.history[0].sentAt));
  files.close();
  files = vault(dir);
  handle = office(files,staffKey,deliver);
  assert.equal((await run(draft))[1].duplicate,true);
  assert.equal(calls,1);
  assert.equal((await run({action:'list'}))[1].records[0].lastMail,sent.history[0].sentAt);
  for (const [subject,state] of [['Rejected','failed'],['Timeout','unknown']]) {
    const [,result] = await run({...draft,subject});
    assert.equal(result.history[0].state,state);
    assert.equal(result.history[0].sentAt,undefined);
  }
  const [,report] = await run({action:'review',id:record.id});
  assert.equal(report.history.length,3);
  assert.ok(!JSON.stringify(report.history).includes(draft.body));
  assert.equal(files.list(true).length,5);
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

test('only a confirmed staff decision drives the letter and separate approval authorizes one send',async t=>{
  const files = vault(':memory:');
  t.after(files.close);
  const sent = [];
  const handle = office(files,staffKey,async message=>{
    sent.push(message);
    return {state:'sent',sentAt:new Date().toISOString()};
  });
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
    const send = {...letter,action:'send',id,kind:'decision',approved:true,revision:record.revision};
    for (const edit of [{approved:false},{revision:0},{to:'other@example.org'},{body:'Wrong outcome'},{kind:'followup'}]) {
      assert.ok((await run({...send,...edit}))[0]>=400);
    }
    assert.equal(sent.length,index);
    assert.equal((await run(send,{}))[1].history[0].outcome,outcome);
    assert.equal((await run({...send,subject:'Revised'}))[1].duplicate,true);
    assert.equal(sent.length,index+1);
    assert.equal((await handle(send,{},null,signal))[0],403);
  }
});
