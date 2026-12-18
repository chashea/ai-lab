import { guide, steps } from './guide.js';
const $ = selector => document.querySelector(selector);
const thread = $('#thread');
const input = $('form input');
const dialog = $('dialog');
const progress = {'First-year':new Set(), Transfer:new Set()};
let path = 'First-year';
let previous = '';
let token = sessionStorage.getItem('submission');
let transcript = Boolean(token);
const prompts = [...document.querySelectorAll('.prompts button')];
const sources = [...document.querySelectorAll('.sources button')];
let active;

function add(parent, tag, text, cls = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = cls;
  parent.append(node);
  return node;
}
function openGuide(id) {
  const pages = $('#pages');
  pages.replaceChildren();
  add(pages,'p',path + ' · Fall 2027 · Fictional catalog');
  for (const [key,[title,text]] of Object.entries(guide(path))) {
    const block = add(pages,'div','',key === id ? 'highlight' : '');
    add(block,'b',title);
    add(block,'p',text);
  }
  dialog.showModal();
  dialog.scrollTop = 0;
  $('.highlight')?.scrollIntoView({block:'center'});
}
$('#open').onclick = () => openGuide();
$('#close').onclick = () => dialog.close();
function busy(state) {
  for (const button of document.querySelectorAll('.prompts button,form button')) button.disabled = state;
  input.readOnly = state;
}
function reset() {
  active?.abort();
  busy(false);
  input.value = previous = '';
  thread.replaceChildren();
  const message = add(thread,'div','','reply');
  sources.forEach((button,index) => button.setAttribute('aria-pressed',Boolean(index) === transcript));
  $('#upload').hidden = Boolean(token);
  $('#saved').hidden = !token;
  const suggestions = transcript ? ['Show my courses','What was my Chemistry grade?','Is my GPA listed?']
    : ['When is the deadline?', 'What do I need?', 'What’s next?'];
  prompts.forEach((button,i) => button.textContent = suggestions[i]);
  input.placeholder = transcript ? 'Ask about your transcript…' : 'Ask about applying to Shea…';
  if (transcript) {
    add(message,'b',token ? 'Your transcript is ready.' : 'Submit a fictional transcript first.');
    add(message,'p',token ? 'Ask about courses, grades or credits. Check answers against your original file.' : 'Choose a file or use the sample transcript to try it.');
    busy(!token);
    return;
  }
  add(message,'b','Welcome to Shea!');
  add(message,'p',`I can help with your ${path.toLowerCase()} application for fall 2027. Ask me about deadlines, transcripts, essays or fees.`);
  add(message,'p','What would you like to know?');
}
$('#reset').onclick = reset;
function plan() {
  const tasks = steps(path);
  const done = progress[path];
  const catalog = guide(path);
  for (const button of document.querySelectorAll('.switch button')) {
    button.setAttribute('aria-pressed',button.textContent === path);
    button.onclick = () => {
      if (button.textContent === path) return;
      path = button.textContent;
      plan();
      reset();
    };
  }
  $('#date').textContent = catalog.deadline[1].split(' by ')[1].split(' at ')[0];
  function count() {
    $('#count').textContent = done.size + ' of ' + tasks.length + ' complete';
    $('progress').max = tasks.length;
    $('progress').value = done.size;
  }
  $('#tasks').replaceChildren();
  for (const id of tasks) {
    const label = add($('#tasks'),'label','');
    const box = add(label,'input','');
    box.type = 'checkbox';
    box.checked = done.has(id);
    box.onchange = () => {
      if (box.checked) done.add(id);
      else done.delete(id);
      count();
    };
    add(label,'span',catalog[id][0]);
  }
  count();
}
async function ask(question) {
  if (!question || input.readOnly) return;
  const controller = active = new AbortController();
  busy(true);
  input.value = '';
  add(thread,'p',question,'user');
  const reply = add(thread,'div','Looking in the guide…','reply');
  thread.scrollTop = thread.scrollHeight;
  try {
    const response = await fetch('/api/admissions',{
      method:'POST',headers:{'Content-Type':'application/json',...(transcript ? {'x-submission':token} : {})},signal:controller.signal,
      body:JSON.stringify({source:transcript ? 'transcript' : 'guide',question,previous,path,done:[...progress[path]]}),
    });
    const data = await response.json();
    if (!response.ok) {
      reply.textContent = data.error;
      if (response.status === 404) clearFile();
      return;
    }
    if (transcript) {
      reply.textContent = data.answer;
      add(reply,'small',data.mode);
      return;
    }
    previous = question;
    reply.replaceChildren();
    if (!data.topics.length) add(reply,'p','I couldn’t find that in the guide. Please check with an admissions counselor. I can’t access student records or predict admission.');
    for (const id of data.topics) {
      const [title,text] = guide(path)[id];
      add(reply,'p',text);
      add(reply,'button','Guide · ' + title + ' ↗').onclick = () => openGuide(id);
    }
    add(reply,'small',data.mode + ' · ' + path);
  } catch {
    if (controller.signal.aborted) return;
    reply.textContent = 'Search interrupted. Try again or open the admissions guide.';
    input.value = question;
  } finally {
    if (!controller.signal.aborted) {
      busy(false);
      thread.scrollTop = reply.offsetTop - 8;
      input.focus({preventScroll:true});
    }
  }
}
$('form').onsubmit = event => {event.preventDefault(); ask(input.value.trim());};
for (const button of document.querySelectorAll('.prompts button')) button.onclick = () => ask(button.textContent);
sources.forEach((button,index) => button.onclick = () => {
  if (transcript === Boolean(index)) return;
  transcript = Boolean(index);
  reset();
});
function clearFile() {
  token = null;
  sessionStorage.removeItem('submission');
  transcript = false;
  reset();
  $('#notice').textContent = 'Transcript removed or expired.';
}
$('#delete').onclick = async () => {
  try {
    const r = await fetch('/api/transcript',{method:'DELETE',headers:{'x-submission':token}});
    if (!r.ok) throw new Error();
    clearFile();
  } catch { $('#notice').textContent = 'Deletion failed. Please retry.'; }
};
async function submitFile(file) {
  const notice = $('#notice');
  if (!file) return;
  const type = file.name.split('.').pop().toLowerCase();
  if (!['pdf','txt'].includes(type) || !file.size || file.size > (type === 'pdf' ? 2097152 : 32000)) {
    notice.textContent = 'Choose a nonempty PDF or TXT within the size limit.';
    return;
  }
  notice.textContent = 'Submitting…';
  $('#file').disabled = $('#sample').disabled = true;
  try {
    const data = await new Promise((resolve,reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(',')[1]);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    const r = await fetch('/api/transcript',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type,data})});
    const result = await r.json();
    if (!r.ok) { notice.textContent = result.error; return; }
    token = result.token;
    sessionStorage.setItem('submission',token);
    transcript = true;
    notice.textContent = '';
    reset();
    input.focus();
  } catch { notice.textContent = 'Could not submit the file. Try again.'; }
  finally { $('#file').disabled = $('#sample').disabled = false; $('#file').value = ''; }
}
$('#file').onchange = event => submitFile(event.target.files[0]);
$('#sample').onclick = async () => {
  try {
    const r = await fetch('/sample.txt');
    if (!r.ok) throw new Error();
    await submitFile(new File([await r.blob()],'sample.txt'));
  } catch { $('#notice').textContent = 'Could not load the sample.'; }
};
plan();
reset();
