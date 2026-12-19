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
