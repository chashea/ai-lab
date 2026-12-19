import assert from 'node:assert/strict';
import test from 'node:test';
import {combinedProvider, createTranscriptProvider} from './model.mjs';

const signal = new AbortController().signal;
const prompt = {
  instructions:'Extract coursework', name:'course_records', schema:{type:'object'}, maxTokens:7000,
  document:{type:'txt', data:Buffer.from('Chemistry | A | 3 credits').toString('base64')},
};

test('standalone ignores global settings and combined mode honors the office override', () => {
  const global = {AI_PROVIDER:'openai',OPENAI_API_KEY:'coach-only'};
  assert.deepEqual(createTranscriptProvider(global),{});
  assert.equal(createTranscriptProvider({OFFICE_AI_PROVIDER:'openai',OFFICE_AI_API_KEY:'test'}).model,'gpt-5.4-mini');
  assert.equal(typeof combinedProvider(global).generate,'function');
  assert.deepEqual(combinedProvider({...global,OFFICE_AI_PROVIDER:'offline'}),{});
  assert.throws(() => createTranscriptProvider({...global,OFFICE_AI_PROVIDER:'openai'}),/OFFICE_AI_API_KEY/);
});

test('office Responses sends structured TXT and PDF inputs with its own credentials',async () => {
  const requests = [];
  const provider = createTranscriptProvider({
    OFFICE_AI_PROVIDER:'openai',OFFICE_AI_API_KEY:'office-test',OFFICE_AI_MODEL:'test-model',
    AI_API_KEY:'other',AI_BASE_URL:'https://example.org',
  },async (url,options) => {
    assert.equal(url,'https://api.openai.com/v1/responses');
    assert.equal(new Headers(options.headers).get('authorization'),'Bearer office-test');
    requests.push(JSON.parse(options.body));
    return Response.json({status:'completed',id:'resp_test',output:[{id:'msg_test',role:'assistant',type:'message',status:'completed',content:[{type:'output_text',text:'{}'}]}]});
  });
  assert.equal(await provider.generate(prompt,signal),'{}');
  await provider.generate({...prompt,document:{type:'pdf',data:'JVBERi0='}},signal);
  assert.equal(requests[0].store,false);
  assert.equal(requests[0].model,'test-model');
  assert.equal(requests[0].text.format.strict,true);
  assert.match(requests[0].input[0].content[0].text,/Chemistry/);
  assert.equal(requests[1].input[0].content[0].file_data,'data:application/pdf;base64,JVBERi0=');
});

for (const kind of ['ollama','chat']) {
  test(kind+' sends only TXT, ignores global credentials and rejects truncated output', async () => {
    let calls = 0;
    const provider = createTranscriptProvider({
      OFFICE_AI_PROVIDER:kind,OFFICE_AI_MODEL:'local',OFFICE_AI_BASE_URL:'http://localhost:8080/',AI_API_KEY:'unused',
    },async (url,options) => {
      calls++;
      assert.equal(url,'http://localhost:8080/'+(kind === 'ollama' ? 'api/chat' : 'chat/completions'));
      assert.equal(options.headers.Authorization,undefined);
      const data = JSON.parse(options.body);
      assert.match(data.messages[1].content,/Chemistry/);
      const message = {content:'{}'};
      return Response.json(kind === 'ollama' ? {done:true,done_reason:calls===1?'stop':'length',message}
        : {choices:[{finish_reason:calls===1?'stop':'length',message}]});
    });
    assert.equal(await provider.generate(prompt,signal),'{}');
    assert.equal(await provider.generate(prompt,signal),null);
    assert.equal(await provider.generate({...prompt,document:{type:'pdf'}},signal),null);
    assert.equal(calls,2);
  });
}
