import test from 'node:test';
import assert from 'node:assert/strict';
import {dashboard} from './public/dashboard.js';
import {vault} from './transcripts.mjs';

test('dashboard separates outstanding reviews, final decisions and decision mail',()=>{
  const final = (outcome,state)=>({status:'Reviewed',decision:{outcome},decisionMail:state && {state}});
  const {count,rows} = dashboard([
    {status:'Unreviewed',admissions:{outcome:'Admit'}},
    {status:'Follow-up',lastMail:'yesterday'},
    {status:'Unreviewed',secondReview:{reviewer:'Morgan'}},
    {status:'Reviewed'},
    final('Admit','sent'),final('Waitlist','pending'),final('Deny','failed'),
    final('Admit','unknown'),final('Waitlist'),{...final('Deny'),id:'demo'},
  ],id=>id==='demo' ? {state:'demo'} : null);
  assert.deepEqual(count,{all:10,review:3,ready:1,Admit:2,Waitlist:2,Deny:2,
    sent:1,unknown:2,failed:1,unsent:1,demo:1});
  assert.equal(rows[2].stage,'Second review');
  assert.equal(rows[1].delivery,null);
  assert.equal(dashboard([]).count.all,0);
});

test('queue returns only the decision email status and timestamp for a final outcome',t=>{
  const files = vault(':memory:');
  t.after(files.close);
  const record = ()=>files.list(true)[0];
  const {id} = record();
  const log = (outcome,state,attemptedAt)=>files.log(id,{id:attemptedAt,state,outcome,attemptedAt,
    to:'private@example.org',subject:'Private subject',sentAt:state==='sent' ? attemptedAt : undefined});
  log(undefined,'sent','2026-10-01');
  files.setWorkflow(id,{status:'Reviewed',revision:1,secondReview:null,decision:{outcome:'Waitlist'}});
  assert.equal(record().decisionMail,null);
  assert.equal(dashboard([record()]).count.unsent,1);
  log('Waitlist','failed','2026-10-02');
  assert.equal(record().decisionMail.state,'failed');
  log('Waitlist','sent','2026-10-03');
  log(undefined,'sent','2026-10-04');
  assert.deepEqual(record().decisionMail,{state:'sent',sentAt:'2026-10-03',attemptedAt:'2026-10-03'});
  assert.doesNotMatch(JSON.stringify(record()),/private/i);
  assert.equal(dashboard([record()]).rows[0].time,'2026-10-03');
  assert.ok(files.list(false).every(r=>r.decisionMail?.sentAt !== '2026-10-03'));
});

test('fictional demo cohort has consistent decisions, reviews and history without staff changes',async t=>{
  const files = vault(':memory:');
  t.after(files.close);
  const records = files.list(false);
  assert.deepEqual(dashboard(records).count,{all:24,review:8,ready:2,Admit:7,Waitlist:4,Deny:3,
    sent:9,unsent:3,failed:1,unknown:1,demo:0});
  assert.equal(files.list(true).length,5);
  assert.ok(files.list(true).every(r=>!r.decision && !r.lastMail));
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
      assert.equal(event.fixture,true);
      assert.equal(event.to,report.applicant.email);
      assert.equal(event.outcome,r.decision?.outcome);
      if (r.decision) assert.ok(event.attemptedAt>report.decision.recordedAt);
    }
    if (r.status==='Follow-up') {
      assert.ok(report.checks.length);
      assert.equal(r.decisionMail,null);
    }
  }
});
