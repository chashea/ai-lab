import {DatabaseSync} from 'node:sqlite';
import {execFileSync} from 'node:child_process';
import {isDeepStrictEqual} from 'node:util';
import {storage} from '../azure/storage.mjs';
import {localFixtures} from '../site-store.mjs';

const account=process.argv[2];
if(!/^[a-z0-9]{3,24}$/.test(account))throw Error('Expected Azure storage account name');
const db=new DatabaseSync('.admissions-data/site.sqlite',{readOnly:true});
const snapshot=()=>{
  db.exec('BEGIN');
  const rows=db.prepare('SELECT body FROM records ORDER BY id').all().map(r=>JSON.parse(r.body));
  const blobs=new Map(db.prepare('SELECT * FROM documents').all().map(r=>[r.name,Buffer.from(r.content)]));
  db.exec('COMMIT');
  return {rows,blobs};
};
const {rows,blobs}=snapshot(), demo=localFixtures();
demo.rows=JSON.parse(JSON.stringify(demo.rows));
if(!isDeepStrictEqual(blobs,demo.blobs)||rows.length!==demo.rows.length||
  rows.some(row=>!demo.rows.some(d=>isDeepStrictEqual(d.document,row.document)&&
    isDeepStrictEqual({...d.person,receivedAt:null},{...row.person,receivedAt:null})&&blobs.has(row.blob))))
  throw Error('Expected only the original fictional cohort and matching files');
const token=execFileSync('az',['account','get-access-token','--resource','https://storage.azure.com/','--query','accessToken','-o','tsv'],{encoding:'utf8'}).trim();
const remote=storage(account,()=>token);
if(process.argv.includes('--copy')){
  for(const [name,content] of blobs){
    try{await remote.blob(name,content);}catch(e){if(![409,412].includes(e.status))throw e;}
    if(!content.equals(await remote.blob(name)))throw Error('Conflicting transcript');
  }
  for(const row of rows){
    try{await remote.insert(row);}catch(e){if(e.status!==409)throw e;}
  }
}
const fetched=await remote.list();
if(fetched.length!==rows.length||rows.some(r=>!fetched.some(item=>isDeepStrictEqual(item,r))))
  throw Error('Cloud and local application records differ');
for(const [name,content] of blobs)if(!content.equals(await remote.blob(name)))throw Error('Transcript differs');
if(!isDeepStrictEqual(snapshot(),{rows,blobs}))throw Error('Source changed during migration');
db.close();
console.log('Verified complete application records:',rows.length,'and byte-identical transcripts:',blobs.size);
