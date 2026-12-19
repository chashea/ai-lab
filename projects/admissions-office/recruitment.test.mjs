import test from 'node:test';
import assert from 'node:assert/strict';
import {origins} from './fixtures/origins.mjs';
import {fixtures} from './record-handler.mjs';
import {directory,fingerprint} from './records.mjs';
import {recruitment} from './public/recruitment.js';

test('all fictional home cities are available for recruitment independently of review inputs',()=>{
  const records=[...fixtures()].map(([id,{row}])=>{
    const located={...row,homeArea:origins.get(id)};
    assert.equal(fingerprint(row),fingerprint(located));
    return directory(located);
  });
  const summary=recruitment(records);
  assert.equal(summary.total,26);
  assert.equal(summary.unknown,0);
  assert.equal(summary.represented,10);
  assert.equal(summary.below,10);
  assert.equal(summary.rows[0].count,6);
  assert.equal(summary.rows[0].schools.size,5);
  const va=recruitment(records,4,'VA');
  assert.equal(va.total,10);
  assert.equal(va.below,3);
  assert.equal(va.rows.find(r=>r.city==='Charlottesville').gap,4);
  assert.equal(va.rows.find(r=>r.city==='Norfolk').gap,1);
  assert.equal(recruitment(records,1).below,4);
});
test('unknown locations remain separate and identical city names in different states stay distinct',()=>{
  const data=recruitment([{},...['MD','VA'].map(state=>({homeArea:{city:'Springfield',state}}))]);
  assert.equal(data.unknown,1);
  assert.equal(data.represented,2);
  assert.equal(data.total,2);
  assert.equal(recruitment([]).rows.length,0);
});
