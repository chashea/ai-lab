import {createHash} from 'node:crypto';
import {vault} from '../transcripts.mjs';
import {corrected} from '../public/corrected.js';
import {review,compareSubmission} from '../office.mjs';
import {gzipSync,gunzipSync} from 'node:zlib';
import {draftFor,missingItems,returnItems,returnDraft} from '../public/followup.js';
import {gapLabels} from '../public/dashboard.js';

export function managedToken(env) {
  let current;
  return async ()=>{
    if (!current || current.expires_on*1000<Date.now()+120000) {
      const url=new URL(env.IDENTITY_ENDPOINT);
      url.search=new URLSearchParams({'api-version':'2019-08-01',resource:'https://storage.azure.com/',client_id:env.AZURE_CLIENT_ID});
      const response=await fetch(url,{headers:{'X-IDENTITY-HEADER':env.IDENTITY_HEADER},redirect:'error'});
      if (!response.ok) throw Error('Managed identity unavailable');
      current=await response.json();
    }
    return current.access_token;
  };
}

export function storage(account,token) {
  async function request(service,path,options={}) {
    const response=await fetch('https://'+account+'.'+service+'.core.windows.net/'+path,{
      ...options,redirect:'error',signal:AbortSignal.timeout(20000),
      headers:{Authorization:'Bearer '+await token(),'x-ms-version':'2023-11-03','x-ms-date':new Date().toUTCString(),
        Accept:'application/json;odata=nometadata',...options.headers}});
    if (!response.ok) throw Object.assign(Error('Storage request failed'),{status:response.status,code:response.headers.get('x-ms-error-code')});
    return response;
  }
  const path=id=>{
    if (!/^[a-z0-9-]{1,80}$/.test(id)) throw Error('Invalid fixture');
    return "applications(PartitionKey='fall27',RowKey='"+id+"')";
  };
  const encode=row=>JSON.stringify({PartitionKey:'fall27',RowKey:row.person.id,Record:JSON.stringify(row)});
  return {
    async list(){
      let query="applications?$filter=PartitionKey%20eq%20'fall27'";
      const rows=[];
      do {
        const res=await request('table',query);
        rows.push(...(await res.json()).value.map(item=>JSON.parse(item.Record)));
        const next=res.headers.get('x-ms-continuation-nextpartitionkey');
        if(!next)break;
        query="applications?$filter=PartitionKey%20eq%20'fall27'&NextPartitionKey="+encodeURIComponent(next)+'&NextRowKey='+encodeURIComponent(res.headers.get('x-ms-continuation-nextrowkey')||'');
      } while(true);
      return rows;
    },
    async get(id){
      const res=await request('table',path(id));
      return {row:JSON.parse((await res.json()).Record),etag:res.headers.get('etag')};
    },
    async put(row,etag){
      if(!etag)throw Error('Missing concurrency token');
      await request('table',path(row.person.id),{method:'PUT',body:encode(row),headers:{'Content-Type':'application/json','If-Match':etag}});
    },
    async insert(row){
      await request('table','applications',{method:'POST',body:encode(row),headers:{'Content-Type':'application/json'}});
    },
    async blob(name,body){
      const options=body ? {method:'PUT',headers:{'x-ms-blob-type':'BlockBlob','If-None-Match':'*','Content-Type':'text/plain'},body} : {};
      const res=await request('blob','transcripts/'+encodeURIComponent(name),options);
      if(!body)return Buffer.from(await res.arrayBuffer());
    }
  };
}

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

function assessment(report) {
  return {suggestion:report.suggestion,admissions:report.admissions ? {outcome:report.admissions.outcome} : null};
}

export function directory({person,state,history,gaps,draft,check}) {
  const latest=history[0];
  return {...person,...state,decision:state.decision ? {outcome:state.decision.outcome} : null,
    portal:latest ? {kind:latest.kind,status:latest.status,postedAt:latest.postedAt,outcome:latest.outcome} : null,
    gaps,approval:Boolean(!state.decision && draft?.historyCount===history.length),recheck:check?.meta ?? null};
}

