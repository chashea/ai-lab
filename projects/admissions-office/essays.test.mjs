import {test} from 'node:test';
import assert from 'node:assert/strict';
import {vault} from './transcripts.mjs';
import {reviewEssay} from './essays.mjs';
import {review} from './office.mjs';

test('essay review sends only prompt and text and keeps findings separate from admissions',async t=>{
  const db=vault(':memory:');
  t.after(db.close);
  const doc=db.load('sample-4',false);
  const signal=new AbortController().signal;
  assert.equal(db.load('fall27-07',false).essay,null);
  assert.equal(db.load('staff-sample-4',true).essay.body,doc.essay.body);
  assert.doesNotMatch(JSON.stringify(db.list(false)),/librarian/);
  const advisor=async input=>{
    if(input.stage!=='essay') return {};
    assert.deepEqual(Object.keys(input).sort(),['prompt','sentences','stage']);
    return {summary:'The writer changed the story.',action:input.sentences[3],
      reflection:input.sentences.at(-1),question:'What did the students say?'};
  };
  const result=await review(doc,null,signal,null,null,advisor);
  assert.ok(result.essay.body.includes(result.essay.findings.action));
  assert.ok(result.essay.body.includes(result.essay.findings.reflection));
  const without=await review({...doc,essay:null},null,signal,null,null,advisor);
  assert.deepEqual(result.admissions,without.admissions);
  assert.deepEqual(result.checks,without.checks);
  assert.doesNotMatch(result.text,/librarian/);
});

test('empty essays skip the model and failed or invented citations leave only the original',async()=>{
  const essay={prompt:'What changed?',body:'I tried. I learned.'};
  assert.equal(await reviewEssay(null,()=>assert.fail()),null);
  for (const advisor of [null,async()=>{throw Error('offline')},
    async()=>({summary:'Summary',action:'Made up.',reflection:'I learned.',question:'Why?'}),
    async()=>({summary:'Summary',action:'I tried.',reflection:'I tried.',question:'Why?'})])
    assert.deepEqual(await reviewEssay(essay,advisor),essay);
});
