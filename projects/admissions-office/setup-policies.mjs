import OpenAI,{toFile} from 'openai';
import {readFileSync,mkdirSync,writeFileSync,existsSync} from 'node:fs';
import {parseEnv} from 'node:util';
import {createHash} from 'node:crypto';
import {policies,searchPolicies} from './policies.mjs';

const env = parseEnv(readFileSync(new URL('./.env.local',import.meta.url),'utf8'));
const apiKey = env.OFFICE_AI_API_KEY?.trim() || env.OPENAI_API_KEY?.trim();
if (!apiKey) throw Error('Configure the standalone office key first.');
const client = new OpenAI({apiKey,baseURL:'https://api.openai.com/v1',maxRetries:0,timeout:30000});
const dir = new URL('./.admissions-data/',import.meta.url);
const path = new URL('policies.json',dir);
mkdirSync(dir,{recursive:true,mode:0o700});
const fingerprint = entries => createHash('sha256').update(JSON.stringify(entries)).digest('hex');
const digest = fingerprint(policies);
const save = state => writeFileSync(path,JSON.stringify(state,null,2),{mode:0o600});
async function setup() {
  let state = existsSync(path) && JSON.parse(readFileSync(path));
  // Extend the same store for additive revisions. Replacing existing policy text needs a clean index.
  if (state && state.digest !== digest && state.digest === fingerprint(policies.filter(p=>state.files[p.id]))) {
    state = {...state,digest,ready:false};
    save(state);
  }
  if (!state || state.digest !== digest) {
    const store = await client.vectorStores.create({name:'Shea University · Fall 2027 · Fictional admissions policies'});
    state = {store:store.id,digest,files:{},ready:false};
    save(state);
  }
  console.log('Policy store',state.store);
  await Promise.all(policies.map(async p=>{
    if (!state.files[p.id]) {
      const file = await client.files.create({file:await toFile(Buffer.from(p.text),p.filename),purpose:'assistants'});
      state.files[p.id] = file.id;
      save(state);
    }
    const file_id = state.files[p.id];
    const params = {vector_store_id:state.store};
    let file = await client.vectorStores.files.retrieve(file_id,params).catch(error=>{
      if (error.status !== 404) throw error;
    });
    if (!file) file = await client.vectorStores.files.create(state.store,{file_id});
    for (let i=0;i<30 && file.status==='in_progress';i++) {
      await new Promise(resolve=>setTimeout(resolve,1000));
      file = await client.vectorStores.files.retrieve(file_id,params);
    }
    console.log(p.id,file.status);
    if (file.status !== 'completed') throw Error('Indexing incomplete');
  }));
  const found = await searchPolicies(client,state.store,new AbortController().signal);
  console.log('Verified passages',found.map(p=>p.id));
  if (found.length !== policies.length) throw Error('Search incomplete');
  save({...state,ready:true});
}
setup().catch(error=>{
  console.error('Policy setup failed',error.status,error.code,error.name,error.request_id,error.cause?.code);
  process.exitCode=1;
});
