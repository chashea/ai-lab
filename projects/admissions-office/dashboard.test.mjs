import test from 'node:test';
import assert from 'node:assert/strict';
import {dashboard} from './public/dashboard.js';
import {vault} from './transcripts.mjs';

test('portal status and staff review are independent',()=>{
  const {count,rows}=dashboard([
    {status:'Unreviewed'},
    {status:'Reviewed',portal:{kind:'update'}},
    {status:'Follow-up',portal:{kind:'followup'}},
    {status:'Reviewed',decision:{outcome:'Admit'},portal:{kind:'update'}},
    {status:'Reviewed',decision:{outcome:'Deny'},portal:{kind:'decision',postedAt:'2026-10-03'}},
  ]);
  assert.deepEqual(count,{all:5,review:2,ready:1,Admit:1,Waitlist:0,Deny:1,
    received:1,update:1,followup:1,pendingRelease:1,decision:1});
  assert.equal(rows[4].time,'2026-10-03');
});

test('fictional demo cohort has consistent decisions, reviews and history without staff changes',async t=>{
  const files = vault(':memory:');
  t.after(files.close);
  const records = files.list(false);
  assert.deepEqual(dashboard(records).count,{all:26,review:10,ready:2,Admit:7,Waitlist:4,Deny:3,
    received:10,update:0,followup:2,pendingRelease:5,decision:9});
  assert.equal(files.list(true).length,5);
  assert.ok(files.list(true).every(r=>!r.decision && !r.portal));
  const {office} = await import('./office.mjs');
  const handle = office(files,'test-staff-key-at-least-24',null);
  for (const r of records.filter(item=>item.id.startsWith('fall27-'))) {
    const body = {action:'review',id:r.id};
    const [,report] = await handle(body,{},null,new AbortController().signal);
    assert.equal((await handle(body,{'x-office-key':'test-staff-key-at-least-24'},null,new AbortController().signal))[0],404);
    assert.equal(report.decision?.outcome,r.decision?.outcome);
    assert.equal(report.applicant.name,r.name);
    assert.ok(report.rows.length>=4);
    if (r.decision) {
      assert.ok(report.decision.reason && report.decision.reviewer && Date.parse(report.decision.recordedAt));
      assert.equal(report.checks.length,0);
    }
    for (const event of report.history) {
      assert.ok(event.subject && event.body);
      assert.equal(event.to,undefined);
      assert.equal(event.outcome,r.decision?.outcome??null);
      if (r.decision) assert.ok(event.postedAt>report.decision.recordedAt);
    }
    if (r.status==='Follow-up') {
      assert.ok(report.checks.length);
      assert.equal(r.portal.kind,'followup');
    }
  }
});

test('expanded course histories preserve gaps and scores stay outside model documents',async t=>{
  const files=vault(':memory:');
  t.after(files.close);
  const {review}=await import('./office.mjs');
  const records=files.list(false);
  assert.ok(records.some(r=>r.sat==null && r.act==null));
  assert.ok(records.some(r=>r.sat && r.act));
  for (const {id,sat,act} of records) {
    assert.ok(sat===null || (sat>=400 && sat<=1600 && sat%10===0));
    assert.ok(act===null || (act>=1 && act<=36));
    const doc=files.load(id,false);
    assert.ok(doc.fictional);
    assert.deepEqual(doc.scores,{sat,act});
    assert.doesNotMatch(Buffer.from(doc.data,'base64').toString(),/\b(SAT|ACT)\b/);
    const r=await review(doc,null,new AbortController().signal);
    assert.ok(r.rows.length>=11);
    assert.ok(r.rows.every(row=>r.text.includes(row.evidence)));
    if (id==='sample-2') assert.ok(r.checks.includes('Public Speaking — check grade'));
    if (id==='sample-1') assert.equal(r.gpa,'Cumulative GPA not reported');
  }
});

import {followups,demoFollowup} from './public/dashboard.js';
import {office} from './office.mjs';

test('document queues track open requests, reviewed gaps and drafts independently',()=>{
  const draft={approval:true,gaps:['Grade']};
  const posted={portal:{kind:'followup',postedAt:'2026-01-01'}};
  const complete={...posted,recheck:{completed:true,received:'2026-01-02'}};
  const records=[draft,posted,complete,{...draft,decision:{outcome:'Deny'}},{...draft,recheck:{}}];
  assert.deepEqual(followups(records),{approvals:[draft],missing:[draft,posted]});
});

test('demo lists two draft examples and four applicants with document gaps',t=>{
  const files=vault(':memory:');
  t.after(files.close);
  const records=files.list(false);
  for (const r of records) demoFollowup(r,[],null,[]);
  const {approvals,missing}=followups(records);
  assert.deepEqual(approvals.map(r=>r.name).sort(),['Alex Morgan','Jordan Lee']);
  assert.equal(missing.length,4);
});

test('staff can reopen a generated follow-up from a metadata-only queue until posted',async t=>{
  const files=vault(':memory:');
  t.after(files.close);
  const key='staff-only-testing-key-1234567';
  const id='staff-sample-2';
  const run=async body=>(await office(files,key)({id,...body},{'x-office-key':key},null,new AbortController().signal))[1];
  const directory=()=>files.list(true).find(r=>r.id===id);
  const {revision}=await run({action:'review'});
  assert.deepEqual(directory().gaps,['Official transcript','Grade']);
  const draft=await run({action:'draft',items:['Private request'],revision});
  assert.equal(directory().approval,true);
  assert.doesNotMatch(JSON.stringify(directory()),/Private request|Public Speaking|Hello Jordan/);
  assert.equal((await run({action:'review'})).followupDraft.body,draft.body);
  await run({...draft,action:'publish',kind:'followup',approved:true,revision});
  assert.equal(directory().approval,false);
  assert.equal((await run({action:'review'})).followupDraft,undefined);
});
