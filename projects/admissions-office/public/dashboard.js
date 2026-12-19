import {pending} from './second-review.js';

export const metrics = {
  all:'Applicants', review:'Needs review', ready:'Awaiting decision',
  Admit:'Admitted', Waitlist:'Waitlisted', Deny:'Denied',
};
export const deliveries = {
  sent:'Sent', unsent:'Not sent', failed:'Failed', unknown:'Unconfirmed', demo:'Simulated',
};

export function dashboard(records,simulation=()=>null) {
  const count = Object.fromEntries([...Object.keys(metrics),...Object.keys(deliveries)].map(k=>[k,0]));
  const rows = records.map(record=>{
    const outcome = record.decision?.outcome;
    const waiting = pending(record.secondReview);
    const group = outcome || (record.status==='Reviewed' && !waiting ? 'ready' : 'review');
    const stage = waiting ? 'Second review' : record.status;
    const mail = outcome && (record.decisionMail?.state==='failed' ? simulation(record.id,outcome) || record.decisionMail : record.decisionMail || simulation(record.id,outcome));
    const delivery = !outcome ? null : !mail ? 'unsent' : mail.state==='pending' ? 'unknown' : mail.state;
    count.all++;
    count[group]++;
    if (delivery) count[delivery]++;
    return {record,group,stage,delivery,time:mail?.sentAt || mail?.attemptedAt};
  });
  return {rows,count};
}
