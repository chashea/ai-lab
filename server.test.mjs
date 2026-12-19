import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createApp } from './server.mjs';

test('the home page redirects to Admissions Office', async t => {
  const server = createApp({ provider: {} });
  t.after(() => server.close());
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const response = await fetch(`http://127.0.0.1:${server.address().port}/`, { redirect: 'manual' });
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), '/office');
});

test('both projects serve their pages, scripts, styles and shared fonts', async t => {
  const server = createApp({ provider: {} });
  t.after(() => server.close());
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  for (const path of [
    '/office', '/office.js', '/dashboard.js', '/office.css', '/followup.js', '/campus.svg',
    '/coach', '/coach.js', '/coach.css', '/assets/dm-sans.woff2',
    '/assets/playfair.woff2', '/assets/playfair-italic.woff2',
  ]) {
    const response = await fetch(base + path, { method: 'HEAD' });
    assert.equal(response.status, 200, path);
    assert.ok(Number(response.headers.get('content-length')) > 0, path);
  }
});
