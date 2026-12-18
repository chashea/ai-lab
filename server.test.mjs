import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createApp } from './server.mjs';

const exampleScene = {
  title: 'The Glowing Door',
  paragraphs: ['A fox followed the light.', 'A golden key lay under a leaf.'],
  choices: ['Pick up the key', 'Knock on the door', 'Follow the footprints'],
  recap: 'The fox found a key outside a mysterious door.',
  appearance: 'A red fox in a blue scarf with a brass lantern.',
  illustration: { brief: 'A fox finds a key in a moonlit forest.', alt: 'A fox looking down at a key.' },
};
const exampleImage = '/9j/2Q==';
const setup = { character: 'A curious fox', setting: 'A moonlit forest' };

test('writes and illustrates a chapter, carries continuity, and handles a failed illustration', async t => {
  const requests = [];
  let failImage = false;
  const server = createApp({
    requestResponse: async payload => {
      requests.push(payload);
      if (payload.tools) {
        return failImage ? [] : [{ type: 'image_generation_call', result: exampleImage }];
      }
      return [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(exampleScene) }] }];
    },
  });
  t.after(() => server.close());
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  const endpoint = `http://127.0.0.1:${server.address().port}/api/scene`;
  const post = body => fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const events = async response => (await response.text()).trim().split('\n').map(line => JSON.parse(line));

  const invalid = await post({ ...setup, setting: ' ' });
  assert.equal(invalid.status, 400);
  await invalid.json();
  assert.equal(requests.length, 0);

  const opening = await post(setup);
  assert.equal(opening.status, 200);
  const [writing, illustrating, complete] = await events(opening);
  assert.equal(writing.stage, 'writing');
  assert.equal(illustrating.stage, 'illustrating');
  assert.equal(complete.type, 'scene');
  assert.deepEqual(complete.scene.choices, exampleScene.choices);
  assert.equal(complete.scene.alt, exampleScene.illustration.alt);
  assert.equal(complete.scene.image, exampleImage);
  assert.equal(requests[0].text.format.strict, true);
  assert.deepEqual(requests[1].tool_choice, { type: 'image_generation' });

  const next = {
    ...setup,
    idea: 'Have the fox offer the key to a passing owl',
    previous: {
      title: exampleScene.title,
      appearance: exampleScene.appearance,
      recap: exampleScene.recap,
      prose: exampleScene.paragraphs.join('\n\n'),
    },
    reference: complete.scene.image,
  };
  const continuation = await events(await post(next));
  assert.equal(continuation.at(-1).type, 'scene');
  const context = JSON.parse(requests[2].input);
  assert.equal(context.idea, next.idea);
  assert.deepEqual(context.previous, next.previous);
  assert.equal(context.reference, undefined);
  assert.deepEqual(requests[3].input[0].content[1], {
    type: 'input_image', detail: 'auto', image_url: 'data:image/jpeg;base64,' + exampleImage,
  });

  failImage = true;
  const failed = await events(await post(next));
  assert.deepEqual(failed.map(event => event.type), ['stage', 'stage', 'error']);
  assert.match(failed.at(-1).message, /illustration/);
});

test('text-only stories continue without an image and coaching uses the same provider', async t => {
  const feedback = { strength:'Specific', improvement:'Explain the result', followUp:'What changed?' };
  const server = createApp({ provider: {
    generate: async ({ name }) => JSON.stringify(name === 'interview_feedback' ? feedback : exampleScene),
  } });
  t.after(() => server.close());
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const post = (route, body) => fetch(`http://127.0.0.1:${server.address().port}/api/${route}`, {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body),
  });
  const previous = { ...exampleScene, prose:exampleScene.paragraphs.join(' ') };
  for (const body of [setup, {...setup, previous, idea:'Knock'}]) {
    const response = await post('scene', body);
    const events = (await response.text()).trim().split('\n').map(line => JSON.parse(line));
    assert.deepEqual(events.map(event => event.type), ['stage', 'scene']);
    assert.equal(events[1].scene.image, null);
  }
  const review = await post('coach', {role:'Engineer', question:'Why?', answer:'I like building.'});
  assert.deepEqual(await review.json(), feedback);
});
