import {execFileSync} from 'node:child_process';
import {corrected} from '../public/corrected.js';
import {fixtures,storage,revisionFile} from './storage.mjs';

const key=execFileSync('az',['account','get-access-token','--resource','https://storage.azure.com/','--query','accessToken','-o','tsv'],{encoding:'utf8'}).trim();
const db=storage(process.argv[2],()=>key);
const items=fixtures();
const insertOnly=async operation=>{
  try{await operation();}catch(e){if(![409,412].includes(e.status))throw e;}
};
for(const {row,bytes} of items.values()){
  await insertOnly(()=>db.blob(row.blob,bytes));
  if(corrected[row.person.id]) for(const partial of row.person.id==='sample-2' ? [true,false] : [false]){
    const file=revisionFile(row.person.id,partial);
    await insertOnly(()=>db.blob(file.name,file.bytes));
    if(!(await db.blob(file.name)).equals(file.bytes))throw Error('Invalid correction');
  }
  await insertOnly(()=>db.insert(row));
}
const rows=await db.list();
if(rows.length!==items.size)throw Error('Unexpected applicant count');
for(const row of rows){
  if(!(row.check ? revisionFile(row.person.id,row.check.meta.partial) : items.get(row.person.id)).bytes.equals(await db.blob(row.blob))) throw Error('Unexpected transcript');
}
console.log('Verified',rows.length,'fictional applicants and their private blobs');
