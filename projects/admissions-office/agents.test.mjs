import {vault} from './transcripts.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createTranscriptProvider} from './model.mjs';
import {office} from './office.mjs';

function scenario(t,outputs) {
  const requests = [];
  const provider = createTranscriptProvider({OFFICE_AI_PROVIDER:'openai',OFFICE_AI_API_KEY:'test-only'},async (url,options) => {
    requests.push(JSON.parse(options.body));
    return Response.json({
      id:'resp_test',status:'completed',
      output:[{id:'msg_test',role:'assistant',type:'message',status:'completed',
        content:[{type:'output_text',text:JSON.stringify(outputs.shift())}]}],
    });
  });
  const files = vault(':memory:');
  t.after(files.close);
  const handle = office(files,undefined,provider.draft);
  const run = body => handle({id:'sample-2',...body},{},provider.generate,new AbortController().signal);
  return {requests,run,provider};
}

const row = {term:'Fall 2026',course:'Public Speaking',grade:'',credits:'3 credits',evidence:'Public Speaking | | 3 credits'};
const items = ['Grade for Public Speaking, Fall 2026'];
const intro = 'Thank you for helping us clarify the following item on your transcript.';

test('separate SDK runs isolate documents, contact details and approved draft items',async t => {
  const {requests,run} = scenario(t,[{rows:[row],gpa:'Cumulative GPA: 3.40'},{intro,nextStep:'update'}]);
  const [,report] = await run({action:'review'});
  assert.equal(report.mode,'AI');
  assert.ok(report.checks.includes('Public Speaking — check grade'));
  assert.equal(requests.length,1);
  const [,draft] = await run({action:'draft',items});
  assert.equal(draft.mode,'OpenAI Agents SDK');
  assert.ok(!('to' in draft));
  assert.ok(draft.body.includes(intro) && draft.body.includes(items[0]));
  assert.equal(requests.length,2);
  for (const req of requests) {
    assert.equal(req.store,false);
    assert.equal(req.model,'gpt-5.4-mini');
    assert.equal(req.tools?.length ?? 0,0);
    assert.equal(req.previous_response_id,undefined);
    assert.doesNotMatch(JSON.stringify(req),/Jordan Lee|jordan.lee@example/);
  }
  assert.match(JSON.stringify(requests[1].input),/Public Speaking/);
  assert.doesNotMatch(JSON.stringify(requests[1].input),/Birch|Statistics|3.40/);
  assert.equal((await run({action:'publish',approved:true,...draft}))[0],403);
});

test('SDK guardrails reject invented evidence and unsafe draft wording, with labeled fallbacks',async t => {
  const {requests,run} = scenario(t,[
    {rows:[{...row,grade:'A',evidence:'Public Speaking | A | 3 credits'}],gpa:''},
    {intro:'You are admitted! Visit https://example.org',nextStep:'update'},
  ]);
  const [,report] = await run({action:'review'});
  assert.equal(report.mode,'Local parser');
  assert.equal(report.rows.at(-1).grade,'');
  assert.equal((await run({action:'draft',items:[]}))[0],400);
  assert.equal((await run({action:'draft',id:'out-of-scope',items}))[0],404);
  const [,draft] = await run({action:'draft',items});
  assert.equal(draft.mode,'Local template');
  assert.doesNotMatch(draft.body,/admitted|https:/);
  assert.equal(requests.length,2);
});

import {policies} from './policies.mjs';

test('policy search isolates contacts, verifies sources and grounds reader citations',async t=>{
  const files = vault(':memory:');
  t.after(files.close);
  const calls = [];
  const provider = createTranscriptProvider({
    OFFICE_AI_PROVIDER:'openai',OFFICE_AI_API_KEY:'test',OFFICE_POLICY_STORE_ID:'vs_test',
  },async (url,options)=>{
    const body = JSON.parse(options.body);
    calls.push({url,body});
    if (url.endsWith('/search')) return Response.json({object:'page',data:policies.map(p=>({
      filename:p.filename,content:[{type:'text',text:p.id==='SU-103'?'Forged policy':p.text}],
    }))});
    return Response.json({id:'resp_demo',status:'completed',output:[{
      type:'message',role:'assistant',status:'completed',id:'msg_reader',
      content:[{type:'output_text',text:JSON.stringify({rows:[row],gpa:'Cumulative GPA: 3.40',policyIds:['SU-101','SU-104']})}],
    }]});
  });
  const handle = office(files,undefined,provider.draft,provider.search);
  const run = action=>handle({action,id:'sample-2'},{},provider.generate,new AbortController().signal);
  await run('list');
  assert.equal(calls.length,0);
  const [,report] = await run('review');
  assert.equal(calls.length,2);
  assert.match(calls[0].url,/vector_stores\/vs_test\/search$/);
  assert.doesNotMatch(JSON.stringify(calls[0]),/Jordan|Birch|Public Speaking|3\.40/);
  assert.match(calls[1].body.instructions,/Never infer a grade from the GPA/);
  assert.doesNotMatch(calls[1].body.instructions,/Forged policy/);
  assert.equal(report.policyStatus,'partial');
  assert.deepEqual(report.references.map(p=>p.id),['SU-101']);
  assert.equal(report.references[0].agentSelected,true);
  assert.equal(report.references[0].quote,policies[0].quote);
});

