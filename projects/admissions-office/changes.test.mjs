import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeChanges} from './public/changes.js';
import {corrected} from './public/corrected.js';

const base=corrected['sample-2'];
test('recommendation changes require two verified outcomes',()=>{
  const compare=admissions=>summarizeChanges({...base,admissions},base).recommendation;
  assert.match(compare({outcome:'Waitlist'}),/Changed from Waitlist to Admit/);
  assert.match(compare(base.admissions),/Unchanged/);
  assert.match(compare({outcome:null}),/New recommendation/);
  assert.match(compare(null),/No previous outcome/);
  assert.match(summarizeChanges(base,corrected.partial).recommendation,/Previously Admit/);
});
test('partial and complete returns compare only consecutive documents',()=>{
  const partial=corrected.partial;
  const first=summarizeChanges(partial,partial);
  assert.match(first.missing[0],/Official transcript/);
  assert.match(first.recommendation,/Still pending/);
  const full=summarizeChanges(partial,base);
  assert.deepEqual(full.missing,[]);
  assert.deepEqual(full.changes,['Transcript label changed from Unofficial to Final.']);
});
test('manual PDF checks and supporting changes remain visible without letter or essay text',()=>{
  const before={...base,text:'',rows:[],essay:{body:'original'}};
  const after={...base,essay:{body:'private'},teacherLetters:[{teacher:'Lee',course:'Art',body:'private'}]};
  const result=summarizeChanges(before,after);
  assert.match(result.verify.join(' '),/manually/);
  assert.match(result.changes.join(' '),/essay revised.*Reference added/);
  assert.doesNotMatch(JSON.stringify(result),/private/);
});
