import OpenAI from 'openai';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {parseEnv} from 'node:util';

const path='.admissions-data/memory.json';
const config=parseEnv(readFileSync('.env.local','utf8'));
const client=new OpenAI({apiKey:config.OFFICE_AI_API_KEY||config.OPENAI_API_KEY,baseURL:'https://api.openai.com/v1',maxRetries:0});
try{
  const name='Shea University · Fall 2027 · Approved review guidance';
  const store=existsSync(path) ? await client.vectorStores.retrieve(JSON.parse(readFileSync(path)).store)
    : await client.vectorStores.create({name});
  if(store.name!==name||store.id===JSON.parse(readFileSync('.admissions-data/policies.json')).store)throw Error();
  if(!existsSync(path))writeFileSync(path,JSON.stringify({store:store.id}),{mode:0o600,flag:'wx'});
  console.log('Verified separate guidance store',store.status,store.file_counts.total,'files');
}catch(e){console.error('Guidance setup failed',e.status,e.code);process.exitCode=1;}
