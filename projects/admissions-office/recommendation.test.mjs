import test from 'node:test';
import assert from 'node:assert/strict';
import {recommendation,combineRecommendation,applyAlignment,applyRigor,applySupport} from './recommendation.mjs';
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
  const checker = async lines=>({entries:lines.map(evidence=>({evidence,repeated:false,missing:[]}))});
  const advisor = async input=>input.stage==='rigor' ? {outcome:'Admit',citations:input.courses} : ({outcome:'Admit',courseEvidence:input.courses?.at(-1),activityEvidence:input.activities[0].evidence || input.activities[0]});
  const handle = office(files,undefined,null,async()=>policies,null,checker,advisor);
  const [,report] = await handle({action:'review',id:'sample-3'},{},respond,signal);
  assert.equal(report.admissions.outcome,'Admit');
  assert.match(report.admissions.reason,/3.67.*SU-201/);
  assert.deepEqual(report.references.slice(-5).map(p=>p.id),['SU-201','SU-202','SU-203','SU-204','SU-205']);
  assert.ok(request.schema.required.includes('proposal'));
  assert.ok(files.list(false).filter(r=>r.id.startsWith("sample-")).every(row=>!row.decision && row.status==='Unreviewed'));
  for (const [document,sources] of [[{...doc,fictional:false},policies],[doc,policies.slice(0,5)],[doc,policies.slice(1)]]) {
    const result = await review(document,respond,signal,async()=>sources);
    assert.ok(!result.admissions?.outcome);
    assert.ok(!request.schema.properties.proposal);
    assert.doesNotMatch(request.instructions,/SU-201/);
  }
});

test('SU-202 uses one verified activity, respects thresholds and never stacks',async()=>{
  const evidence='News | Editor | 2024–2026 | Mentored writers.';
  const entry={evidence,dates:'2024–2026'};
  const checked={repeated:false,missing:[]};
  for(const [gpa,start,end] of [['2.69','Deny','Deny'],['2.70','Deny','Waitlist'],['2.99','Deny','Waitlist'],['3.19','Waitlist','Waitlist'],['3.20','Waitlist','Admit'],['3.50','Admit','Admit']]){
    const input={baseline:{outcome:start},gpa,signal,policy:policies.find(p=>p.id==='SU-204'),
      activities:[entry,{dates:'2022–2025',evidence:'Second entry'}],
      activityCheck:{mode:'OpenAI',entries:[checked,checked]},
      advisor:async()=>({outcome:end,activityEvidence:evidence})};
    const result=await combineRecommendation(input);
    assert.equal(result.outcome,end);
    assert.equal(result.baseline,start);
    assert.equal(result.activityEvidence,evidence);
    assert.equal((await combineRecommendation({...input,activities:[]})).outcome,start);
    assert.equal((await combineRecommendation({...input,advisor:async()=>({outcome:end,activityEvidence:'Invented'})})).outcome,null);
    assert.equal((await combineRecommendation({...input,activityCheck:{mode:'OpenAI',entries:[checked,{...checked,repeated:true}]}})).outcome,null);
    assert.equal((await combineRecommendation({...input,activities:[{dates:'2025–2026'}],activityCheck:{mode:'OpenAI',entries:[checked]}})).outcome,start);
  }
});

test('intended majors match the selected SQLite record',t=>{
  const files=vault(':memory:');
  t.after(files.close);
  for(const staff of [true,false]){
    const records=files.list(staff);
    assert.ok(records.every(r=>r.intendedMajor));
    assert.equal(records.find(r=>r.name==='Taylor Chen').intendedMajor,'Journalism');
    assert.equal(records.find(r=>r.name==='Riley Parker').intendedMajor,'Undecided');
    for (const r of records) assert.equal(files.load(r.id,staff).intendedMajor,r.intendedMajor);
  }
});

test('SU-203 allows the same pair for a declared or undecided student and never stacks',async()=>{
  const prior={baseline:'Waitlist',outcome:'Waitlist'};
  const input={prior,gpa:'3.44',policy:policies.find(p=>p.id==='SU-203'),signal,
    rows:[{course:'Literature',evidence:'Literature | B | 1 credit'}],
    activities:[{organization:'Debate Society',evidence:'Debate Society | Member | Spring 2026 | Debated.'}],
    advisor:async ({courses,activities})=>({outcome:'Admit',courseEvidence:courses[0],activityEvidence:activities[0]})};
  for (const major of ['Undecided',undefined,'Political Science']) {
    const result=await applyAlignment({...input,major});
    assert.equal(result.outcome,'Admit');
    assert.equal(result.alignment.course,input.rows[0].evidence);
    assert.equal(result.alignment.activity,input.activities[0].evidence);
  }
  for (const change of [{major:'Physics'},{rows:[]},{activities:[]}])
    assert.equal((await applyAlignment({...input,...change})).outcome,'Waitlist');
  assert.equal((await applyAlignment({...input,prior:{outcome:null}})).outcome,null);
  assert.equal((await applyAlignment({...input,advisor:async()=>({outcome:'Admit'})})).outcome,null);
  const capped={baseline:'Deny',outcome:'Waitlist'};
  const result=await applyAlignment({...input,gpa:'2.99',prior:capped,
    advisor:async data=>({...await input.advisor(data),outcome:'Waitlist'})});
  assert.equal(result.outcome,'Waitlist');
  assert.match(result.alignment.explanation,/cannot stack/);
});

