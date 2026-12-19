import { changeReview, pending, finalDecision } from './second-review.js';
const $ = selector => document.querySelector(selector);
let key = '';
let records = [];
let current;
let job;
let report;
let staff = false;
let liveMail = false;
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
  const r = await fetch('/api/office',{method:'POST',headers,body:JSON.stringify({action,...fields}),signal});
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || 'Request failed.');
  return data;
}
import {dashboard,metrics,deliveries} from './dashboard.js';

let filter = 'all';
const lookup = $('#lookup');
const filterButtons = new Map();
for (const [key,label] of Object.entries({...metrics,...deliveries})) {
  const button = add(Object.hasOwn(metrics,key) ? $('#stats') : $('#delivery-counts'),'button',label+' ');
  button.dataset.group = key;
  button.setAttribute('aria-controls','applicants');
  const count = add(button,Object.hasOwn(metrics,key) ? 'strong' : 'b','0');
  filterButtons.set(key,{button,count});
  button.onclick = () => {
    filter = filter === key ? 'all' : key;
    lookup.value = '';
    renderDashboard();
  };
}
lookup.oninput = renderDashboard;
$('#reset-filters').onclick = () => {
  filter = 'all';
  lookup.value = '';
  renderDashboard();
};
function view(overview) {
  $('#dashboard').hidden = !overview;
  $('#workspace').hidden = overview;
  $('#overview').setAttribute('aria-pressed',overview);
  $('#review').setAttribute('aria-pressed',!overview);
  $('h1').textContent = overview ? 'Admissions dashboard' : 'Transcript review';
  $('#subtitle').textContent = overview ? 'Track application reviews, final decisions and decision emails.' : 'Check course records and resolve missing details.';
}
$('#overview').onclick = ()=>view(true);
$('#review').onclick = ()=>view(false);
function renderDashboard() {
  const {rows,count} = dashboard(records,(id,outcome)=>liveMail ? null : demoLog(id).find(e=>e.outcome===outcome));
  for (const [key,controls] of filterButtons) {
    controls.count.textContent = count[key];
    controls.button.setAttribute('aria-pressed',filter === key);
  }
  const query = lookup.value.trim().toLowerCase();
  const table = $('#applicants');
  table.replaceChildren();
  for (const {record,group,stage,delivery,time} of rows) {
    if (filter!=='all' && filter!==group && filter!==delivery) continue;
    if (query && !(record.name+' '+record.school).toLowerCase().includes(query)) continue;
    const row = add(table,'tr','');
    const person = add(row,'td','');
    const open = add(person,'button',record.name);
    add(person,'span',record.school);
    open.onclick = () => {
      view(false);
      if (record !== current || !report) select(record);
      $('#workspace section').focus();
    };
    function cell(title,value,category) {
      const td = add(row,'td','');
      td.dataset.title = title;
      if (category) {
        const badge = add(td,'span',value);
        badge.className = 'pill';
        badge.dataset.group = category;
      } else td.textContent = value;
      return td;
    }
    const progress = cell('Review status',stage);
    if (pending(record.secondReview)) add(progress,'span','Awaiting '+record.secondReview.reviewer);
    cell('Final decision',record.decision ? metrics[group] : group==='ready' ? 'Awaiting decision' : 'Pending',group);
    const label = delivery==='sent' && !staff ? 'Sent (demo)' : deliveries[delivery];
    const email = cell('Decision email',delivery ? label : 'No decision yet',delivery);
    if (time) add(email,'span',when(time));
  }
  $('#listing').textContent = (filter==='all' ? 'All applicants' : metrics[filter] || 'Decision emails · '+deliveries[filter])+' ('+table.childElementCount+')';
  $('#no-results').hidden = Boolean(table.childElementCount) || !records.length;
}
function nextRecord() {
  const start = records.indexOf(current)+1;
  return [...records.slice(start),...records.slice(0,start)].find(r => r !== current && r.status === 'Unreviewed' && !pending(r.secondReview));
}
$('#next').onclick = () => { if (nextRecord()) select(nextRecord()); };
function queue() {
  renderDashboard();
  $('#next').disabled = !nextRecord();
  $('#queue').replaceChildren();
  for (const record of records) {
    const button = add($('#queue'),'button',record.name);
    button.setAttribute('aria-current',record === current);
    add(button,'span',record.school);
    add(button,'span',record.type.toUpperCase()+' · '+record.status);
    if (record.decision) add(button,'span','Final · '+record.decision.outcome);
    if (record.secondReview) {
      const waiting = pending(record.secondReview);
      const label = add(button,'span',(waiting ? 'Awaiting ' : 'Second review complete · ')+record.secondReview.reviewer);
      if (waiting) label.className = 'waiting';
    }
    const simulated = !liveMail && demoLog(record.id)[0];
    if (record.lastMail) add(button,'span',(staff ? 'Sent · ' : 'Sent (demo) · ')+when(record.lastMail));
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
    add(box,'p',(event.fixture ? 'Sample history · '+deliveries[event.state]+' (demo)' : labels[event.state])+' · '+when(event.sentAt || event.attemptedAt)+' · '+event.to+' — '+(event.outcome ? event.outcome+' · ' : '')+event.subject);
  }
}
function showPolicies({references,policyStatus}) {
  const messages = {
    disabled:'Policy search is off. Verify requirements manually.',
    unavailable:'Policy search unavailable. Verify requirements manually.',
    partial:'Only some policies could be verified. Check the remaining requirements manually.',
    ready:references.length ? 'Fall 2027 · Fictional policies retrieved from OpenAI. Check the source before requesting documents.'
      : 'No matching policy gaps found. Verify the original transcript.',
  };
  $('#policy-status').textContent = messages[policyStatus];
  const box = $('#references');
  box.replaceChildren();
  for (const {id,title,quote,agentSelected} of references) {
    const item = add(box,'details','');
    const summary = add(item,'summary',id+' · '+title);
    add(summary,'span',agentSelected ? 'Reader reference' : 'Checklist reference');
    add(item,'p',quote);
  }
}

