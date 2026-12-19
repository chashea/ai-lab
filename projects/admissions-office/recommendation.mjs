// SU-201 applies exclusively to the bundled simulation. A mismatch is never silently corrected.
const bands = [
  {min:3.5,outcome:'Admit',range:'3.50–4.00'},
  {min:3,outcome:'Waitlist',range:'3.00 to below 3.50'},
  {min:0,outcome:'Deny',range:'below 3.00'},
];

export const proposalSchema = {
  type:'object',additionalProperties:false,required:['outcome','evidence'],
  properties:{
    outcome:{type:'string',enum:[...bands.map(b=>b.outcome),'Manual review']},
    evidence:{type:'string'},
  },
};

export function recommendation({proposal,original,text,result,checks,suggestion}) {
  const manual = reason => ({outcome:null,reason});
  if (!/^Final transcript$/m.test(text) || checks.length) {
    return manual('SU-201 requires a complete final transcript. Resolve the document checks below before considering an outcome.');
  }
  const match = /^Cumulative GPA: ([0-4]\.\d{2})$/.exec(original.gpa);
  const exact = original.gpa === result.gpa && original.rows.length === result.rows.length &&
    original.rows.every((row,i)=>Object.keys(row).every(key=>row[key]===result.rows[i][key]));
  if (!match || Number(match[1])>4 || !exact || !original.rows.length || suggestion !== 'ready') {
    return manual('The original record and the automated review could not be fully reconciled. Check the source manually.');
  }
  const band = bands.find(b=>Number(match[1])>=b.min);
  if (proposal?.outcome !== band.outcome || proposal.evidence !== original.gpa) {
    return manual('The agent did not provide a matching policy outcome and GPA citation. Review the original against SU-201.');
  }
  return {outcome:band.outcome,reason:`The final transcript reports a cumulative GPA of ${match[1]} on a 4.0 scale, within the ${band.outcome} band (${band.range}) under SU-201. All ${original.rows.length} course entries include a term, title, grade and credits.`};
}

// SU-202 is applied only after the independent SU-201 and source checks succeed.
export async function combineRecommendation({baseline,gpa,activities,activityCheck,policy,advisor,signal}) {
  const manual = reason=>({outcome:null,reason});
  if (!baseline.outcome) return manual(baseline.reason+' Activities cannot override an incomplete academic review.');
  if (!activities.length) return {...baseline,baseline:baseline.outcome,impact:'No activities were reported. SU-202 applies no penalty.'};
  if (!policy || !advisor || activityCheck?.mode!=='OpenAI' || activityCheck.entries.length!==activities.length ||
      activityCheck.entries.some(entry=>entry.missing.length || entry.repeated)) {
    return manual('Verify the extracurricular record and SU-202 before considering an outcome. Missing or duplicate entries do not lower the GPA.');
  }
  let selected;
  const facts = [];
  for (const entry of activities) {
    const years = /^(\d{4})\s*[–-]\s*(\d{4})$/.exec(entry.dates);
    if (years && Number(years[2])>=Number(years[1])) {
      const yearSpan = Number(years[2])-Number(years[1]);
      facts.push({yearSpan,evidence:entry.evidence});
      if (!selected && yearSpan>=2) selected=entry;
    } else if (!/^(Spring|Summer|Fall|Winter)(?:[–-](Spring|Summer|Fall|Winter))? \d{4}$/.test(entry.dates)) {
      return manual('Check the reported activity dates before applying SU-202.');
    } else facts.push({yearSpan:0,evidence:entry.evidence});
  }
  if (!selected) return {...baseline,baseline:baseline.outcome,
    impact:'No reported activity spans two years, so duration alone gives no adjustment.'};
  const value = Number(gpa);
  const start = baseline.outcome;
  const expected = adjustedBand(start,value);
  let response;
  try {
    response = await advisor({gpa,baseline:start,activities:facts},policy.text,signal);
  } catch {
    signal.throwIfAborted();
  }
  if (response?.outcome!==expected || response.activityEvidence!==selected.evidence) {
    return manual('The combined recommendation could not be verified against SU-202 and the transcript. Review both sources manually.');
  }
  const impact =
    start!==expected ? 'The GPA is within 0.30 of the next cutoff. This activity raises the recommendation by one band.' :
    start==='Admit' ? 'This activity qualifies, but the GPA already meets the highest band.' :
    'This activity qualifies, but the GPA is more than 0.30 below the next cutoff. This factor leaves the recommendation unchanged.';
  return {outcome:response.outcome,baseline:start,reason:`The reported GPA of ${gpa} falls in the ${start} band under SU-201.`,
    impact,activityEvidence:selected.evidence};
}

