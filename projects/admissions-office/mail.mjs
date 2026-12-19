import {createHash} from 'node:crypto';
import {validEmail, approvedDraft} from './public/followup.js';

export function resend(env = process.env, request = fetch) {
  const key = env.RESEND_API_KEY?.trim();
  const from = env.RESEND_FROM?.trim();
  if (!key || !validEmail(from)) return null;
  return async ({to,subject,body},id) => {
    const response = await request('https://api.resend.com/emails',{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
      headers:{Authorization:'Bearer '+key,'Content-Type':'application/json','Idempotency-Key':'shea/'+id},
      body:JSON.stringify({from,to:[to],subject,text:body}),
    });
    if (!response.ok) {
      if ([400,401,403,422,429].includes(response.status)) return {state:'failed'};
      return {state:'unknown'};
    }
    const data = await response.json();
    if (typeof data?.id !== 'string' || !data.id.trim()) return {state:'unknown'};
    return {state:'sent',providerId:data.id,sentAt:new Date().toISOString()};
  };
}

export function outbox(files,deliver) {
  const pending = new Set();
  return async (entry,request) => {
    if (!deliver) return [503,{error:'Resend is not configured.'}];
    const {to,subject,body} = request;
    if (!approvedDraft(request,request.approved)) {
      return [400,{error:'Check the recipient, subject and message, then approve the email.'}];
    }
    const {key} = entry;
    if (pending.has(key)) return [409,{error:'A send is already in progress. Refresh to check its status.'}];
    pending.add(key);
    try {
      const id = createHash('sha256').update(JSON.stringify([key,to,subject,body])).digest('hex');
      const history = files.history(key);
      if (entry.outcome && history.some(e=>e.outcome && e.state==='sent')) return [200,{history,duplicate:true}];
      if (entry.outcome && history.some(e=>e.outcome && ['pending','unknown'].includes(e.state))) {
        return [409,{error:'Check the prior decision send in Resend before retrying.'}];
      }
      const previous = history.find(event => event.id === id);
      if (previous?.state === 'sent') return [200,{history,duplicate:true}];
      if (!files.applicant(key,true)) return [404,{error:'Transcript unavailable. Refresh the queue.'}];
      const attempt = {id,to,subject,outcome:entry.outcome,attemptedAt:new Date().toISOString()};
      await files.log(key,{...attempt,state:'pending'});
      let result;
      try {
        result = await deliver({to,subject,body},id);
      } catch {
        result = {state:'unknown'};
      }
      const event = {...attempt,...result};
      await files.log(key,event);
      return [200,{history:[event,...history]}];
    } finally {
      pending.delete(key);
    }
  };
}