function showReport(data) {
  showPolicies(data);
  report = data;
  if (!staff && data.decision) current.decision = data.decision;
  if (staff) {
    current.decisionMail = data.history.find(e=>e.outcome && e.outcome===data.decision?.outcome);
    Object.assign(current,{status:data.status,revision:data.revision,decision:data.decision,secondReview:data.secondReview});
    queue();
  }
  showSecondReview();
  showHistory();
  $('#school').textContent = current.name+' · '+current.school;
  $('#mode').textContent = data.model ? (data.engine || data.mode)+' · '+data.model : data.mode;
  $('#summary').textContent = data.rows.length+' course entries · '+(data.gpa || 'Cumulative GPA unavailable');
  $('#heading').textContent = data.checks.length ? 'Items to verify ('+data.checks.length+')' : 'No gaps detected in extracted fields';
  $('#checks').replaceChildren();
  for (const check of data.checks) add($('#checks'),'li',check);
  $('#original').hidden = true;
  $('#original').textContent = data.text;
  $('#source').textContent = data.text ? 'Show original' : 'Download original PDF';
  $('#report tbody').replaceChildren();
  for (const row of data.rows) {
    const tr = add($('#report tbody'),'tr','');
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
  $('#decision-form').reset();
  $('#decision-help').textContent = '';
  report = null;
  for (const selector of ['#references','#policy-status','#officer-summary','#proposed','#basis','#school','#summary','#checks','#original','#history','#second-details']) $(selector).replaceChildren();
  $('#report tbody').replaceChildren();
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
  $('#dashboard-status').textContent = notice.textContent = 'Refreshing queue…';
  current = null;
  records = [];
  queue();
  $('#scope').textContent = '';
  $('#synced').textContent = '';
  $('#total').textContent = '';
  $('#login').textContent = key ? 'Return to demo' : 'Staff sign in ↗';
  try {
    const data = await api('list',{},signal);
    if (signal.aborted) return;
    if (staff !== data.staff) {
      lookup.value = '';
      filter = 'all';
    }
    staff = data.staff;
    liveMail = data.liveMail;
    records = data.records;
    if (!staff) {
      records.sort((a,b)=>a.name.localeCompare(b.name));
      for (const r of records) {
        r.decision ??= JSON.parse(sessionStorage.getItem('decision-'+r.id) || 'null');
        r.status = sessionStorage.getItem('demo-'+r.id) || r.status;
        const savedReview = sessionStorage.getItem('second-'+r.id);
        if (savedReview !== null) r.secondReview = JSON.parse(savedReview);
      }
    }
    $('#legend').textContent = staff
      ? 'Select an applicant to open their transcript. Sent means Resend accepted the email. Simulated messages stay in this tab.'
      : 'All demo email history is fictional. Sent shows sample records. Simulated shows your activity in this tab. No email leaves the demo.';
    $('#delivery b').textContent = staff ? 'Decision emails' : 'Decision emails · Demo';
    $('#scope').textContent = (staff ? 'Staff inbox' : 'Demo queue') + (liveMail ? ' · Live email via Resend' : ' · Simulated email only');
    $('#total').textContent = records.length;
    $('#synced').textContent = 'SQLite · Last checked ' + new Date().toLocaleTimeString();
    queue();
    $('#dashboard-status').textContent = records.length ? '' : 'No applicants in this queue.';
    if (!records.length) notice.textContent = 'No transcripts in the repository. Refresh the queue to check for new records.';
    else notice.textContent = 'Select a transcript to review. Only the selected document is sent to the configured model.';
  } catch (e) { if (!signal.aborted) $('#dashboard-status').textContent = notice.textContent = e.message; }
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
    if (staff) Object.assign(record,await api('status',{id:record.id,status,revision:record.revision},signal));
    else sessionStorage.setItem('demo-'+record.id,status);
    if (signal.aborted) return;
    record.status = status;
    showDecision();
    queue();
    notice.textContent = record.name+' · '+status;
  } catch (e) { if (!signal.aborted) notice.textContent = e.message; }
  finally {
    buttons.forEach(b => b.disabled = false);
    $('#complete').disabled = pending(current?.secondReview);
  }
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
dialog.onclose = () => dialog.querySelector('form').reset();
dialog.querySelector('form').onsubmit = event => {
  event.preventDefault();
  key = dialog.querySelector('form input').value;
  dialog.close();
  refresh();
};
refresh();

import { missingItems, approvedDraft, matchesDecision } from './followup.js';
const mail = $('#mail');
const approved = $('#approved');
const recipient = $('#recipient');
const subject = $('#subject');
const message = $('#message');
const handoff = $('#handoff');
let decisionMail = false;
function selectedItems() {
  const choices = [...$('#items').querySelectorAll('input:checked')].map(box => box.value);
  const other = $('#other').value.trim();
  return other ? [...choices,other] : choices;
}
function updateSelection() {
  $('#generate').disabled = !selectedItems().length;
}
function canSend() {
  if (!recipient.validity.valid || (decisionMail && !matchesDecision(current.decision.outcome,message.value))) return false;
  return approvedDraft({to:recipient.value.trim(),subject:subject.value,body:message.value},approved.checked);
}
function invalidate() {
  approved.checked = false;
  handoff.disabled = true;
  handoff.textContent = liveMail ? 'Send email' : 'Simulate send';
  $('#mail-status').textContent = liveMail ? 'This sends the approved message directly via Resend.' : 'Simulation only. No email will leave the portal.';
}
$('#draft').onclick = () => {
  if (current.decision) return;
  $('#email-title').textContent = 'Applicant follow-up';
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
  $('#draft-info').textContent = 'When enabled, OpenAI receives the selected items only. Leave personal details out of custom items.';
  updateSelection();
  mail.showModal();
};
$('#pick').oninput = updateSelection;
let drafting;
function fillDraft(draft) {
    recipient.value = draft.to;
    subject.value = draft.subject;
    message.value = draft.body;
    $('#draft-mode').textContent = draft.mode+' ·';
    invalidate();
    $('#pick').hidden = true;
    $('#edit').hidden = false;
    mail.scrollTop = 0;
    recipient.focus();
}
async function draftDecision() {
  if (!current.decision || drafting || mail.open) return;
  decisionMail = true;
  const info = $('#letter-info');
  info.hidden = false;
  info.textContent = 'Preparing your decision email for review…';
  $('#email-title').textContent = 'Decision email';
  $('#record-name').textContent = current.name+' · Final decision · '+current.decision.outcome;
  $('#pick').hidden = true;
  $('#edit').hidden = true;
  $('#back').hidden = true;
  recipient.readOnly = true;
  mail.showModal();
  const controller = drafting = new AbortController();
  try {
    const draft = await api('decisionDraft',{id:current.id,demoOutcome:staff ? undefined : current.decision.outcome},controller.signal);
    if (controller.signal.aborted) return;
    if (draft.outcome !== current.decision.outcome) throw Error('Decision changed. Refresh the queue.');
    $('#email-title').textContent = draft.label+' email';
    info.textContent = 'Keep the decision paragraph intact. Review the recipient, subject and wording before approving.';
    fillDraft(draft);
  } catch (error) {
    if (!controller.signal.aborted) info.textContent = error.message+' Close and retry from the final decision panel.';
  } finally {
    if (drafting === controller) drafting = null;
  }
}
$('#decision-draft').onclick = draftDecision;
$('#generate').onclick = async () => {
  const items = selectedItems();
  if (drafting || !items.length) return;
  const controller = drafting = new AbortController();
  const controls = document.querySelectorAll('#pick input,#generate');
  for (const control of controls) control.disabled = true;
  $('#draft-info').textContent = 'Preparing a draft for staff review…';
  try {
    const draft = await api('draft',{id:current.id,items},controller.signal);
    if (controller.signal.aborted) return;
    fillDraft(draft);
  } catch (error) {
    if (!controller.signal.aborted) $('#draft-info').textContent = error.message;
  } finally {
    if (drafting === controller) {
      drafting = null;
      for (const control of controls) control.disabled = false;
      updateSelection();
      if ($('#pick').hidden) $('#draft-info').textContent = 'OpenAI drafting uses only the selected items when enabled.';
    }
  }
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
    $('#mail-status').textContent = decisionMail && !matchesDecision(current.decision.outcome,message.value)
      ? 'Restore the original decision paragraph or close and reopen the draft.' : 'Enter one valid email address, a subject and a message before approving.';
  }
};
let sending = false;
mail.oncancel = event => { if (sending) event.preventDefault(); };
handoff.onclick = async () => {
  if (sending || !canSend()) return;
  const status = $('#mail-status');
  const draft = {to:recipient.value.trim(),subject:subject.value,body:message.value};
  sending = true;
  const controls = [recipient,subject,message,approved,$('#back'),$('#dismiss')];
  for (const control of controls) control.disabled = true;
  handoff.disabled = true;
  status.textContent = 'Sending…';
  try {
    if (liveMail) {
      const result = await api('send',{id:current.id,kind:decisionMail ? 'decision' : 'followup',revision:current.revision,approved:true,...draft});
      report.history = result.history;
      current.decisionMail = result.history.find(e=>e.outcome && e.outcome===current.decision?.outcome);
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
      const entry = {state:'demo',outcome:decisionMail ? current.decision.outcome : undefined,attemptedAt:new Date().toISOString(),subject:draft.subject,to:draft.to};
      sessionStorage.setItem('mail-'+current.id,JSON.stringify([entry,...demoLog(current.id)].slice(0,20)));
      showHistory();
      queue();
      notice.textContent = 'Simulated send recorded. No email was sent.';
    }
    showDecision();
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
  decisionMail = false;
  recipient.readOnly = false;
  $('#letter-info').hidden = true;
  $('#back').hidden = false;
  drafting?.abort();
  drafting = null;
  $('#other').disabled = false;
  for (const field of [recipient,subject,message,$('#other')]) field.value = '';
  $('#items').replaceChildren();
  $('#record-name').textContent = '';
  invalidate();
};

const reviewDialog = $('#review-dialog');
const reviewForm = $('#review-form');
function showSecondReview() {
  showDecision();
  const review = current.secondReview;
  const waiting = pending(review);
  const details = $('#second-details');
  details.replaceChildren();
  $('#assign').hidden = Boolean(review?.completedAt || current.decision);
  $('#assign').textContent = waiting ? 'Edit assignment' : 'Add second reviewer';
  $('#pending-actions').hidden = !waiting;
  $('#complete').disabled = waiting;
  if (!review) return;
  add(details,'p',(waiting ? 'Awaiting ' : 'Reviewed by ')+review.reviewer);
  add(details,'p','Requested '+when(review.requestedAt),'note');
  if (review.note) add(details,'p',review.note);
  if (waiting) {
    add(details,'p','Record feedback or cancel this request before marking the transcript reviewed.','note');
  } else {
    add(details,'p','Feedback recorded '+when(review.completedAt),'note');
    add(details,'p',review.feedback);
  }
}

function openReview(operation) {
  const review = current.secondReview;
  const responding = operation === 'complete';
  reviewForm.dataset.operation = operation;
  $('#review-heading').textContent = responding ? 'Record second review' : $('#assign').textContent;
  $('#review-context').textContent = current.name + (responding ? ' · '+review.reviewer+'\n'+review.note : '');
  $('#reviewer-label').hidden = responding;
  $('#reviewer').disabled = responding;
  $('#reviewer').value = review?.reviewer || '';
  $('#review-note').value = responding ? '' : review?.note || '';
  $('#review-note').required = responding;
  $('#note-label').textContent = responding ? 'Reviewer feedback' : 'What should they check? (optional)';
  $('#save-review').textContent = responding ? 'Complete second review' : review ? 'Save changes' : 'Request second review';
  $('#review-help').textContent = (staff ? 'Visible to staff in the shared queue. ' : 'This demo stays in this tab. ')+
    (responding ? 'Only record feedback from the named reviewer.' : 'No invitation email is sent.');
  $('#review-error').textContent = '';
  reviewDialog.showModal();
  $(responding ? '#review-note' : '#reviewer').focus();
}

async function saveReview(change) {
  const record = current;
  const signal = job.signal;
  const controls = [$('#save-review'),$('#close-review'),$('#cancel-request'),$('#respond'),$('#assign')];
  controls.forEach(b => b.disabled = true);
  try {
    if (staff) {
      const result = await api('secondReview',{id:record.id,revision:record.revision,...change},signal);
      if (signal.aborted) return;
      Object.assign(record,result);
    } else {
      const review = changeReview(record.secondReview,change);
      sessionStorage.setItem('second-'+record.id,JSON.stringify(review));
      record.secondReview = review;
      if (pending(review) && record.status === 'Reviewed') {
        record.status = 'Unreviewed';
        sessionStorage.setItem('demo-'+record.id,record.status);
      }
    }
    reviewDialog.close();
    queue();
    showSecondReview();
    notice.textContent = change.operation === 'cancel' ? 'Second review canceled.' : '';
  } catch (error) {
    if (!signal.aborted) $(reviewDialog.open ? '#review-error' : '#notice').textContent = error.message;
  } finally {
    controls.forEach(b => b.disabled = false);
  }
}
$('#assign').onclick = () => openReview('assign');
$('#respond').onclick = () => openReview('complete');
$('#cancel-request').onclick = () => {
  if (confirm('Cancel the second review request for '+current.name+'?')) saveReview({operation:'cancel'});
};
$('#close-review').onclick = () => reviewDialog.close();
reviewDialog.oncancel = event => { if ($('#save-review').disabled) event.preventDefault(); };
reviewDialog.onclose = () => {
  reviewForm.reset();
  $('#review-context').textContent = '';
};
reviewForm.onsubmit = event => {
  event.preventDefault();
  const operation = reviewForm.dataset.operation;
  const note = $('#review-note').value;
  saveReview(operation === 'complete' ? {operation,feedback:note} : {operation,reviewer:$('#reviewer').value,note});
};


function showDecision() {
  const {decision,status,secondReview} = current;
  const waiting = pending(secondReview);
  const labels = {ready:'Ready for staff review',followUp:'Follow-up suggested',second:'Second review suggested',manual:'Manual verification needed'};
  const advice = report.admissions;
  $('#recommendation').hidden = !advice || Boolean(decision);
  $('#proposed').textContent = advice?.outcome ? 'AI recommendation · '+advice.outcome : 'Manual admissions review';
  $('#basis').textContent = advice?.reason || '';
  $('#suggestion').textContent = waiting ? 'Awaiting second review' : labels[report.suggestion];
  $('#officer-summary').textContent = advice?.outcome && !decision
    ? 'Confirm the original transcript and review the full application before deciding.' : report.officerSummary;
  $('#route-help').textContent = waiting ? 'Review the feedback before closing this record.' :
    report.suggestion === 'manual' ? 'Check the original and applicable policies manually.' :
    'Verify the evidence independently. Only an officer can record a final decision.';
  $('.actions').hidden = Boolean(decision);
  $('#draft').hidden = Boolean(decision);
  const logged = report.history.find(e=>e.outcome && ['sent','unknown','pending'].includes(e.state));
  const simulated = !liveMail && demoLog(current.id).find(e=>e.outcome);
  $('#decision-draft').hidden = !decision || Boolean(logged || simulated);
  const delivery = logged?.fixture ? 'Sample email · '+deliveries[logged.state]+' (demo) · '+when(logged.sentAt || logged.attemptedAt)
    : logged ? (logged.state==='sent' ? 'Email accepted by Resend · '+when(logged.sentAt) : 'Send unconfirmed. Check Resend before retrying.')
    : simulated ? 'Simulated email · '+when(simulated.attemptedAt)
    : report.history.some(e=>e.fixture && e.outcome && e.state==='failed') ? 'Sample send failed. Open a new draft to simulate a retry.'
    : 'Email awaiting staff review.';
  $('#decision-form').hidden = Boolean(decision || waiting || status !== 'Reviewed');
  if (decision) {
    $('#suggestion').textContent = 'Final decision · '+metrics[decision.outcome];
    $('#officer-summary').textContent = decision.reason;
    $('#route-help').textContent = delivery;
  }
  $('#decision-help').textContent = decision
    ? decision.outcome+' · '+decision.reviewer+' · '+when(decision.recordedAt)+' — '+decision.reason+' · '+delivery
    : waiting || status !== 'Reviewed' ? 'Finish the transcript review and mark it reviewed to enable a staff decision.'
    : (staff ? 'Saved to the staff record.' : 'Simulation saved in this tab.')+' Recording the decision locks the review and opens a draft. Sending requires separate approval.';
}

const decisionForm = $('#decision-form');
decisionForm.oninput = event => {
  if (event.target !== $('#confirm-decision')) $('#confirm-decision').checked = false;
};
decisionForm.onsubmit = async event => {
  event.preventDefault();
  const record = current;
  const signal = job.signal;
  const input = {outcome:$('#outcome').value,reviewer:$('#decider').value,reason:$('#reason').value,confirmed:$('#confirm-decision').checked};
  const save = $('#record-decision');
  save.disabled = true;
  try {
    const decision = finalDecision(record,input);
    if (!confirm('Record '+decision.outcome+' for '+record.name+'? This will lock the review.')) return;
    if (staff) Object.assign(record,await api('decision',{id:record.id,revision:record.revision,...input},signal));
    else {
      sessionStorage.setItem('decision-'+record.id,JSON.stringify(decision));
      record.decision = decision;
    }
    if (signal.aborted) return;
    decisionForm.reset();
    showSecondReview();
    queue();
    notice.textContent = 'Decision recorded. No email was sent.';
    await draftDecision();
  } catch (error) {
    if (!signal.aborted) $('#decision-help').textContent = error.message;
  } finally { save.disabled = false; }
};
