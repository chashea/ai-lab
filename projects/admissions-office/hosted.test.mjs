import test from 'node:test';
import assert from 'node:assert/strict';
import {z} from 'zod';
import {hostedRun} from './hosted.mjs';
import {createTranscriptProvider} from './model.mjs';

const agent={instructions:'Draft a message',outputType:z.object({text:z.string()}),
  name:'Admissions correspondence',outputGuardrails:[{execute:async({agentOutput})=>({tripwireTriggered:agentOutput.text==='unsafe'})}]};
const signal=new AbortController().signal;
function mock(output='draft',status='completed') {
  const removed=[],requests=[];
  const sessions={
    create:async request=>{
      requests.push(request);
      return {
        async *withResultCollection(){
          yield {type:'agent.session.created',session:{id:'sess_example'}};
          yield {type:'agent.session.turn.created',turn_id:'turn_example'};
          yield {type:'agent.session.idle'};
        },
        finalResult:async()=>({session_id:'sess_example',turn_id:'turn_example',turn:{status},output_text:JSON.stringify({text:output})}),
      };
    },
    turns:{retrieve:async()=>({status})},
    delete:async id=>removed.push(id),
  };
  return {sessions,requests,removed};
}

test('hosted sessions use the saved agent with no office tools and delete each session',async()=>{
  const {sessions,requests,removed}=mock();
  assert.deepEqual(await hostedRun(sessions,'agent_saved',agent,'fictional',signal),{text:'draft'});
  const [body]=requests;
  assert.equal(body.agent_id,'agent_saved');
  assert.deepEqual(body.agent.tools,[]);
  assert.deepEqual(body.environment,{type:'openai_hosted',network:{access:'disabled'}});
  assert.equal(body.stream,true);
  assert.equal(body.expires_after.minutes,10);
  assert.equal(body.agent.text.format.type,'json_schema');
  assert.deepEqual(removed,['sess_example']);
});

test('hosted PDF stays in an isolated workspace and cleaned up after a guardrail failure',async()=>{
  const {sessions,requests,removed}=mock('unsafe');
  await assert.rejects(hostedRun(sessions,'agent_saved',agent,[{content:[{type:'input_file',file:'data:application/pdf;base64,QUJD'}]}],signal));
  assert.equal(requests[0].environment.files[0].data,'QUJD');
  assert.doesNotMatch(requests[0].input,/QUJD/);
  assert.deepEqual(removed,['sess_example']);
});

test('an idle session with a failed turn cannot provide a draft',async()=>{
  const {sessions,requests,removed}=mock('draft','failed');
  await assert.rejects(hostedRun(sessions,'agent_saved',agent,'test',signal));
  assert.equal(requests.length,1);
  assert.equal(removed.length,1);
});

test('hosted access failures never fall through to Responses or expose service error details',async()=>{
  const requests=[];
  const provider=createTranscriptProvider({OFFICE_AI_PROVIDER:'openai',OFFICE_AI_API_KEY:'test',OFFICE_HOSTED_AGENT_ID:'agent_saved'},
    async url=>{requests.push(url);return Response.json({error:{message:'Private data'}},{status:403});});
  await assert.rejects(provider.draft(['Grade'],signal),/^Error: Hosted admissions task failed$/);
  assert.deepEqual(requests,['https://api.openai.com/v1/agents/sessions']);
});
