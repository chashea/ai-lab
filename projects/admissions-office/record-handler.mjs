import {createHash} from 'node:crypto';
import {vault} from './transcripts.mjs';
import {corrected} from './public/corrected.js';
import {draftFor} from './public/followup.js';
import {gapLabels} from './public/dashboard.js';

const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
export function revisionFile(id,partial){
  if (!corrected[id] || (partial && id!=='sample-2')) throw Error('No simulated transcript');
  const bytes=Buffer.from((partial ? corrected.partial : corrected[id]).text);
  return {name:id+'-'+digest(bytes)+'.txt',bytes};
}

export function fixtures(){
  // A fresh in-memory seed is the only source of eligible fictional records.
  const seed=vault(':memory:');
  try {
    return new Map(seed.list(false).map(({id,name,school,intendedMajor,sat,act,type,receivedAt,demoItems})=>{
      const {data,...document}=seed.load(id,false);
      const bytes=Buffer.from(data,'base64');
      const history=seed.history(id);
      const row={person:{id,name,school,intendedMajor,sat,act,type,receivedAt},state:seed.workflow(id,false),
        history,document,gaps:gapLabels(demoItems),blob:id+'-'+digest(bytes)+'.txt'};
      if (demoItems.length && !history.length && !row.state.decision)
        row.draft={...draftFor(demoItems,row.person),mode:'Fictional example',historyCount:0};
      return [id,{row,bytes}];
    }));
  } finally {seed.close();}
}

import {handleRecords,fingerprint} from './records.mjs';
export {directory} from './records.mjs';

export function catalog(examples=fixtures()){
  return new Map([...examples].map(([id,{row,bytes}])=>[id,{
    identity:fingerprint(row), original:digest(bytes),
    full:corrected[id] && revisionFile(id,false).name,
    partial:id==='sample-2' ? revisionFile(id,true).name : undefined
  }]));
}

export function recordHandler(db,makeHandler,provider,examples,localSite=false){
  return handleRecords(db,makeHandler,provider,catalog(examples),localSite);
}
