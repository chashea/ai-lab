import {summarizeChanges} from './changes.js';
import {corrected} from './corrected.js';
import { changeReview, pending, finalDecision } from './second-review.js';
const $ = selector => document.querySelector(selector);
let key = '';
let records = [];
let current;
let job;
let report;
let staff = false;
let azure = false;
const siteMode=document.documentElement.hasAttribute('data-local-office');
const cloudMode=document.documentElement.hasAttribute('data-cloud-office');
if (siteMode || cloudMode) $('#login').hidden=true;

const when = value => new Date(value).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'long'});
const demoLog = id => JSON.parse(sessionStorage.getItem('portal-'+id) || '[]')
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
  if (siteMode || cloudMode) headers['X-Shea-Office']='1';
  let r;
  try {
    r=await fetch(siteMode ? 'http://127.0.0.1:3100/api/site' : '/api/office',{
      method:'POST',headers,body:JSON.stringify({action,...fields}),signal,
      credentials:cloudMode ? 'same-origin' : 'omit',redirect:'error',referrerPolicy:'no-referrer',cache:'no-store'});
  } catch(error) {
    if(cloudMode && !signal?.aborted)throw Error('Office unavailable. Reload the page to refresh your sign-in.');
    if(!siteMode || signal?.aborted)throw error;
    throw Error('Cannot reach the local office. Open this Site on the Mac running the admissions service, allow local network access and select Refresh queue.');
  }
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || 'Request failed.');
  if (siteMode && action==='list' && (!data.staff || !data.localSite)) throw Error('Unexpected local office configuration.');
  return data;
}
import {dashboard,metrics,deliveries,followups,gapLabels,demoFollowup} from './dashboard.js';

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
let showAreas;
async function showPerformance(){
  view('performance');
  try{await (await import('./performance.js')).performanceTab(api);}
  catch{$('#ai-message').textContent='Performance unavailable. Reload this page to try again.';}
}
if(cloudMode){
  $('#ai-view').hidden=false;
  $('#ai-view').onclick=showPerformance;
  $('#outreach').hidden=false;
  $('#outreach').onclick=async()=>{
    if(!showAreas){
      try {
        const {createRecruitment}=await import('./recruitment.js');
        showAreas=createRecruitment($('#recruitment'));
      } catch {
        $('#synced').textContent='Recruitment unavailable. Reload the page to try again.';
        return;
      }
    }
    view('areas');
    showAreas(records);
  };
}
function view(overview) {
  const areas=overview==='areas',analytics=overview==='performance';
  $('#ai-performance').hidden=!analytics;
  $('#ai-view').setAttribute('aria-pressed',analytics);
  $('#recruitment').hidden=!areas;
  $('#outreach').setAttribute('aria-pressed',areas);
  $('#dashboard').hidden = analytics || areas || !overview;
  $('#workspace').hidden = Boolean(overview);
  $('#overview').setAttribute('aria-pressed',overview===true);
  $('#review').setAttribute('aria-pressed',!overview);
  $('h1').textContent = analytics ? 'AI Performance' : areas ? 'Recruitment geography' : overview ? 'Admissions dashboard' : 'Transcript review';
  $('#subtitle').textContent = analytics ? 'Compare reviews with officer decisions and manage approved guidance.' : areas ? 'See where applicants live and plan your next school visits.' : overview ? 'Track application reviews, final decisions and portal updates.' : 'Check course records and resolve missing details.';
}
$('#overview').onclick = ()=>view(true);
$('#review').onclick = ()=>view(false);
function reviewState(check) {
  if (!check.completed) return 'Re-review in progress';
  if (check.route==='ready') return 'Ready for officer review';
  if (check.route==='followUp') return 'Re-review complete · Gaps remain';
  return 'Re-review complete · Manual check needed';
}
function showAlerts() {
  const box = $('#alerts');
  box.replaceChildren();
  for (const record of records) {
    const check=record.recheck;
    if (!check || check.acknowledged) continue;
    const line=add(box,'div','');
    add(line,'strong',record.name+' · '+reviewState(check));
    add(line,'span',check.documents+' · '+when(check.completed || check.received));
    if (!check.completed) continue;
    const open=add(line,'button','Open review');
    open.onclick=()=>{view(false);select(record);};
    const dismiss=add(line,'button','Mark read');
    dismiss.onclick=async()=>{
      dismiss.disabled=true;
      try {
        if (staff) await api('acknowledge',{id:record.id,seq:check.seq});
        else sessionStorage.setItem('recheck-'+record.id,JSON.stringify({...check,acknowledged:true}));
        check.acknowledged=true;
        queue();
      } catch(error) {dismiss.disabled=false;add(line,'span',error.message);}
    };
  }
}
function demoDraft(record) {
  const saved=JSON.parse(sessionStorage.getItem('pending-draft-'+record.id) || 'null');
  return demoFollowup(record,demoLog(record.id),saved,missingItems(corrected.partial));
}

