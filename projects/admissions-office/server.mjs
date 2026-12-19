import { parseEnv } from 'node:util';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createTranscriptProvider } from './model.mjs';
import { office } from './office.mjs';
import { vault } from './transcripts.mjs';

const storage = fileURLToPath(new URL('./.admissions-data/',import.meta.url));
const staticFiles = new Map([
  ['/office', ['public/office.html', 'text/html; charset=utf-8']],
  ['/followup.js', ['public/followup.js', 'text/javascript; charset=utf-8']],
  ['/second-review.js', ['public/second-review.js', 'text/javascript; charset=utf-8']],
  ['/dashboard.js', ['public/dashboard.js', 'text/javascript; charset=utf-8']],
  ['/office.js', ['public/office.js', 'text/javascript; charset=utf-8']],
  ['/office.css', ['public/office.css', 'text/css; charset=utf-8']],
  ['/campus.svg', ['public/campus.svg', 'image/svg+xml']],
  ['/assets/dm-sans.woff2', ['public/assets/dm-sans.woff2', 'font/woff2']],
  ['/assets/playfair.woff2', ['public/assets/playfair.woff2', 'font/woff2']],
]);

class RequestError extends Error {
  constructor(message,status) {
    super(message);
    this.status = status;
  }
}

async function readJson(request, { limit, subject }) {
  if (request.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
    throw new RequestError(`Send the ${subject} details as JSON.`, 415);
  }
  const chunks = [];
  let size = 0;
  // Keep the connection open long enough to send a 413 for oversized input.
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) {
      request.resume();
      throw new RequestError(`The ${subject} request is too large.`, 413);
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new RequestError(`The ${subject} details could not be read.`, 400);
  }
}

function sendJson(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(body));
}

export function createOfficeHandler({
  provider = createTranscriptProvider(), storageDir = storage, staffKey = process.env.OFFICE_KEY, deliver,
} = {}) {
  const files = vault(storageDir);
  const handleOffice = office(files,staffKey,deliver,provider.draft,provider.search,provider.draftDecision);
  async function handle(request,response) {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    const pathname = request.url.split('?')[0];
    const isOffice = pathname === '/api/office';
    if (pathname === '/health' && request.method === 'GET') {
      return sendJson(response,200,{status:'ok',service:'admissions-office',agents:Boolean(provider.engine),policySearch:Boolean(provider.search)});
    }
    if (pathname === '/' || pathname === '/admissions') {
      response.writeHead(302,{Location:'/office'});
      return response.end();
    }
    if (!isOffice) {
      const file = staticFiles.get(pathname);
      if (!file || !['GET', 'HEAD'].includes(request.method)) {
        return sendJson(response, 404, { error: 'Page not found.' });
      }
      try {
        const data = await readFile(new URL(`./${file[0]}`, import.meta.url));
        response.writeHead(200, { 'Content-Type': file[1], 'Content-Length': data.length });
        return response.end(request.method === 'HEAD' ? undefined : data);
      } catch {
        return sendJson(response, 500, { error: 'Could not load this page.' });
      }
    }

    if (request.method !== 'POST') {
      response.setHeader('Allow', 'POST');
      return sendJson(response, 405, { error: 'Use POST for admissions.' });
    }

    const controller = new AbortController();
    response.on('close', () => {
      if (!response.writableFinished) controller.abort();
    });
    try {
      const body = await readJson(request,{limit:40000,subject:'admissions'});
      const [status,data] = await handleOffice(body,request.headers,provider.generate,controller.signal);
      if (body?.action === 'review' && data.mode === 'AI' && provider.model) {
        data.model = provider.model;
        data.engine = provider.engine;
      }
      return sendJson(response,status,data);
    } catch (error) {
      if (response.destroyed) return;
      if (error instanceof RequestError) return sendJson(response,error.status,{error:error.message});
      return sendJson(response,502,{error:'The office request was interrupted. Check the record before retrying.'});
    }
  }
  return {handle,close:files.close};
}

export function createApp(options) {
  const {handle,close} = createOfficeHandler(options);
  return createServer(handle).once('close',close);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.OFFICE_PORT || process.env.PORT || 3100);
  const host = process.env.OFFICE_HOST || '127.0.0.1';
  // The secure setup wizard writes OPENAI_API_KEY. Only accept that alias
  // from the office's own file, never from an inherited shell or the lab.
  const config = {...process.env};
  if (config.OFFICE_AI_PROVIDER?.trim() === 'openai' && !config.OFFICE_AI_API_KEY?.trim()) {
    const source = await readFile(new URL('./.env.local',import.meta.url),'utf8').catch(error => {
      if (error.code !== 'ENOENT') throw error;
      return '';
    });
    config.OFFICE_AI_API_KEY = parseEnv(source).OPENAI_API_KEY;
  }
  if (!config.OFFICE_POLICY_STORE_ID) {
    try {
      const index = JSON.parse(await readFile(new URL('./.admissions-data/policies.json',import.meta.url),'utf8'));
      if (index.ready) config.OFFICE_POLICY_STORE_ID = index.store;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  const server = createApp({provider:createTranscriptProvider(config)});
  server.listen(port,host,() => {
    console.log(`Admissions Office: http://${host}:${server.address().port}/office`);
  });
}