test('SU-204 verifies distinct subjects, letter grades, citations and one-level cap',async()=>{
  const rows=['AP Biology','Honors Chemistry','Dual Enrollment History','Advanced Placement Biology','Calculus']
    .map((course,i)=>({course,grade:['B-','C+','A','B','A'][i],evidence:course+' | grade '+i}));
  const citations=[rows[0].evidence,rows[2].evidence];
  for (const [gpa,baseline,outcome] of [['2.64','Deny','Deny'],['2.65','Deny','Waitlist'],
    ['3.14','Waitlist','Waitlist'],['3.15','Waitlist','Admit'],['3.50','Admit','Admit']]) {
    const input={prior:{baseline,outcome:baseline},rows,gpa,policy:policies.find(p=>p.id==='SU-204'),signal,
      advisor:async()=>({outcome,citations})};
    const result=await applyRigor(input);
    assert.equal(result.outcome,outcome);
    assert.deepEqual(result.rigor.evidence,citations);
    assert.equal((await applyRigor({...input,prior:{baseline,outcome}})).outcome,outcome);
    assert.equal((await applyRigor({...input,rows:[rows[4]]})).outcome,baseline);
    assert.equal((await applyRigor({...input,prior:{outcome:null}})).outcome,null);
    assert.equal((await applyRigor({...input,advisor:async()=>({outcome,citations:['invented']})})).outcome,null);
    assert.equal((await applyRigor({...input,rows:rows.slice(0,2),
      advisor:async()=>({outcome:baseline,citations:citations.slice(0,1)})})).outcome,baseline);
  }
});

test('SU-205 missing and lower scores are neutral and either test can substitute for one source',()=>{
  const prior={baseline:'Waitlist',outcome:'Waitlist'};
  const policy=policies.find(p=>p.id==='SU-205');
  const teacher={teacher:'Teacher',course:'Physics',body:'Measured twice.',quote:'Measured twice.'};
  const essay={body:'I tested. I learned.',findings:{action:'I tested.',reflection:'I learned.'}};
  const run=(extra={})=>applySupport({prior,policy,gpa:'3.28',teacherLetters:[teacher],essay,...extra});
  for(const scores of [{},{sat:null,act:null},{sat:1240,act:26},{sat:1250},{act:27},{sat:1600,act:36}]) {
    const result=run({scores});
    assert.equal(result.outcome,'Admit');
    assert.equal(result.support.count,scores.sat>=1250 || scores.act>=27 ? 3 : 2);
    assert.equal(run({scores,essay:null}).outcome,result.support.count===3?'Admit':'Waitlist');
    assert.equal(run({scores,teacherLetters:[]}).outcome,result.support.count===3?'Admit':'Waitlist');
  }
  assert.equal(run({teacherLetters:[teacher,teacher],essay:null}).support.count,1);
  assert.equal(run({scores:{sat:1500,act:35},teacherLetters:[],essay:null}).support.count,1);
  assert.equal(run({teacherLetters:[{...teacher,quote:'Fabricated.'}]}).outcome,'Waitlist');
  assert.equal(run({essay:{...essay,findings:{action:'I tested.',reflection:'I tested.'}}}).outcome,'Waitlist');
  assert.equal(run({essay:{...essay,findings:{action:'I tested.',reflection:'Invented.'}}}).outcome,'Waitlist');
  assert.equal(run({prior:{outcome:null}}).outcome,null);
  assert.equal(run({policy:null}).outcome,null);
  assert.equal(run({gpa:'3.14'}).outcome,'Waitlist');
  assert.equal(run({gpa:'3.15'}).outcome,'Admit');
  assert.equal(run({gpa:'2.65',prior:{baseline:'Deny',outcome:'Deny'}}).outcome,'Waitlist');
  assert.equal(run({gpa:'2.99',prior:{baseline:'Deny',outcome:'Waitlist'}}).outcome,'Waitlist');
});

test('the two test-optional examples receive the same recommendation with different sources',async t=>{
  const files=vault(':memory:');
  t.after(files.close);
  for (const id of ['fall27-20','fall27-21']) {
    const doc=files.load(id,false);
    const {rows,gpa}=await review(doc,null,signal);
    const respond=async()=>JSON.stringify({rows,gpa,route:'ready',policyIds:[],focusEvidence:'',
      proposal:{outcome:'Waitlist',evidence:gpa}});
    const checker=async lines=>({entries:lines.map(evidence=>({evidence,missing:[],repeated:false}))});
    const advisor=async ({stage,sentences,choices})=>stage==='essay' ?
      {action:sentences[1],reflection:sentences.at(-1),summary:'Summary',question:'Question?'} :
      {quotes:choices.map(sentences=>sentences.at(-1))};
    const run=scores=>review({...doc,scores},respond,signal,async()=>policies,checker,advisor);
    const {admissions}=await run(doc.scores);
    assert.equal(admissions.support.previous,'Waitlist');
    assert.equal(admissions.outcome,'Admit');
    assert.equal(admissions.support.count,2);
    if(id==='fall27-20') {
      assert.match(admissions.support.tests,/No scores submitted/);
      assert.equal((await run({sat:1520})).admissions.outcome,admissions.outcome);
    } else assert.match(admissions.support.tests,/SAT 1280/);
  }
});
