const byId = id => document.getElementById(id);
const setup = byId('setup');
const setupForm = byId('setup-form');
const character = byId('character');
const setting = byId('setting');
const reading = byId('reading');
const ideaForm = byId('idea-form');
const idea = byId('idea');
const loading = byId('loading');
const notice = byId('notice');
const starters = [...document.querySelectorAll('[data-starter]')];

const starterIdeas = {
  fox: {
    character: 'A curious red fox wearing a blue scarf and carrying a tiny brass lantern',
    setting: 'A moonlit forest with glowing mushrooms and a secret door in an old tree',
  },
  robot: {
    character: 'A little copper robot with a dented hat and a pocket full of spare stars',
    setting: 'A city above the clouds, where the streets are strung between floating islands',
  },
  whale: {
    character: 'A young blue whale who collects stories in an embroidered satchel',
    setting: 'A library beneath the waves, lit by jellyfish and filled with whispering books',
  },
};

const phases = {
  writing: ['Writing the chapter', 'Finding the words for your adventure…'],
  illustrating: ['Painting the scene', 'The illustration can take a minute or two.'],
};

let world;
let latest;
let firstImage;
let chapter = 0;
let activeRequest;
let retryRequest;

function icon(name) {
  const namespace = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(namespace, 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(namespace, 'use');
  use.setAttribute('href', '#' + name);
  svg.append(use);
  return svg;
}

function showStage(stage) {
  const [title, description] = phases[stage];
  byId('loading-step').textContent = `Chapter ${chapter + 1} · ${stage}`;
  byId('loading-title').textContent = title;
  byId('loading-description').textContent = description;
}

function showScene(scene) {
  const image = byId('scene-image');
  image.parentElement.hidden = !scene.image;
  if (scene.image) {
    image.src = 'data:image/jpeg;base64,' + scene.image;
    image.alt = scene.alt;
  } else {
    image.removeAttribute('src');
    image.alt = '';
  }
  byId('chapter-number').textContent = 'Chapter ' + chapter;
  byId('chapter-title').textContent = scene.title;
  byId('chapter-prose').replaceChildren(...scene.paragraphs.map(text => {
    const paragraph = document.createElement('p');
    paragraph.textContent = text;
    return paragraph;
  }));
  byId('choices').replaceChildren(...scene.choices.map((text, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'starter choice';
    const number = document.createElement('span');
    number.className = 'choice-index';
    number.setAttribute('aria-hidden', 'true');
    number.textContent = String.fromCharCode(65 + index);
    const label = document.createElement('strong');
    label.textContent = text;
    button.append(number, label, icon('arrow'));
    button.addEventListener('click', () => continueStory(text));
    return button;
  }));
  setup.hidden = true;
  reading.hidden = false;
  ideaForm.reset();
  byId('chapter-title').focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

async function* readEvents(body) {
  let pending = '';
  for await (const chunk of body.pipeThrough(new TextDecoderStream())) {
    pending += chunk;
    let newline = pending.indexOf('\n');
    while (newline !== -1) {
      yield JSON.parse(pending.slice(0, newline));
      pending = pending.slice(newline + 1);
      newline = pending.indexOf('\n');
    }
  }
}

async function generate(payload) {
  if (activeRequest) return;

  notice.hidden = true;
  retryRequest = undefined;
  const controller = new AbortController();
  activeRequest = controller;
  showStage('writing');
  loading.showModal();

  try {
    const response = await fetch('/api/scene', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!response.ok) {
      const data = await response.json().catch(() => null);
      throw new Error(data?.error || 'The story service could not be reached.');
    }
    let scene;
    for await (const event of readEvents(response.body)) {
      if (event.type === 'error') throw new Error(event.message);
      if (event.type === 'stage') showStage(event.stage);
      if (event.type === 'scene') scene = event.scene;
    }
    if (controller.signal.aborted) return;
    if (!scene) throw new Error('The chapter was interrupted. Please try again.');

    firstImage ??= scene.image;
    latest = { title: scene.title, appearance: scene.appearance, recap: scene.recap, prose: scene.paragraphs.join('\n\n') };
    world = { character: payload.character, setting: payload.setting };
    chapter += 1;
    loading.close();
    showScene(scene);
  } catch (error) {
    if (controller.signal.aborted) return;
    loading.close();
    retryRequest = payload;
    byId('error-message').textContent = error instanceof TypeError
      ? 'The story service could not be reached. Please try again.'
      : error.message;
    notice.hidden = false;
    byId('retry').focus({ preventScroll: true });
    notice.scrollIntoView({ block: 'nearest' });
  } finally {
    if (activeRequest === controller) activeRequest = undefined;
    if (loading.open) loading.close();
  }
}

function continueStory(action) {
  return generate({ ...world, previous: latest, reference: firstImage, idea: action });
}

function hasText(input) {
  if (input.value.trim()) return true;
  input.value = '';
  input.reportValidity();
  return false;
}

setupForm.addEventListener('submit', event => {
  event.preventDefault();
  if (hasText(character) && hasText(setting)) {
    generate({ character: character.value.trim(), setting: setting.value.trim() });
  }
});

ideaForm.addEventListener('submit', event => {
  event.preventDefault();
  if (hasText(idea)) continueStory(idea.value.trim());
});

function updateStarter() {
  for (const button of starters) {
    const preset = starterIdeas[button.dataset.starter];
    button.setAttribute('aria-pressed', character.value === preset.character && setting.value === preset.setting);
  }
}

for (const button of starters) {
  button.addEventListener('click', () => {
    const preset = starterIdeas[button.dataset.starter];
    character.value = preset.character;
    setting.value = preset.setting;
    updateStarter();
    notice.hidden = true;
    if (window.matchMedia('(max-width: 720px)').matches) character.focus();
  });
}
updateStarter();

for (const input of [character, setting, idea]) {
  input.addEventListener('input', () => {
    updateStarter();
    notice.hidden = true;
  });
}

byId('retry').addEventListener('click', () => {
  if (retryRequest) generate(retryRequest);
});

byId('cancel').addEventListener('click', () => activeRequest?.abort());
loading.addEventListener('cancel', event => {
  event.preventDefault();
  activeRequest?.abort();
});

byId('restart').addEventListener('click', () => {
  world = latest = firstImage = retryRequest = undefined;
  chapter = 0;
  setupForm.reset();
  ideaForm.reset();
  updateStarter();
  notice.hidden = true;
  reading.hidden = true;
  setup.hidden = false;
  byId('scene-image').removeAttribute('src');
  byId('choices').replaceChildren();
  byId('hero-title').focus({ preventScroll: true });
  window.scrollTo(0, 0);
});
