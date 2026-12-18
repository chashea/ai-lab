const form = document.querySelector('#practice-form');
const { role, question, answer } = form.elements;
const sample = document.querySelector('#sample');
const submit = document.querySelector('#submit');
const feedbackTitle = document.querySelector('#feedback-title');
const empty = document.querySelector('#empty');
const loading = document.querySelector('#loading');
const result = document.querySelector('#result');
const error = document.querySelector('#error');
const counter = document.querySelector('#counter');
const followUp = document.querySelector('#follow-up');

function updateCount() {
  counter.textContent = `${answer.value.length.toLocaleString()} / 4,000`;
}

answer.addEventListener('input', updateCount);
updateCount();

sample.addEventListener('click', () => {
  if ([role, question, answer].some(field => field.value.trim())
      && !window.confirm('Replace your current draft with the example?')) return;
  role.value = 'Customer success manager';
  question.value = 'Tell me about a time you handled a difficult customer.';
  answer.value = 'A customer was upset after missing an onboarding deadline. I set up a call, asked which tasks were blocked, and worked with our support team to prioritize their import. I followed up with a checklist and a new date. The customer finished the import ahead of that date.';
  updateCount();
  error.hidden = true;
  result.hidden = true;
  empty.hidden = false;
  answer.focus();
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (submit.disabled) return;

  const interview = Object.fromEntries(new FormData(form));
  const blank = [role, question, answer].find(field => !field.value.trim());
  if (blank) {
    error.textContent = 'Enter a target role, question, and answer.';
    error.hidden = false;
    blank.focus();
    return;
  }

  error.hidden = true;
  empty.hidden = true;
  result.hidden = true;
  loading.hidden = false;
  for (const field of [role, question, answer]) field.readOnly = true;
  sample.disabled = true;
  submit.disabled = true;

  try {
    const response = await fetch('/api/coach', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(interview),
    });
    const feedback = await response.json();
    if (!response.ok) {
      error.textContent = feedback.error || 'Could not get feedback. Please try again.';
      error.hidden = false;
      return;
    }

    document.querySelector('#strength').textContent = feedback.strength;
    document.querySelector('#improvement').textContent = feedback.improvement;
    followUp.textContent = feedback.followUp;
    result.hidden = false;
    feedbackTitle.focus();
  } catch {
    error.textContent = 'Could not reach the coach. Please try again.';
    error.hidden = false;
  } finally {
    for (const field of [role, question, answer]) field.readOnly = false;
    sample.disabled = false;
    submit.disabled = false;
    loading.hidden = true;
    empty.hidden = !result.hidden;
  }
});

document.querySelector('#practice-follow-up').addEventListener('click', () => {
  question.value = followUp.textContent;
  answer.value = '';
  updateCount();
  result.hidden = true;
  empty.hidden = false;
  answer.focus();
});
