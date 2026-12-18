const $ = selector => document.querySelector(selector);
let key = '';
let records = [];
let current;
let job;
let report;
let staff = false;
let liveMail = false;
let uploads = JSON.parse(sessionStorage.getItem('office-uploads') || '{}');
const when = value => new Date(value).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'long'});
const demoLog = id => JSON.parse(sessionStorage.getItem('mail-'+id) || '[]')
  .filter(entry => !entry.expires || entry.expires > Date.now());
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
  else fields.tokens = Object.values(uploads);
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
    const simulated = !liveMail && demoLog(record.id)[0];
    if (record.lastMail) add(button,'span','Sent · '+when(record.lastMail));
    if (simulated) add(button,'span','Simulated · '+when(simulated.attemptedAt));
    button.onclick = () => select(record);
  }
}
function showHistory() {
  const box = $('#history');
  box.replaceChildren();
  const events = [...(liveMail ? [] : demoLog(current.id)),...report.history];
  if (!events.length) return;
  add(box,'b','Email history');
  const labels = {sent:'Sent · Accepted by Resend',failed:'Rejected',pending:'Unconfirmed',unknown:'Unconfirmed',demo:'Simulated · No email sent'};
  for (const event of events) {
    add(box,'p',labels[event.state]+' · '+when(event.sentAt || event.attemptedAt)+' · '+event.to+' — '+event.subject);
  }
}
function showReport(data) {
  report = data;
  showHistory();
  $('#remove').hidden = !current.expires;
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
  for (const selector of ['#school','#summary','#checks','#original','#history']) $(selector).replaceChildren();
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
    liveMail = data.liveMail;
    records = data.records;
    if (!staff) {
      records.sort((a,b) => Boolean(b.expires) - Boolean(a.expires));
      for (const r of records) r.status = sessionStorage.getItem('demo-'+r.id) || r.status;
    }
    $('#scope').textContent = (staff ? 'Staff inbox' : 'Demo queue') + (liveMail ? ' · Live email via Resend' : ' · Simulated email only');
    if (!staff) {
      uploads = Object.fromEntries(records.filter(r => uploads[r.id]).map(r => [r.id,uploads[r.id]]));
      sessionStorage.setItem('office-uploads',JSON.stringify(uploads));
    }
    queue();
    if (!records.length) notice.textContent = 'Add a transcript to start a review.';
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

import { missingItems, draftFor, approvedDraft } from './followup.js';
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
function canSend() {
  if (!recipient.validity.valid) return '';
  return approvedDraft({to:recipient.value.trim(),subject:subject.value,body:message.value},approved.checked);
}
function invalidate() {
  approved.checked = false;
  handoff.disabled = true;
  handoff.textContent = liveMail ? 'Send email' : 'Simulate send';
  $('#mail-status').textContent = liveMail ? 'This sends the approved message directly via Resend.' : 'Simulation only. No email will leave the portal.';
}
$('#draft').onclick = () => {
  $('#record-name').textContent = (report.applicant && report.applicant.name !== current.name ? report.applicant.name + ' · ' : '') + current.name + (staff ? '' : ' · Demo record');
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
  const draft = draftFor(selectedItems(), report.applicant);
  recipient.value = draft.to;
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
  handoff.disabled = !canSend();
  if (approved.checked && handoff.disabled) {
    approved.checked = false;
    $('#mail-status').textContent = 'Enter one valid email address, a subject and a message before approving.';
  }
};
let sending = false;
mail.oncancel = event => { if (sending) event.preventDefault(); };
handoff.onclick = async () => {
  if (sending || !canSend()) return;
  const status = $('#mail-status');
  if (current.expires && current.expires <= Date.now()) {
    invalidate();
    status.textContent = 'This submission expired. Refresh the queue.';
    return;
  }
  const draft = {to:recipient.value.trim(),subject:subject.value,body:message.value};
  sending = true;
  const controls = [recipient,subject,message,approved,$('#back'),$('#dismiss')];
  for (const control of controls) control.disabled = true;
  handoff.disabled = true;
  status.textContent = 'Sending…';
  try {
    if (liveMail) {
      const result = await api('send',{id:current.id,approved:true,...draft});
      report.history = result.history;
      current.lastMail = result.history.find(e => e.state === 'sent')?.sentAt;
      showHistory();
      queue();
      const event = result.history[0];
      if (!result.duplicate && event.state !== 'sent') {
        status.textContent = event.state === 'failed' ? 'Resend rejected this email. Check the address and sender configuration.' : 'Send unconfirmed. Check Resend before trying again.';
        return;
      }
      notice.textContent = result.duplicate ? 'Already sent. No duplicate email was sent.' : 'Email accepted by Resend · '+when(event.sentAt);
    } else {
      const entry = {state:'demo',expires:current.expires,attemptedAt:new Date().toISOString(),subject:current.expires ? 'Transcript follow-up' : draft.subject,to:current.expires ? 'Demo recipient' : draft.to};
      sessionStorage.setItem('mail-'+current.id,JSON.stringify([entry,...demoLog(current.id)].slice(0,20)));
      showHistory();
      queue();
      notice.textContent = 'Simulated send recorded. No email was sent.';
    }
    mail.close();
  } catch {
    status.textContent = 'Send unconfirmed. Refresh the queue and check Resend before retrying.';
  } finally {
    sending = false;
    for (const control of controls) control.disabled = false;
    approved.checked = false;
  }
};
$('#dismiss').onclick = () => mail.close();
mail.onclose = () => {
  for (const field of [recipient,subject,message,$('#other')]) field.value = '';
  $('#items').replaceChildren();
  $('#record-name').textContent = '';
  invalidate();
};

const intake = $('#intake');
const upload = $('#upload');
$('#add').onclick = () => {
  $('#upload-status').textContent = '';
  intake.showModal();
};
$('#close-intake').onclick = () => intake.close();
intake.onclose = () => upload.reset();
intake.oncancel = event => { if ($('#save').disabled) event.preventDefault(); };
upload.onsubmit = async event => {
  event.preventDefault();
  const file = $('#file').files[0];
  const type = file.name.split('.').pop().toLowerCase();
  const status = $('#upload-status');
  if (!staff && Object.keys(uploads).length >= 20) {
    status.textContent = 'Remove a demo file before adding another.';
    return;
  }
  if (!['txt','pdf'].includes(type) || !file.size || file.size > (type === 'pdf' ? 2097152 : 32000)) {
    status.textContent = 'Choose a nonempty PDF or TXT within the size limit.';
    return;
  }
  const applicant = {name:$('#full-name').value.trim(),email:$('#email').value.trim()};
  status.textContent = 'Adding file…';
  const controls = [...upload.elements,$('#close-intake')];
  for (const control of controls) control.disabled = true;
  try {
    const data = await new Promise((resolve,reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(',')[1]);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    const result = await api('upload',{type,data,applicant});
    if (result.token) {
      uploads[result.id] = result.token;
      sessionStorage.setItem('office-uploads',JSON.stringify(uploads));
    }
    intake.close();
    await refresh();
  } catch (error) { status.textContent = error.message; }
  finally { for (const control of controls) control.disabled = false; }
};
$('#remove').onclick = async () => {
  if (!current?.expires || !confirm('Delete this transcript, applicant details and email history?')) return;
  const id = current.id;
  try {
    await api('delete',{id});
    sessionStorage.removeItem('mail-'+id);
    sessionStorage.removeItem('demo-'+id);
    await refresh();
  } catch (error) { notice.textContent = error.message; }
};
