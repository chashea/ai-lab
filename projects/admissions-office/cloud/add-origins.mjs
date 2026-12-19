import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {storage} from '../azure/rest.mjs';
import {catalog} from '../record-handler.mjs';
import {fingerprint} from '../records.mjs';
import {origins} from '../fixtures/origins.mjs';

const account=process.argv[2];
assert.match(account,/^[a-z0-9]{3,24}$/);
const token=execFileSync('az',['account','get-access-token','--resource','https://storage.azure.com/','--query','accessToken','-o','tsv'],{encoding:'utf8'}).trim();
const db=storage(account,()=>token);
const examples=catalog();
const before=await db.list();
const validate=row=>{
  const id=row.person.id;
  if(!origins.has(id)||examples.get(id)?.identity!==fingerprint(row))throw Error('Unexpected application');
  if(row.homeArea && JSON.stringify(row.homeArea)!==JSON.stringify(origins.get(id)))throw Error('Existing location differs');
};
assert.equal(before.length,origins.size);
before.forEach(validate);
if(process.argv.includes('--apply')){
  for(const id of origins.keys()){
    const {row,etag}=await db.get(id);
    validate(row);
    if(!row.homeArea)await db.put({...row,homeArea:origins.get(id)},etag);
  }
}
const after=await db.list();
assert.equal(after.length,before.length);
for(const row of after){
  validate(row);
  const original=before.find(x=>x.person.id===row.person.id);
  if(JSON.stringify(row)!==JSON.stringify({...original,homeArea:origins.get(row.person.id)}))throw Error('Verify record change');
}
console.log('Verified locations and unchanged application contents for',after.length,'fictional applicants.');
