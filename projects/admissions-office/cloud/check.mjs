import assert from 'node:assert/strict';
import worker from './dist/server/index.js';
const base='https://office.example';
const get=path=>worker.fetch(new Request(base+path));
assert.match(await (await get('/')).text(),/data-cloud-office/);
assert.match(await (await get('/recruitment.js')).text(),/createRecruitment/);
assert.match(await (await get('/performance.js')).text(),/reviewFeedback/);
assert.match(await (await get('/')).text(),/AI Performance/);
const js=await (await get('/office.js')).text();
assert.ok(js.includes('same-origin')&&!js.includes('127.0.0.1'));
assert.equal((await get('/.env.local')).status,404);
for(const headers of [{},{'oai-authenticated-user-id':'example',Origin:'https://other.example'}]){
  const r=await worker.fetch(new Request(base+'/api/office',{method:'POST',headers:{
    Origin:base,'Content-Type':'application/json','X-Shea-Office':'1',...headers},body:'{"action":"list"}'}));
  assert.equal(r.status,403);
}
console.log('Cloud assets and access checks passed');
const requestDemo=visitor=>worker.fetch(new Request(base+'/api/office',{method:'POST',headers:{
  Origin:base,'Content-Type':'application/json','X-Shea-Office':'1',...visitor},body:'{"action":"performanceDemo"}'}));
assert.equal((await requestDemo({})).status,403);
const demo=await (await requestDemo({'oai-authenticated-user-id':'test'})).json();
assert.equal(demo.demo,true);
assert.equal(demo.stats.decisions,14);
assert.equal(demo.stats.overrides,2);
assert.equal(demo.feedback.length,14);
