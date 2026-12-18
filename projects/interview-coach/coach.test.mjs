import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createApp } from '../../server.mjs';

test('coaching returns feedback from the configured provider', async t => {
  const feedback = { strength:'Specific', improvement:'Explain the result', followUp:'What changed?' };
  const server = createApp({ provider: {
    generate: async ({ name }) => {
      assert.equal(name, 'interview_feedback');
      return JSON.stringify(feedback);
    },
  } });
  t.after(() => server.close());
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const post = (route, body) => fetch(`http://127.0.0.1:${server.address().port}/api/${route}`, {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body),
  });
  const review = await post('coach', {role:'Engineer', question:'Why?', answer:'I like building.'});
  assert.deepEqual(await review.json(), feedback);
});
