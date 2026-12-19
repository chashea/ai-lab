import {missingItems} from './followup.js';

const routes={ready:'Ready for officer review',manual:'Manual verification',followUp:'Follow-up',second:'Second review'};
function compareOutcome(before,after) {
  const old=before.admissions?.outcome, current=after.admissions?.outcome;
  if (old && current) return old===current ? 'Unchanged · '+current : 'Changed from '+old+' to '+current+'.';
  if (current) return before.admissions ? 'New recommendation · '+current+'. The previous review had no outcome.' :
    'Current recommendation · '+current+'. No previous outcome was saved for comparison.';
  if (old) return 'Previously '+old+'. No current recommendation is available. Verify the updated file manually.';
  if (before.admissions && after.admissions) return 'Still pending. Neither review produced an admissions recommendation.';
  return 'No comparable admissions outcomes. An officer must evaluate the updated file.';
}

function compareRows(previous,current,changes) {
  const group=rows=>{
    const groups=new Map();
    for (const row of rows) {
      const label=[row.course || 'Untitled course',row.term || 'Term missing'].join(' · ');
      if (!groups.has(label)) groups.set(label,[]);
      groups.get(label).push(row);
    }
    return groups;
  };
  const old=group(previous), next=group(current);
  for (const key of new Set([...old.keys(),...next.keys()])) {
    const a=old.get(key)||[], b=next.get(key)||[];
    if (a.length>1 || b.length>1) {
      if (JSON.stringify(a)!==JSON.stringify(b)) changes.push(key+' · Repeated entries changed. Verify the original.');
    } else if (!a.length) changes.push(key+' · Added with grade '+(b[0].grade||'missing')+'.');
    else if (!b.length) changes.push(key+' · No longer listed. Verify the omission.');
    else for (const field of ['grade','credits']) {
      if (a[0][field]!==b[0][field]) changes.push(key+' · '+(field==='grade'?'Grade':'Credits')+' changed from '+(a[0][field]||'missing')+' to '+(b[0][field]||'missing')+'.');
    }
  }
}

export function summarizeChanges(before,after) {
  const changes=[], verify=new Set();
  const comparable=Boolean(before.text && after.text && before.rows.length && after.rows.length);
  if (comparable) {
    const label=t=>/\bunofficial\b/i.test(t)?'Unofficial':/^Final transcript$/m.test(t)?'Final':'Unmarked';
    if (label(before.text)!==label(after.text)) changes.push('Transcript label changed from '+label(before.text)+' to '+label(after.text)+'.');
    if (before.gpa!==after.gpa) {
      const value=r=>r.gpa?.match(/\d+(?:\.\d+)?/)?.[0]||'not reported';
      if (value(before)!==value(after)) changes.push('GPA changed from '+value(before)+' to '+value(after)+'.');
    }
    compareRows(before.rows,after.rows,changes);
    const lines=r=>(r.activities||[]).map(a=>a.evidence);
    if (JSON.stringify(lines(before))!==JSON.stringify(lines(after))) changes.push('Extracurricular entries changed. Review the updated activity list.');
  } else verify.add('Compare transcript versions manually. At least one version lacks comparable text or course rows.');
  if (before.essay?.body!==after.essay?.body || before.essay?.prompt!==after.essay?.prompt)
    changes.push(!before.essay?'Student essay added.':!after.essay?'Student essay no longer on file.':'Student essay revised.');
  const letters=r=>new Map((r.teacherLetters||[]).map(l=>[l.teacher+' · '+l.course,l.body]));
  const old=letters(before), next=letters(after);
  for (const [key,body] of next) if(old.get(key)!==body) changes.push(key+(old.has(key)?' · Reference revised.':' · Reference added.'));
  for (const key of old.keys()) if (!next.has(key)) changes.push(key+' · Reference no longer on file.');
  if (!comparable) changes.push('Transcript differences could not be confirmed automatically.');
  if (!changes.length && comparable) changes.push(before.text===after.text?'No changes detected in the compared documents.':'Transcript updated. No changes detected in the compared fields.');
  const missing=missingItems(after).map(item=>item==='An official copy of your transcript' ?
    'Official transcript, if required. The submitted copy is labeled unofficial.' : item);
  for (const check of after.checks||[]) if (!/No numeric cumulative GPA|Document labeled unofficial| — check /.test(check)) verify.add(check);
  if (after.suggestion==='manual') verify.add('Manual verification required. Check the updated file against the document request.');
  const priorRoute=routes[before.suggestion], currentRoute=routes[after.suggestion];
  const route=priorRoute && currentRoute && priorRoute!==currentRoute ? priorRoute+' → '+currentRoute : currentRoute;
  return {changes,missing,verify:[...verify],recommendation:compareOutcome(before,after),route};
}
