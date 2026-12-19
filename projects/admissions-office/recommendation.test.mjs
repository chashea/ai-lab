import test from 'node:test';
import assert from 'node:assert/strict';
import {recommendation} from './recommendation.mjs';
import {vault} from './transcripts.mjs';
import {office,review} from './office.mjs';
import {policies} from './policies.mjs';

const signal = new AbortController().signal;
test('SU-201 includes both threshold endpoints and rejects conflicting evidence',()=>{
  for (const [value,outcome] of [['0.00','Deny'],['2.99','Deny'],['3.00','Waitlist'],['3.49','Waitlist'],['3.50','Admit'],['4.00','Admit']]) {
    const gpa = 'Cumulative GPA: '+value;
    const original = {gpa,rows:[{course:'English',term:'Fall 2026',grade:'B',credits:'1 credit'}]};
    const input = {original,result:original,proposal:{outcome,evidence:gpa},text:'Final transcript',checks:[],suggestion:'ready'};
    assert.equal(recommendation(input).outcome,outcome);
    for (const change of [{proposal:{outcome,evidence:'3.00'}},{proposal:{outcome:outcome==='Admit'?'Deny':'Admit',evidence:gpa}},
      {checks:['Missing grade']},{text:'Unofficial transcript'},{result:{...original,gpa:''}},{suggestion:'manual'}]) {
      assert.equal(recommendation({...input,...change}).outcome,null);
    }
  }
});

test('only bundled records with verified criteria can receive a proposal, independent of workflow state',async t=>{
  const files = vault(':memory:');
  t.after(files.close);
  const doc = files.load('sample-3',false);
  const {rows,gpa} = await review(doc,null,signal);
  let request;
  const respond = async input=>{
    request=input;
    return JSON.stringify({rows,gpa,focusEvidence:'',policyIds:[],route:'ready',proposal:{outcome:'Admit',evidence:gpa}});
  };
  const handle = office(files,undefined,null,null,async()=>policies);
  const [,report] = await handle({action:'review',id:'sample-3'},{},respond,signal);
  assert.equal(report.admissions.outcome,'Admit');
  assert.match(report.admissions.reason,/3.67.*SU-201/);
  assert.equal(report.references.at(-1).id,'SU-201');
  assert.ok(request.schema.required.includes('proposal'));
  assert.ok(files.list(false).filter(r=>r.id.startsWith("sample-")).every(row=>!row.decision && row.status==='Unreviewed'));
  for (const [document,sources] of [[{...doc,fictional:false},policies],[doc,policies.slice(0,4)],[doc,policies.slice(1)]]) {
    const result = await review(document,respond,signal,async()=>sources);
    assert.ok(!result.admissions?.outcome);
    assert.ok(!request.schema.properties.proposal);
    assert.doesNotMatch(request.instructions,/SU-201/);
  }
});
