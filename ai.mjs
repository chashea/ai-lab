export class AppError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.status = status;
  }
}

export function createProvider(env = process.env, send = fetch) {
  const provider = env.AI_PROVIDER?.trim() || 'openai';
  if (provider === 'offline') return {};
  if (!['openai', 'ollama', 'chat'].includes(provider)) {
    throw new Error('AI_PROVIDER must be openai, ollama, chat or offline.');
  }
  const openai = provider === 'openai';
  const ollama = provider === 'ollama';
  const key = env.AI_API_KEY?.trim() || (openai && env.OPENAI_API_KEY?.trim());
  if (openai && !key) return {};
  const model = env.AI_MODEL?.trim() || (openai && (env.OPENAI_MODEL || 'gpt-6.3-astra'));
  if (!model) throw new Error('Set AI_MODEL for the selected provider.');
  if (openai && env.AI_BASE_URL) throw new Error('Use AI_PROVIDER=chat for a custom AI_BASE_URL.');
  const url = openai ? 'https://api.openai.com/v1/responses'
    : env.AI_BASE_URL?.trim() || (ollama && 'http://127.0.0.1:11434');
  if (!url) throw new Error('Set AI_BASE_URL for the chat provider.');
  const endpoint = openai ? url : url.replace(/\/+$/, '') + (ollama ? '/api/chat' : '/chat/completions');

  async function post(payload, signal, task = 'chapter') {
    const headers = { 'Content-Type': 'application/json' };
    if (key) headers.Authorization = 'Bearer ' + key;
    const response = await send(endpoint, {
      method: 'POST', headers, redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(180_000)]),
      body: JSON.stringify({ model, ...payload }),
    });
    if (!response.ok) {
      const data = await response.json().catch(() => null);
      if (['moderation_blocked', 'content_policy_violation'].includes(data?.error?.code)) {
        throw new AppError('Please revise your input and try again.', 422);
      }
      if ([401, 403].includes(response.status)) throw new AppError('Check the AI provider credentials and model access.', 503);
      if (response.status === 429) throw new AppError('AI usage limit reached. Try again later.', 429);
      throw new AppError(`The AI provider could not finish this ${task}. Please try again.`);
    }
    return response.json();
  }

  if (openai) {
    return responsesProvider(async (payload, signal, task) => {
      const result = await post({ store: false, ...payload }, signal, task);
      if (result.status !== 'completed' || !Array.isArray(result.output)) {
        throw new AppError('The AI provider returned an incomplete response.');
      }
      return result.output;
    }, env.AI_IMAGE_MODEL || env.OPENAI_IMAGE_MODEL || 'gpt-image-2.5-flare');
  }

  return {
    async generate({ instructions, input, document, schema, name, maxTokens }, signal, task) {
      if (document?.type === 'pdf') throw new AppError('This provider supports TXT transcripts only.', 503);
      const messages = [
        { role: 'system', content: instructions },
        { role: 'user', content: document ? transcriptText(document) + '\n\n' + input : input },
      ];
      const options = ollama
        ? { format: schema, options: { num_predict: maxTokens } }
        : { max_tokens: maxTokens, response_format: schema && {
            type: 'json_schema', json_schema: { name, strict: true, schema },
          } };
      const result = await post({ messages, stream: false, ...options }, signal, task);
      const choice = result.choices?.[0];
      const message = ollama ? result.message : choice?.message;
      if (message?.refusal || choice?.finish_reason === 'content_filter') return null;
      if ((ollama ? !result.done || result.done_reason === 'length' : choice?.finish_reason !== 'stop')
          || typeof message?.content !== 'string' || !message.content.trim()) {
        throw new AppError('The AI provider returned an incomplete response.');
      }
      return message.content;
    },
  };
}

function transcriptText(doc) {
  return 'Transcript data:\n' + Buffer.from(doc.data, 'base64').toString();
}

export function responsesProvider(request, imageModel) {
  return {
    async generate({ instructions, input, document, schema, name, maxTokens }, signal, task) {
      if (document) {
        const attachment = document.type === 'pdf'
          ? { type: 'input_file', filename: 'transcript.pdf', file_data: 'data:application/pdf;base64,' + document.data }
          : { type: 'input_text', text: transcriptText(document) };
        const content = [attachment];
        if (input) content.push({ type: 'input_text', text: input });
        input = [{ role: 'user', content }];
      }
      const output = await request({
        instructions, input, max_output_tokens: maxTokens,
        text: schema && { format: { type: 'json_schema', name, strict: true, schema } },
      }, signal, task);
      const parts = output.filter(item => item.type === 'message').flatMap(item => item.content);
      if (parts.some(part => part.type === 'refusal')) return null;
      return parts.filter(part => part.type === 'output_text').map(part => part.text).join('');
    },
    async illustrate(prompt, reference, signal) {
      const content = [{ type: 'input_text', text: prompt }];
      if (reference) content.push({ type: 'input_image', image_url: 'data:image/jpeg;base64,' + reference, detail: 'auto' });
      const output = await request({
        input: [{ role: 'user', content }],
        tool_choice: { type: 'image_generation' },
        tools: [{ type: 'image_generation', model: imageModel, size: '1536x1024',
          quality: 'medium', output_format: 'jpeg', output_compression: 85 }],
      }, signal);
      return output.find(item => item.type === 'image_generation_call' && item.result)?.result;
    },
  };
}
