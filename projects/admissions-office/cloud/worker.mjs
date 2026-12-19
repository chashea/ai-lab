import {demoPerformance} from '../fixtures/performance.mjs';
import {feedbackAction} from '../feedback.mjs';
import {cards,guidanceIndex,guidanceContext} from '../guidance.mjs';
import OpenAI from 'openai';
import {assets,catalog} from 'office:assets';
import {storage} from '../azure/rest.mjs';
import {handleRecords} from '../records.mjs';
import {office} from '../office.mjs';
import {createOfficeAgents} from '../agents.mjs';

const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',
  'Content-Security-Policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; object-src 'none'; frame-src blob:; base-uri 'none'; form-action 'none'"};
const json=(data,status=200)=>Response.json(data,{headers,status});
const denied=()=>json({error:'Private office sign-in required.'},403);
async function token(env){
  const response=await fetch('https://login.microsoftonline.com/'+env.AZURE_TENANT_ID+'/oauth2/v2.0/token',{
    method:'POST',redirect:'manual',signal:AbortSignal.timeout(12000),
    body:new URLSearchParams({grant_type:'client_credentials',client_id:env.AZURE_CLIENT_ID,
      client_secret:env.AZURE_CLIENT_SECRET,scope:'https://storage.azure.com/.default'})
  });
  if(!response.ok)throw Error('Entra authentication unavailable');
  return (await response.json()).access_token;
}
export default {
  async fetch(request,env,ctx){
    const {pathname,origin}=new URL(request.url);
    if(request.method==='GET'){
      const asset=assets[pathname==='/'?'/index.html':pathname];
      if(!Array.isArray(asset))return new Response('Not found',{status:404});
      return new Response(Buffer.from(asset[1],'base64'),{headers:{...headers,'Content-Type':asset[0]}});
    }
    // Sites dispatch restricts the entire deployment to its owner. Service access
    // has no visitor identity and is limited to a read-only integration check.
    const probe=pathname==='/api/check';
    if(request.method!=='POST'||(!probe && pathname!=='/api/office')||
       request.headers.get('Origin')!==origin || request.headers.get('X-Shea-Office')!=='1' ||
       request.headers.get('Content-Type')!=='application/json' ||
       (!probe && !request.headers.get('oai-authenticated-user-id')))return denied();
    if(Number(request.headers.get('Content-Length'))>65536)return json({error:'Request too large.'},413);
    const body=await request.json().catch(()=>null);
    if(!body||typeof body.action!=='string')return json({error:'Invalid action.'},400);
    if(!probe && body.action==='performanceDemo')return json(demoPerformance());
    let stage="identity";
    try{
      const access=await token(env);
      const db=storage(env.SHEA_STORAGE,()=>access);
      if(!env.OPENAI_API_KEY||!env.OFFICE_HOSTED_AGENT_ID||!env.OFFICE_POLICY_STORE_ID)throw Error('Configuration');
      stage='guidance';
      const ledger=storage(env.SHEA_STORAGE,()=>access,true);
      const client=new OpenAI({apiKey:env.OPENAI_API_KEY,baseURL:'https://api.openai.com/v1',maxRetries:0,timeout:20000,
        fetch:(url,options)=>fetch(url,{...options,redirect:'manual'})});
      const index=guidanceIndex(client,env.OFFICE_GUIDANCE_STORE_ID);
      if(!probe && ['performance','feedback','moderate'].includes(body.action)){
        const [status,data]=await feedbackAction(body,db,ledger,index,request.headers.get('oai-authenticated-user-id'));
        return json(data,status);
      }
      const guidance=guidanceContext(index,ledger);
      stage='provider';
      const p=createOfficeAgents({guidance,key:env.OPENAI_API_KEY,model:env.OFFICE_AI_MODEL,send:(url,options)=>fetch(url,{...options,redirect:'manual'}),
        store:env.OFFICE_POLICY_STORE_ID,tracing:true,hostedId:env.OFFICE_HOSTED_AGENT_ID,waitUntil:task=>ctx.waitUntil(task)});
      const key=crypto.randomUUID();
      const readOnly={list:db.list,get:db.get,blob:db.blob,put:async()=>{}};
      const handle=handleRecords(probe ? readOnly : db,files=>office(files,key,p.draft,p.search,p.draftDecision,p.checkActivities,p.advise,p.engine),p,catalog);
      const invoke=input=>handle(input,{'x-office-key':key},p.generate,AbortSignal.timeout(165000));
      if(probe){
        stage='list';
        const [,queue]=await invoke({action:'list'});
        stage='row';
        const {row}=await db.get('sample-2');
        stage='blob';
        const file=await db.blob(row.blob);
        stage='policy';
        const checks={records:queue.records.length,located:queue.records.filter(r=>r.homeArea?.city&&r.homeArea.state).length,blob:file.length>0,policies:(await p.search(AbortSignal.timeout(12000))).length};
        if(body.action==='verifyMemory'){
          const store=await client.vectorStores.retrieve(env.OFFICE_GUIDANCE_STORE_ID);
          checks.memory=store.status;
          checks.feedback=(await ledger.list()).length;
        }
        if(body.action==='verifyReview'){
          stage='review';
          const [status,report]=await invoke({action:'review',id:'sample-2'});
          checks.review={measured:!!report.measurement,status,mode:report.mode,courses:report.rows?.length,policy:report.policyStatus,grade:report.checks?.includes('Public Speaking — check grade')};
        }
        if(body.action==='verifyAgent'){
          stage='draft';
          const result=await p.draftDecision('Admit',AbortSignal.timeout(90000));
          checks.draft=!!result?.closing;
        }
        return json(checks);
      }
      stage='office';
      const [status,data]=await invoke(body);
      if(body.action==='list' && status===200)console.log('Private queue served',data.records.length);
      if(body.action==='review'&&data.measurement)data.guidanceOptions=cards;
      if(body.action==='review'&&data.mode==='AI')Object.assign(data,{model:p.model,engine:p.engine});
      return json(data,status);
    }catch(e){
      console.warn('Office dependency unavailable',stage,Number(e.status)||0);
      return json({error:'Office service unavailable. Refresh the queue and try again.'},503);
    }
  }
};