// The fictional policy table is also the verifier's allowlist. Never infer a major.
export async function applyAlignment({prior,gpa,major,rows,activities,policy,advisor,signal}) {
  if (!prior.outcome) return prior;
  const open = !major || major==='Undecided';
  const scope = open ? 'All fields qualify equally. No major is required.' : 'Intended major · '+major;
  for (const line of policy.text.split('\n').slice(3)) {
    const [field,title,organization,topic] = line.split(' | ');
    if (!topic || (!open && field!==major)) continue;
    const course = rows.find(r=>r.course.replace(levelPrefix,'')===title);
    const activity = activities.find(a=>a.organization===organization);
    if (!course || !activity) continue;
    const expected = adjustedBand(prior.baseline,Number(gpa));
    let response;
    try {
      response = await advisor({stage:'alignment',major:major || 'Undecided',gpa,
        withinCutoff:expected!==prior.baseline,baseline:prior.baseline,previous:prior.outcome,courses:rows.map(r=>r.evidence),
        activities:activities.map(a=>a.evidence)},policy.text,signal);
    } catch {
      signal?.throwIfAborted();
    }
    if (response?.outcome!==expected || response.courseEvidence!==course.evidence ||
        response.activityEvidence!==activity.evidence) {
      return {outcome:null,reason:'Check the course and activity against SU-203. The agent’s recommendation could not be verified.'};
    }
    const effect = expected!==prior.outcome ? 'The pair qualifies within 0.30 of the next GPA cutoff and raises the recommendation one level.' :
      prior.outcome!==prior.baseline ? 'Sustained participation already raised the recommendation. The two adjustments cannot stack.' :
      expected==='Admit' ? 'The GPA already meets the highest band.' : 'The GPA is more than 0.30 below the next cutoff.';
    return {...prior,outcome:expected,alignment:{scope,course:course.evidence,activity:activity.evidence,
      explanation:'These entries connect through '+topic+'. '+effect}};
  }
  return {...prior,alignment:{scope,explanation:'No listed course and activity pair matched. This factor leaves the recommendation unchanged.'}};
}

function adjustedBand(start,value) {
  if (start==='Waitlist' && value>=3.20) return 'Admit';
  if (start==='Deny' && value>=2.70) return 'Waitlist';
  return start;
}

const levelPrefix = /^(?:AP|Advanced Placement|Honors|Dual Enrollment)\s+/i;

