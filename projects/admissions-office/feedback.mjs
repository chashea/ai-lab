import {cards,findCard} from './guidance.mjs';
const outcomes=['Admit','Waitlist','Deny'];
const conflict=[409,{error:'This review changed. Refresh before continuing.'}];
const invalid=[400,{error:'Check the feedback and try again.'}];

export function captureReview(row,report,provider,start){
  if(!provider.guidance)return;
  delete row.latestAI;
  if(report.mode!=='AI')return;
  const memory=provider.guidance.report();
  row.latestAI={reviewId:crypto.randomUUID(),at:new Date().toISOString(),ms:Date.now()-start,
    outcome:report.admissions?.outcome||null,route:report.suggestion,model:provider.model,
    memory,preDecision:!row.state.decision};
}

export function performance(rows,entries){
  const samples=rows.filter(r=>r.latestAI);
  const pairs=rows.filter(r=>r.decisionAI?.preDecision && outcomes.includes(r.decisionAI.outcome)&&outcomes.includes(r.state.decision?.outcome));
  const matched=pairs.filter(r=>r.decisionAI.outcome===r.state.decision.outcome).length;
  const rated=entries.filter(e=>e.extraction!=='unchecked');
  const stats={reviews:samples.length,decisions:pairs.length,matched,overrides:pairs.length-matched,
    extractionChecks:rated.length,accurate:rated.filter(e=>e.extraction==='correct').length,
    averageMs:samples.length?Math.round(samples.reduce((n,r)=>n+r.latestAI.ms,0)/samples.length):null,
    pending:entries.filter(e=>e.status==='pending').length,
    corrections:entries.filter(e=>e.rating==='correction').length};
  const feedback=entries.map(({file,actor,approveBy,dismissBy,retireBy,...entry})=>{
    const row=rows.find(r=>r.person.id===entry.application);
    return {...entry,decision:row?.state.decision?.outcome,compared:row?.decisionAI?.reviewId===entry.reviewId,second:row?.state.secondReview?.feedback};
  }).sort((a,b)=>b.at.localeCompare(a.at));
  return {stats,feedback,cards};
}

export async function feedbackAction(body,db,ledger,index,actor){
  try{
    if(body.action==='performance'){
      const [rows,entries]=await Promise.all([db.list(),ledger.list()]);
      return [200,performance(rows,entries)];
    }
    if(body.action==='feedback'){
      const {rating,extraction,note,topic,id,reviewId}=body;
      if(typeof id!=='string'||!/^[a-z0-9-]{1,80}$/.test(id)||!['agree','correction','uncertain'].includes(rating)||
        !['correct','incorrect','unchecked'].includes(extraction)||typeof note!=='string'||note.length>600||
        (topic!==''&&!findCard(topic))||(rating==='correction'&&!note.trim()&&!topic))return invalid;
      const {row}=await db.get(id);
      const sample=row.latestAI;
      if(!sample||sample.reviewId!==reviewId)return conflict;
      const entry={reviewId,application:id,at:new Date().toISOString(),actor,sample,rating,extraction,
        note:note.trim(),topic,version:findCard(topic)?.version,status:topic?'pending':'logged'};
      await ledger.insert(entry);
      return [200,{status:entry.status}];
    }
    if(body.action!=='moderate'||!['approve','dismiss','retire'].includes(body.operation)||
       typeof body.reviewId!=='string'||!/^[a-f0-9-]{36}$/.test(body.reviewId)||body.confirmed!==true)return invalid;
    const {row,etag}=await ledger.get(body.reviewId);
    const op=body.operation,card=findCard(row.topic);
    if(row.status!==(op==='retire'?'approved':'pending'))return conflict;
    if(op==='approve'&&(!card||card.version!==row.version||body.topic!==row.topic||body.version!==row.version))return conflict;
    const next={...row,status:{approve:'approved',dismiss:'dismissed',retire:'retired'}[op],
      [op+'By']:actor,[op+'At']:new Date().toISOString()};
    if(op==='approve')next.file=await index.index(card);
    try{await ledger.put(next,etag);}
    catch(error){
      if(op==='approve'&&error.status===412)await index.remove(next.file).catch(()=>{});
      throw error;
    }
    if(op==='retire')await index.remove(row.file).catch(()=>console.warn('Retired guidance cleanup pending'));
    return [200,{status:next.status}];
  }catch(e){
    if([404,409,412].includes(e.status))return conflict;
    throw e;
  }
}
