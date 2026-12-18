const $ = selector => document.querySelector(selector);
let key = '';
let records = [];
let current;
let job;
let report;
let staff = false;
const dialog = $('dialog');
const notice = $('#notice');
function add(parent,tag,text) {
  const node = document.createElement(tag);
  node.textContent = text;
  parent.append(node);
  return node;
}
async function api(action,fields = {},signal) {
  const headers = {'Content-Type':'application/json'};
  if (key) headers['x-office-key'] = key;
  else if (sessionStorage.submission) headers['x-submission'] = sessionStorage.submission;
  const r = await fetch('/api/office',{method:'POST',headers,body:JSON.stringify({action,...fields}),signal});
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || 'Request failed.');
  return data;
}
function nextRecord() {
  const start = records.indexOf(current)+1;
  return [...records.slice(start),...records.slice(0,start)].find(r => r !== current && r.status === 'Unreviewed');
}
$('#next').onclick = () => { if (nextRecord()) select(nextRecord()); };
function queue() {
  $('#next').disabled = !nextRecord();
  $('#queue').replaceChildren();
  for (const record of records) {
    const button = add($('#queue'),'button',record.name);
    button.setAttribute('aria-current',record === current);
    add(button,'span',record.type.toUpperCase()+' · '+record.status);
    button.onclick = () => select(record);
  }
}
function showReport(data) {
  report = data;
  $('#school').textContent = current.name;
  $('#mode').textContent = data.mode;
  $('#summary').textContent = data.rows.length+' course entries · '+(data.gpa || 'Cumulative GPA unavailable');
  $('#heading').textContent = data.checks.length ? 'Items to verify ('+data.checks.length+')' : 'No gaps detected in extracted fields';
  $('#checks').replaceChildren();
  for (const check of data.checks) add($('#checks'),'li',check);
  $('#original').hidden = true;
  $('#original').textContent = data.text;
  $('#source').textContent = data.text ? 'Show original' : 'Download original PDF';
  $('tbody').replaceChildren();
  for (const row of data.rows) {
    const tr = add($('tbody'),'tr','');
    add(tr,'td',row.term || '—');
    const source = add(add(tr,'td',''),'button',row.course || 'Missing title');
    source.onclick = () => {
      const original = $('#original');
      original.hidden = false;
      original.replaceChildren();
      const pos = data.text.indexOf(row.evidence);
      if (pos < 0) original.textContent = 'Extracted excerpt — '+row.evidence;
      else {
        original.append(data.text.slice(0,pos));
        const mark = add(original,'mark',row.evidence);
        original.append(data.text.slice(pos+row.evidence.length));
        mark.scrollIntoView({block:'center'});
      }
      $('#source').textContent = data.text ? 'Hide original' : 'Download original PDF';
    };
    add(tr,'td',row.grade || '—');
    add(tr,'td',row.credits || '—');
  }
  $('#report').hidden = false;
  notice.textContent = '';
}
function start() {
  job?.abort();
  job = new AbortController();
  $('#report').hidden = true;
  report = null;
  for (const selector of ['#school','#summary','#checks','#original']) $(selector).replaceChildren();
  $('tbody').replaceChildren();
  return job.signal;
}
async function select(record) {
  const signal = start();
  current = record;
  queue();
  notice.textContent = 'Reading course records…';
  try {
    const data = await api('review',{id:record.id},signal);
    if (!signal.aborted) showReport(data);
  } catch (e) { if (!signal.aborted) notice.textContent = e.message; }
}
async function refresh() {
  const signal = start();
  notice.textContent = 'Refreshing queue…';
  current = null;
  records = [];
  queue();
  $('#scope').textContent = '';
  $('#login').textContent = key ? 'Return to demo' : 'Staff sign in ↗';
  try {
    const data = await api('list',{},signal);
    if (signal.aborted) return;
    staff = data.staff;
    records = data.records;
    if (!staff) {
      records.sort((a,b) => Boolean(b.expires) - Boolean(a.expires));
      for (const r of records) r.status = sessionStorage.getItem('demo-'+r.id) || r.status;
    }
    $('#scope').textContent = staff ? 'Staff inbox · Active submissions only' : 'Demo · Sample files and this tab’s upload. Status changes stay in this tab.';
    queue();
    if (!records.length) notice.textContent = 'No active submissions. Refresh after an applicant uploads a file.';
    else if (records[0].expires) notice.textContent = 'Select a submission to extract its course records. Live extraction sends the file to the configured AI provider.';
    else select(records[0]);
  } catch (e) { if (!signal.aborted) notice.textContent = e.message; }
}
$('#source').onclick = async () => {
  if (report.text) {
    $('#original').hidden = !$('#original').hidden;
    $('#source').textContent = $('#original').hidden ? 'Show original' : 'Hide original';
    return;
  }
  const signal = job.signal;
  try {
    const {data} = await api('original',{id:current.id},signal);
    if (signal.aborted) return;
    const link = document.createElement('a');
    link.download = 'fictional-transcript.pdf';
    link.href = 'data:application/pdf;base64,'+data;
    link.click();
  } catch (e) { if (!signal.aborted) notice.textContent = e.message; }
};
async function setStatus(status) {
  const signal = job.signal;
  const record = current;
  const buttons = document.querySelectorAll('.actions button');
  buttons.forEach(b => b.disabled = true);
  try {
    if (staff) await api('status',{id:record.id,status},signal);
    else sessionStorage.setItem('demo-'+record.id,status);
    if (signal.aborted) return;
    record.status = status;
    queue();
    notice.textContent = record.name+' · '+status;
  } catch (e) { if (!signal.aborted) notice.textContent = e.message; }
  finally { buttons.forEach(b => b.disabled = false); }
}
$('#complete').onclick = () => setStatus('Reviewed');
$('#flag').onclick = () => setStatus('Follow-up');
$('#return').onclick = () => setStatus('Unreviewed');
$('#reload').onclick = refresh;
$('#login').onclick = () => {
  if (key) { key = ''; refresh(); }
  else dialog.showModal();
};
$('#cancel').onclick = () => dialog.close();
dialog.onclose = () => $('form').reset();
$('form').onsubmit = event => {
  event.preventDefault();
  key = $('form input').value;
  dialog.close();
  refresh();
};
refresh();

