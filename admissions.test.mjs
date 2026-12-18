import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from './server.mjs';
import { advise } from './admissions.mjs';

test('private transcript access, simulated document input, deletion and expiry', async t => {
  const dir = await mkdtemp(join(tmpdir(),'shea-'));
  const calls = [];
  const server = createApp({storageDir:dir,requestResponse:async payload => {
    calls.push(payload);
    if (payload.input[0].content[1].text.includes('offline')) throw new Error('offline');
    return [{type:'message',content:[{type:'output_text',text:'Chemistry A'}]}];
  }});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(async () => {server.close(); await rm(dir,{recursive:true,force:true});});
  const base = 'http://127.0.0.1:' + server.address().port;
  const api = (route,body,token='',method='POST') => fetch(base + '/api/' + route,{
    method,headers:{'content-type':'application/json','x-submission':token},body:JSON.stringify(body),
  });
  const save = (type,text) => api('transcript',{type,data:Buffer.from(text).toString('base64')});
  const ask = (token,question='What is my chemistry grade?') => api('admissions',{source:'transcript',question},token);
  assert.equal((await save('pdf','hello')).status,400);
  assert.equal((await save('txt','x'.repeat(32001))).status,400);
  const a = (await (await save('txt','Chemistry A')).json()).token;
  const b = (await (await save('pdf','%PDF-1.7\nsynthetic\n%%EOF')).json()).token;
  assert.notEqual(a,b);
  assert.equal((await fetch(base + '/.admissions-data/' + a)).status,404);
  for (const token of ['', 'f'.repeat(64), '../secret']) assert.equal((await ask(token)).status,404);
  assert.equal(calls.length,0);
  assert.equal((await (await ask(a)).json()).answer,'Chemistry A');
  assert.match(calls[0].input[0].content[0].text,/Chemistry A/);
  await ask(b);
  assert.match(calls[1].input[0].content[0].file_data,/^data:application\/pdf;base64,/);
  assert.doesNotMatch(JSON.stringify(calls[1]),/Chemistry A/);
  assert.match((await (await ask(a,'offline chemistry')).json()).mode,/Local/);
  assert.equal((await api('transcript',undefined,a,'DELETE')).status,200);
  assert.equal((await ask(a)).status,404);
  assert.deepEqual(await readdir(dir),[b]);
  await writeFile(join(dir,b),JSON.stringify({expires:Date.now()-1}));
  assert.equal((await ask(b)).status,404);
});

test('answers from the selected guide and rejects unknown model topics', async () => {
  const body = {path:'Transfer',done:[],question:'Tell me when the fall term application closes.'};
  const respond = id => async () => JSON.stringify({topics:[id]});
  const signal = new AbortController().signal;
  assert.deepEqual((await advise(body,respond('deadline'),signal)).topics,['deadline']);
  assert.deepEqual((await advise(body,respond('invented'),signal)).topics,[]);
  assert.deepEqual((await advise({...body,question:'What’s next?',done:['application']},null,signal)).topics,['transcript']);
});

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

test('staff queue authorizes office access independently of applicant and demo tokens', async t => {
  const dir = await mkdtemp(join(tmpdir(),'office-'));
  const staffKey = 'test-only-office-credential';
  const server = createApp({storageDir:dir,staffKey,requestResponse: async () => []});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(async () => {server.close(); await rm(dir,{recursive:true,force:true});});
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = (body,key='',token='',route='office') => fetch(base + '/api/'+route,{
    method:'POST',headers:{'content-type':'application/json','x-office-key':key,'x-submission':token},body:JSON.stringify(body),
  });
  const submit = async text => (await (await post({type:'txt',data:Buffer.from(text).toString('base64')},'','','transcript')).json()).token;
  const token = await submit('Fall 2026\nPhysics | B | 3 credits');
  await submit('Other transcript');
  const list = {action:'list'};
  assert.equal((await post(list,'wrong')).status,403);
  const demo = await (await post(list)).json();
  assert.equal(demo.records.length,3);
  const inbox = await (await post(list,staffKey)).json();
  assert.equal(inbox.records.length,2);
  assert.ok(!JSON.stringify(inbox).includes(token));
  const mine = (await (await post(list,'',token)).json()).records.find(r=>r.expires);
  const other = inbox.records.find(r=>r.id !== mine.id);
  assert.equal((await post({action:'review',id:other.id},'',token)).status,404);
  const update = {action:'status',id:mine.id,status:'Reviewed'};
  assert.equal((await post(update,'',token)).status,400);
  assert.equal((await post(update,staffKey)).status,200);
  const after = (await (await post(list,staffKey)).json()).records;
  assert.equal(after.find(r=>r.id===mine.id).status,'Reviewed');
  const report = await (await post({action:'review',id:mine.id},staffKey)).json();
  assert.equal(report.rows[0].course,'Physics');
  await fetch(base+'/api/transcript',{method:'DELETE',headers:{'x-submission':token}});
  assert.equal((await post({action:'review',id:mine.id},staffKey)).status,404);
  assert.equal((await (await post(list,staffKey)).json()).records.length,1);
});

import { missingItems, draftFor, emailLink } from './public/followup.js';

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

test('mail handoff requires an approved draft, a single address and safe fields', () => {
  const draft = {to:'applicant@example.org',subject:'Shea University',body:'Please check A & B.\nThank you.'};
  assert.equal(emailLink(draft,false),'');
  for (const to of ['', 'a@a.org,b@b.org','x@y.org?bcc=a@b.org','x@y.org\r\nCc:other@example.com']) {
    assert.equal(emailLink({...draft,to},true),'');
  }
  assert.equal(emailLink({...draft,subject:'Title\nBcc: example'},true),'');
  assert.equal(emailLink({...draft,body:' '},true),'');
  assert.equal(emailLink(draft,true),'mailto:applicant@example.org?subject=Shea%20University&body=Please%20check%20A%20%26%20B.%0D%0AThank%20you.');
});
