import {test} from 'node:test';
import assert from 'node:assert/strict';
import {demoPerformance} from './fixtures/performance.mjs';
import {cohort} from './fixtures/cohort.mjs';
import {feedbackAction} from './feedback.mjs';

test('performance examples use the fictional decisions and keep the metrics consistent',()=>{
  const {feedback,stats,demo,cards}=demoPerformance();
  assert.equal(demo,true);
  assert.deepEqual(stats,{reviews:14,decisions:14,matched:12,overrides:2,extractionChecks:12,
    accurate:10,averageMs:39571,pending:2,corrections:4});
  assert.equal(new Set(feedback.map(e=>e.application)).size,cohort.filter(c=>c.decision).length);
  for(const entry of feedback){
    const original=cohort.find(c=>c.id===entry.application);
    assert.equal(entry.decision,original.decision.outcome);
    assert.equal(entry.reviewer,original.decision.reviewer);
    assert.ok(entry.compared&&entry.note);
    if(entry.topic)assert.ok(cards.some(c=>c.id===entry.topic&&c.version===entry.version));
  }
});

test('sample reminder IDs cannot trigger live approval or retrieval',async()=>{
  for(const entry of demoPerformance().feedback){
    assert.equal(entry.file,undefined);
    const [status]=await feedbackAction({action:'moderate',operation:'approve',confirmed:true,reviewId:entry.reviewId});
    assert.equal(status,400);
  }
});