import { missingItems, draftFor, emailLink } from './followup.js';
const mail = $('#mail');
const approved = $('#approved');
const recipient = $('#recipient');
const subject = $('#subject');
const message = $('#message');
const handoff = $('#handoff');
function selectedItems() {
  const choices = [...$('#items').querySelectorAll('input:checked')].map(box => box.value);
  const other = $('#other').value.trim();
  return other ? [...choices,other] : choices;
}
function updateSelection() {
  $('#generate').disabled = !selectedItems().length;
}
function link() {
  if (!recipient.validity.valid) return '';
  return emailLink({to:recipient.value.trim(),subject:subject.value,body:message.value},approved.checked);
}
function invalidate() {
  approved.checked = false;
  handoff.disabled = true;
  $('#mail-status').textContent = 'Nothing is sent here. Send from your email app after a final check.';
}
$('#draft').onclick = () => {
  $('#record-name').textContent = current.name + (staff ? '' : ' · Demo record');
  $('#items').replaceChildren();
  for (const item of missingItems(report)) {
    const label = add($('#items'),'label','');
    const box = add(label,'input','');
    box.type = 'checkbox';
    box.value = item;
    label.append(item);
  }
  $('#pick').hidden = false;
  $('#edit').hidden = true;
  updateSelection();
  mail.showModal();
};
$('#pick').oninput = updateSelection;
$('#generate').onclick = () => {
  const draft = draftFor(selectedItems());
  subject.value = draft.subject;
  message.value = draft.body;
  invalidate();
  $('#pick').hidden = true;
  $('#edit').hidden = false;
  mail.scrollTop = 0;
  recipient.focus();
};
$('#back').onclick = () => {
  if (!confirm('Return to the checklist? Generating another draft will replace your edits.')) return;
  invalidate();
  $('#pick').hidden = false;
  $('#edit').hidden = true;
};
for (const field of [recipient,subject,message]) field.oninput = invalidate;
approved.onchange = () => {
  handoff.disabled = !link();
  if (approved.checked && handoff.disabled) {
    approved.checked = false;
    $('#mail-status').textContent = 'Enter one valid email address, a subject and a message before approving.';
  }
};
handoff.onclick = () => {
  const url = link();
  if (!url) return;
  if (current.expires && current.expires <= Date.now()) {
    invalidate();
    $('#mail-status').textContent = 'This submission expired. Refresh the queue.';
    return;
  }
  window.location.href = url;
  invalidate();
  $('#mail-status').textContent = 'Check your email app. If it did not open, copy the reviewed draft manually. No email has been sent by Shea.';
};
$('#dismiss').onclick = () => mail.close();
mail.onclose = () => {
  for (const field of [recipient,subject,message,$('#other')]) field.value = '';
  $('#items').replaceChildren();
  $('#record-name').textContent = '';
  invalidate();
};