export async function applyRigor({prior,gpa,rows,policy,advisor,signal}) {
  if (!prior.outcome) return prior;
  const advanced = rows.filter(row=>levelPrefix.test(row.course));
  const subjects = new Set();
  const evidence = [];
  for (const row of advanced) {
    const subject = row.course.replace(levelPrefix,'').trim().toLowerCase();
    if (!subject || subjects.has(subject) || !/^[AB][+-]?$/.test(row.grade)) continue;
    subjects.add(subject);
    evidence.push(row.evidence);
  }
  const finish = (outcome,explanation)=>({...prior,outcome,rigor:{evidence,explanation}});
  if (!advanced.length) return finish(prior.outcome,'No AP, Honors or Dual Enrollment labels appear on this transcript. No penalty applies.');
  const start = prior.baseline;
  const next = nextBand(start,gpa);
  const expected = evidence.length>=2 ? next : prior.outcome;
  let response;
  try {
    response = await advisor({stage:'rigor',gpa,baseline:start,previous:prior.outcome,
      withinCutoff:next!==start,qualifyingSubjects:evidence.length,
      courses:advanced.map(row=>row.evidence)},policy.text,signal);
  } catch {
    signal?.throwIfAborted();
  }
  if (response?.outcome!==expected || !Array.isArray(response.citations) ||
      response.citations.length!==evidence.length || evidence.some((line,i)=>line!==response.citations[i])) {
    return {outcome:null,reason:'Verify course levels and grades against SU-204. The agent’s citations or outcome could not be confirmed.'};
  }
  const explanation = evidence.length<2 ? 'Fewer than two distinct advanced subjects earned B− or higher. No adjustment applies.' :
    prior.outcome!==start ? 'Two or more subjects qualify. Another factor already raised the recommendation by the maximum of one level.' :
    start==='Admit' ? 'Two or more subjects qualify. The GPA already meets the Admit threshold.' :
    next===start ? 'Two or more subjects qualify, but the GPA is more than 0.35 below the next cutoff.' :
    'At least two advanced subjects earned B− or higher. The GPA is within 0.35 of the next cutoff, raising the recommendation from '+start+' to '+next+'.';
  return finish(expected,explanation);
}

// Shared one-level ceiling for SU-204 and SU-205. Always start from the GPA band.
function nextBand(start,gpa) {
  if (start==='Waitlist' && Number(gpa)>=3.15) return 'Admit';
  if (start==='Deny' && Number(gpa)>=2.65) return 'Waitlist';
  return start;
}

export function applySupport({prior,gpa,scores={},teacherLetters=[],essay,policy}) {
  if (!prior.outcome) return prior;
  if (policy?.id!=='SU-205') return {outcome:null,reason:'Verify SU-205 before reviewing the application.'};
  const {sat,act}=scores;
  const tests=[];
  if (sat!=null) tests.push('SAT '+sat);
  if (act!=null) tests.push('ACT '+act);
  const testQualifies=sat>=1250 || act>=27;
  const cited=(body,line)=>Boolean(line && body?.split(/(?<=[.!?])\s+/).includes(line));
  const letter=teacherLetters.find(item=>cited(item.body,item.quote));
  const {action,reflection}=essay?.findings || {};
  const essayQualifies=action!==reflection && cited(essay?.body,action) && cited(essay?.body,reflection);
  const count=Number(testQualifies)+Number(Boolean(letter))+Number(essayQualifies);
  const next=nextBand(prior.baseline,gpa);
  const outcome=count>=2 ? next : prior.outcome;
  const support={
    count,previous:prior.outcome,
    tests:!tests.length ? 'No scores submitted. No penalty applies.' :
      tests.join(' · ')+(testQualifies ? '. At least one score meets the threshold of SAT 1250 or ACT 27. Counts once.' :
        '. No score meets the optional threshold of SAT 1250 or ACT 27. No penalty applies.'),
    reference:letter ? letter.teacher+' described a specific example in '+letter.course+'. Counts once.' :
      teacherLetters.length ? 'No verified classroom example. Check the original reference.' : 'No reference submitted. No penalty applies.',
    teacherQuote:letter?.quote,
    essay:essayQualifies ? 'The essay documents an action and a reflection. Counts once.' :
      essay ? 'No verified action and reflection pair. Check the original essay.' : 'No essay submitted. No penalty applies.',
    action:essayQualifies ? action : undefined,reflection:essayQualifies ? reflection : undefined,
    effect:outcome!==prior.outcome ? 'The GPA is within 0.35 of the next cutoff. Supporting evidence raises '+prior.outcome+' to '+outcome+'.' :
      prior.outcome!==prior.baseline ? 'Another factor already raised the recommendation. The one-level limit keeps it at '+outcome+'.' :
      prior.outcome==='Admit' ? 'The GPA already meets the Admit threshold.' :
      next===prior.baseline ? 'The GPA is more than 0.35 below the next cutoff. The recommendation stays at '+outcome+'.' :
      'Two supporting sources are needed to change the recommendation. It stays at '+outcome+'.',
  };
  return {...prior,outcome,support};
}