function renderFollowups() {
  const {approvals,missing}=followups(records);
  function render(list,total,entries,approval) {
    total.textContent=entries.length;
    list.replaceChildren();
    if (!entries.length) add(list,'li',approval ? 'No drafts awaiting approval.' : 'No outstanding document requests.');
    for (const record of entries) {
      const row=add(list,'li','');
      const info=add(row,'div','');
      add(info,'strong',record.name);
      const gaps=record.gaps?.join(' · ') || 'Document request';
      add(info,'span',approval ? (record.recheck ? 'After resubmission' : 'Initial request') : gaps);
      const open=add(row,'button',approval ? 'Review draft' : 'Open file');
      open.setAttribute('aria-label',open.textContent+' for '+record.name);
      open.onclick=async()=>{
        view(false);
        $('#workspace section').focus();
        await select(record);
        if (approval && current===record && report && !$('#workspace').hidden) {
          if (!$('#return-draft').hidden) $('#review-return').click();
          else notice.textContent='This draft is no longer pending. Check the latest review.';
        }
      };
    }
  }
  render($('#approvals'),$('#approval-total'),approvals,true);
  render($('#missing-docs'),$('#missing-total'),missing,false);
}

function renderDashboard() {
  renderFollowups();
  const {rows,count} = dashboard(records);
  for (const [key,controls] of filterButtons) {
    controls.count.textContent = count[key];
    controls.button.setAttribute('aria-pressed',filter === key);
  }
  const query = lookup.value.trim().toLowerCase();
  const table = $('#applicants');
  table.replaceChildren();
  for (const {record,group,stage,delivery,time} of rows) {
    if (filter!=='all' && filter!==group && filter!==delivery) continue;
    if (query && !([record.name,record.school,record.intendedMajor].join(' ')).toLowerCase().includes(query)) continue;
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
    cell('Intended major',record.intendedMajor || 'Not provided');
    const scores = cell('Test scores','SAT '+(record.sat ?? 'Not submitted'));
    add(scores,'span','ACT '+(record.act ?? 'Not submitted'));
    const progress = cell('Review status',stage);
    if (pending(record.secondReview)) add(progress,'span','Awaiting '+record.secondReview.reviewer);
    cell('Final decision',record.decision ? metrics[group] : group==='ready' ? 'Awaiting decision' : 'Pending',group);
    const portalCell = cell('Portal status',deliveries[delivery],delivery);
    if (time) add(portalCell,'span',when(time));
  }
  $('#listing').textContent = (filter==='all' ? 'All applicants' : metrics[filter] || 'Applicant portal · '+deliveries[filter])+' ('+table.childElementCount+')';
  $('#no-results').hidden = Boolean(table.childElementCount) || !records.length;
}
function nextRecord() {
  const start = records.indexOf(current)+1;
  return [...records.slice(start),...records.slice(0,start)].find(r => r !== current && r.status === 'Unreviewed' && !pending(r.secondReview));
}
$('#next').onclick = () => { if (nextRecord()) select(nextRecord()); };
function queue() {
  if(showAreas && !$('#recruitment').hidden)showAreas(records);
  if (!staff) for (const r of records) demoDraft(r);
  showAlerts();
  renderDashboard();
  $('#next').disabled = !nextRecord();
  $('#queue').replaceChildren();
  for (const record of records) {
    const button = add($('#queue'),'button',record.name);
    button.setAttribute('aria-current',record === current);
    add(button,'span',record.school);
    add(button,'span',record.intendedMajor || 'Major not provided');
    add(button,'span',record.type.toUpperCase()+' · '+record.status);
    if (record.recheck && !record.recheck.acknowledged) add(button,'span',reviewState(record.recheck));
    if (record.decision) add(button,'span','Final · '+record.decision.outcome);
    if (record.secondReview) {
      const waiting = pending(record.secondReview);
      const label = add(button,'span',(waiting ? 'Awaiting ' : 'Second review complete · ')+record.secondReview.reviewer);
      if (waiting) label.className = 'waiting';
    }
    add(button,'span','Portal · '+(record.portal?.status || 'Application received'));
    button.onclick = () => select(record);
  }
}
function showHistory() {
  const box = $('#history');
  box.replaceChildren();
  $('#resubmit').hidden = (staff && !azure && !siteMode) || current.portal?.kind!=='followup' || !corrected[current.id] || Boolean(current.decision || (current.recheck && !current.recheck.partial));
  $('#partial').hidden=$('#resubmit').hidden || current.id!=='sample-2' || Boolean(current.recheck);
  const banner=$('#reviewed-docs');
  banner.hidden=!current.recheck;
  if (current.recheck) banner.textContent=current.recheck.documents+' received · '+when(current.recheck.received)+' · '+reviewState(current.recheck)+'. Verify the submission against your request before posting a new status.';
  const events = [...(staff ? [] : demoLog(current.id)),...report.history];
  $('#portal-state').textContent = (events[0]?.status || 'Application received')+' · '+when(events[0]?.postedAt || current.receivedAt);
  for (const event of events) {
    const item=add(box,'details','');
    add(item,'summary',event.subject+' · '+when(event.postedAt));
    add(item,'strong',event.status);
    add(item,'p',event.body);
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

function showEvidence(data,row) {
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
}

function showActivities(data) {
  const list = $('#activity-list');
  list.replaceChildren();
  $('#activities').hidden = !data.activities?.length;
  const check = data.activityCheck;
  if (check) {
    const source = check.mode === 'OpenAI' ? 'OpenAI' : 'Local checklist';
    const flagged = check.entries.some(item=>item.missing.length || item.repeated);
    add(list,'p',source+' · '+(flagged ? 'Check the flagged entries below.' : 'All fields present. No duplicate entries found.'),'activity-check');
  }
  for (const [index,item] of (data.activities || []).entries()) {
    const entry = add(list,'div','');
    const link = add(entry,'button',item.organization || 'View activity');
    link.onclick = () => showEvidence(data,item);
    add(entry,'span',[item.role,item.dates].filter(Boolean).join(' · '));
    if (item.description) add(entry,'p',item.description);
    const finding = check?.entries[index];
    if (finding?.missing.length) add(entry,'strong','Missing '+finding.missing.join(', '));
    if (finding?.repeated) add(entry,'strong','Possible duplicate. Check the source.');
  }
}

function showEssay(essay) {
  const panel = $('#essay-review');
  panel.replaceChildren();
  if (!essay) {
    add(panel,'p','No essay on file. No findings to review.').className = 'note';
    return;
  }
  const {prompt,body,findings} = essay;
  add(panel,'p',prompt).className = 'essay-prompt';
  if (!findings) {
    add(panel,'b','AI findings unavailable. Review the original essay below.');
    add(panel,'p',body).className = 'essay-body';
    return;
  }
  add(panel,'h4','AI findings for officer review');
  add(panel,'p',findings.summary);
  for (const [label,quote] of [['What the student did',findings.action],['What the student learned',findings.reflection]]) {
    add(panel,'b',label);
    add(panel,'blockquote','“'+quote+'”');
  }
  add(panel,'b','Suggested follow-up question');
  add(panel,'p',findings.question);
  const full = add(panel,'details','');
  add(full,'summary','Read full essay with highlighted passages');
  const source = add(full,'p','');
  source.className = 'essay-body';
  let offset = 0;
  for (const quote of [findings.action,findings.reflection].sort((a,b)=>body.indexOf(a)-body.indexOf(b))) {
    const start = body.indexOf(quote,offset);
    if (start<0) continue;
    source.append(body.slice(offset,start));
    add(source,'mark',quote);
    offset = start+quote.length;
  }
  source.append(body.slice(offset));
  add(panel,'p','SU-205 counts a cited action and reflection together as one source. Verify both passages.').className = 'note';
}

function showTeachers(letters = []) {
  const list = $('#teacher-list');
  list.replaceChildren();
  $('#teacher-note').textContent = letters.length
    ? 'Under SU-205, a cited classroom example can count once across all letters.'
    : 'No teacher references on file. They are optional.';
  for (const {teacher,course,body,quote} of letters) {
    const card = add(list,'article','');
    add(card,'h4',teacher+' · '+course);
    if (quote) {
      add(card,'span','AI-selected excerpt');
      add(card,'blockquote','“'+quote+'”');
      const details = add(card,'details','');
      add(details,'summary','Read full reference');
      add(details,'p',body);
    } else add(card,'p',body);
  }
}

function showComparison(summary) {
  const panel=$('#comparison');
  panel.replaceChildren();
  panel.hidden=!summary;
  if (!summary) return;
  add(panel,'small','RESUBMISSION SUMMARY');
  function list(title,items) {
    if (!items.length) return;
    add(panel,'h3',title);
    const ul=add(panel,'ul','');
    for (const item of items) add(ul,'li',item);
  }
  list('What changed',summary.changes);
  list('Still missing',summary.missing.length ? summary.missing : [
    summary.verify.length ? 'No specific gaps confirmed. Verify completeness manually.' :
      'No missing transcript fields detected. Check any additional requests.']);
  list('Officer checks',summary.verify);
  add(panel,'h3','Recommendation');
  add(panel,'p',summary.recommendation);
  if (summary.route) add(panel,'strong',summary.route);
}

function showReport(data) {
  showComparison(data.comparison);
  showEssay(data.essay);
  showTeachers(data.teacherLetters);
  showActivities(data);
  showPolicies(data);
  report = data;
  if (!staff && data.decision) current.decision = data.decision;
  if (staff) {
    current.approval=Boolean(data.followupDraft);
    current.gaps=gapLabels(missingItems(data));
    current.portal = data.history[0];
    Object.assign(current,{status:data.status,revision:data.revision,decision:data.decision,secondReview:data.secondReview});
    queue();
  }
  showSecondReview();
  showHistory();
  $('#school').textContent = current.name+' · '+current.school;
  $('#mode').textContent = data.model ? (data.engine || data.mode)+' · '+data.model : data.mode;
  $('#major').textContent = 'Intended major · '+(current.intendedMajor || 'Not provided');
  const scores = $('#test-scores');
  scores.replaceChildren();
  for (const [label,value,max] of [['SAT',current.sat,1600],['ACT',current.act,36]]) {
    const item = add(scores,'span','');
    add(item,'b',label+' ');
    item.append(value == null ? 'Not submitted' : value+' / '+max);
  }
  $('#summary').textContent = data.gpa || 'Cumulative GPA unavailable';
  const courses = add($('#summary'),'button',data.rows.length+' course entries');
  courses.type = 'button';
  courses.onclick = ()=>$('#course-record').focus();
  if (data.essay) {
    const link = add($('#summary'),'button',data.essay.findings ? 'Essay findings' : 'Read essay');
    link.type = 'button';
    link.onclick = ()=>$('#student-essay').focus();
  }
  const count = data.teacherLetters?.length || 0;
  if (count) {
    const link = add($('#summary'),'button',count+' teacher reference'+(count===1?'':'s'));
    link.type = 'button';
    link.onclick = ()=>$('#teacher-references').focus();
  }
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
    source.onclick = () => showEvidence(data,row);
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
  $('#ai-feedback').hidden=true;
  $('#decision-form').reset();
  $('#decision-help').textContent = '';
  report = null;
  for (const selector of ['#major','#test-scores','#teacher-list','#essay-review','#impact','#activity-list','#references','#policy-status','#officer-summary','#proposed','#basis','#school','#summary','#checks','#original','#history','#second-details']) $(selector).replaceChildren();
  $('#report tbody').replaceChildren();
  return job.signal;
}
$('#resubmit').onclick=()=>simulateReturn(false);
$('#partial').onclick=()=>simulateReturn(true);
async function simulateReturn(partial) {
  const r=current;
  if ((staff && !azure && !siteMode) || !r || r.decision || (r.recheck && !r.recheck.partial) || !corrected[r.id] || r.portal?.kind!=='followup') return;
  if (azure || siteMode) {
    $('#resubmit').disabled=$('#partial').disabled=true;
    notice.textContent='Re-reviewing the fictional transcript with the hosted agent…';
    try {
      const updated=await api('simulateReturn',{id:r.id,revision:r.revision,partial});
      Object.assign(r,updated);
      queue();
      if(current===r) await select(r);
    } catch(e) { if(current===r) notice.textContent=e.message; }
    finally { $('#resubmit').disabled=$('#partial').disabled=false; }
    return;
  }
  const received=new Date().toISOString();
  const check={received,partial,posts:demoLog(r.id).length,afterPartial:Boolean(r.recheck?.partial),
    documents:partial?'Updated grade':'Corrected transcript',completed:received,
    route:(partial ? corrected.partial : corrected[r.id]).suggestion};
  sessionStorage.setItem('recheck-'+r.id,JSON.stringify(check));
  sessionStorage.setItem('demo-'+r.id,'Unreviewed');
  r.status='Unreviewed';
  r.recheck=check;
  await select(r);
  if (current===r) notice.textContent='Simulated submission · Precomputed OpenAI re-review complete.';
};
async function select(record) {
  const signal = start();
  current = record;
  queue();
  notice.textContent = 'Reading course records…';
  try {
    const data = await api('review',{id:record.id},signal);
    if (signal.aborted) return;
    if (!staff && record.recheck && corrected[record.id]) {
      const before={...data,...(record.recheck.afterPartial ? corrected.partial : {})};
      Object.assign(data,record.recheck.partial ? corrected.partial : corrected[record.id]);
      data.comparison=summarizeChanges(before,data);
      if (record.recheck.partial) {
        const posts=record.recheck.posts ?? demoLog(record.id).filter(e=>e.postedAt<=record.recheck.received).length;
        data.followupDraft=returnDraft(returnItems(data),record,posts+data.history.length,
          corrected.partial.wording,'Precomputed OpenAI wording');
      }
    }
    if (staff && data.recheckSeq!==record.recheck?.seq) {
      const latest=await api('list',{},signal);
      if (signal.aborted) return;
      const changed=latest.records.find(r=>r.id===record.id);
      if (changed?.recheck?.seq!==data.recheckSeq) throw Error('New documents received. Open the latest review.');
      record.recheck=changed.recheck;
    }
    if (!staff && !record.decision) {
      const saved=demoDraft(record);
      if (saved) data.followupDraft=saved;
      else if (record.approval && !record.recheck) {
        const initial={...draftFor(record.demoItems,record),mode:'Demo template'};
        if (signal.aborted) return;
        data.followupDraft={...initial,historyCount:data.history.length};
      }
    }
    showReport(data);
    if(cloudMode){
      try{
        const {reviewFeedback}=await import('./performance.js');
        if(!signal.aborted)reviewFeedback(data,record.id,api);
      }catch{if(!signal.aborted)notice.textContent='Feedback unavailable. Reload to try again.';}
    }
  } catch (e) { if (!signal.aborted) notice.textContent = e.message; }
}
async function refresh() {
  const signal = start();
  $('#dashboard-status').textContent = notice.textContent = 'Refreshing queue…';
  current = null;
  records = [];
  queue();
  $('#scope').textContent = siteMode ? 'Connecting to local records…' : '';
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
    azure = Boolean(data.azure);
    if (azure) $('#login').textContent='Sign out';

    records = data.records;
    if (!staff) {
      records.sort((a,b)=>a.name.localeCompare(b.name));
      for (const r of records) {
        r.recheck=JSON.parse(sessionStorage.getItem('recheck-'+r.id) || 'null');
        r.portal = demoLog(r.id)[0] || r.portal;
        r.decision ??= JSON.parse(sessionStorage.getItem('decision-'+r.id) || 'null');
        r.status = sessionStorage.getItem('demo-'+r.id) || r.status;
        const savedReview = sessionStorage.getItem('second-'+r.id);
        if (savedReview !== null) r.secondReview = JSON.parse(savedReview);
      }
    }
    $('#legend').textContent = staff
      ? 'Recording a decision keeps it private until you approve and post the message.'
      : 'Open an application to post an update. Demo messages and decisions stay in this tab.';
    $('#delivery b').textContent = 'Applicant portal';
    $('#scope').textContent = siteMode ? 'Private office · Local records · OpenAI-hosted agent' : azure ? 'Private office · Azure · Fictional records only' : staff ? 'Staff inbox · Portal connected to SQLite' : 'Demo queue · Simulated applicant portal';
    $('#total').textContent = records.length;
    $('#synced').textContent = (azure ? 'Azure' : 'SQLite')+' · Last checked ' + new Date().toLocaleTimeString();
    queue();
    $('#dashboard-status').textContent = records.length ? '' : 'No applicants in this queue.';
    if (!records.length) notice.textContent = 'No transcripts in the repository. Refresh the queue to check for new records.';
    else notice.textContent = 'Select a transcript to review. Only the selected document is sent to the configured model.';
  } catch (e) {
    if (!signal.aborted) {
      if(siteMode) $('#scope').textContent='Local office disconnected';
      $('#dashboard-status').textContent = notice.textContent = e.message;
    }
  }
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
$('#reload').onclick = ()=>$('#ai-performance').hidden ? refresh() : showPerformance();
$('#login').onclick = () => {
  if (azure) { location.assign('/.auth/logout'); return; }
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

import { draftFor, returnItems, returnDraft, missingItems, approvedDraft, matchesDecision } from './followup.js';
const composer = $('#composer');
const approved = $('#approved');
let postKind='followup';
const subject = $('#subject');
const message = $('#message');
const handoff = $('#handoff');
let decisionPost = false;
function selectedItems() {
  const choices = [...$('#items').querySelectorAll('input:checked')].map(box => box.value);
  const other = $('#other').value.trim();
  return other ? [...choices,other] : choices;
}
function updateSelection() {
  $('#generate').disabled = !selectedItems().length;
}
function canPost() {
  if ((decisionPost && !matchesDecision(current.decision.outcome,message.value))) return false;
  return approvedDraft({subject:subject.value,body:message.value},approved.checked);
}
function invalidate() {
  approved.checked = false;
  handoff.disabled = true;
  handoff.textContent = staff ? 'Post to portal' : 'Post to demo portal';
  $('#post-feedback').textContent = staff ? 'This update will be visible on this application.' : 'Simulation only. Updates stay in this tab.';
}
function setKind(kind) {
  postKind=kind;
  const label=kind==='decision' ? metrics[current.decision.outcome] : kind==='update' ? 'Under review' : 'Action required';
  $('#post-status').textContent='Portal status · '+label;
}
$('#compose').onclick = () => {
  if (current.decision) return;
  setKind('update');
  $('#post-title').textContent = 'Application update';
  $('#record-name').textContent = current.name+' · '+current.id;
  $('#back').hidden = true;
  fillDraft({subject:'Application under review',body:'Hello '+current.name+',\n\nWe received your application and transcript. Our admissions team is reviewing your file. Check this portal for updates.\n\nShea University Admissions',mode:'Status update'});
  composer.showModal();
}
$('#review-return').onclick = () => {
  if (!report?.followupDraft || current.decision || composer.open || $('#return-draft').hidden) return;
  setKind('followup');
  $('#post-title').textContent='Review follow-up';
  $('#record-name').textContent=current.name+' · '+current.id;
  $('#back').hidden=true;
  fillDraft(report.followupDraft);
  composer.showModal();
};
$('#draft').onclick = () => {
  if (current.decision) return;
  setKind('followup');
  $('#post-title').textContent = 'Request documents';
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
  composer.showModal();
};
$('#pick').oninput = updateSelection;
let drafting;
function fillDraft(draft) {

    subject.value = draft.subject;
    message.value = draft.body;
    $('#draft-mode').textContent = draft.mode+' ·';
    invalidate();
    $('#pick').hidden = true;
    $('#edit').hidden = false;
    composer.scrollTop = 0;
    subject.focus();
}
async function draftDecision() {
  if (!current.decision || drafting || composer.open) return;
  setKind('decision');
  decisionPost = true;
  const info = $('#letter-info');
  info.hidden = false;
  info.textContent = 'Preparing your decision message for review…';
  $('#post-title').textContent = 'Decision message';
  $('#record-name').textContent = current.name+' · Final decision · '+current.decision.outcome;
  $('#pick').hidden = true;
  $('#edit').hidden = true;
  $('#back').hidden = true;

  composer.showModal();
  const controller = drafting = new AbortController();
  try {
    const draft = await api('decisionDraft',{id:current.id,demoOutcome:staff ? undefined : current.decision.outcome},controller.signal);
    if (controller.signal.aborted) return;
    if (draft.outcome !== current.decision.outcome) throw Error('Decision changed. Refresh the queue.');
    $('#post-title').textContent = draft.label+' message';
    info.textContent = 'Keep the decision paragraph intact. Review the application, title and wording before approving.';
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
    const draft = await api('draft',{id:current.id,items,revision:current.revision},controller.signal);
    if (controller.signal.aborted) return;
    draft.historyCount=report.history.length+(staff ? 0 : demoLog(current.id).length);
    if (!staff) sessionStorage.setItem('pending-draft-'+current.id,JSON.stringify({
      draft,posts:demoLog(current.id).length,received:current.recheck?.received ?? null
    }));
    report.followupDraft=draft;
    current.approval=true;
    showDecision();
    queue();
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
for (const field of [subject,message]) field.oninput = invalidate;
approved.onchange = () => {
  handoff.disabled = !canPost();
  if (approved.checked && handoff.disabled) {
    approved.checked = false;
    $('#post-feedback').textContent = decisionPost && !matchesDecision(current.decision.outcome,message.value)
      ? 'Restore the original decision paragraph or close and reopen the draft.' : 'Enter a title and message before approving.';
  }
};
let posting = false;
composer.oncancel = event => { if (posting) event.preventDefault(); };
handoff.onclick = async () => {
  if (posting || !canPost()) return;
  const status = $('#post-feedback');
  const draft = {subject:subject.value,body:message.value};
  posting = true;
  const controls = [subject,message,approved,$('#back'),$('#dismiss')];
  for (const control of controls) control.disabled = true;
  handoff.disabled = true;
  status.textContent = 'Posting…';
  try {
    if (staff) {
      const result = await api('publish',{id:current.id,kind:postKind,revision:current.revision,approved:true,...draft});
      report.history = result.history;
      current.revision = result.revision;
      current.portal = result.history[0];
    } else {
      const outcome = decisionPost ? current.decision.outcome : null;
      const status = outcome ? metrics[outcome] : postKind==='update' ? 'Under review' : 'Action required';
      const entry = {...draft,kind:postKind,status,outcome,postedAt:new Date().toISOString()};
      sessionStorage.setItem('portal-'+current.id,JSON.stringify([entry,...demoLog(current.id)]));
      current.portal = entry;
    }
    current.approval=false;
    showHistory();
    queue();
    showDecision();
    notice.textContent = (staff ? 'Posted to the applicant portal' : 'Posted to the demo portal')+' · '+when(current.portal.postedAt);
    composer.close();
    $('#portal-box').scrollIntoView({block:'center'});
  } catch (error) {
    status.textContent = error.message || 'Posting failed. Refresh the application before retrying.';
  } finally {
    posting = false;
    for (const control of controls) control.disabled = false;
    approved.checked = false;
  }
};
$('#dismiss').onclick = () => composer.close();
composer.onclose = () => {
  decisionPost = false;

  $('#letter-info').hidden = true;
  $('#back').hidden = false;
  drafting?.abort();
  drafting = null;
  $('#other').disabled = false;
  for (const field of [subject,message,$('#other')]) field.value = '';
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
    (responding ? 'Only record feedback from the named reviewer.' : 'Reviewer notes stay internal.');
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
  const impact = $('#impact');
  impact.replaceChildren();
  if (!decision && advice?.impact) {
    add(impact,'b','GPA only · '+advice.baseline+'   /   Combined · '+advice.outcome);
    const support = advice.support;
    if (support) {
      const section = add(impact,'div','');
      section.className = 'support';
      add(section,'b','Supporting evidence · SU-205');
      add(section,'p',support.count+' of 3 sources qualify. '+support.effect);
      for (const [name,description] of [['SAT / ACT',support.tests],['Teacher references',support.reference],['Student essay',support.essay]]) {
        const row = add(section,'p','');
        add(row,'strong',name+' · ');
        row.append(description);
      }
      if (support.teacherQuote || support.action) {
        const evidence = add(section,'details','');
        add(evidence,'summary','View supporting passages');
        for (const [label,quote] of [['Teacher',support.teacherQuote],['Action',support.action],['Reflection',support.reflection]]) {
          if (!quote) continue;
          add(evidence,'strong',label);
          add(evidence,'blockquote','“'+quote+'”');
        }
      }
    }
    if (advice.rigor) {
      add(impact,'b','Course rigor · SU-204');
      for (const line of advice.rigor.evidence) {
        const row = report.rows.find(r=>r.evidence===line);
        if (row) add(impact,'button',row.course+' · '+row.grade+' · '+row.term).onclick = ()=>showEvidence(report,row);
      }
      add(impact,'p',advice.rigor.explanation);
    }
    add(impact,'b','Sustained participation · SU-202');
    const activity = report.activities.find(a=>a.evidence===advice.activityEvidence);
    if (activity) {
      const evidence = add(impact,'button',activity.organization+' · '+activity.role+' ('+activity.dates+')');
      evidence.onclick = ()=>showEvidence(report,activity);
      add(impact,'p',activity.description);
    }
    add(impact,'p',advice.impact);
    const fit = advice.alignment;
    if (fit) {
      add(impact,'b','Coursework and activities · SU-203');
      add(impact,'p',fit.scope);
      const course = report.rows.find(row=>row.evidence===fit.course);
      const match = report.activities.find(row=>row.evidence===fit.activity);
      if (course && match) {
        add(impact,'button',course.course+' · '+course.term).onclick = ()=>showEvidence(report,course);
        add(impact,'button',match.organization+' · '+match.role).onclick = ()=>showEvidence(report,match);
      }
      add(impact,'p',fit.explanation);
    }
  }
  $('#suggestion').textContent = waiting ? 'Awaiting second review' : labels[report.suggestion];
  $('#officer-summary').textContent = advice?.outcome && !decision
    ? 'Confirm the original transcript and review the full application before deciding.' : report.officerSummary;
  $('#route-help').textContent = waiting ? 'Review the feedback before closing this record.' :
    report.suggestion === 'manual' ? 'Check the original and applicable policies manually.' :
    'Verify the evidence independently. Only an officer can record a final decision.';
  $('.actions').hidden = Boolean(decision);
  const posts=report.history.length+(staff ? 0 : demoLog(current.id).length);
  $('#return-draft').hidden=Boolean(decision) || report.followupDraft?.historyCount!==posts;
  $('#draft').hidden = Boolean(decision);
  $('#compose').hidden = Boolean(decision);
  if (decision) $('#partial').hidden=$('#resubmit').hidden=true;
  const published = current.portal?.kind==='decision';
  $('#decision-draft').hidden = !decision || published;
  const delivery = published ? 'Decision posted · '+when(current.portal.postedAt) : 'Decision private until posted to the portal.';
  $('#decision-form').hidden = Boolean(decision || waiting || status !== 'Reviewed');
  if (decision) {
    $('#suggestion').textContent = 'Final decision · '+metrics[decision.outcome];
    $('#officer-summary').textContent = decision.reason;
    $('#route-help').textContent = delivery;
  }
  $('#decision-help').textContent = decision
    ? decision.outcome+' · '+decision.reviewer+' · '+when(decision.recordedAt)+' — '+decision.reason+' · '+delivery
    : waiting || status !== 'Reviewed' ? 'Finish the transcript review and mark it reviewed to enable a staff decision.'
    : (staff ? 'Saved to the staff record.' : 'Simulation saved in this tab.')+' Recording the decision locks the review and opens a draft. Posting requires separate approval.';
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
    if (staff) Object.assign(record,await api('decision',{id:record.id,revision:record.revision,reviewId:report?.measurement?.reviewId,...input},signal));
    else {
      sessionStorage.setItem('decision-'+record.id,JSON.stringify(decision));
      record.decision = decision;
    }
    if (signal.aborted) return;
    decisionForm.reset();
    showSecondReview();
    queue();
    notice.textContent = 'Decision recorded. Review the portal message before posting.';
    await draftDecision();
  } catch (error) {
    if (!signal.aborted) $('#decision-help').textContent = error.message;
  } finally { save.disabled = false; }
};

// Poll metadata only. Keep the displayed record's revision intact so stale edits fail safely.
let polling=false;
setInterval(async()=>{
  if (!staff || (!key && !azure && !siteMode) || polling || document.hidden) return;
  const existing=records;
  polling=true;
  try {
    const data=await api('list',{});
    if (!staff || existing!==records || !data.staff) return;
    let changed=false;
    for (const fresh of data.records) {
      const index=records.findIndex(r=>r.id===fresh.id);
      const previous=records[index];
      if (previous && JSON.stringify(previous.homeArea)===JSON.stringify(fresh.homeArea) && previous.revision===fresh.revision && previous.approval===fresh.approval &&
          JSON.stringify(previous.gaps)===JSON.stringify(fresh.gaps) &&
          JSON.stringify(previous.recheck)===JSON.stringify(fresh.recheck)) continue;
      if (index<0) records.unshift(fresh);
      else if (previous===current && previous.revision===fresh.revision && previous.recheck?.seq===fresh.recheck?.seq)
        Object.assign(previous,{homeArea:fresh.homeArea,recheck:fresh.recheck,approval:fresh.approval,gaps:fresh.gaps});
      else records[index]=fresh;
      if (current===previous && previous && fresh.recheck?.seq!==previous.recheck?.seq)
        notice.textContent='New documents received. Open the latest review before acting.';
      changed=true;
    }
    if (changed) { $('#total').textContent=records.length; queue(); }
  } catch { $('#synced').textContent='Notification check failed. Retrying…'; }
  finally { polling=false; }
},5000);
