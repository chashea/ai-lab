import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm, readdir, writeFile } from 'node:fs/promises';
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

const applicant = {name:'Jamie King',email:'jamie@example.org'};
const upload = {action:'upload',applicant,type:'txt',data:Buffer.from('Fall 2026\nPhysics | B | 3 credits').toString('base64')};
const staffKey = 'office-test-only-key-with-24-characters';
const staff = {'x-office-key':staffKey};
const signal = new AbortController().signal;

test('office replaces applicant portal, isolates uploads and enforces sign-in', async t => {
  const dir = await mkdtemp(join(tmpdir(),'office-'));
  const server = createApp({storageDir:dir,staffKey,provider:{},deliver:null});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(async () => { server.close(); await rm(dir,{recursive:true,force:true}); });
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = (body,headers={}) => fetch(base+'/api/office',{
    method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body),
  });
  assert.equal((await fetch(base+'/admissions')).url,base+'/office');
  for (const path of ['/api/admissions','/api/transcript','/admissions.js','/guide.js','/coach','/api/coach','/model.mjs','/.env.local']) {
    assert.equal((await fetch(base+path)).status,404);
  }
  for (const bad of [null,{...applicant,name:' '},{...applicant,email:'a@b.org,b@c.org'}]) {
    assert.equal((await post({...upload,applicant:bad})).status,400);
  }
  assert.equal((await post({...upload,type:'pdf'})).status,400);
  assert.equal((await post({...upload,data:Buffer.alloc(32001).toString('base64')})).status,400);
  const demo = await (await post(upload)).json();
  const real = await (await post(upload,staff)).json();
  assert.ok(demo.token);
  assert.equal(real.token,undefined);
  const inbox = await (await post({action:'list'},staff)).json();
  assert.equal(inbox.liveMail,false);
  assert.deepEqual(inbox.records.map(r=>r.id),[real.id]);
  const check = {action:'review',id:demo.id};
  assert.equal((await post(check)).status,404);
  assert.equal((await post(check,staff)).status,404);
  const data = await (await post({...check,tokens:[demo.token]})).json();
  assert.equal(data.rows[0].course,'Physics');
  assert.equal(draftFor(['Grade'],data.applicant).to,applicant.email);
  assert.equal((await post({action:'send',id:real.id})).status,403);
  assert.equal((await post({action:'send',id:real.id},staff)).status,503);
  assert.equal((await post({action:'status',id:real.id,status:'Reviewed'},staff)).status,200);
  assert.equal((await post({action:'delete',id:real.id},staff)).status,200);
  assert.equal((await post({action:'review',id:real.id},staff)).status,404);
  await writeFile(join(dir,demo.token),JSON.stringify({expires:Date.now()-1}));
  assert.equal((await post({...check,tokens:[demo.token]})).status,404);
});

test('approved Resend sends track acceptance across restarts, reject duplicates and handle failures', async t => {
  const dir = await mkdtemp(join(tmpdir(),'mail-'));
  const files = vault(dir);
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
  const [,record] = await run(upload);
  const draft = {action:'send',id:record.id,to:applicant.email,subject:'Follow up',body:'Approved content',approved:true};
  assert.equal((await run({...draft,approved:false}))[0],400);
  assert.equal(calls,0);
  const [,sent] = await run(draft);
  assert.equal(sent.history[0].providerId,'example-id');
  assert.ok(Date.parse(sent.history[0].sentAt));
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
  await run({action:'delete',id:record.id});
  assert.deepEqual(await readdir(dir),[]);
});
