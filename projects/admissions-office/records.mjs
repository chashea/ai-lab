import {captureReview} from './feedback.mjs';
import {review,compareSubmission} from './office.mjs';
import {gzipSync,gunzipSync} from 'node:zlib';
import {gapLabels} from './public/dashboard.js';
import {returnItems,returnDraft,missingItems} from './public/followup.js';
import {createHash} from 'node:crypto';

const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
export function fingerprint({document,person}){
  return digest(JSON.stringify([document,{...person,receivedAt:null}]));
}
function assessment(report) {
  return {suggestion:report.suggestion,admissions:report.admissions ? {outcome:report.admissions.outcome} : null};
}

export function directory({person,homeArea,state,history,gaps,draft,check}) {
  const latest=history[0];
  return {...person,...state,homeArea,decision:state.decision ? {outcome:state.decision.outcome} : null,
    portal:latest ? {kind:latest.kind,status:latest.status,postedAt:latest.postedAt,outcome:latest.outcome} : null,
    gaps,approval:Boolean(!state.decision && draft?.historyCount===history.length),recheck:check?.meta ?? null};
}

// One applicant per entity. Commit all mutations using the original ETag after validation.
export function handleRecords(db,makeHandler,provider,examples,localSite=false){
  return async(body,...args)=>{
    if(body?.action==='list'){
      const records=(await db.list()).map(directory).sort((a,b)=>a.name.localeCompare(b.name));
      return [200,{staff:true,azure:!localSite,localSite,records}];
    }
    const id=body?.id;
    if(!examples.has(id))return [404,{error:'Unknown fictional record.'}];
    try{
      const {row,etag}=await db.get(id);
      if(body.action==='decision' && provider.guidance && body.reviewId!==row.latestAI?.reviewId)
        return [409,{error:'The AI review has changed. Reopen this transcript before recording the decision.'}];
      const started=Date.now();
      const original=examples.get(id);
      const before=JSON.stringify(row);
      let document;
      if(['review','original','simulateReturn'].includes(body.action)){
        const bytes=await db.blob(row.blob);
        const expected=row.check ? (row.check.meta.partial ? original.partial : original.full) : null;
        if ((row.check ? !expected || row.blob!==expected || expected!==id+'-'+digest(bytes)+'.txt' :
            original.original!==digest(bytes)) || fingerprint(row)!==original.identity) throw Error('Fixture mismatch');
        document={...row.document,data:bytes.toString('base64')};
      }
      if(body.action==='simulateReturn'){
        const {partial}=body;
        if (typeof partial!=='boolean' || row.state.decision || body.revision!==row.state.revision ||
            !original.full || (partial && id!=='sample-2') || row.history[0]?.kind!=='followup' ||
            (row.check && (!row.check.meta.partial || partial)))
          return [409,{error:'No matching document request. Refresh the application.'}];
        const received=new Date().toISOString();
        const name=partial ? original.partial : original.full;
        const updated=await db.blob(name);
        if(name!==id+'-'+digest(updated)+'.txt')throw Error('Unrecognized document');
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
        row.blob=name;
        row.previous=assessment(report);
        captureReview(row,report,provider,started);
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
        rememberReview:(_id,report)=>{captureReview(row,report,provider,started);row.previous=assessment(report);row.gaps=gapLabels(missingItems(report));},
        setWorkflow:(_id,state)=>{
          if(state.decision&&!row.state.decision&&row.latestAI?.preDecision)row.decisionAI=row.latestAI;
          row.state=state;
          return true;
        },
        publish:(_id,revision,event)=>{
          if(row.state.revision!==revision || row.history.some(item=>item.kind==='decision'))return false;
          row.history.unshift({...event,postedAt:new Date().toISOString()});
          row.state.revision++;
          delete row.draft;
          return true;
        },
      };
      const result=await makeHandler(files)(body,...args);
      if(result[0]===200 && body.action==='review' && row.latestAI)result[1].measurement=row.latestAI;
      if(result[0]===200 && JSON.stringify(row)!==before)await db.put(row,etag);
      return result;
    } catch(error) {
      if(error.status===412)return [409,{error:'Application changed. Refresh before continuing.'}];
      throw error;
    }
  };
}
