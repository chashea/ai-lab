import {pending} from './second-review.js';

export const metrics = {
  all:'Applicants', review:'Needs review', ready:'Awaiting decision',
  Admit:'Admitted', Waitlist:'Waitlisted', Deny:'Denied',
};
export const deliveries = {
  received:'Received', update:'Under review', followup:'Action required',
  pendingRelease:'Decision to post', decision:'Decision posted',
};

export function dashboard(records) {
  const count = Object.fromEntries([...Object.keys(metrics),...Object.keys(deliveries)].map(k=>[k,0]));
  const rows = records.map(record=>{
    const outcome = record.decision?.outcome;
    const waiting = pending(record.secondReview);
    const group = outcome || (record.status==='Reviewed' && !waiting ? 'ready' : 'review');
    const stage = waiting ? 'Second review' : record.status;
    const delivery = outcome && record.portal?.kind!=='decision' ? 'pendingRelease' : record.portal?.kind || 'received';
    count.all++;
    count[group]++;
    count[delivery]++;
    return {record,group,stage,delivery,time:delivery==='pendingRelease' ? null : record.portal?.postedAt};
  });
  return {rows,count};
}

// Keep course details, private draft text and source excerpts out of the staff directory.
export function gapLabels(items) {
  const labels=['Cumulative GPA','Grade','Academic term','Course title','Credits'];
  return [...new Set(items.map(item=>/official copy|official transcript/i.test(item)
    ? 'Official transcript' : labels.find(label=>item.startsWith(label)) || 'Transcript details'))];
}

export function followups(records) {
  const approvals=[], missing=[];
  for (const record of records) {
    const check=record.recheck;
    if (record.decision || (check && !check.completed)) continue;
    if (record.approval) approvals.push(record);
    const outstanding=record.portal?.kind==='followup' &&
      (!check || record.portal.postedAt>check.received);
    if (record.gaps?.length || outstanding) missing.push(record);
  }
  return {approvals,missing};
}

export function demoFollowup(record,posts,saved,partialItems) {
  const check=record.recheck;
  const items=check ? (check.partial ? partialItems : []) : record.demoItems || [];
  record.gaps=gapLabels(items);
  const manual=saved && saved.posts===posts.length && saved.received===(check?.received ?? null);
  const initial=!check && !record.portal && items.length>0;
  const auto=check?.partial && (check.posts ?? posts.filter(e=>e.postedAt<=check.received).length)===posts.length;
  record.approval=Boolean(!record.decision && (manual || initial || auto));
  return manual ? saved.draft : null;
}