test('search outage leaves original checks available without claiming citations',async t=>{
  const files = vault(':memory:');
  t.after(files.close);
  const handle = office(files,undefined,null,async()=>{throw Error('offline');});
  const [,report] = await handle({action:'review',id:'sample-2'},{},null,new AbortController().signal);
  assert.equal(report.policyStatus,'unavailable');
  assert.deepEqual(report.references,[]);
  assert.ok(report.checks.includes('Public Speaking — check grade'));
});

test('policy routes are advisory and blocked when evidence or retrieval is incomplete',async t=>{
  const files = vault(':memory:');
  t.after(files.close);
  const handle = office(files,undefined,null,async()=>policies);
  const [,original]=await handle({action:'review',id:'sample-2'},{},null,new AbortController().signal);
  const run = async route=>{
    const [,report] = await handle({action:'review',id:'sample-2'},{},async()=>JSON.stringify({
      rows:original.rows,
      gpa:'Cumulative GPA: 3.40',route,focusEvidence:'Invented line',policyIds:['SU-101','SU-103'],
    }),new AbortController().signal);
    if (route==='followUp') {
      assert.match(report.officerSummary,/Public Speaking .*missing a grade/);
      assert.match(report.officerSummary,/SU-101.*official copy.*SU-103/);
      assert.doesNotMatch(report.officerSummary,/Invented line/);
    }
    return report.suggestion;
  };
  assert.equal(await run('followUp'),'followUp');
  for (const route of ['ready','second','Admit']) assert.equal(await run(route),'manual');
  assert.ok(files.list(false).filter(r=>r.id.startsWith("sample-")).every(r=>r.status==='Unreviewed' && !r.decision));
});

test('decision correspondence gets only the outcome and falls back on contradictory wording',async t=>{
  const files = vault(':memory:');
  t.after(files.close);
  const {provider,requests} = scenario(t,[{closing:'We appreciate your patience.'},{closing:'Congratulations on joining us!'}]);
  const handle = office(files,undefined,null,null,provider.draftDecision);
  const draft = demoOutcome=>handle({action:'decisionDraft',id:'sample-2',demoOutcome},{},null,new AbortController().signal);
  const [,waitlist] = await draft('Waitlist');
  assert.equal(waitlist.mode,'OpenAI Agents SDK');
  assert.match(waitlist.body,/We appreciate your patience/);
  assert.match(waitlist.body,/Dear Jordan Lee/);
  assert.ok(!('to' in waitlist));
  const [,denial] = await draft('Deny');
  assert.equal(denial.mode,'Local template');
  assert.doesNotMatch(denial.body,/Congratulations/);
  assert.match(denial.body,/unable to offer/);
  assert.equal(requests.length,2);
  for (const req of requests) {
    assert.equal(req.store,false);
    assert.doesNotMatch(JSON.stringify(req.input),/Jordan|Birch|@|3\.40|Public Speaking/);
  }
});

test('the SDK checks stored activity lines separately and rejects invented evidence',async t=>{
  const files = vault(':memory:');
  t.after(files.close);
  const {splitTranscript,checkActivities} = await import('./activities.mjs');
  const doc = files.load('sample-2',false);
  const {activities} = splitTranscript(Buffer.from(doc.data,'base64').toString());
  const entries = activities.map(({evidence})=>({evidence,missing:[],repeated:false}));
  const {provider,requests} = scenario(t,[{entries},{entries:[{...entries[0],evidence:'Invented'},entries[1]]}]);
  const handle = office(files,undefined,null,null,null,provider.checkActivities);
  const run = async()=> (await handle({action:'review',id:'sample-2'},{},null,new AbortController().signal))[1];
  const report = await run();
  assert.equal(report.activityCheck.mode,'OpenAI');
  assert.match(JSON.stringify(requests[0].input),/Campus Radio/);
  assert.doesNotMatch(JSON.stringify(requests[0].input),/Jordan Lee|example.org|Art History|3.40/);
  assert.equal((await run()).activityCheck.mode,'Local checklist');
  const partial = splitTranscript('Extracurricular activities\nChoir | | 2026 | Performed\nChoir | | 2026 | Performed');
  const local = await checkActivities(partial.activities);
  assert.deepEqual(local.entries[1],{missing:['role'],repeated:true});
});
