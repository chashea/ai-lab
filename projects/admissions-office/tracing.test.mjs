import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createTranscriptProvider} from './model.mjs';
import {privateTracing} from './tracing.mjs';

test('only metadata reaches the OpenAI trace endpoint, including on failure',async t=>{
  const exports=[];
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    exports.push({url,auth:opts.headers.Authorization,data:JSON.parse(opts.body).data});
    return new Response(null,{status:204});
  });
  const env={OFFICE_AI_PROVIDER:'openai',OFFICE_AI_API_KEY:'test-project',OFFICE_TRACING:'metadata'};
  const send=async()=>Response.json({id:'resp_private',status:'completed',
    output:[{id:'msg_private',role:'assistant',type:'message',status:'completed',
      content:[{type:'output_text',text:JSON.stringify({intro:'Private response.',nextStep:'update'})}]}]});
  const signal=new AbortController().signal;
  const draft=await createTranscriptProvider(env,send).draft(['Grade for Private Student'],signal);
  assert.equal(draft.intro,'Private response.');
  await assert.rejects(privateTracing(env.OFFICE_AI_API_KEY)('Private name',async()=>{
    throw Error('Private error with transcript');
  }),/Private error/);
  for (const overrides of [{OFFICE_TRACING:'off'},{OPENAI_AGENTS_DISABLE_TRACING:'true'}])
    await createTranscriptProvider({...env,...overrides},send).draft(['Grade'],signal);
  assert.equal(exports.length,2);
  for(const [i,{url,auth,data}] of exports.entries()){
    assert.equal(url,'https://api.openai.com/v1/traces/ingest');
    assert.equal(auth,'Bearer test-project');
    assert.doesNotMatch(JSON.stringify(data),/private|test-project|grade|transcript|response_id/i);
    const [trace,span]=data;
    assert.equal(data.length,2);
    assert.equal(trace.workflow_name,'Shea admissions');
    assert.equal(trace.id,span.trace_id);
    assert.deepEqual(span.span_data,{type:'agent',name:i?'Admissions agent':'Admissions correspondence'});
    assert.ok(span.started_at && span.ended_at);
    if(i) assert.equal(span.error.message,'Agent run failed');
  }
});
