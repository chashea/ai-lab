// Explicit opt-in: two model calls on a fictional transcript, no email send.
import assert from 'node:assert/strict';
const base = 'http://127.0.0.1:'+(process.env.OFFICE_PORT || process.env.PORT || 3100);
const health = await (await fetch(base+'/health')).json();
assert.equal(health.agents,true,'Start the standalone office with OpenAI enabled.');
async function invoke(action,fields={}) {
  const response = await fetch(base+'/api/office',{
    method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify({action,id:'sample-2',...fields}),
  });
  assert.equal(response.status,200,action);
  return response.json();
}
const report = await invoke('review');
console.log(report.engine || report.mode,report.model || '',report.rows.length,'courses');
assert.equal(report.engine,'OpenAI Agents SDK');
assert.ok(report.checks.includes('Public Speaking — check grade'));
if (health.policySearch) {
  console.log('Policy search',report.policyStatus,report.references.map(p=>[p.id,p.agentSelected]));
  assert.equal(report.policyStatus,'ready');
  assert.ok(report.references.some(p=>p.id==='SU-101' && p.agentSelected && p.quote.includes('blank grade')));
  assert.ok(report.references.some(p=>p.id==='SU-103'));
}
const item = 'Grade for Public Speaking, Fall 2026';
const draft = await invoke('draft',{items:[item]});
assert.equal(draft.mode,'OpenAI Agents SDK');
assert.equal(draft.to,report.applicant.email);
assert.ok(draft.body.includes(item));
console.log('Verified missing grade and editable SDK draft. No send requested.');
