import assert from 'node:assert/strict';
import test from 'node:test';
import { createProvider } from './ai.mjs';

const signal = new AbortController().signal;
const prompt = { instructions: 'Summarize', input: 'Example', maxTokens: 100,
  name: 'summary', schema: { type: 'object' } };

test('offline disables generation even with credentials and incomplete configurations fail early', () => {
  assert.deepEqual(createProvider({ AI_PROVIDER: 'offline', OPENAI_API_KEY: 'unused' }), {});
  assert.deepEqual(createProvider({}), {});
  assert.throws(() => createProvider({ AI_PROVIDER: 'chat', AI_MODEL: 'model' }), /AI_BASE_URL/);
  assert.throws(() => createProvider({ AI_PROVIDER: 'ollama' }), /AI_MODEL/);
  assert.throws(() => createProvider({ AI_PROVIDER: 'unknown' }), /AI_PROVIDER/);
});

test('legacy credentials keep Responses, model overrides and storage settings', async () => {
  const provider = createProvider({ OPENAI_API_KEY: 'test', OPENAI_MODEL: 'legacy' }, async (url, options) => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    assert.equal(options.headers.Authorization, 'Bearer test');
    const body = JSON.parse(options.body);
    assert.equal(body.model, 'legacy');
    assert.equal(body.store, false);
    assert.equal(body.text.format.strict, true);
    return Response.json({ status: 'completed', output: [{ type: 'message', content: [{type:'output_text',text:'{}'}] }] });
  });
  assert.equal(await provider.generate(prompt, signal), '{}');
});

test('Ollama receives the schema and TXT data without legacy credentials and never receives PDFs', async () => {
  let calls = 0;
  const provider = createProvider({ AI_PROVIDER:'ollama', AI_MODEL:'local', OPENAI_API_KEY:'unused' }, async (url, options) => {
    calls++;
    assert.equal(url, 'http://127.0.0.1:11434/api/chat');
    assert.equal(options.headers.Authorization, undefined);
    const body = JSON.parse(options.body);
    assert.deepEqual(body.format, prompt.schema);
    assert.match(body.messages[1].content, /Biology.*Example/s);
    return Response.json({done:true, message:{content:'{}'}});
  });
  const document = { type:'txt', data:Buffer.from('Biology').toString('base64') };
  assert.equal(await provider.generate({...prompt, document}, signal), '{}');
  await assert.rejects(provider.generate({...prompt, document:{type:'pdf'}}, signal), /TXT/);
  assert.equal(calls, 1);
});

test('chat uses its own endpoint and credentials and rejects truncated responses', async () => {
  let finish = 'stop';
  const provider = createProvider({ AI_PROVIDER:'chat', AI_MODEL:'custom', AI_BASE_URL:'https://example.org/v1/',
    AI_API_KEY:'custom-key', OPENAI_API_KEY:'unused' }, async (url, options) => {
    assert.equal(url, 'https://example.org/v1/chat/completions');
    assert.equal(options.headers.Authorization, 'Bearer custom-key');
    const body = JSON.parse(options.body);
    assert.deepEqual(body.response_format.json_schema, {name:prompt.name, strict:true, schema:prompt.schema});
    return Response.json({choices:[{finish_reason:finish, message:{content:'{}'}}]});
  });
  assert.equal(await provider.generate(prompt, signal), '{}');
  finish = 'length';
  await assert.rejects(provider.generate(prompt, signal), /incomplete/);
});
