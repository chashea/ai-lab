import { reviewAnswer } from './projects/interview-coach/coach.mjs';
import { createOfficeHandler } from './projects/admissions-office/server.mjs';
import { combinedProvider } from './projects/admissions-office/model.mjs';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

import { AppError, createProvider, responsesProvider } from './ai.mjs';

const staticFiles = new Map([
  ['/coach', ['projects/interview-coach/public/coach.html', 'text/html; charset=utf-8']],
  ['/coach.css', ['projects/interview-coach/public/coach.css', 'text/css; charset=utf-8']],
  ['/coach.js', ['projects/interview-coach/public/coach.js', 'text/javascript; charset=utf-8']],
  ['/assets/dm-sans.woff2', ['public/assets/dm-sans.woff2', 'font/woff2']],
  ['/assets/playfair.woff2', ['public/assets/playfair.woff2', 'font/woff2']],
  ['/assets/playfair-italic.woff2', ['public/assets/playfair-italic.woff2', 'font/woff2']],
]);

async function readJson(request, { limit, subject }) {
  if (request.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
    throw new AppError(`Send the ${subject} details as JSON.`, 415);
  }
  const chunks = [];
  let size = 0;
  // Keep the connection open long enough to send a 413 for oversized input.
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) {
      request.resume();
      throw new AppError(`The ${subject} request is too large.`, 413);
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new AppError(`The ${subject} details could not be read.`, 400);
  }
}

function sendJson(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(body));
}

export function createApp({ requestResponse, provider, officeProvider, storageDir = '.admissions-data', staffKey, deliver } = {}) {
  const injected = provider ?? (requestResponse ? responsesProvider(requestResponse) : undefined);
  const {generate} = injected ?? createProvider();
  const admissions = createOfficeHandler({
    provider: officeProvider ?? injected ?? combinedProvider(), storageDir, staffKey, deliver,
  });
  const server = createServer(async (request, response) => {
    const pathname = request.url.split('?')[0];
    const isCoach = pathname === '/api/coach';
    if (!isCoach && !staticFiles.has(pathname)) return admissions.handle(request,response);
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    if (!isCoach) {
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
      return sendJson(response, 405, { error: 'Use POST to get interview feedback.' });
    }

    const controller = new AbortController();
    response.on('close', () => {
      if (!response.writableFinished) controller.abort();
    });
    try {
      const body = await readJson(request, { limit: 32_768, subject: 'interview' });
      const feedback = await reviewAnswer(body, generate, controller.signal);
      controller.signal.throwIfAborted();
      return sendJson(response, 200, feedback);
    } catch (error) {
      if (response.destroyed) return;
      const message = error instanceof AppError ? error.message
        : error.name === 'TimeoutError' ? 'The review took too long. Please try again.'
          : 'Something interrupted the review. Please try again.';
      return sendJson(response, error instanceof AppError ? error.status : 502, { error: message });
    }
  });
  server.once("close", admissions.close);
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || '127.0.0.1';
  createApp().listen(port, host, () => {
    console.log(`Admissions Office: http://${host}:${port}/office`);
    console.log(`Practice Interview Coach: http://${host}:${port}/coach`);
  });
}
