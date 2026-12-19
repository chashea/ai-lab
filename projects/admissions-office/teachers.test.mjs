import test from 'node:test';
import assert from 'node:assert/strict';
import {vault} from './transcripts.mjs';
import {reviewLetters} from './teachers.mjs';

test('reference letters belong to a single scoped record and stay out of the directory',t=>{
  const files=vault(':memory:');
  t.after(files.close);
  const demo=files.load('sample-4',false);
  assert.equal(demo.teacherLetters.length,2);
  assert.deepEqual(files.load('staff-sample-4',true).teacherLetters,demo.teacherLetters);
  assert.equal(files.load('fall27-07',false).teacherLetters.length,0);
  assert.ok(!JSON.stringify(files.list(false)).includes('Elena Ortiz'));
  assert.ok(!Buffer.from(demo.data,'base64').toString().includes('Elena Ortiz'));
  for (const {id} of files.list(false)){
    const doc=files.load(id,false);
    for (const entry of doc.teacherLetters)
      assert.ok(Buffer.from(doc.data,'base64').toString().includes(entry.course+' |'));
  }
});

test('teacher highlights must be exact, correctly attributed and optional',async()=>{
  const entries=[{body:'First. Second.'},{body:'Third. Fourth.'}];
  const good=await reviewLetters(entries,async()=>({quotes:['Second.','Fourth.']}));
  assert.deepEqual(good.map(e=>e.quote),['Second.','Fourth.']);
  assert.deepEqual(await reviewLetters(entries,async()=>({quotes:['Third.','Invented.']})),entries);
  assert.deepEqual(await reviewLetters(entries,async()=>{throw Error('offline')}),entries);
  assert.deepEqual(await reviewLetters(entries),entries);
  assert.deepEqual(await reviewLetters([],()=>assert.fail()),[]);
});