// One applicant per entity. Commit all mutations using the original ETag after validation.
export function azureHandler(db,makeHandler,provider,examples=fixtures()){
  return async(body,...args)=>{
    if(body?.action==='list'){
      const records=(await db.list()).map(directory).sort((a,b)=>a.name.localeCompare(b.name));
      return [200,{staff:true,azure:true,records}];
    }
    const id=body?.id;
    if(!examples.has(id))return [404,{error:'Unknown fictional record.'}];
    try{
      const {row,etag}=await db.get(id);
      const original=examples.get(id);
      const before=JSON.stringify(row);
      let document;
      if(['review','original','simulateReturn'].includes(body.action)){
        const bytes=await db.blob(row.blob);
        const expected=row.check ? revisionFile(id,row.check.meta.partial).bytes : original.bytes;
        if (!expected.equals(bytes) || JSON.stringify(row.document)!==JSON.stringify(original.row.document) ||
            Object.keys(original.row.person).some(k=>k!=='receivedAt' && row.person[k]!==original.row.person[k])) throw Error('Fixture mismatch');
        document={...row.document,data:bytes.toString('base64')};
      }
      if(body.action==='simulateReturn'){
        const {partial}=body;
        if (typeof partial!=='boolean' || row.state.decision || body.revision!==row.state.revision ||
            !corrected[id] || (partial && id!=='sample-2') || row.history[0]?.kind!=='followup' ||
            (row.check && (!row.check.meta.partial || partial)))
          return [409,{error:'No matching document request. Refresh the application.'}];
        const received=new Date().toISOString();
        const file=revisionFile(id,partial);
        const updated=await db.blob(file.name);
        if(!updated.equals(file.bytes))throw Error('Unrecognized document');
        const doc={...document,data:updated.toString('base64')};
        const signal=AbortSignal.timeout(165000);
        let report;
        try {
          report=await review(doc,provider.generate,signal,provider.search,provider.checkActivities,provider.advise);
        } catch {report=await review(doc,null,new AbortController().signal);}
        if(report.mode==='AI')Object.assign(report,{model:provider.model,engine:provider.engine});
        if(report.suggestion==='ready' && ((report.essay && !report.essay.findings) ||
          report.teacherLetters.some(entry=>!entry.quote))){
          report.suggestion='manual';
          report.officerSummary='Review supplementary documents manually. Some excerpts could not be verified.';
        }
        report.comparison=await compareSubmission({previousReview:()=>({doc:document,
          snapshot:row.previous || {suggestion:undefined,admissions:null}})},null,report);
        const items=returnItems(report);
        let wording;
        if(items.length && provider.draft && !signal.aborted){
          try {wording=await provider.draft(items,signal,true);} catch { /* validated template fallback */ }
        }
        row.draft=returnDraft(items,row.person,row.history.length,wording,provider.engine);
        row.gaps=gapLabels(items);
        row.state.status='Unreviewed';
        row.state.revision++;
        row.blob=file.name;
        row.previous=assessment(report);
        const meta={seq:row.state.revision,partial,received,completed:new Date().toISOString(),
          documents:partial?'Updated grade':'Corrected transcript',route:report.suggestion,acknowledged:false};
        row.check={meta,result:gzipSync(JSON.stringify(report)).toString('base64')};
        await db.put(row,etag);
        return [200,directory(row)];
      }
      const files={
        applicant:()=>({name:row.person.name}),recheck:()=>row.check && {...row.check.meta,
          report:JSON.parse(gunzipSync(Buffer.from(row.check.result,'base64')).toString())},
        acknowledge:()=>{row.check.meta.acknowledged=true;},
        load:()=>document,workflow:()=>row.state,history:()=>row.history,
        savedDraft:()=>row.draft,saveDraft:(_id,_seq,_posts,draft)=>{row.draft=draft;},
        rememberReview:(_id,report)=>{row.previous=assessment(report);row.gaps=gapLabels(missingItems(report));},
        setWorkflow:(_id,state)=>{row.state=state;return true;},
        publish:(_id,revision,event)=>{
          if(row.state.revision!==revision || row.history.some(item=>item.kind==='decision'))return false;
          row.history.unshift({...event,postedAt:new Date().toISOString()});
          row.state.revision++;
          delete row.draft;
          return true;
        },
      };
      const result=await makeHandler(files)(body,...args);
      if(result[0]===200 && JSON.stringify(row)!==before)await db.put(row,etag);
      return result;
    } catch(error) {
      if(error.status===412)return [409,{error:'Application changed. Refresh before continuing.'}];
      throw error;
    }
  };
}
