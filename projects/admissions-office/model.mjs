// Only transcript extraction is supported. No tools or access to the office inbox.
export function createTranscriptProvider(env = process.env, send = fetch) {
  const kind = env.OFFICE_AI_PROVIDER?.trim() || 'offline';
  if (kind === 'offline') return {};
  if (!['openai', 'ollama', 'chat'].includes(kind)) {
    throw new Error('OFFICE_AI_PROVIDER must be offline, openai, ollama or chat.');
  }
  const openai = kind === 'openai';
  const ollama = kind === 'ollama';
  const key = env.OFFICE_AI_API_KEY?.trim();
  const model = env.OFFICE_AI_MODEL?.trim() || (openai && 'gpt-6.3-astra');
  const base = env.OFFICE_AI_BASE_URL?.trim() || (ollama && 'http://127.0.0.1:11434');
  if (openai && base) throw new Error('Use chat for a custom OFFICE_AI_BASE_URL.');
  if (openai && !key) throw new Error('Set OFFICE_AI_API_KEY for OpenAI.');
  if (!model) throw new Error('Set OFFICE_AI_MODEL for this provider.');
  if (!openai && !base) throw new Error('Set OFFICE_AI_BASE_URL for chat.');
  const endpoint = openai ? 'https://api.openai.com/v1/responses'
    : base.replace(/\/+$/, '') + (ollama ? '/api/chat' : '/chat/completions');

  async function generate({instructions, document, schema, name, maxTokens}, signal) {
    const pdf = document.type === 'pdf';
    if (pdf && !openai) return null;
    const text = pdf ? null : 'Transcript data:\n' + Buffer.from(document.data,'base64').toString();
    const format = {name, schema, strict:true};
    const payload = {model};
    if (openai) {
      const part = pdf
        ? {type:'input_file',filename:'transcript.pdf',file_data:'data:application/pdf;base64,' + document.data}
        : {type:'input_text',text};
      Object.assign(payload, {
        instructions, input:[{role:'user',content:[part]}], store:false,
        max_output_tokens:maxTokens, text:{format:{type:'json_schema',...format}},
      });
    } else {
      payload.stream = false;
      payload.messages = [{role:'system',content:instructions},{role:'user',content:text}];
      if (ollama) {
        payload.format = schema;
        payload.options = {num_predict:maxTokens};
      } else {
        payload.max_tokens = maxTokens;
        payload.response_format = {type:'json_schema',json_schema:format};
      }
    }
    const headers = {'Content-Type':'application/json'};
    if (key) headers.Authorization = 'Bearer ' + key;
    const response = await send(endpoint,{
      method:'POST', headers, redirect:'error', body:JSON.stringify(payload),
      signal:AbortSignal.any([signal,AbortSignal.timeout(180000)]),
    });
    if (!response.ok) return null;
    const result = await response.json();
    if (openai) {
      if (result.status !== 'completed' || !Array.isArray(result.output)) return null;
      const parts = result.output.filter(item => item.type === 'message').flatMap(item => item.content);
      if (parts.some(part => part.type === 'refusal')) return null;
      return parts.filter(part => part.type === 'output_text').map(part => part.text).join('');
    }
    const choice = result.choices?.[0];
    const message = ollama ? result.message : choice?.message;
    const complete = ollama ? result.done && result.done_reason !== 'length' : choice?.finish_reason === 'stop';
    return complete && !message?.refusal && typeof message?.content === 'string' ? message.content : null;
  }
  return {generate};
}

// The combined launcher retains the repository's original provider settings
// unless the operator has explicitly configured an office provider.
export function combinedProvider(env = process.env) {
  if (env.OFFICE_AI_PROVIDER) return createTranscriptProvider(env);
  const kind = env.AI_PROVIDER?.trim() || 'openai';
  const key = env.AI_API_KEY?.trim() || (kind === 'openai' ? env.OPENAI_API_KEY : undefined);
  if (kind === 'openai' && !key?.trim()) return {};
  return createTranscriptProvider({
    OFFICE_AI_PROVIDER:kind,
    OFFICE_AI_MODEL:env.AI_MODEL?.trim() || (kind === 'openai' ? env.OPENAI_MODEL : undefined),
    OFFICE_AI_API_KEY:key,
    OFFICE_AI_BASE_URL:env.AI_BASE_URL,
  });
}
